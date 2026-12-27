import { CrawledPage, Finding } from '../../scans/audit.types.js';
import { makeFinding } from '../../scans/finding.factory.js';
import { isSuccessfulHtmlPage } from '../../scans/page.predicates.js';

/** Links pointing at pages that errored or returned 4xx/5xx. */
function brokenInternalLinks(
  pages: CrawledPage[],
  inlinks: Map<string, Set<string>>,
): Finding[] {
  const findings: Finding[] = [];
  for (const p of pages) {
    if (p.skippedReason) continue;
    const isBroken =
      Boolean(p.error) || (typeof p.status === 'number' && p.status >= 400);
    const sources = isBroken ? inlinks?.get(p.url) : undefined;
    if (!sources) continue;

    const reason = p.error ? p.error : `HTTP ${p.status}`;
    for (const sourceUrl of sources) {
      findings.push(
        makeFinding({
          pageUrl: sourceUrl,
          source: 'seo',
          ruleId: 'broken-internal-link',
          impact: 'serious',
          help: `Internal link points to a broken page (${reason}): ${p.url}`,
          selector: 'a[href]',
          html: p.url,
        }),
      );
    }
  }
  return findings;
}

/** Reports every value (case-insensitive) shared by 2+ pages. */
function duplicateValueFindings(params: {
  origin: string;
  pages: CrawledPage[];
  getValue: (p: CrawledPage) => string | undefined;
  ruleId: string;
  selector: string;
  describe: (count: number, raw: string) => string;
}): Finding[] {
  const { origin, pages, getValue, ruleId, selector, describe } = params;
  const byValue = new Map<string, { raw: string; urls: string[] }>();

  for (const p of pages) {
    const raw = (getValue(p) ?? '').trim();
    const key = raw.toLowerCase();
    if (!key) continue;
    if (!byValue.has(key)) byValue.set(key, { raw, urls: [] });
    byValue.get(key)!.urls.push(p.url);
  }

  return [...byValue.values()]
    .filter(({ urls }) => urls.length > 1)
    .map(({ raw, urls }) =>
      makeFinding({
        pageUrl: origin,
        scope: 'site',
        source: 'seo',
        ruleId,
        impact: 'moderate',
        help: describe(urls.length, raw),
        selector,
        html: urls.join(', '),
        affectedUrls: urls,
      }),
    );
}

/**
 * Site-wide checks over crawled pages (broken internal links,
 * duplicate titles & meta descriptions).
 */
export function auditCrawlSeo(params: {
  origin: string;
  pages: CrawledPage[];
  inlinks: Map<string, Set<string>>;
}): Finding[] {
  const { origin, pages, inlinks } = params;
  const htmlPages = pages.filter(isSuccessfulHtmlPage);

  return [
    ...brokenInternalLinks(pages, inlinks),
    ...duplicateValueFindings({
      origin,
      pages: htmlPages,
      getValue: (p) => p.title,
      ruleId: 'duplicate-title',
      selector: 'head > title',
      describe: (n, raw) => `${n} pages share the same <title>: "${raw}"`,
    }),
    ...duplicateValueFindings({
      origin,
      pages: htmlPages,
      getValue: (p) => p.metaDescription,
      ruleId: 'duplicate-meta-description',
      selector: 'meta[name="description"]',
      describe: (n, raw) =>
        `${n} pages share the same meta description: "${raw.slice(0, 80)}${raw.length > 80 ? '…' : ''}"`,
    }),
  ];
}
