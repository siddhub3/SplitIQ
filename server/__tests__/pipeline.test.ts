import ExcelJS from 'exceljs';
import { describe, expect, it } from 'vitest';
import {
  BM_OUTPUT_COLUMNS,
  DEFAULT_AI_MODEL,
  DEFAULT_BASE_CRM_URL,
  DEFAULT_PERSONAL_DOMAINS,
  DEFAULT_ROLE_PREFIXES,
  DS_OUTPUT_COLUMNS,
  EDS_FINAL_COLUMNS,
  EDS_REQUIRED_COLUMNS,
  RDS_INPUT_COLUMNS,
  detectAiProvider,
  resolveEffectiveAiModel,
  type PipelineSettings,
  type TabularRow,
} from '../../shared/pipelineTypes.js';
import { createSqliteStore, resolveServerAiCredentials } from '../db.js';
import {
  extractJsonPayload,
  matchPersonalDomainTypo,
  verifyAndLearnDomains,
} from '../domainVerifier.js';
import {
  EmailClassifier,
  finalizePhase1,
  preparePhase1Scope,
  processPhase1,
  processPhase2,
  reclassifyPhase1,
  resolvePrioritizedSegmentation,
} from '../pipeline.js';
import {
  buildSampleEdsRowsFromDs,
  buildSampleRdsRows,
} from '../sampleData.js';
import {
  generateCsvBuffer,
  generateXlsxBuffer,
  parseSpreadsheetBuffer,
} from '../spreadsheet.js';
import {
  generateSessionToken,
  hashPassword,
  hashSessionToken,
  parseCookies,
  sanitizeCsvFormulaInjection,
  validatePasswordStrength,
  validateUploadedSpreadsheetFile,
  verifyPassword,
} from '../security.js';

const defaultSettings: PipelineSettings = {
  baseCrmUrl: DEFAULT_BASE_CRM_URL,
  rolePrefixes: DEFAULT_ROLE_PREFIXES,
  personalDomains: DEFAULT_PERSONAL_DOMAINS,
  knownBusinessDomains: [],
  aiVerificationEnabled: false,
  aiModel: DEFAULT_AI_MODEL,
};

function makeRdsRow(overrides: Partial<TabularRow>): TabularRow {
  const base: TabularRow = {};
  for (const col of RDS_INPUT_COLUMNS) {
    base[col] = '';
  }
  return {
    ...base,
    'Order ID': 'ORD-1',
    Date: '2026-12-01',
    'Customer Name': 'Jane Doe',
    Email: 'jane.doe@gmail.com',
    Source: 'Web',
    'Net Amt': '100.00',
    'Profile Category': 'Consumer',
    'Billing AddressLine1': '123 Main St',
    'Billing City': 'Boston',
    'Billing State': 'MA',
    'Billing ZipCode': '02108',
    'Billing Country': 'US',
    'Shipping AddressLine1': '123 Main St',
    'Shipping City': 'Boston',
    'Shipping State': 'MA',
    'Shipping ZipCode': '02108',
    'Shipping Country': 'US',
    LastItem: 'Item A',
    Quantity: '1',
    'Order Count': '1',
    id: '101',
    crmEntityProfileId: '5001',
    'Total Order Count': '2',
    'Profile Segmentation REP': 'VIP',
    ...overrides,
  };
}

describe('EmailClassifier strict priority rules', () => {
  const classifier = new EmailClassifier(defaultSettings);

  it('Rule A overrides personal ISP/ESP domains when local part is role-based', () => {
    expect(classifier.classify('purchasing@gmail.com')).toBe(
      'Business - Role-based local part',
    );
    expect(classifier.classify('SALES.WEST@yahoo.com')).toBe(
      'Business - Role-based local part',
    );
    expect(classifier.classify('careteam-clinic@outlook.com')).toBe(
      'Business - Role-based local part',
    );
    expect(classifier.classify('orders+urgent@icloud.com')).toBe(
      'Business - Role-based local part',
    );
    expect(classifier.classify('info_desk@comcast.net')).toBe(
      'Business - Role-based local part',
    );
  });

  it('does not false-match partial local-part prefixes without delimiter', () => {
    expect(classifier.classify('harrison@gmail.com')).toBe(
      'Personal - ISP/ESP domain',
    );
    expect(classifier.classify('infosys@gmail.com')).toBe(
      'Personal - ISP/ESP domain',
    );
  });

  it('Rule B matches personal ISPs, wildcards, regional ISPs, and typos', () => {
    expect(classifier.classify('alex@yahoo.co.uk')).toBe(
      'Personal - ISP/ESP domain',
    );
    expect(classifier.classify('marie@hotmail.fr')).toBe(
      'Personal - ISP/ESP domain',
    );
    expect(classifier.classify('hans@outlook.de')).toBe(
      'Personal - ISP/ESP domain',
    );
    expect(classifier.classify('clara@socal.rr.com')).toBe(
      'Personal - ISP/ESP domain',
    );
    expect(classifier.classify('dave@yahoo.con')).toBe(
      'Personal - ISP/ESP domain',
    );
    expect(classifier.classify('sara@scbglobal.net')).toBe(
      'Personal - ISP/ESP domain',
    );
    expect(classifier.classify('pat@ail.com')).toBe(
      'Personal - ISP/ESP domain',
    );
  });

  it('Rule C classifies custom domains as Business - Business/Other domain', () => {
    expect(classifier.classify('dr.smith@apexmedical.org')).toBe(
      'Business - Business/Other domain',
    );
  });
});

describe('Phase 1 RDS Processing', () => {
  it('deduplicates, filters scope, classifies, and splits BM & DS accurately', () => {
    const sample = buildSampleRdsRows();
    const res = processPhase1(
      { headers: [...RDS_INPUT_COLUMNS], rows: sample },
      'test_rds.csv',
      defaultSettings,
    );

    expect(res.stats.totalRawRows).toBe(10);
    // Row 2 is duplicate of alice.johnson@gmail.com
    expect(res.stats.duplicatesRemoved).toBe(1);
    expect(res.stats.dedupedRows).toBe(9);
    // Row 8 is Acute Care (filtered category), Row 9 is Superstar-client (filtered rep)
    expect(res.stats.filteredOutCategory).toBe(1);
    expect(res.stats.filteredOutSuperstar).toBe(1);
    expect(res.stats.filteredRdsCount).toBe(7);

    // BM: purchasing@gmail.com (role-based), dr.miller@apexhealth.org (custom), careteam-west@northsidedental.com (role-based) => 3
    expect(res.stats.bmCount).toBe(3);
    expect(res.stats.bmRoleBasedCount).toBe(2);
    expect(res.stats.bmCustomDomainCount).toBe(1);

    // DS: alice.johnson@gmail.com, bob.martinez@yahoo.co.uk, clara.chen@socal.rr.com, david.lee@yahoo.con => 4
    expect(res.stats.dsCount).toBe(4);

    // Check exact DS column headers (18 cols) & trimmed values
    expect(Object.keys(res.dsRows[0])).toEqual([...DS_OUTPUT_COLUMNS]);
    expect(res.dsRows[0]['Customer Name']).toBe('Alice Johnson');
    expect(res.dsRows[0]['Email']).toBe('Alice.Johnson@gmail.com');
    expect(res.dsRows[0]['Billing ZipCode']).toBe('02108');

    // Check exact BM column headers (25 cols, Linked Emails right after Email)
    expect(Object.keys(res.bmRows[0])).toEqual([...BM_OUTPUT_COLUMNS]);
    expect(res.bmRows[0]['Linked Emails']).toBe('purchasing@gmail.com');
  });

  it('supports instant reclassification / domain override', () => {
    const rows = [
      makeRdsRow({
        Email: 'user@regionalisp.net',
        id: '200',
        crmEntityProfileId: '300',
      }),
    ];
    const p1 = processPhase1(
      { headers: [...RDS_INPUT_COLUMNS], rows },
      'rds.csv',
      defaultSettings,
    );
    expect(p1.bmRows.length).toBe(1);
    expect(p1.dsRows.length).toBe(0);

    const updatedSettings: PipelineSettings = {
      ...defaultSettings,
      personalDomains: [...defaultSettings.personalDomains, 'regionalisp.net'],
    };
    const p1Reclassified = reclassifyPhase1(p1, updatedSettings, {});
    expect(p1Reclassified.bmRows.length).toBe(0);
    expect(p1Reclassified.dsRows.length).toBe(1);
  });

  it('trims whitespace in CSV headers & cells and writes HYPERLINK formulas in BM XLSX', async () => {
    const csvWithSpaces = [
      RDS_INPUT_COLUMNS.map((c) => `  ${c}  `).join(','),
      RDS_INPUT_COLUMNS.map((c) => {
        if (c === 'Email') return '  purchasing@gmail.com  ';
        if (c === 'Customer Name') return '  Acme Corp  ';
        if (c === 'Profile Category') return '  Consumer  ';
        if (c === 'Billing ZipCode') return '  02108  ';
        if (c === 'id') return '  777  ';
        if (c === 'crmEntityProfileId') return '  888  ';
        return 'val';
      }).join(','),
    ].join('\n');

    const parsed = parseSpreadsheetBuffer(
      Buffer.from(csvWithSpaces, 'utf8'),
      'messy.csv',
    );
    const p1 = processPhase1(parsed, 'messy.csv', defaultSettings);
    expect(p1.bmRows.length).toBe(1);
    expect(p1.bmRows[0]['Billing ZipCode']).toBe('02108');

    const xlsxBuf = await generateXlsxBuffer({
      columns: BM_OUTPUT_COLUMNS,
      rows: p1.bmRows,
      sheetName: 'BM',
      hyperlinkColumn: 'Linked Emails',
      baseCrmUrl: defaultSettings.baseCrmUrl,
    });

    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(xlsxBuf as unknown as ArrayBuffer);
    const sheet = wb.getWorksheet('BM')!;
    const linkedCell = sheet.getRow(2).getCell(3); // Col 3 is Linked Emails
    expect(linkedCell.value).toEqual({
      formula:
        'HYPERLINK("https://mes.app.tdccommerce.com/relationships/customers/777?profileId=888&tab=Details","purchasing@gmail.com")',
      result: 'purchasing@gmail.com',
    });

    const csvBuf = generateCsvBuffer({
      columns: BM_OUTPUT_COLUMNS,
      rows: p1.bmRows,
      sheetName: 'BM',
      hyperlinkColumn: 'Linked Emails',
      baseCrmUrl: defaultSettings.baseCrmUrl,
    });
    expect(csvBuf.toString('utf8')).toContain(
      '=HYPERLINK(""https://mes.app.tdccommerce.com/relationships/customers/777?profileId=888&tab=Details"", ""purchasing@gmail.com"")',
    );
  });
});

describe('Phase 2 EDS Processing, Tier Priority & Audit Gate', () => {
  it('prioritizes segmentation tiers correctly', () => {
    expect(resolvePrioritizedSegmentation('VIP', 'Star-Customer')).toEqual({
      value: 'Star-Customer',
      source: 'upgraded_from_rep',
    });
    expect(
      resolvePrioritizedSegmentation('VVIP-Customer', 'Single-Order'),
    ).toEqual({
      value: 'VVIP-Customer',
      source: 'kept_enriched',
    });
    expect(resolvePrioritizedSegmentation('', 'vip')).toEqual({
      value: 'VIP',
      source: 'filled_blank',
    });
    expect(
      resolvePrioritizedSegmentation('Single-Order', 'superstar-client'),
    ).toEqual({
      value: 'Superstar-client',
      source: 'upgraded_from_rep',
    });
  });

  it('merges EDS with RDS, routes non-Consumer to BM, and passes Audit Gate', () => {
    const sampleRds = buildSampleRdsRows();
    const p1 = processPhase1(
      { headers: [...RDS_INPUT_COLUMNS], rows: sampleRds },
      'rds.csv',
      defaultSettings,
    );

    const edsRows = buildSampleEdsRowsFromDs(p1.dsRows);
    const p2 = processPhase2(
      { headers: [...EDS_REQUIRED_COLUMNS], rows: edsRows },
      'eds.csv',
      p1,
    );

    expect(p2.stats.newlyMovedBusinessCount).toBe(1); // Bob Martinez -> Commercial
    expect(p2.stats.edsFinalConsumerCount).toBe(3); // Alice, Clara, David
    expect(p2.stats.updatedTotalBmCount).toBe(4); // 3 Phase 1 + 1 Phase 2
    expect(p2.auditGate.passed).toBe(true);
    expect(p2.auditGate.checks.every((c) => c.passed)).toBe(true);

    // Final EDS exact 6 columns
    expect(Object.keys(p2.edsFinalRows[0])).toEqual([...EDS_FINAL_COLUMNS]);
    // Alice had REP = VIP and enriched Single-Order -> prioritized VIP!
    const alice = p2.edsFinalRows.find(
      (r) => r['Customer Name'] === 'Alice Johnson',
    )!;
    expect(alice['Profile Segmentation']).toBe('VIP');
    // David had REP = VVIP-Customer and enriched Star-Customer -> Star-Customer!
    const david = p2.edsFinalRows.find(
      (r) => r['Customer Name'] === 'David Lee',
    )!;
    expect(david['Profile Segmentation']).toBe('Star-Customer');
  });

  it('blocks Audit Gate if RDS mismatch, duplicate IDs, or blank values exist', () => {
    const sampleRds = buildSampleRdsRows();
    const p1 = processPhase1(
      { headers: [...RDS_INPUT_COLUMNS], rows: sampleRds },
      'rds.csv',
      defaultSettings,
    );

    const badEdsRows = buildSampleEdsRowsFromDs(p1.dsRows);
    // Introduce a blank Profile Classification & Customer Name mismatch & duplicate email
    badEdsRows[0]['Customer Name'] = 'Tampered Name';
    badEdsRows[0]['Profile Classification'] = '';
    badEdsRows.push({ ...badEdsRows[2] }); // duplicate email -> duplicate id

    const p2 = processPhase2(
      { headers: [...EDS_REQUIRED_COLUMNS], rows: badEdsRows },
      'bad_eds.csv',
      p1,
    );

    expect(p2.auditGate.passed).toBe(false);
    expect(
      p2.auditGate.checks.find((c) => c.id === 'zero_duplicate_ids')?.passed,
    ).toBe(false);
    expect(
      p2.auditGate.checks.find((c) => c.id === 'rds_crosscheck')?.passed,
    ).toBe(false);
    expect(
      p2.auditGate.checks.find((c) => c.id === 'no_blank_or_error')?.passed,
    ).toBe(false);
  });

  it('allows blank Customer Name in Final EDS and preserves empty string when RDS also has blank name', () => {
    const rdsRows = [
      makeRdsRow({
        'Customer Name': '',
        Email: 'noname@gmail.com',
        id: '9001',
        crmEntityProfileId: '99001',
      }),
    ];
    const p1 = processPhase1(
      { headers: [...RDS_INPUT_COLUMNS], rows: rdsRows },
      'rds_blank_name.csv',
      defaultSettings,
    );

    const edsRows = buildSampleEdsRowsFromDs(p1.dsRows);
    expect(edsRows[0]['Customer Name']).toBe('');

    const p2 = processPhase2(
      { headers: [...EDS_REQUIRED_COLUMNS], rows: edsRows },
      'eds_blank_name.csv',
      p1,
    );

    expect(p2.auditGate.passed).toBe(true);
    expect(p2.edsFinalRows).toHaveLength(1);
    expect(p2.edsFinalRows[0]['Customer Name']).toBe('');
  });

  it('processes 5,000 rows in milliseconds', () => {
    const manyRows: TabularRow[] = [];
    for (let i = 0; i < 5000; i++) {
      manyRows.push(
        makeRdsRow({
          'Order ID': `ORD-${i}`,
          'Customer Name': `Customer ${i}`,
          Email:
            i % 3 === 0
              ? `user${i}@gmail.com`
              : i % 3 === 1
                ? `sales${i}@company${i}.com`
                : `jane${i}@custombiz${i}.org`,
          id: `${10000 + i}`,
          crmEntityProfileId: `${90000 + i}`,
        }),
      );
    }

    const p1 = processPhase1(
      { headers: [...RDS_INPUT_COLUMNS], rows: manyRows },
      '5k.csv',
      defaultSettings,
    );
    expect(p1.stats.processingTimeMs).toBeLessThan(1000);
    expect(p1.stats.filteredRdsCount).toBe(5000);
  });
});

describe('Incomplete Sheets & Dynamic Domain Learning', () => {
  it('handles incomplete RDS sheets with missing optional columns, multiline cells, and blank emails', () => {
    const csv = [
      'Customer Name,E-mail,id,crmEntityProfileId ,Profile Segmentation REP ',
      '"Alice Smith","alice@gmail.com","10","20","VIP"',
      '"Bob Blank","","11","21",""',
      '"Cara Blank2","","12","22",""',
      '"Dan Multi\nLine","dan@company.org","13","23",""',
    ].join('\n');

    const parsed = parseSpreadsheetBuffer(Buffer.from(csv, 'utf8'), 'incomplete.csv');
    const p1 = processPhase1(parsed, 'incomplete.csv', defaultSettings);

    expect(p1.stats.blankEmailRowsSkipped).toBe(2);
    expect(p1.stats.duplicatesRemoved).toBe(0);
    expect(p1.stats.filteredRdsCount).toBe(2);
    expect(p1.schemaWarnings.length).toBeGreaterThan(0);
    expect(p1.bmRows[0]['Customer Name']).toBe('Dan Multi Line');
    expect(p1.dsRows[0]['Email']).toBe('alice@gmail.com');
  });

  it('handles real-world incomplete EDS sheets missing Billing AddressLine2, Shipping AddressLine2, and Company Name', () => {
    const sampleRds = buildSampleRdsRows();
    const p1 = processPhase1(
      { headers: [...RDS_INPUT_COLUMNS], rows: sampleRds },
      'rds.csv',
      defaultSettings,
    );

    const incompleteEdsHeaders = EDS_REQUIRED_COLUMNS.filter(
      (col) =>
        col !== 'Billing AddressLine2' &&
        col !== 'Shipping AddressLine2' &&
        col !== 'Company Name',
    );
    const fullEdsRows = buildSampleEdsRowsFromDs(p1.dsRows);
    const incompleteEdsRows = fullEdsRows.map((r) => {
      const copy: TabularRow = {};
      for (const h of incompleteEdsHeaders) {
        copy[h] = r[h] ?? '';
      }
      return copy;
    });

    const p2 = processPhase2(
      { headers: incompleteEdsHeaders, rows: incompleteEdsRows },
      'incomplete_eds.csv',
      p1,
    );

    expect(p2.schemaWarnings.length).toBe(1);
    expect(p2.auditGate.passed).toBe(true);
    expect(p2.stats.newlyMovedBusinessCount).toBe(1);
    // Verify Company Name was backfilled from RDS for newly moved BM row
    const movedBob = p2.bmUpdatedRows.find(
      (r) => r['Email'] === 'bob.martinez@yahoo.co.uk',
    )!;
    expect(movedBob['Company Name']).toBe('Martinez Care LLC');
  });

  it('dynamically verifies unseen domains and auto-learns into Pipeline Configuration', async () => {
    const rows = [
      makeRdsRow({ Email: 'user1@volcano.net', id: '1', crmEntityProfileId: '10' }),
      makeRdsRow({ Email: 'user2@mtcnow.net', id: '2', crmEntityProfileId: '20' }),
      makeRdsRow({ Email: 'dean@ufl.edu', id: '3', crmEntityProfileId: '30', 'Company Name': 'UFL' }),
      makeRdsRow({ Email: 'nadia@clinitechusa.biz', id: '4', crmEntityProfileId: '40' }),
    ];

    const scoped = preparePhase1Scope({
      headers: [...RDS_INPUT_COLUMNS],
      rows,
    });
    const { report, updatedSettings, learnedPersonal, learnedBusiness } =
      await verifyAndLearnDomains(scoped.scopedRows, defaultSettings);

    expect(learnedPersonal).toContain('volcano.net');
    expect(learnedPersonal).toContain('mtcnow.net');
    expect(learnedBusiness).toContain('ufl.edu');
    expect(learnedBusiness).toContain('clinitechusa.biz');
    expect(updatedSettings.personalDomains).toContain('volcano.net');
    expect(updatedSettings.knownBusinessDomains).toContain('ufl.edu');
    expect(updatedSettings.knownBusinessDomains).toContain('clinitechusa.biz');

    const p1 = finalizePhase1(scoped, 'test.csv', updatedSettings, {}, report);
    expect(p1.dsRows.map((r) => r['Email'])).toEqual([
      'user1@volcano.net',
      'user2@mtcnow.net',
    ]);
    expect(p1.bmRows.map((r) => r['Email'])).toEqual([
      'dean@ufl.edu',
      'nadia@clinitechusa.biz',
    ]);

    // Second run with updatedSettings should be 100% cached!
    const second = await verifyAndLearnDomains(scoped.scopedRows, updatedSettings);
    expect(second.report.mode).toBe('all_cached');
    expect(second.report.newlyVerifiedCount).toBe(0);
  });

  it('enforces password hashing, password strength, and session token helpers', () => {
    expect(validatePasswordStrength('short1')).toMatch(/10 characters/i);
    expect(validatePasswordStrength('onlyletterslong')).toMatch(/numbers/i);
    expect(validatePasswordStrength('1234567890')).toMatch(/letters/i);
    expect(validatePasswordStrength('StrongPass123!')).toBeNull();

    const hash = hashPassword('StrongPass123!');
    expect(hash.startsWith('scrypt$')).toBe(true);
    expect(verifyPassword('StrongPass123!', hash)).toBe(true);
    expect(verifyPassword('WrongPass123!', hash)).toBe(false);
    expect(verifyPassword('StrongPass123!', 'invalid-hash-format')).toBe(false);

    const tokenA = generateSessionToken();
    const tokenB = generateSessionToken();
    expect(tokenA).not.toBe(tokenB);
    expect(tokenA.length).toBe(64);
    expect(hashSessionToken(tokenA)).toBe(hashSessionToken(tokenA));
    expect(hashSessionToken(tokenA)).not.toBe(tokenA);

    const parsed = parseCookies('foo=bar; crm_pipeline_session=abc%20123; empty=');
    expect(parsed.foo).toBe('bar');
    expect(parsed.crm_pipeline_session).toBe('abc 123');
    expect(parsed.empty).toBe('');
  });

  it('neutralizes CSV formula injection while preserving authorized BM hyperlinks', () => {
    expect(sanitizeCsvFormulaInjection('=CMD|"/C calc"!A0')).toBe("'=CMD|\"/C calc\"!A0");
    expect(sanitizeCsvFormulaInjection('+12345')).toBe("'+12345");
    expect(sanitizeCsvFormulaInjection('@SUM(A1)')).toBe("'@SUM(A1)");
    expect(sanitizeCsvFormulaInjection('Safe Name')).toBe('Safe Name');

    const rows: TabularRow[] = [
      {
        'Customer Name': '=HYPERLINK("https://evil.test","Click")',
        Email: 'buyer@clinic.com',
        'Linked Emails': 'buyer@clinic.com',
        id: '101',
        crmEntityProfileId: '202',
      },
    ];

    const buf = generateCsvBuffer({
      columns: ['Customer Name', 'Email', 'Linked Emails'],
      rows,
      sheetName: 'BM',
      hyperlinkColumn: 'Linked Emails',
      baseCrmUrl: DEFAULT_BASE_CRM_URL,
    });
    const csv = buf.toString('utf8');
    // Untrusted Customer Name formula must be escaped with leading single quote
    expect(csv).toContain(`"'=HYPERLINK(""https://evil.test"",""Click"")"`);
    // Authorized CRM Linked Emails hyperlink formula must remain active
    expect(csv).toContain(
      `"=HYPERLINK(""https://mes.app.tdccommerce.com/relationships/customers/101?profileId=202&tab=Details"", ""buyer@clinic.com"")"`,
    );
  });

  it('rejects unsupported extensions and executable magic bytes disguised as spreadsheets', () => {
    expect(() =>
      validateUploadedSpreadsheetFile({
        originalname: 'payload.exe',
        buffer: Buffer.from('Email\njohn@gmail.com'),
      } as Express.Multer.File),
    ).toThrow(/Unsupported file type/i);

    expect(() =>
      validateUploadedSpreadsheetFile({
        originalname: 'disguised.csv',
        buffer: Buffer.from([0x4d, 0x5a, 0x90, 0x00]),
      } as Express.Multer.File),
    ).toThrow(/executable\/binary content/i);

    expect(() =>
      validateUploadedSpreadsheetFile({
        originalname: 'valid.csv',
        buffer: Buffer.from('Email\njohn@gmail.com\n'),
      } as Express.Multer.File),
    ).not.toThrow();
  });

  it('catches personal domain typos and Company Name column signals locally without calling AI', async () => {
    expect(matchPersonalDomainTypo('gmaaail.com', DEFAULT_PERSONAL_DOMAINS)).toMatch(/gmail\.com/);
    expect(matchPersonalDomainTypo('gmaaail.con', DEFAULT_PERSONAL_DOMAINS)).toMatch(/gmail\.com/);
    expect(matchPersonalDomainTypo('yahoooo.com', DEFAULT_PERSONAL_DOMAINS)).toMatch(/yahoo\.com/);
    expect(matchPersonalDomainTypo('hotnaaaail.com', DEFAULT_PERSONAL_DOMAINS)).toMatch(/hotmail\.com/);
    expect(matchPersonalDomainTypo('gmial.com', DEFAULT_PERSONAL_DOMAINS)).toMatch(/gmail\.com/);
    expect(matchPersonalDomainTypo('gmail.con', DEFAULT_PERSONAL_DOMAINS)).toMatch(/gmail\.com/);
    expect(matchPersonalDomainTypo('hotnail.com', DEFAULT_PERSONAL_DOMAINS)).toMatch(/hotmail\.com/);
    expect(matchPersonalDomainTypo('outlok.com', DEFAULT_PERSONAL_DOMAINS)).toMatch(/outlook\.com/);
    expect(matchPersonalDomainTypo('comcast.ner', DEFAULT_PERSONAL_DOMAINS)).toMatch(/comcast\.net/);
    // Short or different-initial business domains must NOT false-positive
    expect(matchPersonalDomainTypo('ais.com', DEFAULT_PERSONAL_DOMAINS)).toBeNull();
    expect(matchPersonalDomainTypo('xmail.com', DEFAULT_PERSONAL_DOMAINS)).toBeNull();

    const rows = [
      makeRdsRow({ Email: 'alice@gmail.com', id: '1', crmEntityProfileId: '11' }),
      makeRdsRow({ Email: 'Sid@gmaaail.com', id: '2', crmEntityProfileId: '12' }),
      makeRdsRow({ Email: 'carol@yaho.com', id: '3', crmEntityProfileId: '13' }),
      makeRdsRow({
        Email: 'dan@brandnewhealthco.com',
        id: '4',
        crmEntityProfileId: '14',
        'Company Name': 'Brand New Health Co',
      }),
    ];

    const scoped = preparePhase1Scope({
      headers: [...RDS_INPUT_COLUMNS],
      rows,
    });

    // Even with AI requested + a dummy key present, all 4 domains resolve locally so 0 AI calls run
    const aiSettings: PipelineSettings = {
      ...defaultSettings,
      aiVerificationEnabled: true,
      geminiApiKey: 'dummy-unused-key',
    };
    const { report, updatedSettings, learnedPersonal, learnedBusiness } =
      await verifyAndLearnDomains(scoped.scopedRows, aiSettings, { useAi: true });

    expect(report.mode).toBe('all_cached');
    expect(report.aiSentCount).toBe(0);
    expect(report.localPreResolvedCount).toBe(3);
    expect(learnedPersonal).toEqual(expect.arrayContaining(['gmaaail.com', 'yaho.com']));
    expect(learnedBusiness).toContain('brandnewhealthco.com');

    const p1 = finalizePhase1(scoped, 'pre_filtered.csv', updatedSettings, {}, report);
    expect(p1.dsRows.map((r) => r['Email'])).toEqual([
      'alice@gmail.com',
      'Sid@gmaaail.com',
      'carol@yaho.com',
    ]);
    expect(p1.bmRows.map((r) => r['Email'])).toEqual(['dan@brandnewhealthco.com']);
  });

  it('supports manual local-only verification mode when AI check is unchecked (useAi: false)', async () => {
    const rows = [
      makeRdsRow({ Email: 'eve@gmail.com', id: '1', crmEntityProfileId: '11' }),
      makeRdsRow({ Email: 'frank@unknowncustomco99.test', id: '2', crmEntityProfileId: '12' }),
    ];

    const scoped = preparePhase1Scope({
      headers: [...RDS_INPUT_COLUMNS],
      rows,
    });

    const { report, updatedSettings } = await verifyAndLearnDomains(
      scoped.scopedRows,
      { ...defaultSettings, aiVerificationEnabled: true, geminiApiKey: 'dummy-key' },
      { useAi: false },
    );

    expect(report.mode).toBe('manual_local');
    expect(report.aiSentCount).toBe(0);
    const p1 = finalizePhase1(scoped, 'manual.csv', updatedSettings, {}, report);
    expect(p1.dsRows.map((r) => r['Email'])).toEqual(['eve@gmail.com']);
    expect(p1.bmRows.map((r) => r['Email'])).toEqual(['frank@unknowncustomco99.test']);
  });

  it('detects legal entity suffixes, B2B Customer Name cues, international ISPs, and malformed emails', async () => {
    const rows = [
      makeRdsRow({ Email: 'olga@yandex.com', id: '1', crmEntityProfileId: '11' }),
      makeRdsRow({ Email: 'buyer@acmesupplyllc.com', id: '2', crmEntityProfileId: '12' }),
      makeRdsRow({
        Email: 'mary@customportal.net',
        'Customer Name': 'St. Jude Medical Center Inc',
        'Company Name': '',
        id: '3',
        crmEntityProfileId: '13',
      }),
      makeRdsRow({ Email: 'not-an-email', id: '4', crmEntityProfileId: '14' }),
    ];

    const scoped = preparePhase1Scope({
      headers: [...RDS_INPUT_COLUMNS],
      rows,
    });
    expect(
      scoped.schemaWarnings.some((w) => /non-standard or missing email domain syntax/i.test(w)),
    ).toBe(true);

    const { report, learnedPersonal, learnedBusiness } =
      await verifyAndLearnDomains(
        scoped.scopedRows,
        { ...defaultSettings, aiVerificationEnabled: true, geminiApiKey: 'unused' },
        { useAi: true },
      );

    expect(report.aiSentCount).toBe(0);
    expect(learnedPersonal).toContain('yandex.com');
    expect(learnedBusiness).toEqual(
      expect.arrayContaining(['acmesupplyllc.com', 'customportal.net']),
    );
  });

  it('auto-detects any AI provider key format and maps effective models without breaking custom models', () => {
    expect(detectAiProvider('AIzaSyFakeGeminiKey123', 'auto')).toBe('gemini');
    expect(detectAiProvider('AQ.Ab8RN6FakeGeminiKey', 'auto')).toBe('gemini');
    expect(detectAiProvider('sk-proj-FakeOpenAiKey123', 'auto')).toBe('openai');
    expect(detectAiProvider('sk-ant-api03-FakeClaudeKey', 'auto')).toBe('anthropic');
    expect(detectAiProvider('sk-or-v1-FakeRouterKey', 'auto')).toBe('openrouter');
    expect(detectAiProvider('gsk_FakeGroqKey123456', 'auto')).toBe('groq');
    expect(
      detectAiProvider('any-key-token', 'auto', 'https://api.deepseek.com/v1'),
    ).toBe('custom');
    // Explicit selection overrides prefix heuristic
    expect(detectAiProvider('sk-custom-token', 'openrouter')).toBe('openrouter');

    // Preset cross-provider default switching
    expect(resolveEffectiveAiModel('openai', DEFAULT_AI_MODEL)).toBe('gpt-4o-mini');
    expect(resolveEffectiveAiModel('anthropic', DEFAULT_AI_MODEL)).toBe(
      'claude-3-5-haiku-latest',
    );
    expect(resolveEffectiveAiModel('groq', DEFAULT_AI_MODEL)).toBe(
      'openai/gpt-oss-20b',
    );
    // Custom non-preset model string must be preserved
    expect(resolveEffectiveAiModel('custom', 'deepseek-reasoner')).toBe(
      'deepseek-reasoner',
    );

    const parsedThink = extractJsonPayload(
      '<think>Reasoning about {"example": 1} here</think>\n```json\n{"classifications":[{"domain":"clinic.org","classification":"business","confidence":"high","reason":"Healthcare clinic"}]}\n```',
    );
    expect(parsedThink.classifications?.[0]?.domain).toBe('clinic.org');
    expect(parsedThink.classifications?.[0]?.classification).toBe('business');

    const creds = resolveServerAiCredentials({
      ...defaultSettings,
      aiProvider: 'auto',
      aiModel: DEFAULT_AI_MODEL,
      geminiApiKey: 'sk-ant-api03-testkey9999',
    });
    expect(creds.provider).toBe('anthropic');
    expect(creds.model).toBe('claude-3-5-haiku-latest');
    expect(creds.apiKey).toBe('sk-ant-api03-testkey9999');
  });

  it('persists users, auth sessions, settings, and audit logs via PipelineStore', async () => {
    const testStore = createSqliteStore(':memory:');
    await testStore.init();

    try {
      expect(testStore.backendName).toBe('sqlite');
      expect(await testStore.getUserCount()).toBe(0);

      const admin = await testStore.createUser({
        email: 'admin@company.com',
        name: 'Primary Admin',
        password: 'StrongPassword123',
        role: 'admin',
        status: 'active',
        canExport: true,
      });
      expect(admin.id).toBe(1);
      expect(await testStore.getUserCount()).toBe(1);

      await expect(
        testStore.updateUser(admin.id, { status: 'disabled' }),
      ).rejects.toThrow(/last active Admin/i);

      const token = generateSessionToken();
      await testStore.createAuthSession(admin.id, token, '127.0.0.1', 'vitest');
      const authed = await testStore.getUserBySessionToken(token);
      expect(authed?.email).toBe('admin@company.com');

      await testStore.deleteAuthSession(token);
      expect(await testStore.getUserBySessionToken(token)).toBeNull();

      const saved = await testStore.saveSettings({
        personalDomains: ['gmail.com'],
        knownBusinessDomains: ['acme.com', 'gmail.com'],
      });
      expect(saved.personalDomains).toEqual(['gmail.com']);
      expect(saved.knownBusinessDomains).toEqual(['acme.com']);

      await testStore.addAuditLog(
        'TEST_EVENT',
        admin.email,
        null,
        'Verified PipelineStore lifecycle.',
        '127.0.0.1',
      );
      const logs = await testStore.listAuditLogs(10);
      expect(logs[0]?.eventType).toBe('TEST_EVENT');
    } finally {
      await testStore.close();
    }
  });

  it('seeds initial admin from ADMIN_EMAIL and ADMIN_PASSWORD only when valid', async () => {
    const prevEmail = process.env.ADMIN_EMAIL;
    const prevPassword = process.env.ADMIN_PASSWORD;

    try {
      // Weak password (< 10 chars) should skip seeding
      process.env.ADMIN_EMAIL = 'boss@company.com';
      process.env.ADMIN_PASSWORD = 'short1';
      const weakStore = createSqliteStore(':memory:');
      await weakStore.init();
      try {
        expect(await weakStore.getUserCount()).toBe(0);
      } finally {
        await weakStore.close();
      }

      // Valid email and strong password (>= 10 chars with letters + numbers) should seed admin
      process.env.ADMIN_EMAIL = 'Boss@Company.com';
      process.env.ADMIN_PASSWORD = 'StrongAdmin123';
      const seededStore = createSqliteStore(':memory:');
      await seededStore.init();
      try {
        expect(await seededStore.getUserCount()).toBe(1);
        const admin = await seededStore.getUserByEmail('boss@company.com');
        expect(admin?.role).toBe('admin');
        expect(admin?.status).toBe('active');
        expect(verifyPassword('StrongAdmin123', admin!.password_hash)).toBe(true);
      } finally {
        await seededStore.close();
      }
    } finally {
      if (prevEmail === undefined) delete process.env.ADMIN_EMAIL;
      else process.env.ADMIN_EMAIL = prevEmail;
      if (prevPassword === undefined) delete process.env.ADMIN_PASSWORD;
      else process.env.ADMIN_PASSWORD = prevPassword;
    }
  });
});
