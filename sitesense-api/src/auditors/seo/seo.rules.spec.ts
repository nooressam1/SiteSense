import { describe, expect, it } from 'vitest';
import { auditPageSeo } from './seo.page-rules.js';
import { auditCrawlSeo } from './seo.site-rules.js';
import { isValidXmlSitemap } from './seo.site-files.js';
import type { SeoDomData } from './seo.extractor.js';

function healthySeoData(overrides: Partial<SeoDomData> = {}): SeoDomData {
  return {
    title: 'SiteSense — Website Audits',
    metaDescriptions: [
      {
        content: 'Automated accessibility, SEO, and performance audits.',
        html: '<meta name="description" content="Automated accessibility, SEO, and performance audits.">',
      },
    ],
    canonicals: [
      {
        href: 'https://example.com/',
        html: '<link rel="canonical" href="https://example.com/">',
      },
    ],
    headings: [
      { level: 1, text: 'SiteSense', selector: 'h1', html: '<h1>SiteSense</h1>' },
      { level: 2, text: 'Features', selector: 'h2', html: '<h2>Features</h2>' },
    ],
    images: [
      {
        hasAlt: true,
        alt: 'Dashboard preview',
        decorative: false,
        selector: 'img',
        html: '<img src="/dash.png" alt="Dashboard preview">',
      },
    ],
    htmlLang: 'en',
    robotsMeta: [],
    xRobotsTag: '',
    ...overrides,
  };
}

describe('auditPageSeo', () => {
  it('returns no findings for a healthy 200 page', () => {
    expect(
      auditPageSeo({
        url: 'https://example.com/',
        status: 200,
        seoData: healthySeoData(),
      }),
    ).toEqual([]);
  });

  it('flags 4xx as serious and 5xx as critical and stops early', () => {
    const notFound = auditPageSeo({ url: 'https://example.com/missing', status: 404 });
    expect(notFound).toHaveLength(1);
    expect(notFound[0]).toMatchObject({
      ruleId: 'http-status-error',
      impact: 'serious',
    });

    const serverErr = auditPageSeo({ url: 'https://example.com/boom', status: 502 });
    expect(serverErr[0]).toMatchObject({
      ruleId: 'http-status-error',
      impact: 'critical',
    });
  });

  it('detects missing core metadata, invalid canonical, heading skips, and image alt issues', () => {
    const findings = auditPageSeo({
      url: 'https://example.com/',
      status: 200,
      seoData: healthySeoData({
        title: '   ',
        metaDescriptions: [],
        canonicals: [{ href: '/relative', html: '<link rel="canonical" href="/relative">' }],
        headings: [
          { level: 1, text: 'Main', selector: 'h1', html: '<h1>Main</h1>' },
          { level: 3, text: 'Skipped', selector: 'h3', html: '<h3>Skipped</h3>' },
        ],
        images: [
          { hasAlt: false, alt: '', decorative: false, selector: 'img.a', html: '<img class="a">' },
          { hasAlt: true, alt: '  ', decorative: false, selector: 'img.b', html: '<img class="b" alt="  ">' },
        ],
        htmlLang: '',
      }),
    });

    const ruleIds = findings.map((f) => f.ruleId);
    expect(ruleIds).toContain('missing-title');
    expect(ruleIds).toContain('missing-meta-description');
    expect(ruleIds).toContain('invalid-canonical');
    expect(ruleIds).toContain('heading-hierarchy');
    expect(ruleIds).toContain('missing-image-alt');
    expect(ruleIds).toContain('empty-image-alt');
    expect(ruleIds).toContain('missing-html-lang');
  });

  it('detects restrictive and conflicting robots directives', () => {
    const findings = auditPageSeo({
      url: 'https://example.com/',
      status: 200,
      seoData: healthySeoData({
        robotsMeta: [
          {
            name: 'robots',
            content: 'index, noindex',
            html: '<meta name="robots" content="index, noindex">',
          },
        ],
      }),
    });

    expect(findings.filter((f) => f.ruleId === 'robots-meta-issue')).toHaveLength(2);
  });
});

describe('auditCrawlSeo & isValidXmlSitemap', () => {
  it('flags broken internal links and duplicate titles/descriptions', () => {
    const pages = [
      {
        url: 'https://example.com/',
        depth: 0,
        template: 'home',
        status: 200,
        contentType: 'text/html',
        title: 'Home',
        metaDescription: 'Same desc',
      },
      {
        url: 'https://example.com/about',
        depth: 1,
        template: 'page',
        status: 200,
        contentType: 'text/html',
        title: 'home',
        metaDescription: 'same desc',
      },
      {
        url: 'https://example.com/404',
        depth: 1,
        template: 'page',
        status: 404,
      },
    ];
    const inlinks = new Map([
      ['https://example.com/404', new Set(['https://example.com/'])],
    ]);

    const findings = auditCrawlSeo({
      origin: 'https://example.com',
      pages,
      inlinks,
    });

    expect(findings.map((f) => f.ruleId)).toEqual([
      'broken-internal-link',
      'duplicate-title',
      'duplicate-meta-description',
    ]);
  });

  it('validates XML sitemaps and rejects HTML or empty bodies', () => {
    expect(
      isValidXmlSitemap('<urlset><url><loc>https://example.com/</loc></url></urlset>', 'application/xml'),
    ).toBe(true);
    expect(
      isValidXmlSitemap('<sitemapindex><sitemap></sitemap></sitemapindex>'),
    ).toBe(true);
    expect(isValidXmlSitemap('<!doctype html><html><body>404</body></html>', 'text/html')).toBe(false);
    expect(isValidXmlSitemap('')).toBe(false);
  });
});
