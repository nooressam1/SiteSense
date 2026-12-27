import { Finding } from '../../scans/audit.types.js';
import { makeFinding } from '../../scans/finding.factory.js';
import { assertSafeCrawlUrl } from '../../security/url-safety.js';

export type FetchFn = (url: string) => Promise<globalThis.Response>;

const MAX_REDIRECTS = 5;
const MAX_SITE_FILE_BYTES = 5 * 1024 * 1024; // 5 MB

async function fetchWithTimeout(
  url: string,
  timeoutMs = 10000,
): Promise<globalThis.Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    let currentUrl = url;
    for (let redirects = 0; redirects <= MAX_REDIRECTS; redirects += 1) {
      await assertSafeCrawlUrl(currentUrl);
      const res = await fetch(currentUrl, {
        signal: controller.signal,
        redirect: 'manual',
      });

      if (res.status >= 300 && res.status < 400) {
        const location = res.headers.get('location');
        if (!location) {
          return res;
        }
        if (redirects === MAX_REDIRECTS) {
          throw new Error('Too many redirects');
        }
        currentUrl = new URL(location, currentUrl).href;
        continue;
      }

      const contentLength = Number(res.headers.get('content-length'));
      if (Number.isFinite(contentLength) && contentLength > MAX_SITE_FILE_BYTES) {
        throw new Error('Response body exceeds maximum allowed size');
      }

      return res;
    }

    throw new Error('Too many redirects');
  } finally {
    clearTimeout(timer);
  }
}

async function readResponseText(res: globalThis.Response): Promise<string> {
  const contentLength = Number(res.headers.get('content-length'));
  if (Number.isFinite(contentLength) && contentLength > MAX_SITE_FILE_BYTES) {
    throw new Error('Response body exceeds maximum allowed size');
  }
  const text = await res.text();
  if (Buffer.byteLength(text, 'utf8') > MAX_SITE_FILE_BYTES) {
    throw new Error('Response body exceeds maximum allowed size');
  }
  return text;
}

const looksLikeHtml = (text: string, contentType: string): boolean =>
  contentType.toLowerCase().includes('text/html') ||
  /^<!doctype\s+html/i.test(text.trim()) ||
  /<html[\s>]/i.test(text);

export function isValidXmlSitemap(text: string, contentType = ''): boolean {
  const trimmed = (text ?? '').trim();
  if (!trimmed || looksLikeHtml(trimmed, contentType)) return false;

  const hasUrlset =
    /<urlset[\s>]/i.test(trimmed) && /<\/urlset>/i.test(trimmed);
  const hasSitemapIndex =
    /<sitemapindex[\s>]/i.test(trimmed) && /<\/sitemapindex>/i.test(trimmed);
  return hasUrlset || hasSitemapIndex;
}

/** Builds a site-scoped SEO finding. */
const siteFinding = (
  pageUrl: string,
  ruleId: string,
  help: string,
  html = '',
): Finding =>
  makeFinding({
    pageUrl,
    scope: 'site',
    source: 'seo',
    ruleId,
    impact: 'moderate',
    help,
    html,
  });

const errorMessage = (err: unknown): string =>
  err instanceof Error ? err.message : String(err);

/** Checks robots.txt; returns findings and any sitemap URLs it declares. */
async function checkRobotsTxt(
  origin: string,
  fetchFn: FetchFn,
): Promise<{ findings: Finding[]; sitemapUrls: string[] }> {
  const robotsUrl = `${origin}/robots.txt`;
  try {
    const res = await fetchFn(robotsUrl);
    const contentType = res.headers.get('content-type') ?? '';
    const text = await readResponseText(res);

    if (!res.ok) {
      return {
        findings: [
          siteFinding(
            robotsUrl,
            'missing-robots-txt',
            `robots.txt is missing or inaccessible (HTTP ${res.status})`,
          ),
        ],
        sitemapUrls: [],
      };
    }
    if (looksLikeHtml(text, contentType)) {
      return {
        findings: [
          siteFinding(
            robotsUrl,
            'invalid-robots-txt',
            'robots.txt returned HTML instead of a plain text robots.txt file',
            text.trim(),
          ),
        ],
        sitemapUrls: [],
      };
    }

    const sitemapUrls = text
      .split(/\r?\n/)
      .map((line) => line.match(/^\s*sitemap\s*:\s*(\S+)/i)?.[1])
      .filter((u): u is string => Boolean(u));
    return { findings: [], sitemapUrls };
  } catch (err) {
    return {
      findings: [
        siteFinding(
          robotsUrl,
          'missing-robots-txt',
          `Failed to fetch robots.txt: ${errorMessage(err)}`,
        ),
      ],
      sitemapUrls: [],
    };
  }
}

async function checkSitemap(
  sitemapUrl: string,
  fetchFn: FetchFn,
): Promise<Finding[]> {
  try {
    const res = await fetchFn(sitemapUrl);
    const contentType = res.headers.get('content-type') ?? '';
    const text = await readResponseText(res);

    if (!res.ok) {
      return [
        siteFinding(
          sitemapUrl,
          'missing-sitemap',
          `XML sitemap is missing or inaccessible (HTTP ${res.status})`,
        ),
      ];
    }
    if (!isValidXmlSitemap(text, contentType)) {
      return [
        siteFinding(
          sitemapUrl,
          'invalid-sitemap',
          'XML sitemap is invalid (missing <urlset> or <sitemapindex>, or returned HTML)',
          text.trim(),
        ),
      ];
    }
    return [];
  } catch (err) {
    return [
      siteFinding(
        sitemapUrl,
        'missing-sitemap',
        `Failed to fetch XML sitemap: ${errorMessage(err)}`,
      ),
    ];
  }
}

/**
 * Checks robots.txt and XML sitemap availability & validity for a site origin.
 */
export async function auditSiteFiles(
  origin: string,
  fetchFn: FetchFn = fetchWithTimeout,
): Promise<Finding[]> {
  const robots = await checkRobotsTxt(origin, fetchFn);
  const candidates =
    robots.sitemapUrls.length > 0
      ? [...new Set(robots.sitemapUrls)]
      : [`${origin}/sitemap.xml`];

  const findings = [...robots.findings];
  for (const sitemapUrl of candidates) {
    findings.push(...(await checkSitemap(sitemapUrl, fetchFn)));
  }
  return findings;
}
