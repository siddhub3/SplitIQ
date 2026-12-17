import { GoogleGenAI } from '@google/genai';
import dns from 'node:dns/promises';
import {
  AI_PROVIDER_PRESETS,
  DEFAULT_AI_MODEL,
  type DomainVerificationItem,
  type DomainVerificationReport,
  type PipelineSettings,
  type ResolvedAiProvider,
  type TabularRow,
} from '../shared/pipelineTypes.js';
import { resolveServerAiCredentials } from './db.js';
import { EmailClassifier, splitEmail } from './pipeline.js';

interface DomainContext {
  domain: string;
  rowCount: number;
  samples: Array<{ customerName: string; companyName: string; category: string }>;
  mxHosts: string[];
  mxHint: { classification: 'personal' | 'business' | null; reason: string | null };
}

const MX_HINTS: Array<{
  pattern: RegExp;
  classification: 'personal' | 'business';
  reason: string;
}> = [
  {
    pattern: /mx-biz\.mail\.am0\.yahoodns\.net/i,
    classification: 'business',
    reason: 'MX points to Yahoo Small Business Mail',
  },
  {
    pattern: /^mta\d+\.am0\.yahoodns\.net$/i,
    classification: 'personal',
    reason: 'MX points to Yahoo Consumer Mail',
  },
  {
    pattern: /olc\.protection\.outlook\.com|hotmail/i,
    classification: 'personal',
    reason: 'MX points to Microsoft Consumer Mail',
  },
  {
    pattern: /comcast\.net/i,
    classification: 'personal',
    reason: 'MX points to Comcast ISP',
  },
  {
    pattern: /att\.net|prodigy\.net|sbcglobal|swbell/i,
    classification: 'personal',
    reason: 'MX points to AT&T / SWBell ISP',
  },
  {
    pattern: /charter\.net|spectrum\.net|rr\.com/i,
    classification: 'personal',
    reason: 'MX points to Spectrum / Charter / RoadRunner ISP',
  },
  {
    pattern: /cox\.net/i,
    classification: 'personal',
    reason: 'MX points to Cox ISP',
  },
  {
    pattern: /verizon\.net/i,
    classification: 'personal',
    reason: 'MX points to Verizon ISP',
  },
  {
    pattern: /frontiernet\.net|frontier\.com/i,
    classification: 'personal',
    reason: 'MX points to Frontier ISP',
  },
  {
    pattern: /earthlink\.net/i,
    classification: 'personal',
    reason: 'MX points to EarthLink ISP',
  },
  {
    pattern: /untd\.com|juno\.com|netzero/i,
    classification: 'personal',
    reason: 'MX points to United Online (Juno/NetZero) consumer mail',
  },
  {
    pattern: /optonline\.net|cablevision|suddenlink/i,
    classification: 'personal',
    reason: 'MX points to Optimum / Cablevision / Suddenlink ISP',
  },
  {
    pattern: /windstream\.net|centurylink\.net|embarqmail/i,
    classification: 'personal',
    reason: 'MX points to Windstream / CenturyLink / Embarq ISP',
  },
  {
    pattern: /rcn\.com|ptd\.net|twc\.com/i,
    classification: 'personal',
    reason: 'MX points to RCN / PenTeleData / TWC ISP',
  },
  {
    pattern: /midco\.net|midcontinent/i,
    classification: 'personal',
    reason: 'MX points to Midco regional ISP',
  },
  {
    pattern: /truvista\.net/i,
    classification: 'personal',
    reason: 'MX points to TruVista regional ISP',
  },
  {
    pattern: /protonmail\.ch|proton\.ch/i,
    classification: 'personal',
    reason: 'MX points to Proton Mail',
  },
  {
    pattern: /icloud\.com|me\.com|apple\.com/i,
    classification: 'personal',
    reason: 'MX points to Apple iCloud Mail',
  },
  {
    pattern: /mimecast|pphosted|barracuda|proofpoint|ess\.barracudanetworks/i,
    classification: 'business',
    reason: 'MX points to enterprise email security gateway',
  },
  {
    pattern: /^(?!.*olc\.protection\.outlook\.com).*\.mail\.protection\.outlook\.com$/i,
    classification: 'business',
    reason: 'MX points to Microsoft 365 corporate mail',
  },
  {
    pattern: /(^|\.)aspmx\d*\.l\.google\.com$|^smtp\.google\.com$/i,
    classification: 'business',
    reason: 'MX points to Google Workspace corporate mail',
  },
];

const KNOWN_ISP_PATTERNS: Array<{ pattern: RegExp; reason: string }> = [
  { pattern: /^juno\.com$/i, reason: 'Consumer webmail provider (Juno)' },
  { pattern: /^netzero\.(net|com)$/i, reason: 'Consumer ISP/webmail (NetZero)' },
  { pattern: /^optonline\.net$/i, reason: 'Optimum / Cablevision consumer ISP' },
  { pattern: /^rocketmail\.com$/i, reason: 'Yahoo Rocketmail consumer webmail' },
  { pattern: /^prodigy\.net$/i, reason: 'AT&T Prodigy consumer ISP' },
  { pattern: /^twc\.com$/i, reason: 'Time Warner Cable consumer ISP' },
  { pattern: /^suddenlink\.net$/i, reason: 'Suddenlink consumer ISP' },
  { pattern: /^windstream\.net$/i, reason: 'Windstream consumer ISP' },
  { pattern: /^centurylink\.net$/i, reason: 'CenturyLink consumer ISP' },
  { pattern: /^embarqmail\.com$/i, reason: 'CenturyLink/Embarq consumer ISP' },
  { pattern: /^rcn\.com$/i, reason: 'RCN / Astound consumer ISP' },
  { pattern: /^ptd\.net$/i, reason: 'PenTeleData regional ISP' },
  { pattern: /^swbell\.net$/i, reason: 'Regional AT&T/SWBell ISP domain' },
  { pattern: /^pacbell\.net$/i, reason: 'Regional AT&T/PacBell ISP domain' },
  { pattern: /^ameritech\.net$/i, reason: 'Regional AT&T/Ameritech ISP domain' },
  { pattern: /^flash\.net$/i, reason: 'Legacy AT&T/FlashNet ISP domain' },
  { pattern: /^midco\.net$/i, reason: 'Regional Midwest ISP (Midco)' },
  { pattern: /^truvista\.net$/i, reason: 'Regional telecom ISP (TruVista)' },
  { pattern: /^netropolis\.net$/i, reason: 'Regional ISP (Netropolis)' },
  { pattern: /^volcano\.net$/i, reason: 'Regional rural ISP (Volcano)' },
  { pattern: /^ruraltel\.net$/i, reason: 'Regional rural ISP (RuralTel/Nex-Tech)' },
  { pattern: /^mtcnow\.net$/i, reason: 'Regional telecom ISP (Mountain Telephone)' },
  { pattern: /^netins\.net$/i, reason: 'Regional rural ISP (NetINS/Aureon)' },
  { pattern: /^arenet\.net$/i, reason: 'Regional ISP (AreNet)' },
  { pattern: /^myfairpoint\.net$/i, reason: 'FairPoint regional ISP' },
  { pattern: /^zoominternet\.net$/i, reason: 'Armstrong Zoom Internet ISP' },
  { pattern: /^gmavt\.net$/i, reason: 'Green Mountain Access regional ISP' },
  { pattern: /^chebeague\.net$/i, reason: 'Regional community ISP (Chebeague)' },
  { pattern: /^netgate\.net$/i, reason: 'Regional ISP (NetGate)' },
  { pattern: /^mail4me\.com$/i, reason: 'Consumer webmail provider' },
  { pattern: /^netscape\.net$/i, reason: 'Netscape / AOL consumer webmail' },
  { pattern: /^cs\.com$/i, reason: 'CompuServe / AOL consumer webmail' },
  { pattern: /\.usa\.com$/i, reason: 'Mail.com consumer alias domain' },
  { pattern: /^gamil\.com$/i, reason: 'Common gmail.com typo' },
  { pattern: /\.rr\.com$/i, reason: 'Regional RoadRunner/Spectrum ISP subdomain' },
  { pattern: /^fastmail\.(com|fm)$/i, reason: 'Personal/private email provider (Fastmail)' },
  { pattern: /^tutanota\.com$|^tuta\.(io|com)$/i, reason: 'Personal encrypted email provider (Tuta)' },
  { pattern: /^zoho\.com$|^zohomail\.com$/i, reason: 'Webmail/ESP provider (Zoho)' },
  { pattern: /^yandex\.(com|ru|by|kz|ua)$/i, reason: 'Consumer webmail provider (Yandex)' },
  { pattern: /^(mail|bk|inbox|list)\.ru$/i, reason: 'Consumer webmail provider (Mail.ru)' },
  { pattern: /^(qq|163|126|sina)\.com$/i, reason: 'Consumer webmail provider' },
  { pattern: /^(gmx\.(net|de|co\.uk)|web\.de|t-online\.de)$/i, reason: 'European consumer webmail/ISP' },
  { pattern: /^(orange\.fr|free\.fr|laposte\.net|wanadoo\.fr|sfr\.fr)$/i, reason: 'French consumer ISP/webmail' },
  { pattern: /^(btinternet\.com|btopenworld\.com|sky\.com|virginmedia\.com|talktalk\.net)$/i, reason: 'UK consumer ISP' },
  { pattern: /^(rogers\.com|sympatico\.ca|shaw\.ca|telus\.net|bell\.net)$/i, reason: 'Canadian consumer ISP' },
  { pattern: /^(bigpond\.(com|net\.au)|optusnet\.com\.au)$/i, reason: 'Australian consumer ISP' },
];

const CORE_PERSONAL_TYPO_TARGETS = [
  'gmail.com',
  'googlemail.com',
  'yahoo.com',
  'ymail.com',
  'myyahoo.com',
  'hotmail.com',
  'outlook.com',
  'live.com',
  'msn.com',
  'aol.com',
  'icloud.com',
  'comcast.net',
  'sbcglobal.net',
  'verizon.net',
  'bellsouth.net',
  'charter.net',
  'spectrum.net',
  'earthlink.net',
  'frontier.com',
  'frontiernet.net',
  'protonmail.com',
  'optonline.net',
  'rocketmail.com',
  'windstream.net',
  'centurylink.net',
  'roadrunner.com',
  'mindspring.com',
];

const TLD_TYPO_EQUIVALENTS: Record<string, Set<string>> = {
  com: new Set(['con', 'cmo', 'om', 'ocm', 'cpm', 'xom', 'cm', 'co']),
  net: new Set(['ner', 'nte', 'ent', 'ney', 'et', 'ne']),
  org: new Set(['ogr', 'prg', 'og']),
};

const PLACEHOLDER_COMPANY_VALUES = new Set([
  '',
  'n/a',
  'na',
  'none',
  'null',
  'nil',
  '-',
  '--',
  'self',
  'personal',
  'individual',
  'consumer',
  'home',
  'unknown',
]);

/** Damerau-Levenshtein edit distance (treats adjacent char swaps as cost 1) */
function damerauLevenshtein(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  if (Math.abs(m - n) > 2) return 99;
  const dp: number[][] = Array.from({ length: m + 1 }, () =>
    new Array<number>(n + 1).fill(0),
  );
  for (let i = 0; i <= m; i++) dp[i][0] = i;
  for (let j = 0; j <= n; j++) dp[0][j] = j;

  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let val = Math.min(
        dp[i - 1][j] + 1,
        dp[i][j - 1] + 1,
        dp[i - 1][j - 1] + cost,
      );
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        val = Math.min(val, dp[i - 2][j - 2] + 1);
      }
      dp[i][j] = val;
    }
  }
  return dp[m][n];
}

function splitDomainParts(dom: string): { base: string; tld: string } | null {
  const idx = dom.lastIndexOf('.');
  if (idx <= 0 || idx >= dom.length - 1) return null;
  return { base: dom.slice(0, idx), tld: dom.slice(idx + 1) };
}

function squeezeRepeats(str: string): string {
  return str.replace(/(.)\1+/g, '$1');
}

function isSameOrTypoTld(domTld: string, targetTld: string): boolean {
  if (domTld === targetTld) return true;
  return Boolean(TLD_TYPO_EQUIVALENTS[targetTld]?.has(domTld));
}

function hasCompatibleStart(a: string, b: string): boolean {
  if (!a || !b) return false;
  if (a[0] === b[0]) return true;
  // Allow adjacent swap at start (e.g. mgail vs gmail)
  return a.length >= 2 && b.length >= 2 && a[0] === b[1] && a[1] === b[0];
}

/**
 * Matches domains against existing Personal ISP/ESP rules including common typos
 * (e.g., gmaaail.com, gmial.com, gamil.com, gmail.con, yaho.com, hotnail.com, scbglobal.net)
 * so obvious typos are caught locally without spending AI tokens.
 */
export function matchPersonalDomainTypo(
  domain: string,
  configuredPersonalDomains: string[],
): string | null {
  const dom = domain.trim().toLowerCase();
  if (!dom) return null;

  for (const rule of KNOWN_ISP_PATTERNS) {
    if (rule.pattern.test(dom)) {
      return rule.reason;
    }
  }

  const domParts = splitDomainParts(dom);
  if (!domParts) return null;
  const domSqueezed = squeezeRepeats(domParts.base);

  const candidates = Array.from(
    new Set([
      ...CORE_PERSONAL_TYPO_TARGETS,
      ...configuredPersonalDomains
        .map((d) => d.trim().toLowerCase())
        .filter((d) => d && !d.includes('*')),
    ]),
  );

  for (const target of candidates) {
    const targetParts = splitDomainParts(target);
    if (!targetParts) continue;
    if (!isSameOrTypoTld(domParts.tld, targetParts.tld)) continue;

    const targetSqueezed = squeezeRepeats(targetParts.base);

    // 1. Exact base + TLD typo (e.g. gmail.con, yahoo.cmo, comcast.ner)
    if (domParts.base === targetParts.base && domParts.tld !== targetParts.tld) {
      return `TLD typo of Personal domain (${target})`;
    }

    // 2. Repeated-letter typos (e.g. gmaaail.com, gmaaail.con, yahoooo.com, outloook.com)
    if (
      targetParts.base.length >= 5 &&
      domSqueezed === targetSqueezed &&
      (domParts.base !== targetParts.base || domParts.tld !== targetParts.tld)
    ) {
      return `Repeated-letter typo of Personal ISP/ESP domain (${target})`;
    }

    // 3. Edit-distance <= 1 on base (or repeat-collapsed base) for well-known personal providers
    if (targetParts.base.length >= 5 && domParts.base.length >= 4) {
      const distRaw = damerauLevenshtein(domParts.base, targetParts.base);
      const distSqueezed = damerauLevenshtein(domSqueezed, targetSqueezed);
      const bestDist = Math.min(distRaw, distSqueezed);

      if (bestDist === 1) {
        // Require matching/swapped starting character for 5-6 char bases (gmail, yahoo, icloud)
        // so unrelated company domains like xmail.com / vmail.com are never false-positived.
        if (targetParts.base.length < 7 && !hasCompatibleStart(domSqueezed, targetSqueezed)) {
          continue;
        }
        return `Typo of Personal ISP/ESP domain (${target})`;
      }
    }
  }

  return null;
}

function matchBusinessTldTypo(
  domain: string,
  configuredBusinessDomains: string[],
): string | null {
  const domParts = splitDomainParts(domain.trim().toLowerCase());
  if (!domParts) return null;

  for (const rawTarget of configuredBusinessDomains) {
    const target = rawTarget.trim().toLowerCase();
    if (!target || target.includes('*')) continue;
    const tParts = splitDomainParts(target);
    if (!tParts) continue;
    if (domParts.base === tParts.base && domParts.tld !== tParts.tld) {
      const typoSet = TLD_TYPO_EQUIVALENTS[tParts.tld];
      if (typoSet?.has(domParts.tld)) {
        return target;
      }
    }
  }
  return null;
}

const CORPORATE_SLD_KEYWORDS =
  /(llc|inc|corp|ltd|pllc|llp|gmbh|clinic|hospital|healthcare|medical|dental|pharma|pharmacy|therapy|rehab|orthopedic|pediatric|surgical|school|academy|college|univ|solutions|logistics|supply|supplies|wholesale|industries|holdings|consulting|partners|enterprise)$/i;

const CUSTOMER_NAME_B2B_REGEX =
  /\b(llc|l\.l\.c\.|inc|incorporated|corp|corporation|ltd|limited|llp|pllc|p\.c\.|gmbh|hospital|clinic|medical center|health system|healthcare|pharmacy|school district|university|college|department|county|city of|state of|foundation|ministries|associates|enterprises|supply co)\b/i;

function detectColumnSignal(
  domain: string,
  samples: DomainContext['samples'],
): {
  classification: 'personal' | 'business';
  reason: string;
} | null {
  for (const sample of samples) {
    const comp = sample.companyName.trim();
    if (comp && !PLACEHOLDER_COMPANY_VALUES.has(comp.toLowerCase())) {
      return {
        classification: 'business',
        reason: `Matched Company Name column ("${comp}")`,
      };
    }
    const cat = sample.category.trim().toLowerCase();
    if (cat && cat !== 'consumer' && !PLACEHOLDER_COMPANY_VALUES.has(cat)) {
      return {
        classification: 'business',
        reason: `Matched Profile Category column ("${sample.category.trim()}")`,
      };
    }
    const cust = sample.customerName.trim();
    if (cust && CUSTOMER_NAME_B2B_REGEX.test(cust)) {
      return {
        classification: 'business',
        reason: `Matched B2B Customer Name entity ("${cust}")`,
      };
    }
  }

  const dom = domain.toLowerCase();
  if (
    /\.(edu|gov|mil|biz)$/i.test(dom) ||
    /\.k12\.[a-z]{2}\.us$/i.test(dom) ||
    /(isd|usd)\.net$/i.test(dom)
  ) {
    return {
      classification: 'business',
      reason: 'Institutional/Business TLD (.edu/.gov/.mil/.biz/K-12)',
    };
  }

  const parts = splitDomainParts(dom);
  if (parts && CORPORATE_SLD_KEYWORDS.test(parts.base)) {
    return {
      classification: 'business',
      reason: 'Corporate/institutional suffix or keyword in domain',
    };
  }

  return null;
}

const MX_CACHE_POSITIVE_TTL_MS = 24 * 60 * 60 * 1000;
const MX_CACHE_NEGATIVE_TTL_MS = 60 * 60 * 1000;
const MX_CACHE_MAX_ENTRIES = 5000;
const mxCache = new Map<string, { hosts: string[]; expiresAt: number }>();

function detectMxHint(mxHosts: string[]): {
  classification: 'personal' | 'business' | null;
  reason: string | null;
} {
  for (const host of mxHosts) {
    for (const rule of MX_HINTS) {
      if (rule.pattern.test(host)) {
        return { classification: rule.classification, reason: rule.reason };
      }
    }
  }
  return { classification: null, reason: null };
}

async function resolveMxSafe(domain: string, timeoutMs = 1500): Promise<string[]> {
  const key = domain.trim().toLowerCase();
  const now = Date.now();
  const cached = mxCache.get(key);
  if (cached && cached.expiresAt > now) {
    return cached.hosts;
  }

  let hosts: string[] = [];
  try {
    const timer = new Promise<never>((_, reject) =>
      setTimeout(() => reject(new Error('timeout')), timeoutMs),
    );
    const records = await Promise.race([dns.resolveMx(key), timer]);
    hosts = records
      .sort((a, b) => a.priority - b.priority)
      .map((r) => r.exchange.toLowerCase());
  } catch {
    hosts = [];
  }

  if (mxCache.size >= MX_CACHE_MAX_ENTRIES) {
    const oldestKey = mxCache.keys().next().value;
    if (oldestKey) mxCache.delete(oldestKey);
  }
  mxCache.set(key, {
    hosts,
    expiresAt:
      now + (hosts.length > 0 ? MX_CACHE_POSITIVE_TTL_MS : MX_CACHE_NEGATIVE_TTL_MS),
  });
  return hosts;
}

function heuristicClassifyDomain(ctx: DomainContext): {
  classification: 'personal' | 'business';
  confidence: 'high' | 'medium' | 'low';
  reason: string;
} {
  const dom = ctx.domain.toLowerCase();

  if (ctx.mxHint.classification === 'business') {
    return {
      classification: 'business',
      confidence: 'high',
      reason: ctx.mxHint.reason || 'Business / Enterprise MX gateway',
    };
  }

  if (ctx.mxHint.classification === 'personal') {
    return {
      classification: 'personal',
      confidence: 'high',
      reason: ctx.mxHint.reason || 'Consumer ISP MX record',
    };
  }

  if (/\.org$/i.test(dom)) {
    return {
      classification: 'business',
      confidence: 'medium',
      reason: 'Organization (.org) domain',
    };
  }

  return {
    classification: 'business',
    confidence: 'low',
    reason: 'Unrecognized custom domain (toggle manually if personal)',
  };
}

interface AiClassificationEntry {
  domain: string;
  classification: 'personal' | 'business';
  confidence: 'high' | 'medium' | 'low';
  reason: string;
}

const MAX_AI_DOMAINS_PER_RUN = 100;

export function extractJsonPayload(rawText: string): {
  classifications?: AiClassificationEntry[];
} {
  const withoutThinking = rawText
    .replace(/<think>[\s\S]*?<\/think>/gi, '')
    .trim();
  const cleaned = withoutThinking
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  const jsonMatch = cleaned.match(/\{[\s\S]*\}/);
  const target = jsonMatch ? jsonMatch[0] : cleaned;
  return JSON.parse(target) as { classifications?: AiClassificationEntry[] };
}

const NON_CHAT_MODEL_RE =
  /whisper|orpheus|prompt-guard|safeguard|tts|embedding|rerank|moderation|dall-e|audio|realtime|vision-preview/i;

function scoreChatModel(id: string): number {
  const lower = id.toLowerCase();
  if (lower.includes('gpt-oss-20b')) return 100;
  if (lower.includes('gpt-4o-mini') || lower.includes('gpt-4.1-mini')) return 95;
  if (lower.includes('qwen')) return 85;
  if (lower.includes('llama-3.1-8b') || lower.includes('llama-3.3-70b')) return 80;
  if (lower.includes('gpt-oss-120b')) return 75;
  if (lower.includes('flash') || lower.includes('mini') || lower.includes('haiku'))
    return 70;
  return 10;
}

export async function fetchAvailableChatModels(config: {
  apiKey: string;
  provider: ResolvedAiProvider;
  baseUrl: string;
}): Promise<string[]> {
  if (config.provider === 'gemini' || config.provider === 'anthropic') {
    return AI_PROVIDER_PRESETS[config.provider].suggestedModels;
  }
  const fallbackBase =
    AI_PROVIDER_PRESETS[config.provider]?.baseUrl || 'https://api.openai.com/v1';
  const rawBase = (config.baseUrl || fallbackBase).trim().replace(/\/+$/, '');
  if (!/^https?:\/\//i.test(rawBase)) return [];

  const modelsUrl = rawBase.endsWith('/chat/completions')
    ? rawBase.replace(/\/chat\/completions$/i, '/models')
    : `${rawBase}/models`;

  const resp = await fetch(modelsUrl, {
    headers: { authorization: `Bearer ${config.apiKey}` },
  });
  if (!resp.ok) return [];
  const data = (await resp.json()) as {
    data?: Array<{ id?: string }>;
  };
  return (data.data ?? [])
    .map((m) => (m.id ?? '').trim())
    .filter((id) => Boolean(id) && !NON_CHAT_MODEL_RE.test(id))
    .sort((a, b) => scoreChatModel(b) - scoreChatModel(a));
}

async function requestBatchFromProvider(
  prompt: string,
  config: {
    apiKey: string;
    provider: ResolvedAiProvider;
    model: string;
    baseUrl: string;
  },
): Promise<string> {
  if (config.provider === 'gemini') {
    const ai = new GoogleGenAI({ apiKey: config.apiKey });
    const runGeminiInteraction = async (targetModel: string) => {
      const interaction = await ai.interactions.create({
        model: targetModel,
        input: prompt,
        store: false,
        generation_config: {
          thinking_level: 'minimal',
          max_output_tokens: 2048,
        },
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              classifications: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    domain: { type: 'string' },
                    classification: {
                      type: 'string',
                      enum: ['personal', 'business'],
                    },
                    confidence: {
                      type: 'string',
                      enum: ['high', 'medium', 'low'],
                    },
                    reason: { type: 'string' },
                  },
                  required: ['domain', 'classification', 'confidence', 'reason'],
                },
              },
            },
            required: ['classifications'],
          },
        },
      });
      return interaction.output_text ?? '';
    };

    const primaryModel = config.model || DEFAULT_AI_MODEL;
    try {
      return await runGeminiInteraction(primaryModel);
    } catch (err) {
      if (primaryModel !== DEFAULT_AI_MODEL) {
        config.model = DEFAULT_AI_MODEL;
        return await runGeminiInteraction(DEFAULT_AI_MODEL);
      }
      throw err;
    }
  }

  if (config.provider === 'anthropic') {
    const base = (
      config.baseUrl ||
      AI_PROVIDER_PRESETS.anthropic.baseUrl ||
      'https://api.anthropic.com/v1'
    ).replace(/\/+$/, '');
    if (!/^https?:\/\//i.test(base)) {
      throw new Error('Invalid Anthropic base URL.');
    }
    const resp = await fetch(`${base}/messages`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-api-key': config.apiKey,
        'anthropic-version': '2023-06-01',
      },
      body: JSON.stringify({
        model: config.model || AI_PROVIDER_PRESETS.anthropic.defaultModel,
        max_tokens: 2048,
        temperature: 0,
        messages: [{ role: 'user', content: prompt }],
      }),
    });
    if (!resp.ok) {
      const text = await resp.text();
      throw new Error(`Anthropic API error (${resp.status}): ${text.slice(0, 180)}`);
    }
    const data = (await resp.json()) as {
      content?: Array<{ type?: string; text?: string }>;
    };
    return (
      data.content
        ?.filter((b) => b.type === 'text' && typeof b.text === 'string')
        .map((b) => b.text)
        .join('\n') ?? ''
    );
  }

  // OpenAI / OpenRouter / Groq / Custom OpenAI-compatible
  const fallbackBase =
    AI_PROVIDER_PRESETS[config.provider]?.baseUrl || 'https://api.openai.com/v1';
  const rawBase = (config.baseUrl || fallbackBase).trim().replace(/\/+$/, '');
  if (!/^https?:\/\//i.test(rawBase)) {
    throw new Error(
      config.provider === 'custom'
        ? 'Custom provider requires a valid http:// or https:// Base URL.'
        : 'Invalid provider Base URL.',
    );
  }
  const endpoint = /\/chat\/completions$/i.test(rawBase)
    ? rawBase
    : `${rawBase}/chat/completions`;

  const headers: Record<string, string> = {
    'content-type': 'application/json',
    authorization: `Bearer ${config.apiKey}`,
  };
  if (config.provider === 'openrouter') {
    headers['HTTP-Referer'] = 'http://localhost:3001';
    headers['X-Title'] = 'CRM Data Enrichment & Segmentation Pipeline';
  }

  const sendOpenAiCompatible = async (targetModel: string) => {
    const bodyPayload: Record<string, unknown> = {
      model: targetModel,
      temperature: 0,
      max_tokens: 4096,
      messages: [{ role: 'user', content: prompt }],
    };
    if (config.provider === 'openai') {
      bodyPayload.response_format = { type: 'json_object' };
    }
    return fetch(endpoint, {
      method: 'POST',
      headers,
      body: JSON.stringify(bodyPayload),
    });
  };

  let usedModel =
    config.model || AI_PROVIDER_PRESETS[config.provider].defaultModel;
  let resp = await sendOpenAiCompatible(usedModel);

  if (!resp.ok && (resp.status === 404 || resp.status === 400)) {
    const errText = await resp.text();
    const isMissingModel =
      /model_not_found|does not exist|not have access|unknown model/i.test(
        errText,
      );
    if (isMissingModel) {
      const available = await fetchAvailableChatModels(config);
      const fallback = available.find((m) => m !== usedModel);
      if (fallback) {
        usedModel = fallback;
        config.model = fallback;
        resp = await sendOpenAiCompatible(fallback);
      } else {
        const label =
          AI_PROVIDER_PRESETS[config.provider]?.label || config.provider;
        throw new Error(`${label} API error (${resp.status}): ${errText.slice(0, 180)}`);
      }
    } else {
      const label = AI_PROVIDER_PRESETS[config.provider]?.label || config.provider;
      throw new Error(`${label} API error (${resp.status}): ${errText.slice(0, 180)}`);
    }
  }

  if (!resp.ok) {
    const text = await resp.text();
    const label = AI_PROVIDER_PRESETS[config.provider]?.label || config.provider;
    throw new Error(`${label} API error (${resp.status}): ${text.slice(0, 180)}`);
  }
  const data = (await resp.json()) as {
    choices?: Array<{ message?: { content?: string | null } }>;
  };
  return data.choices?.[0]?.message?.content ?? '';
}

async function classifyDomainsWithAi(
  contexts: DomainContext[],
  config: {
    apiKey: string;
    provider: ResolvedAiProvider;
    model: string;
    baseUrl: string;
  },
): Promise<{ results: Map<string, AiClassificationEntry>; modelUsed: string }> {
  const results = new Map<string, AiClassificationEntry>();
  const activeConfig = { ...config };

  // Hard cap to avoid runaway API token bills on huge dirty sheets
  const capped = contexts.slice(0, MAX_AI_DOMAINS_PER_RUN);
  const batchSize = 50;

  for (let i = 0; i < capped.length; i += batchSize) {
    const batch = capped.slice(i, i + batchSize);
    // Compact single-line representation cuts input tokens dramatically
    const lines = batch.map((c) => {
      const mx = c.mxHosts[0] ?? '';
      const cust = c.samples[0]?.customerName ?? '';
      return [c.domain, mx, cust].filter(Boolean).join('|');
    });

    const prompt = `Classify each email domain (format: domain|mx|customer) as "personal" (consumer webmail/ISP) or "business" (company/clinic/school/org/gov). Reason <=6 words. Return strict JSON: {"classifications":[{"domain":"...","classification":"personal"|"business","confidence":"high"|"medium"|"low","reason":"..."}]}\n${lines.join('\n')}`;

    const rawText = await requestBatchFromProvider(prompt, activeConfig);
    const parsed = extractJsonPayload(rawText);

    for (const item of parsed.classifications ?? []) {
      const dom = (item.domain ?? '').trim().toLowerCase();
      if (!dom) continue;
      results.set(dom, {
        domain: dom,
        classification:
          item.classification === 'personal' ? 'personal' : 'business',
        confidence:
          item.confidence === 'high' || item.confidence === 'low'
            ? item.confidence
            : 'medium',
        reason: (item.reason ?? 'Classified by AI').trim(),
      });
    }
  }

  return { results, modelUsed: activeConfig.model };
}

export async function verifyAndLearnDomains(
  scopedRows: TabularRow[],
  settings: PipelineSettings,
  options?: { useAi?: boolean },
): Promise<{
  report: DomainVerificationReport;
  updatedSettings: PipelineSettings;
  learnedPersonal: string[];
  learnedBusiness: string[];
}> {
  const classifier = new EmailClassifier(settings);
  const useAi =
    typeof options?.useAi === 'boolean'
      ? options.useAi
      : Boolean(settings.aiVerificationEnabled);

  // Collect all unique non-role-based domains from scopedRows
  const domainMap = new Map<
    string,
    {
      rowCount: number;
      samples: Array<{ customerName: string; companyName: string; category: string }>;
    }
  >();

  for (const row of scopedRows) {
    const email = (row['Email'] ?? '').trim();
    const { localPart, domain } = splitEmail(email);
    if (!domain || classifier.isRoleBased(localPart)) continue;

    let entry = domainMap.get(domain);
    if (!entry) {
      entry = { rowCount: 0, samples: [] };
      domainMap.set(domain, entry);
    }
    entry.rowCount++;
    if (entry.samples.length < 3) {
      entry.samples.push({
        customerName: (row['Customer Name'] ?? '').trim(),
        companyName: (row['Company Name'] ?? '').trim(),
        category: (row['Profile Category'] ?? '').trim(),
      });
    }
  }

  const items: DomainVerificationItem[] = [];
  const newlyAddedPersonal: string[] = [];
  const newlyAddedBusiness: string[] = [];
  let cachedMatchCount = 0;
  let localPreResolvedCount = 0;

  const remainingForMxAndAi: Array<{
    domain: string;
    rowCount: number;
    samples: Array<{ customerName: string; companyName: string; category: string }>;
  }> = [];

  // Stage 1-3 (Zero-token pre-filter): Saved Config -> Typos -> Specific Sheet Columns / TLDs
  for (const [domain, info] of domainMap.entries()) {
    if (classifier.isPersonalDomain(domain)) {
      cachedMatchCount++;
      items.push({
        domain,
        classification: 'Personal - ISP/ESP domain',
        source: 'cached_personal',
        confidence: 'high',
        reason: 'Matched configured Personal ISP/ESP list',
        rowCount: info.rowCount,
        mxHosts: [],
        autoLearned: false,
      });
      continue;
    }

    if (classifier.isKnownBusinessDomain(domain)) {
      cachedMatchCount++;
      items.push({
        domain,
        classification: 'Business - Business/Other domain',
        source: 'cached_business',
        confidence: 'high',
        reason: 'Matched configured Known Business list',
        rowCount: info.rowCount,
        mxHosts: [],
        autoLearned: false,
      });
      continue;
    }

    const personalTypoReason = matchPersonalDomainTypo(
      domain,
      settings.personalDomains,
    );
    if (personalTypoReason) {
      localPreResolvedCount++;
      newlyAddedPersonal.push(domain);
      items.push({
        domain,
        classification: 'Personal - ISP/ESP domain',
        source: 'typo_personal',
        confidence: 'high',
        reason: personalTypoReason,
        rowCount: info.rowCount,
        mxHosts: [],
        autoLearned: true,
      });
      continue;
    }

    const bizTypoTarget = matchBusinessTldTypo(
      domain,
      settings.knownBusinessDomains ?? [],
    );
    if (bizTypoTarget) {
      localPreResolvedCount++;
      newlyAddedBusiness.push(domain);
      items.push({
        domain,
        classification: 'Business - Business/Other domain',
        source: 'cached_business',
        confidence: 'high',
        reason: `TLD typo of Known Business domain (${bizTypoTarget})`,
        rowCount: info.rowCount,
        mxHosts: [],
        autoLearned: true,
      });
      continue;
    }

    const colSignal = detectColumnSignal(domain, info.samples);
    if (colSignal) {
      localPreResolvedCount++;
      if (colSignal.classification === 'personal') {
        newlyAddedPersonal.push(domain);
      } else {
        newlyAddedBusiness.push(domain);
      }
      items.push({
        domain,
        classification:
          colSignal.classification === 'personal'
            ? 'Personal - ISP/ESP domain'
            : 'Business - Business/Other domain',
        source: 'column_signal',
        confidence: 'high',
        reason: colSignal.reason,
        rowCount: info.rowCount,
        mxHosts: [],
        autoLearned: true,
      });
      continue;
    }

    remainingForMxAndAi.push({ domain, ...info });
  }

  // Stage 4: MX lookup for remaining unresolved domains (capped at top 60)
  const sortedRemaining = remainingForMxAndAi.sort(
    (a, b) => b.rowCount - a.rowCount,
  );
  const mxContexts: DomainContext[] = [];
  const concurrency = 10;
  let ptr = 0;

  async function mxWorker() {
    while (ptr < sortedRemaining.length) {
      const idx = ptr++;
      const u = sortedRemaining[idx];
      if (!u) break;
      const mxHosts = idx < 60 ? await resolveMxSafe(u.domain, 1500) : [];
      mxContexts[idx] = {
        domain: u.domain,
        rowCount: u.rowCount,
        samples: u.samples,
        mxHosts,
        mxHint: detectMxHint(mxHosts),
      };
    }
  }

  await Promise.all(
    Array.from({ length: Math.min(concurrency, sortedRemaining.length) }, () =>
      mxWorker(),
    ),
  );

  // Split out domains cleanly resolved by high-confidence MX hints before any AI call
  const ambiguousForAi: DomainContext[] = [];
  for (const ctx of mxContexts) {
    if (ctx.mxHint.classification) {
      localPreResolvedCount++;
      const isPersonal = ctx.mxHint.classification === 'personal';
      if (isPersonal) newlyAddedPersonal.push(ctx.domain);
      else newlyAddedBusiness.push(ctx.domain);

      items.push({
        domain: ctx.domain,
        classification: isPersonal
          ? 'Personal - ISP/ESP domain'
          : 'Business - Business/Other domain',
        source: 'mx_heuristic',
        confidence: 'high',
        reason: ctx.mxHint.reason || 'High-confidence MX record match',
        rowCount: ctx.rowCount,
        mxHosts: ctx.mxHosts,
        autoLearned: true,
      });
    } else {
      ambiguousForAi.push(ctx);
    }
  }

  // Stage 5: Only genuinely ambiguous domains go to configured AI provider (if useAi & API key configured)
  const resolvedAiCreds = resolveServerAiCredentials(settings);

  let aiMap: Map<string, AiClassificationEntry> | null = null;
  let actualAiModelUsed = resolvedAiCreds.model;
  let mode: DomainVerificationReport['mode'] = useAi
    ? 'mx_heuristic_fallback'
    : 'manual_local';
  let aiError: string | undefined;
  let aiSentCount = 0;

  if (ambiguousForAi.length === 0 && remainingForMxAndAi.length === 0) {
    mode = localPreResolvedCount === 0 ? 'all_cached' : useAi ? 'all_cached' : 'manual_local';
  } else if (ambiguousForAi.length === 0) {
    mode = useAi ? 'all_cached' : 'manual_local';
  } else if (useAi && resolvedAiCreds.apiKey) {
    try {
      aiSentCount = Math.min(ambiguousForAi.length, MAX_AI_DOMAINS_PER_RUN);
      const aiRes = await classifyDomainsWithAi(ambiguousForAi, resolvedAiCreds);
      aiMap = aiRes.results;
      actualAiModelUsed = aiRes.modelUsed;
      mode = 'gemini_ai';
    } catch (err) {
      aiError = err instanceof Error ? err.message : 'AI verification request failed';
      mode = 'mx_heuristic_fallback';
    }
  } else if (!useAi) {
    mode = 'manual_local';
  }

  for (const ctx of ambiguousForAi) {
    const aiMatch = aiMap?.get(ctx.domain);

    if (aiMatch) {
      const isPersonal = aiMatch.classification === 'personal';
      if (isPersonal) newlyAddedPersonal.push(ctx.domain);
      else newlyAddedBusiness.push(ctx.domain);

      items.push({
        domain: ctx.domain,
        classification: isPersonal
          ? 'Personal - ISP/ESP domain'
          : 'Business - Business/Other domain',
        source: 'gemini_ai',
        confidence: aiMatch.confidence,
        reason: aiMatch.reason,
        rowCount: ctx.rowCount,
        mxHosts: ctx.mxHosts,
        autoLearned: true,
      });
    } else {
      const heur = heuristicClassifyDomain(ctx);
      const isPersonal = heur.classification === 'personal';
      const shouldLearn = heur.confidence === 'high';
      if (shouldLearn) {
        if (isPersonal) newlyAddedPersonal.push(ctx.domain);
        else newlyAddedBusiness.push(ctx.domain);
      }

      items.push({
        domain: ctx.domain,
        classification: isPersonal
          ? 'Personal - ISP/ESP domain'
          : 'Business - Business/Other domain',
        source: 'mx_heuristic',
        confidence: heur.confidence,
        reason: heur.reason,
        rowCount: ctx.rowCount,
        mxHosts: ctx.mxHosts,
        autoLearned: shouldLearn,
      });
    }
  }

  const updatedSettings: PipelineSettings = {
    ...settings,
    aiModel:
      mode === 'gemini_ai' && actualAiModelUsed
        ? actualAiModelUsed
        : settings.aiModel,
    personalDomains: Array.from(
      new Set([...settings.personalDomains, ...newlyAddedPersonal]),
    ),
    knownBusinessDomains: Array.from(
      new Set([...(settings.knownBusinessDomains ?? []), ...newlyAddedBusiness]),
    ),
  };

  return {
    report: {
      mode,
      modelUsed:
        mode === 'gemini_ai'
          ? `${AI_PROVIDER_PRESETS[resolvedAiCreds.provider].label}: ${actualAiModelUsed}`
          : undefined,
      aiError,
      totalUniqueDomains: domainMap.size,
      cachedMatchCount,
      localPreResolvedCount,
      aiSentCount,
      newlyVerifiedCount: localPreResolvedCount + ambiguousForAi.length,
      newlyAddedPersonal,
      newlyAddedBusiness,
      items: items.sort((a, b) => b.rowCount - a.rowCount),
    },
    updatedSettings,
    learnedPersonal: newlyAddedPersonal,
    learnedBusiness: newlyAddedBusiness,
  };
}
