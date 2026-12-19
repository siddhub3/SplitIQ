import {
  BM_OUTPUT_COLUMNS,
  DEFAULT_BASE_CRM_URL,
  DS_OUTPUT_COLUMNS,
  EDS_FINAL_COLUMNS,
  EDS_REQUIRED_COLUMNS,
  RDS_FILTERED_COLUMNS,
  RDS_INPUT_COLUMNS,
  SEGMENTATION_TIER_ORDER,
  type AuditCheckItem,
  type AuditGateResult,
  type DomainVerificationReport,
  type EmailClassification,
  type Phase1Result,
  type Phase1Stats,
  type Phase2Result,
  type Phase2Stats,
  type PipelineSettings,
  type SegmentationBreakdown,
  type TabularRow,
} from '../shared/pipelineTypes.js';

export interface ParsedTable {
  headers: string[];
  rows: TabularRow[];
}

export interface SchemaValidationResult {
  valid: boolean;
  missingCoreColumns: string[];
  missingOptionalColumns: string[];
  duplicateHeaders: string[];
}

const RDS_CORE_COLUMNS = ['Email'] as const;
const EDS_CORE_COLUMNS = [
  'Email',
  'Profile Category',
  'Profile Segmentation',
  'Profile Classification',
] as const;

const ERROR_TOKENS = new Set([
  '#N/A',
  '#REF!',
  '#VALUE!',
  '#DIV/0!',
  '#NAME?',
  '#NUM!',
  '#NULL!',
  '#ERROR!',
  'ERROR',
  'NULL',
  'UNDEFINED',
  'NAN',
]);

const TIER_MAP = new Map<string, { rank: number; canonical: string }>(
  SEGMENTATION_TIER_ORDER.map((tier, idx) => [
    tier.toLowerCase(),
    { rank: idx + 1, canonical: tier },
  ]),
);

const EMPTY_VERIFICATION_REPORT: DomainVerificationReport = {
  mode: 'all_cached',
  totalUniqueDomains: 0,
  cachedMatchCount: 0,
  newlyVerifiedCount: 0,
  newlyAddedPersonal: [],
  newlyAddedBusiness: [],
  items: [],
};

export function normalizeBaseCrmUrl(url: string): string {
  const trimmed = (url || DEFAULT_BASE_CRM_URL).trim();
  if (!trimmed) return DEFAULT_BASE_CRM_URL;
  return trimmed.endsWith('/') ? trimmed : `${trimmed}/`;
}

export function buildCrmUrl(
  baseCrmUrl: string,
  id: string,
  crmEntityProfileId: string,
): string {
  const base = normalizeBaseCrmUrl(baseCrmUrl);
  return `${base}${encodeURIComponent(id.trim())}?profileId=${encodeURIComponent(
    crmEntityProfileId.trim(),
  )}&tab=Details`;
}

export function normalizeEmail(email: string): string {
  return (email ?? '').trim().toLowerCase();
}

export function splitEmail(email: string): { localPart: string; domain: string } {
  const normalized = normalizeEmail(email);
  const atIndex = normalized.lastIndexOf('@');
  if (atIndex === -1) {
    return { localPart: normalized, domain: '' };
  }
  return {
    localPart: normalized.slice(0, atIndex),
    domain: normalized.slice(atIndex + 1),
  };
}

function escapeRegex(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function compileDomainMatcher(domains: string[]): {
  exact: Set<string>;
  wildcards: RegExp[];
} {
  const exact = new Set<string>();
  const wildcards: RegExp[] = [];
  for (const raw of domains) {
    const dom = raw.trim().toLowerCase();
    if (!dom) continue;
    if (dom.includes('*')) {
      const pattern = `^${dom.split('*').map(escapeRegex).join('.*')}$`;
      wildcards.push(new RegExp(pattern, 'i'));
    } else {
      exact.add(dom);
    }
  }
  return { exact, wildcards };
}

export class EmailClassifier {
  private roleRegex: RegExp | null;
  private personalExact: Set<string>;
  private personalWildcards: RegExp[];
  private businessExact: Set<string>;
  private businessWildcards: RegExp[];

  constructor(settings: PipelineSettings) {
    const cleanPrefixes = Array.from(
      new Set(
        settings.rolePrefixes
          .map((p) => p.trim().toLowerCase())
          .filter((p) => p.length > 0),
      ),
    );
    this.roleRegex =
      cleanPrefixes.length > 0
        ? new RegExp(
            `^(?:${cleanPrefixes.map(escapeRegex).join('|')})(?:[._+-].*)?$`,
            'i',
          )
        : null;

    const p = compileDomainMatcher(settings.personalDomains ?? []);
    this.personalExact = p.exact;
    this.personalWildcards = p.wildcards;

    const b = compileDomainMatcher(settings.knownBusinessDomains ?? []);
    this.businessExact = b.exact;
    this.businessWildcards = b.wildcards;
  }

  public isRoleBased(localPart: string): boolean {
    if (!this.roleRegex || !localPart) return false;
    return this.roleRegex.test(localPart);
  }

  public isPersonalDomain(domain: string): boolean {
    if (!domain) return false;
    if (this.personalExact.has(domain)) return true;
    return this.personalWildcards.some((rx) => rx.test(domain));
  }

  public isKnownBusinessDomain(domain: string): boolean {
    if (!domain) return false;
    if (this.businessExact.has(domain)) return true;
    return this.businessWildcards.some((rx) => rx.test(domain));
  }

  public classify(
    email: string,
    overrides?: Record<string, EmailClassification>,
  ): EmailClassification {
    const normalized = normalizeEmail(email);
    if (overrides && overrides[normalized]) {
      return overrides[normalized];
    }

    const { localPart, domain } = splitEmail(normalized);

    // Rule A — Role-Based Local Part (Highest Priority)
    if (this.isRoleBased(localPart)) {
      return 'Business - Role-based local part';
    }

    // Domain-level override (respects Rule A above)
    if (overrides && domain && overrides[`domain:${domain}`]) {
      return overrides[`domain:${domain}`];
    }

    // Rule B — Personal ISP/ESP Domain
    if (this.isPersonalDomain(domain)) {
      return 'Personal - ISP/ESP domain';
    }

    // Rule C — Custom/Institutional Domain
    return 'Business - Business/Other domain';
  }
}

export function validateTolerantSchema(
  headers: string[],
  coreColumns: readonly string[],
  expectedColumns: readonly string[],
): SchemaValidationResult {
  const seen = new Set<string>();
  const duplicateHeaders: string[] = [];
  for (const h of headers) {
    if (!h) continue;
    if (seen.has(h)) {
      duplicateHeaders.push(h);
    }
    seen.add(h);
  }

  const missingCoreColumns = coreColumns.filter((col) => !seen.has(col));
  const coreSet = new Set<string>(coreColumns);
  const missingOptionalColumns = expectedColumns.filter(
    (col) => !coreSet.has(col) && !seen.has(col),
  );

  return {
    valid: missingCoreColumns.length === 0,
    missingCoreColumns,
    missingOptionalColumns,
    duplicateHeaders,
  };
}

function projectRow(
  row: TabularRow,
  columns: readonly string[],
  overrides?: Partial<TabularRow>,
): TabularRow {
  const projected: TabularRow = {};
  for (const col of columns) {
    if (overrides && Object.prototype.hasOwnProperty.call(overrides, col)) {
      projected[col] = (overrides[col] ?? '').trim();
    } else {
      projected[col] = (row[col] ?? '').trim();
    }
  }
  return projected;
}

export function splitAndClassifyFromRds(
  rdsRows: TabularRow[],
  settings: PipelineSettings,
  domainOverrides: Record<string, EmailClassification> = {},
): {
  rdsFiltered: TabularRow[];
  bmRows: TabularRow[];
  dsRows: TabularRow[];
  bmRoleBasedCount: number;
  bmCustomDomainCount: number;
} {
  const classifier = new EmailClassifier(settings);
  const rdsFiltered: TabularRow[] = [];
  const bmRows: TabularRow[] = [];
  const dsRows: TabularRow[] = [];
  let bmRoleBasedCount = 0;
  let bmCustomDomainCount = 0;

  for (const row of rdsRows) {
    const email = (row['Email'] ?? '').trim();
    const classification = classifier.classify(email, domainOverrides);

    const rdsProjected = projectRow(row, RDS_FILTERED_COLUMNS, {
      'Personal / Business': classification,
    });
    rdsFiltered.push(rdsProjected);

    if (classification === 'Personal - ISP/ESP domain') {
      dsRows.push(projectRow(rdsProjected, DS_OUTPUT_COLUMNS));
    } else {
      if (classification === 'Business - Role-based local part') {
        bmRoleBasedCount++;
      } else {
        bmCustomDomainCount++;
      }
      bmRows.push(
        projectRow(rdsProjected, BM_OUTPUT_COLUMNS, {
          'Linked Emails': email,
        }),
      );
    }
  }

  return {
    rdsFiltered,
    bmRows,
    dsRows,
    bmRoleBasedCount,
    bmCustomDomainCount,
  };
}

export function preparePhase1Scope(
  table: ParsedTable,
): {
  scopedRows: TabularRow[];
  schemaWarnings: string[];
  totalRawRows: number;
  duplicatesRemoved: number;
  blankEmailRowsSkipped: number;
  dedupedRows: number;
  filteredOutCategory: number;
  filteredOutSuperstar: number;
} {
  const schema = validateTolerantSchema(
    table.headers,
    RDS_CORE_COLUMNS,
    RDS_INPUT_COLUMNS,
  );
  if (!schema.valid) {
    throw new Error(
      `Invalid RDS schema. Missing core required column(s): ${schema.missingCoreColumns.join(
        ', ',
      )}`,
    );
  }

  const schemaWarnings: string[] = [];
  if (schema.missingOptionalColumns.length > 0) {
    schemaWarnings.push(
      `Incomplete sheet handled: missing ${schema.missingOptionalColumns.length} column(s) (${schema.missingOptionalColumns.join(
        ', ',
      )}) — defaulted to blank.`,
    );
  }
  if (schema.duplicateHeaders.length > 0) {
    schemaWarnings.push(
      `Duplicate header(s) detected: ${schema.duplicateHeaders.join(', ')}.`,
    );
  }

  const totalRawRows = table.rows.length;

  // 1. Deduplicate by Email (case-insensitive, trimmed), keeping first occurrence
  const seenEmails = new Set<string>();
  const deduped: TabularRow[] = [];
  let duplicatesRemoved = 0;
  let blankEmailRowsSkipped = 0;
  let malformedEmailCount = 0;

  for (const rawRow of table.rows) {
    const emailKey = normalizeEmail(rawRow['Email'] ?? '');
    if (!emailKey) {
      blankEmailRowsSkipped++;
      continue;
    }
    if (seenEmails.has(emailKey)) {
      duplicatesRemoved++;
      continue;
    }
    seenEmails.add(emailKey);
    const atIdx = emailKey.indexOf('@');
    const domPart = atIdx !== -1 ? emailKey.slice(atIdx + 1) : '';
    if (atIdx <= 0 || !domPart.includes('.')) {
      malformedEmailCount++;
    }
    deduped.push(rawRow);
  }

  if (blankEmailRowsSkipped > 0) {
    schemaWarnings.push(
      `Skipped ${blankEmailRowsSkipped} row(s) with blank Email.`,
    );
  }
  if (malformedEmailCount > 0) {
    schemaWarnings.push(
      `Detected ${malformedEmailCount} row(s) with non-standard or missing email domain syntax (routed to BM for review).`,
    );
  }

  // 2. Drop Unused Columns & 3. Filter Scope
  let filteredOutCategory = 0;
  let filteredOutSuperstar = 0;
  const scopedRows: TabularRow[] = [];

  for (const row of deduped) {
    const category = (row['Profile Category'] ?? '').trim();
    const categoryLower = category.toLowerCase();
    if (categoryLower !== '' && categoryLower !== 'consumer') {
      filteredOutCategory++;
      continue;
    }

    const repSeg = (row['Profile Segmentation REP'] ?? '').trim();
    if (repSeg.toLowerCase() === 'superstar-client') {
      filteredOutSuperstar++;
      continue;
    }

    scopedRows.push(row);
  }

  return {
    scopedRows,
    schemaWarnings,
    totalRawRows,
    duplicatesRemoved,
    blankEmailRowsSkipped,
    dedupedRows: deduped.length,
    filteredOutCategory,
    filteredOutSuperstar,
  };
}

export function finalizePhase1(
  scoped: ReturnType<typeof preparePhase1Scope>,
  fileName: string,
  settings: PipelineSettings,
  domainOverrides: Record<string, EmailClassification> = {},
  domainVerification: DomainVerificationReport = EMPTY_VERIFICATION_REPORT,
  startMs = performance.now(),
): Phase1Result {
  const {
    rdsFiltered,
    bmRows,
    dsRows,
    bmRoleBasedCount,
    bmCustomDomainCount,
  } = splitAndClassifyFromRds(scoped.scopedRows, settings, domainOverrides);

  const processingTimeMs = Math.max(1, Math.round(performance.now() - startMs));

  const stats: Phase1Stats = {
    totalRawRows: scoped.totalRawRows,
    duplicatesRemoved: scoped.duplicatesRemoved,
    blankEmailRowsSkipped: scoped.blankEmailRowsSkipped,
    dedupedRows: scoped.dedupedRows,
    filteredOutTotal:
      scoped.filteredOutCategory + scoped.filteredOutSuperstar,
    filteredOutCategory: scoped.filteredOutCategory,
    filteredOutSuperstar: scoped.filteredOutSuperstar,
    filteredRdsCount: rdsFiltered.length,
    bmCount: bmRows.length,
    bmRoleBasedCount,
    bmCustomDomainCount,
    dsCount: dsRows.length,
    processingTimeMs,
  };

  return {
    fileName,
    processedAt: new Date().toISOString(),
    stats,
    schemaWarnings: scoped.schemaWarnings,
    domainVerification,
    rdsFiltered,
    bmRows,
    dsRows,
    domainOverrides,
  };
}

export function processPhase1(
  table: ParsedTable,
  fileName: string,
  settings: PipelineSettings,
  domainOverrides: Record<string, EmailClassification> = {},
): Phase1Result {
  const t0 = performance.now();
  const scoped = preparePhase1Scope(table);
  return finalizePhase1(
    scoped,
    fileName,
    settings,
    domainOverrides,
    EMPTY_VERIFICATION_REPORT,
    t0,
  );
}

export function reclassifyPhase1(
  phase1: Phase1Result,
  settings: PipelineSettings,
  domainOverrides: Record<string, EmailClassification>,
  domainVerification?: DomainVerificationReport,
): Phase1Result {
  const t0 = performance.now();
  const {
    rdsFiltered,
    bmRows,
    dsRows,
    bmRoleBasedCount,
    bmCustomDomainCount,
  } = splitAndClassifyFromRds(phase1.rdsFiltered, settings, domainOverrides);

  const processingTimeMs = Math.max(1, Math.round(performance.now() - t0));

  return {
    ...phase1,
    processedAt: new Date().toISOString(),
    domainVerification: domainVerification ?? phase1.domainVerification,
    stats: {
      ...phase1.stats,
      filteredRdsCount: rdsFiltered.length,
      bmCount: bmRows.length,
      bmRoleBasedCount,
      bmCustomDomainCount,
      dsCount: dsRows.length,
      processingTimeMs,
    },
    rdsFiltered,
    bmRows,
    dsRows,
    domainOverrides,
  };
}

export function resolvePrioritizedSegmentation(
  enrichedValue: string,
  repValue: string,
): {
  value: string;
  source: 'upgraded_from_rep' | 'kept_enriched' | 'filled_blank' | 'equal' | 'both_blank';
} {
  const enriched = (enrichedValue ?? '').trim();
  const rep = (repValue ?? '').trim();

  if (!enriched && !rep) {
    return { value: '', source: 'both_blank' };
  }

  const enrichedTier = TIER_MAP.get(enriched.toLowerCase());
  const repTier = TIER_MAP.get(rep.toLowerCase());

  if (!enriched && rep) {
    return { value: repTier ? repTier.canonical : rep, source: 'filled_blank' };
  }
  if (enriched && !rep) {
    return {
      value: enrichedTier ? enrichedTier.canonical : enriched,
      source: 'filled_blank',
    };
  }

  const eRank = enrichedTier?.rank ?? 0;
  const rRank = repTier?.rank ?? 0;

  if (rRank > eRank) {
    return {
      value: repTier ? repTier.canonical : rep,
      source: 'upgraded_from_rep',
    };
  }
  if (eRank > rRank) {
    return {
      value: enrichedTier ? enrichedTier.canonical : enriched,
      source: 'kept_enriched',
    };
  }
  return {
    value: enrichedTier ? enrichedTier.canonical : enriched,
    source: 'equal',
  };
}

export function runAuditGate(
  edsFinalRows: TabularRow[],
  edsEmailTrace: string[],
  rdsFiltered: TabularRow[],
): AuditGateResult {
  const rdsByEmail = new Map<string, TabularRow>();
  for (const r of rdsFiltered) {
    rdsByEmail.set(normalizeEmail(r['Email'] ?? ''), r);
  }

  // Check 1: Zero Duplicate IDs
  const seenIds = new Set<string>();
  const seenCrmIds = new Set<string>();
  const seenEmails = new Set<string>();
  const dupDetails: string[] = [];

  for (let i = 0; i < edsFinalRows.length; i++) {
    const row = edsFinalRows[i];
    const rowNum = i + 1;
    const id = (row['id'] ?? '').trim();
    const crmId = (row['crmEntityProfileId'] ?? '').trim();
    const email = edsEmailTrace[i] ?? '';

    if (id) {
      if (seenIds.has(id)) {
        dupDetails.push(
          `Row ${rowNum} (${row['Customer Name']}): Duplicate id "${id}"`,
        );
      }
      seenIds.add(id);
    }
    if (crmId) {
      if (seenCrmIds.has(crmId)) {
        dupDetails.push(
          `Row ${rowNum} (${row['Customer Name']}): Duplicate crmEntityProfileId "${crmId}"`,
        );
      }
      seenCrmIds.add(crmId);
    }
    if (email) {
      if (seenEmails.has(email)) {
        dupDetails.push(`Row ${rowNum}: Duplicate Email "${email}"`);
      }
      seenEmails.add(email);
    }
  }

  const check1: AuditCheckItem = {
    id: 'zero_duplicate_ids',
    label: 'Zero Duplicate IDs',
    passed: dupDetails.length === 0,
    summary:
      dupDetails.length === 0
        ? `All ${edsFinalRows.length} rows have 100% unique id & crmEntityProfileId values.`
        : `${dupDetails.length} duplicate ID/email conflict(s) detected.`,
    details: dupDetails.slice(0, 25),
  };

  // Check 2: 100% RDS Cross-Check
  const crossCheckDetails: string[] = [];
  for (let i = 0; i < edsFinalRows.length; i++) {
    const row = edsFinalRows[i];
    const email = edsEmailTrace[i] ?? '';
    const rdsRow = rdsByEmail.get(email);
    const rowNum = i + 1;

    if (!rdsRow) {
      crossCheckDetails.push(
        `Row ${rowNum} (${row['Customer Name']} / ${email}): No matching record in Phase 1 RDS`,
      );
      continue;
    }

    if (
      (row['Customer Name'] ?? '').trim() !==
      (rdsRow['Customer Name'] ?? '').trim()
    ) {
      crossCheckDetails.push(
        `Row ${rowNum} (${email}): Customer Name mismatch (EDS="${row['Customer Name']}" vs RDS="${rdsRow['Customer Name']}")`,
      );
    }
    if ((row['id'] ?? '').trim() !== (rdsRow['id'] ?? '').trim()) {
      crossCheckDetails.push(
        `Row ${rowNum} (${email}): id mismatch (EDS="${row['id']}" vs RDS="${rdsRow['id']}")`,
      );
    }
    if (
      (row['crmEntityProfileId'] ?? '').trim() !==
      (rdsRow['crmEntityProfileId'] ?? '').trim()
    ) {
      crossCheckDetails.push(
        `Row ${rowNum} (${email}): crmEntityProfileId mismatch`,
      );
    }
  }

  const check2: AuditCheckItem = {
    id: 'rds_crosscheck',
    label: '100% RDS Cross-Check',
    passed: crossCheckDetails.length === 0,
    summary:
      crossCheckDetails.length === 0
        ? `100% of ${edsFinalRows.length} rows match Phase 1 RDS Customer Name, id, and crmEntityProfileId 1-to-1.`
        : `${crossCheckDetails.length} RDS cross-check mismatch(es) found.`,
    details: crossCheckDetails.slice(0, 25),
  };

  // Check 3: Consumer-Only Check
  const nonConsumerDetails: string[] = [];
  for (let i = 0; i < edsFinalRows.length; i++) {
    const cat = (edsFinalRows[i]['Profile Category'] ?? '').trim();
    if (cat.toLowerCase() !== 'consumer') {
      nonConsumerDetails.push(
        `Row ${i + 1} (${edsFinalRows[i]['Customer Name']}): Profile Category is "${
          cat || '(blank)'
        }"`,
      );
    }
  }

  const check3: AuditCheckItem = {
    id: 'consumer_only',
    label: 'Consumer-Only Check',
    passed: nonConsumerDetails.length === 0,
    summary:
      nonConsumerDetails.length === 0
        ? `Verified 0 non-Consumer / B2B rows remain in Final EDS (${edsFinalRows.length} Consumer rows).`
        : `${nonConsumerDetails.length} non-Consumer row(s) found in Final EDS.`,
    details: nonConsumerDetails.slice(0, 25),
  };

  // Check 4: No Blank / Error Values & Trimmed Headers
  const blankErrorDetails: string[] = [];
  for (let i = 0; i < edsFinalRows.length; i++) {
    const row = edsFinalRows[i];
    const rowKeys = Object.keys(row);
    if (
      rowKeys.length !== EDS_FINAL_COLUMNS.length ||
      EDS_FINAL_COLUMNS.some((col, idx) => rowKeys[idx] !== col)
    ) {
      blankErrorDetails.push(
        `Row ${i + 1}: Schema column order/headers mismatch.`,
      );
      break;
    }

    for (const col of EDS_FINAL_COLUMNS) {
      const val = (row[col] ?? '').trim();
      if (!val) {
        // Blank Customer Name is permitted and preserved as empty string in Final EDS
        if (col !== 'Customer Name') {
          blankErrorDetails.push(
            `Row ${i + 1} (${row['Customer Name'] || 'Unknown'}): Blank "${col}"`,
          );
        }
      } else if (val.startsWith('=')) {
        blankErrorDetails.push(
          `Row ${i + 1} (${row['Customer Name'] || 'Blank Name'}): Formula detected in "${col}" ("${val}")`,
        );
      } else if (ERROR_TOKENS.has(val.toUpperCase())) {
        blankErrorDetails.push(
          `Row ${i + 1} (${row['Customer Name'] || 'Blank Name'}): Error value "${val}" in "${col}"`,
        );
      }
    }
  }

  const check4: AuditCheckItem = {
    id: 'no_blank_or_error',
    label: 'No Blank/Error Values',
    passed: blankErrorDetails.length === 0,
    summary:
      blankErrorDetails.length === 0
        ? `All required columns across ${edsFinalRows.length} rows contain clean static non-blank values (blank Customer Names kept).`
        : `${blankErrorDetails.length} blank, formula, or error value(s) detected.`,
    details: blankErrorDetails.slice(0, 25),
  };

  const checks = [check1, check2, check3, check4];
  return {
    passed: checks.every((c) => c.passed),
    checkedAt: new Date().toISOString(),
    checks,
  };
}

export function processPhase2(
  table: ParsedTable,
  fileName: string,
  phase1: Phase1Result,
): Phase2Result {
  const t0 = performance.now();

  const schema = validateTolerantSchema(
    table.headers,
    EDS_CORE_COLUMNS,
    EDS_REQUIRED_COLUMNS,
  );
  if (!schema.valid) {
    throw new Error(
      `Invalid EDS schema. Missing core required column(s): ${schema.missingCoreColumns.join(
        ', ',
      )}`,
    );
  }

  const schemaWarnings: string[] = [];
  if (schema.missingOptionalColumns.length > 0) {
    schemaWarnings.push(
      `Incomplete EDS sheet handled: omitted ${schema.missingOptionalColumns.length} optional/blank column(s) (${schema.missingOptionalColumns.join(
        ', ',
      )}) — backfilled from Phase 1 RDS where available.`,
    );
  }

  const hasCustomerNameCol = table.headers.includes('Customer Name');

  const rdsByEmail = new Map<string, TabularRow>();
  for (const r of phase1.rdsFiltered) {
    rdsByEmail.set(normalizeEmail(r['Email'] ?? ''), r);
  }

  const bmUpdatedRows: TabularRow[] = phase1.bmRows.map((r) => ({ ...r }));
  const bmUpdatedMeta: Array<'phase1' | 'phase2'> = phase1.bmRows.map(
    () => 'phase1',
  );
  const existingBmEmails = new Set(
    bmUpdatedRows.map((r) => normalizeEmail(r['Email'] ?? '')),
  );

  const edsFinalRows: TabularRow[] = [];
  const edsEmailTrace: string[] = [];
  const unmatchedEmails: string[] = [];

  let matchedRdsCount = 0;
  let newlyMovedBusinessCount = 0;

  const tierCounts: Record<string, number> = {
    'Single-Order': 0,
    VIP: 0,
    'VVIP-Customer': 0,
    'Star-Customer': 0,
    'Superstar-client': 0,
  };
  let upgradedFromRep = 0;
  let keptEnriched = 0;
  let filledFromBlank = 0;
  let unchangedEqual = 0;

  for (const rawEdsRow of table.rows) {
    const email = (rawEdsRow['Email'] ?? '').trim();
    const emailKey = normalizeEmail(email);
    if (!emailKey) continue;

    const rdsRow = rdsByEmail.get(emailKey);
    if (rdsRow) {
      matchedRdsCount++;
    } else {
      unmatchedEmails.push(email || '(blank email)');
    }

    const id = (rdsRow?.['id'] ?? '').trim();
    const crmEntityProfileId = (rdsRow?.['crmEntityProfileId'] ?? '').trim();
    const totalOrderCount = (rdsRow?.['Total Order Count'] ?? '').trim();
    const repSegmentation = (rdsRow?.['Profile Segmentation REP'] ?? '').trim();
    const customerName = hasCustomerNameCol
      ? (rawEdsRow['Customer Name'] ?? '').trim()
      : (rdsRow?.['Customer Name'] ?? '').trim();

    const enrichedCategory = (rawEdsRow['Profile Category'] ?? '').trim();
    const isConsumer = enrichedCategory.toLowerCase() === 'consumer';

    // Route Newly Discovered Business Accounts to BM (backfill missing DS cols from RDS)
    if (!isConsumer) {
      newlyMovedBusinessCount++;
      if (!existingBmEmails.has(emailKey)) {
        existingBmEmails.add(emailKey);
        const mergedSource: TabularRow = {
          ...(rdsRow ?? {}),
          ...rawEdsRow,
        };
        const bmRow = projectRow(mergedSource, BM_OUTPUT_COLUMNS, {
          'Customer Name': customerName,
          Email: email,
          'Linked Emails': email,
          'Personal / Business':
            (rdsRow?.['Personal / Business'] ?? '').trim() ||
            'Personal - ISP/ESP domain',
          'Profile Category': enrichedCategory,
          id,
          crmEntityProfileId,
          'Total Order Count': totalOrderCount,
          'Profile Segmentation REP': repSegmentation,
        });
        bmUpdatedRows.push(bmRow);
        bmUpdatedMeta.push('phase2');
      }
      continue;
    }

    const segResult = resolvePrioritizedSegmentation(
      rawEdsRow['Profile Segmentation'] ?? '',
      repSegmentation,
    );

    if (segResult.source === 'upgraded_from_rep') upgradedFromRep++;
    else if (segResult.source === 'kept_enriched') keptEnriched++;
    else if (segResult.source === 'filled_blank') filledFromBlank++;
    else if (segResult.source === 'equal') unchangedEqual++;

    if (segResult.value) {
      tierCounts[segResult.value] = (tierCounts[segResult.value] ?? 0) + 1;
    }

    const finalRow: TabularRow = {
      'Customer Name': customerName,
      id,
      crmEntityProfileId,
      'Profile Segmentation': segResult.value,
      'Profile Classification': (rawEdsRow['Profile Classification'] ?? '').trim(),
      'Profile Category': 'Consumer',
    };

    edsFinalRows.push(finalRow);
    edsEmailTrace.push(emailKey);
  }

  const auditGate = runAuditGate(
    edsFinalRows,
    edsEmailTrace,
    phase1.rdsFiltered,
  );

  const processingTimeMs = Math.max(1, Math.round(performance.now() - t0));

  const segmentationBreakdown: SegmentationBreakdown = {
    tierCounts,
    upgradedFromRep,
    keptEnriched,
    filledFromBlank,
    unchangedEqual,
  };

  const stats: Phase2Stats = {
    edsInputRows: table.rows.length,
    matchedRdsCount,
    unmatchedCount: unmatchedEmails.length,
    newlyMovedBusinessCount,
    edsFinalConsumerCount: edsFinalRows.length,
    updatedTotalBmCount: bmUpdatedRows.length,
    processingTimeMs,
    segmentationBreakdown,
  };

  return {
    fileName,
    processedAt: new Date().toISOString(),
    schemaWarnings,
    stats,
    edsFinalRows,
    bmUpdatedRows,
    bmUpdatedMeta,
    auditGate,
    unmatchedEmails: unmatchedEmails.slice(0, 50),
  };
}
