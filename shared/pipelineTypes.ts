export const DEFAULT_BASE_CRM_URL =
  'https://mes.app.tdccommerce.com/relationships/customers/';

export const DEFAULT_AI_MODEL = 'gemini-3.5-flash-lite';

export const DEFAULT_ROLE_PREFIXES: string[] = [
  'admin',
  'administrator',
  'info',
  'information',
  'sales',
  'support',
  'help',
  'service',
  'services',
  'office',
  'purchasing',
  'procurement',
  'purchaser',
  'orders',
  'billing',
  'accounts',
  'accounting',
  'finance',
  'operations',
  'marketing',
  'hr',
  'jobs',
  'careers',
  'reception',
  'receptionist',
  'contact',
  'customerservice',
  'customersupport',
  'webmaster',
  'dispatch',
  'warehouse',
  'intake',
  'pharmacy',
  'owner',
  'careteam',
  'inventory',
  'invoices',
  'clinical',
  'clinicalmanager',
  'carecoordinator',
  'customercareteam',
];

export const DEFAULT_PERSONAL_DOMAINS: string[] = [
  'gmail.com',
  'googlemail.com',
  'yahoo.*',
  'ymail.com',
  'myyahoo.com',
  'hotmail.*',
  'outlook.*',
  'live.com',
  'msn.com',
  'aol.com',
  'aim.com',
  'mail.com',
  'email.com',
  'icloud.com',
  'me.com',
  'mac.com',
  'privaterelay.appleid.com',
  'sbcglobal.net',
  'comcast.net',
  'verizon.net',
  'att.net',
  'sbc.net',
  'bellsouth.net',
  'cox.net',
  'charter.net',
  'chartertn.net',
  'chartermi.net',
  'spectrum.net',
  'roadrunner.com',
  'rr.com',
  '*.rr.com',
  'earthlink.net',
  'mindspring.com',
  'frontier.com',
  'frontiernet.net',
  'protonmail.com',
  'proton.me',
  'pm.me',
  'gmx.com',
  'duck.com',
  'cvctx.com',
  'socal.rr.com',
  'wcc.net',
  'alliancecom.net',
  'fuse.net',
  'somtel.net',
  'bluevalley.net',
  'yahoo.con',
  'scbglobal.net',
  'ail.com',
  'sncglobal.net',
  'gamil.com',
  'optonline.net',
  'juno.com',
  'rocketmail.com',
  'prodigy.net',
  'twc.com',
  'suddenlink.net',
  'windstream.net',
  'rcn.com',
  'cs.com',
  'centurylink.net',
  'ptd.net',
  'truvista.net',
  'midco.net',
  'swbell.net',
  'netropolis.net',
  'flash.net',
  'netzero.com',
  'netzero.net',
  'netscape.net',
  'pacbell.net',
  'ameritech.net',
  'myfairpoint.net',
  'embarqmail.com',
  'zoominternet.net',
  'gmavt.net',
  'chebeague.net',
  'netgate.net',
  'mail4me.com',
  '*.usa.com',
];

export const RDS_INPUT_COLUMNS = [
  'Order ID',
  'Date',
  'Customer Name',
  'Email',
  'Source',
  'Net Amt',
  'Profile Category',
  'Billing AddressLine1',
  'Billing AddressLine2',
  'Billing City',
  'Billing State',
  'Billing ZipCode',
  'Billing Country',
  'Shipping AddressLine1',
  'Shipping AddressLine2',
  'Shipping City',
  'Shipping State',
  'Shipping ZipCode',
  'Shipping Country',
  'LastItem',
  'Quantity',
  'Order Count',
  'Company Name',
  'id',
  'crmEntityProfileId',
  'Total Order Count',
  'Profile Segmentation REP',
] as const;

export const RDS_DROP_COLUMNS = ['Order ID', 'Date', 'Source', 'Net Amt'] as const;

export const DS_OUTPUT_COLUMNS = [
  'Customer Name',
  'Email',
  'Billing AddressLine1',
  'Billing AddressLine2',
  'Billing City',
  'Billing State',
  'Billing ZipCode',
  'Billing Country',
  'Shipping AddressLine1',
  'Shipping AddressLine2',
  'Shipping City',
  'Shipping State',
  'Shipping ZipCode',
  'Shipping Country',
  'LastItem',
  'Quantity',
  'Order Count',
  'Company Name',
] as const;

export const RDS_FILTERED_COLUMNS = [
  'Customer Name',
  'Email',
  'Personal / Business',
  'Profile Category',
  'Billing AddressLine1',
  'Billing AddressLine2',
  'Billing City',
  'Billing State',
  'Billing ZipCode',
  'Billing Country',
  'Shipping AddressLine1',
  'Shipping AddressLine2',
  'Shipping City',
  'Shipping State',
  'Shipping ZipCode',
  'Shipping Country',
  'LastItem',
  'Quantity',
  'Order Count',
  'Company Name',
  'id',
  'crmEntityProfileId',
  'Total Order Count',
  'Profile Segmentation REP',
] as const;

export const BM_OUTPUT_COLUMNS = [
  'Customer Name',
  'Email',
  'Linked Emails',
  'Personal / Business',
  'Profile Category',
  'Billing AddressLine1',
  'Billing AddressLine2',
  'Billing City',
  'Billing State',
  'Billing ZipCode',
  'Billing Country',
  'Shipping AddressLine1',
  'Shipping AddressLine2',
  'Shipping City',
  'Shipping State',
  'Shipping ZipCode',
  'Shipping Country',
  'LastItem',
  'Quantity',
  'Order Count',
  'Company Name',
  'id',
  'crmEntityProfileId',
  'Total Order Count',
  'Profile Segmentation REP',
] as const;

export const EDS_METADATA_COLUMNS = [
  'Enrichment Status',
  'Enrichment Error',
  'Profile Category Confidence',
  'Profile Category Verification',
  'Profile Segmentation Confidence',
  'Profile Segmentation Verification',
  'Profile Classification Confidence',
  'Profile Classification Verification',
] as const;

export const EDS_REQUIRED_COLUMNS = [
  ...DS_OUTPUT_COLUMNS,
  'Enrichment Status',
  'Enrichment Error',
  'Profile Category',
  'Profile Category Confidence',
  'Profile Category Verification',
  'Profile Segmentation',
  'Profile Segmentation Confidence',
  'Profile Segmentation Verification',
  'Profile Classification',
  'Profile Classification Confidence',
  'Profile Classification Verification',
] as const;

export const EDS_FINAL_COLUMNS = [
  'Customer Name',
  'id',
  'crmEntityProfileId',
  'Profile Segmentation',
  'Profile Classification',
  'Profile Category',
] as const;

export const SEGMENTATION_TIER_ORDER = [
  'Single-Order',
  'VIP',
  'VVIP-Customer',
  'Star-Customer',
  'Superstar-client',
] as const;

export type EmailClassification =
  | 'Business - Role-based local part'
  | 'Personal - ISP/ESP domain'
  | 'Business - Business/Other domain';

export type AiProvider =
  | 'auto'
  | 'gemini'
  | 'openai'
  | 'anthropic'
  | 'openrouter'
  | 'groq'
  | 'custom';

export type ResolvedAiProvider = Exclude<AiProvider, 'auto'>;

export interface AiProviderPreset {
  id: ResolvedAiProvider;
  label: string;
  defaultModel: string;
  suggestedModels: string[];
  keyPlaceholder: string;
  baseUrl?: string;
}

export const AI_PROVIDER_PRESETS: Record<ResolvedAiProvider, AiProviderPreset> = {
  gemini: {
    id: 'gemini',
    label: 'Google Gemini',
    defaultModel: DEFAULT_AI_MODEL,
    suggestedModels: [
      'gemini-3.5-flash-lite',
      'gemini-4-hydrogen',
      'gemini-4-neon',
    ],
    keyPlaceholder: 'Paste Gemini key (AIza... or AQ....)',
  },
  openai: {
    id: 'openai',
    label: 'OpenAI',
    defaultModel: 'gpt-4o-mini',
    suggestedModels: ['gpt-4o-mini', 'gpt-4.1-mini', 'gpt-4.1-nano', 'o4-mini'],
    keyPlaceholder: 'Paste OpenAI key (sk-...)',
    baseUrl: 'https://api.openai.com/v1',
  },
  anthropic: {
    id: 'anthropic',
    label: 'Anthropic Claude',
    defaultModel: 'claude-3-5-haiku-latest',
    suggestedModels: [
      'claude-3-5-haiku-latest',
      'claude-3-7-sonnet-latest',
      'claude-sonnet-4-0',
    ],
    keyPlaceholder: 'Paste Anthropic key (sk-ant-...)',
    baseUrl: 'https://api.anthropic.com/v1',
  },
  openrouter: {
    id: 'openrouter',
    label: 'OpenRouter',
    defaultModel: 'openai/gpt-4o-mini',
    suggestedModels: [
      'openai/gpt-4o-mini',
      'google/gemini-2.5-flash',
      'anthropic/claude-3.5-haiku',
      'meta-llama/llama-3.3-70b-instruct',
    ],
    keyPlaceholder: 'Paste OpenRouter key (sk-or-...)',
    baseUrl: 'https://openrouter.ai/api/v1',
  },
  groq: {
    id: 'groq',
    label: 'Groq',
    defaultModel: 'openai/gpt-oss-20b',
    suggestedModels: [
      'openai/gpt-oss-20b',
      'openai/gpt-oss-120b',
      'qwen/qwen3.8-27b',
      'llama-3.1-8b-instant',
      'llama-3.3-70b-versatile',
    ],
    keyPlaceholder: 'Paste Groq key (gsk_...)',
    baseUrl: 'https://api.groq.com/openai/v1',
  },
  custom: {
    id: 'custom',
    label: 'Custom (OpenAI-Compatible)',
    defaultModel: 'gpt-4o-mini',
    suggestedModels: [
      'deepseek-chat',
      'mistral-small-latest',
      'grok-3-mini',
      'llama3.2',
    ],
    keyPlaceholder: 'Paste API key for custom endpoint...',
  },
};

const ALL_PRESET_MODELS = new Set(
  Object.values(AI_PROVIDER_PRESETS).flatMap((p) => p.suggestedModels),
);

export function detectAiProvider(
  apiKey: string,
  configuredProvider?: AiProvider | string,
  baseUrl?: string,
  configuredModel?: string,
): ResolvedAiProvider {
  if (
    configuredProvider &&
    configuredProvider !== 'auto' &&
    configuredProvider in AI_PROVIDER_PRESETS
  ) {
    return configuredProvider as ResolvedAiProvider;
  }

  if ((baseUrl ?? '').trim().length > 0) return 'custom';

  const k = apiKey.trim();
  if (k.startsWith('sk-ant-')) return 'anthropic';
  if (k.startsWith('sk-or-')) return 'openrouter';
  if (k.startsWith('gsk_')) return 'groq';
  if (k.startsWith('AIza') || k.startsWith('AQ.')) return 'gemini';
  if (k.startsWith('sk-')) return 'openai';

  const m = (configuredModel ?? '').trim().toLowerCase();
  if (m.startsWith('claude')) return 'anthropic';
  if (m.startsWith('gpt-') || /^o[134]-/.test(m)) return 'openai';
  if (m.startsWith('gemini')) return 'gemini';
  return 'openai';
}

export function resolveEffectiveAiModel(
  provider: ResolvedAiProvider,
  configuredModel?: string,
): string {
  const m = (configuredModel ?? '').trim();
  const preset = AI_PROVIDER_PRESETS[provider];
  if (!m) return preset.defaultModel;
  if (!preset.suggestedModels.includes(m) && ALL_PRESET_MODELS.has(m)) {
    return preset.defaultModel;
  }
  return m;
}

export interface PipelineSettings {
  baseCrmUrl: string;
  rolePrefixes: string[];
  personalDomains: string[];
  knownBusinessDomains: string[];
  aiVerificationEnabled: boolean;
  aiProvider?: AiProvider;
  aiBaseUrl?: string;
  aiModel: string;
  /** Write-only when saving; omitted or masked in GET responses */
  geminiApiKey?: string;
  /** Read-only status indicators returned by server */
  hasGeminiApiKey?: boolean;
  maskedGeminiApiKey?: string;
  resolvedAiProvider?: ResolvedAiProvider;
}

export type TabularRow = Record<string, string>;

export interface DomainVerificationItem {
  domain: string;
  classification: 'Personal - ISP/ESP domain' | 'Business - Business/Other domain';
  source:
    | 'cached_personal'
    | 'cached_business'
    | 'typo_personal'
    | 'column_signal'
    | 'gemini_ai'
    | 'mx_heuristic';
  confidence: 'high' | 'medium' | 'low';
  reason: string;
  rowCount: number;
  mxHosts: string[];
  autoLearned: boolean;
}

export interface DomainVerificationReport {
  mode: 'gemini_ai' | 'mx_heuristic_fallback' | 'manual_local' | 'all_cached';
  modelUsed?: string;
  aiError?: string;
  totalUniqueDomains: number;
  cachedMatchCount: number;
  localPreResolvedCount?: number;
  aiSentCount?: number;
  newlyVerifiedCount: number;
  newlyAddedPersonal: string[];
  newlyAddedBusiness: string[];
  items: DomainVerificationItem[];
}

export interface Phase1Stats {
  totalRawRows: number;
  duplicatesRemoved: number;
  blankEmailRowsSkipped: number;
  dedupedRows: number;
  filteredOutTotal: number;
  filteredOutCategory: number;
  filteredOutSuperstar: number;
  filteredRdsCount: number;
  bmCount: number;
  bmRoleBasedCount: number;
  bmCustomDomainCount: number;
  dsCount: number;
  processingTimeMs: number;
}

export interface Phase1Result {
  fileName: string;
  processedAt: string;
  stats: Phase1Stats;
  schemaWarnings: string[];
  domainVerification: DomainVerificationReport;
  rdsFiltered: TabularRow[];
  bmRows: TabularRow[];
  dsRows: TabularRow[];
  domainOverrides: Record<string, EmailClassification>;
}

export interface AuditCheckItem {
  id: 'zero_duplicate_ids' | 'rds_crosscheck' | 'consumer_only' | 'no_blank_or_error';
  label: string;
  passed: boolean;
  summary: string;
  details: string[];
}

export interface AuditGateResult {
  passed: boolean;
  checkedAt: string;
  checks: AuditCheckItem[];
}

export interface SegmentationBreakdown {
  tierCounts: Record<string, number>;
  upgradedFromRep: number;
  keptEnriched: number;
  filledFromBlank: number;
  unchangedEqual: number;
}

export interface Phase2Stats {
  edsInputRows: number;
  matchedRdsCount: number;
  unmatchedCount: number;
  newlyMovedBusinessCount: number;
  edsFinalConsumerCount: number;
  updatedTotalBmCount: number;
  processingTimeMs: number;
  segmentationBreakdown: SegmentationBreakdown;
}

export interface Phase2Result {
  fileName: string;
  processedAt: string;
  schemaWarnings: string[];
  stats: Phase2Stats;
  edsFinalRows: TabularRow[];
  bmUpdatedRows: TabularRow[];
  bmUpdatedMeta: Array<'phase1' | 'phase2'>;
  auditGate: AuditGateResult;
  unmatchedEmails: string[];
}

export interface DomainMxCheckResult {
  domain: string;
  rowCount: number;
  mxHosts: string[];
  likelyPersonalProvider: string | null;
  status: 'checked' | 'no_mx' | 'error';
  error?: string;
}

export interface PipelineSessionState {
  settings: PipelineSettings;
  phase1: Phase1Result | null;
  phase2: Phase2Result | null;
}

export type UserRole = 'admin' | 'analyst';
export type UserStatus = 'active' | 'pending' | 'disabled';

export interface PublicUser {
  id: number;
  email: string;
  name: string;
  role: UserRole;
  status: UserStatus;
  canExport: boolean;
  mustChangePassword: boolean;
  createdAt: string;
  lastLoginAt: string | null;
}

export interface AuthStateResponse {
  authenticated: boolean;
  needsSetup: boolean;
  user: PublicUser | null;
}

export interface SecurityAuditLogEntry {
  id: number;
  eventType: string;
  actorEmail: string;
  targetEmail: string | null;
  detail: string;
  ip: string;
  createdAt: string;
}

