import dns from 'node:dns/promises';
import type { DomainMxCheckResult, TabularRow } from '../shared/pipelineTypes.js';
import { splitEmail } from './pipeline.js';

const CONSUMER_MX_PATTERNS: Array<{ pattern: RegExp; provider: string }> = [
  { pattern: /mx-biz\.mail\.am0\.yahoodns\.net/i, provider: 'Yahoo Small Business Mail (Likely Business)' },
  { pattern: /^mta\d+\.am0\.yahoodns\.net$/i, provider: 'Yahoo / AOL Mail MX' },
  { pattern: /mail\.protection\.outlook\.com|olc\.protection\.outlook\.com|hotmail/i, provider: 'Microsoft / Outlook MX' },
  { pattern: /comcast\.net/i, provider: 'Comcast ISP MX' },
  { pattern: /att\.net|prodigy\.net|sbcglobal/i, provider: 'AT&T / SBCGlobal ISP MX' },
  { pattern: /charter\.net|spectrum\.net|rr\.com/i, provider: 'Spectrum / Charter / RR ISP MX' },
  { pattern: /cox\.net/i, provider: 'Cox ISP MX' },
  { pattern: /verizon\.net/i, provider: 'Verizon ISP MX' },
  { pattern: /frontiernet\.net|frontier\.com/i, provider: 'Frontier ISP MX' },
  { pattern: /earthlink\.net/i, provider: 'EarthLink ISP MX' },
  { pattern: /protonmail\.ch|proton\.ch/i, provider: 'ProtonMail MX' },
  { pattern: /icloud\.com|me\.com|apple\.com/i, provider: 'Apple iCloud MX' },
  { pattern: /zoho\./i, provider: 'Zoho Mail' },
  { pattern: /mimecast|pphosted|barracuda|proofpoint/i, provider: 'Enterprise Email Gateway (Likely Business)' },
  { pattern: /aspmx\.l\.google\.com|googlemail\.com|smtp\.google\.com/i, provider: 'Google Workspace / Gmail MX' },
];

function detectMxProvider(mxHosts: string[]): string | null {
  for (const host of mxHosts) {
    for (const rule of CONSUMER_MX_PATTERNS) {
      if (rule.pattern.test(host)) {
        return rule.provider;
      }
    }
  }
  return null;
}

async function resolveMxWithTimeout(
  domain: string,
  timeoutMs = 2500,
): Promise<string[]> {
  const timer = new Promise<never>((_, reject) =>
    setTimeout(() => reject(new Error('DNS lookup timeout')), timeoutMs),
  );
  const records = await Promise.race([dns.resolveMx(domain), timer]);
  return records
    .sort((a, b) => a.priority - b.priority)
    .map((r) => r.exchange.toLowerCase());
}

export async function checkCustomDomainsMx(
  rdsFiltered: TabularRow[],
  maxDomains = 40,
): Promise<DomainMxCheckResult[]> {
  const counts = new Map<string, number>();

  for (const row of rdsFiltered) {
    if (row['Personal / Business'] !== 'Business - Business/Other domain') {
      continue;
    }
    const { domain } = splitEmail(row['Email'] ?? '');
    if (!domain) continue;
    counts.set(domain, (counts.get(domain) ?? 0) + 1);
  }

  const topDomains = Array.from(counts.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, maxDomains);

  const concurrency = 8;
  const results: DomainMxCheckResult[] = [];
  let idx = 0;

  async function worker() {
    while (idx < topDomains.length) {
      const current = topDomains[idx++];
      if (!current) break;
      const [domain, rowCount] = current;
      try {
        const mxHosts = await resolveMxWithTimeout(domain);
        results.push({
          domain,
          rowCount,
          mxHosts,
          likelyPersonalProvider: detectMxProvider(mxHosts),
          status: mxHosts.length > 0 ? 'checked' : 'no_mx',
        });
      } catch (err) {
        results.push({
          domain,
          rowCount,
          mxHosts: [],
          likelyPersonalProvider: null,
          status: 'error',
          error: err instanceof Error ? err.message : 'Lookup failed',
        });
      }
    }
  }

  await Promise.all(
    Array.from({ length: Math.min(concurrency, topDomains.length) }, () =>
      worker(),
    ),
  );

  return results.sort((a, b) => b.rowCount - a.rowCount);
}
