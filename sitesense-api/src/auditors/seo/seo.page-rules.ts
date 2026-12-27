import { Finding, Severity } from '../../scans/audit.types.js';
import { makeFinding } from '../../scans/finding.factory.js';
import { SeoDomData } from './seo.extractor.js';

const PROBLEMATIC_ROBOTS_DIRECTIVES = new Set(['noindex', 'nofollow', 'none']);

function isValidAbsoluteHttpUrl(value: string): boolean {
  if (!value || !value.trim()) return false;
  try {
    const u = new URL(value.trim());
    return u.protocol === 'http:' || u.protocol === 'https:';
  } catch {
    return false;
  }
}

function parseDirectives(raw: string | null | undefined): string[] {
  return (raw ?? '')
    .toLowerCase()
    .split(/[\s,]+/)
    .map((d) => d.trim())
    .filter(Boolean);
}

const restrictiveSeverity = (flagged: string[]): Severity =>
  flagged.includes('noindex') || flagged.includes('none')
    ? 'serious'
    : 'moderate';

interface FindingInput {
  ruleId: string;
  impact: Severity;
  help: string;
  selector?: string | null;
  html?: string;
}

/** A single rule: inspects extracted SEO data, returns zero or more findings. */
type Rule = (data: SeoDomData, url: string) => Finding[];

const seoFinding = (url: string, input: FindingInput): Finding =>
  makeFinding({ pageUrl: url, source: 'seo', ...input });

const titleRule: Rule = (data, url) =>
  data.title?.trim()
    ? []
    : [
        seoFinding(url, {
          ruleId: 'missing-title',
          impact: 'serious',
          help: 'Page is missing a non-empty <title> element',
          selector: 'head > title',
        }),
      ];

const metaDescriptionRule: Rule = (data, url) => {
  const all = data.metaDescriptions ?? [];
  if (all.some((m) => m.content.trim())) return [];
  return [
    seoFinding(url, {
      ruleId: 'missing-meta-description',
      impact: 'moderate',
      help: 'Page is missing a non-empty meta description',
      selector: 'meta[name="description"]',
      html: all[0]?.html ?? '',
    }),
  ];
};

const canonicalRule: Rule = (data, url) => {
  const canonicals = data.canonicals ?? [];
  if (canonicals.length === 0) {
    return [
      seoFinding(url, {
        ruleId: 'missing-canonical',
        impact: 'moderate',
        help: 'Page is missing a canonical <link> element',
        selector: 'link[rel="canonical"]',
      }),
    ];
  }

  const findings: Finding[] = [];
  if (canonicals.length > 1) {
    findings.push(
      seoFinding(url, {
        ruleId: 'multiple-canonicals',
        impact: 'serious',
        help: `Page has ${canonicals.length} canonical link tags (expected 1)`,
        selector: 'link[rel="canonical"]',
        html: canonicals.map((c) => c.html).join(' '),
      }),
    );
  }
  for (const c of canonicals) {
    if (isValidAbsoluteHttpUrl(c.href)) continue;
    findings.push(
      seoFinding(url, {
        ruleId: 'invalid-canonical',
        impact: 'serious',
        help: `Canonical URL is missing or not a valid absolute HTTP(S) URL: "${c.href}"`,
        selector: 'link[rel="canonical"]',
        html: c.html,
      }),
    );
  }
  return findings;
};

const h1Rule: Rule = (data, url) => {
  const h1s = (data.headings ?? []).filter((h) => h.level === 1);
  if (h1s.length === 0) {
    return [
      seoFinding(url, {
        ruleId: 'missing-h1',
        impact: 'moderate',
        help: 'Page is missing an <h1> heading',
        selector: 'h1',
      }),
    ];
  }
  if (h1s.length > 1) {
    return [
      seoFinding(url, {
        ruleId: 'multiple-h1',
        impact: 'moderate',
        help: `Page has ${h1s.length} <h1> headings (recommended: 1)`,
        selector: 'h1',
        html: h1s.map((h) => h.html).join(' '),
      }),
    ];
  }
  return [];
};

const headingHierarchyRule: Rule = (data, url) => {
  const headings = data.headings ?? [];
  if (headings.length === 0) return [];

  const findings: Finding[] = [];
  if (headings[0].level !== 1) {
    findings.push(
      seoFinding(url, {
        ruleId: 'heading-hierarchy',
        impact: 'minor',
        help: `First heading on the page is <h${headings[0].level}> instead of <h1>`,
        selector: headings[0].selector,
        html: headings[0].html,
      }),
    );
  }
  for (let i = 1; i < headings.length; i++) {
    const prev = headings[i - 1];
    const curr = headings[i];
    if (curr.level - prev.level <= 1) continue;
    findings.push(
      seoFinding(url, {
        ruleId: 'heading-hierarchy',
        impact: 'minor',
        help: `Heading level skipped from <h${prev.level}> to <h${curr.level}>`,
        selector: curr.selector,
        html: curr.html,
      }),
    );
  }
  return findings;
};

const imageAltRule: Rule = (data, url) =>
  (data.images ?? []).flatMap((img) => {
    if (!img.hasAlt) {
      return [
        seoFinding(url, {
          ruleId: 'missing-image-alt',
          impact: 'serious',
          help: 'Image is missing an alt attribute',
          selector: img.selector,
          html: img.html,
        }),
      ];
    }
    if (!img.decorative && img.alt.trim() === '') {
      return [
        seoFinding(url, {
          ruleId: 'empty-image-alt',
          impact: 'minor',
          help: 'Image has empty alt text (add descriptive alt text or mark decorative with aria-hidden="true" / role="presentation")',
          selector: img.selector,
          html: img.html,
        }),
      ];
    }
    return [];
  });

const htmlLangRule: Rule = (data, url) =>
  data.htmlLang?.trim()
    ? []
    : [
        seoFinding(url, {
          ruleId: 'missing-html-lang',
          impact: 'moderate',
          help: '<html> element is missing a non-empty lang attribute',
          selector: 'html',
        }),
      ];

const robotsRule: Rule = (data, url) => {
  const findings: Finding[] = [];
  const allDirectives = new Set<string>();

  for (const rm of data.robotsMeta ?? []) {
    const directives = parseDirectives(rm.content);
    if (directives.length === 0) {
      findings.push(
        seoFinding(url, {
          ruleId: 'robots-meta-issue',
          impact: 'minor',
          help: `<meta name="${rm.name}"> has an empty content attribute`,
          selector: `meta[name="${rm.name}"]`,
          html: rm.html,
        }),
      );
      continue;
    }
    directives.forEach((d) => allDirectives.add(d));

    const flagged = directives.filter((d) =>
      PROBLEMATIC_ROBOTS_DIRECTIVES.has(d),
    );
    if (flagged.length > 0) {
      findings.push(
        seoFinding(url, {
          ruleId: 'robots-meta-issue',
          impact: restrictiveSeverity(flagged),
          help: `Page has restrictive <meta name="${rm.name}"> directive(s): ${flagged.join(', ')}`,
          selector: `meta[name="${rm.name}"]`,
          html: rm.html,
        }),
      );
    }
  }

  if (data.xRobotsTag) {
    const headerDirectives = parseDirectives(data.xRobotsTag);
    headerDirectives.forEach((d) => allDirectives.add(d));
    const flagged = headerDirectives.filter((d) =>
      PROBLEMATIC_ROBOTS_DIRECTIVES.has(d),
    );
    if (flagged.length > 0) {
      findings.push(
        seoFinding(url, {
          ruleId: 'robots-meta-issue',
          impact: restrictiveSeverity(flagged),
          help: `Page has restrictive X-Robots-Tag header directive(s): ${flagged.join(', ')}`,
          selector: null,
          html: `X-Robots-Tag: ${data.xRobotsTag}`,
        }),
      );
    }
  }

  const conflicting =
    (allDirectives.has('index') && allDirectives.has('noindex')) ||
    (allDirectives.has('follow') && allDirectives.has('nofollow'));
  if (conflicting) {
    findings.push(
      seoFinding(url, {
        ruleId: 'robots-meta-issue',
        impact: 'moderate',
        help: 'Page has conflicting robots directives (e.g. both index and noindex, or follow and nofollow)',
        selector: 'meta[name="robots"]',
      }),
    );
  }
  return findings;
};

const RULES: Rule[] = [
  titleRule,
  metaDescriptionRule,
  canonicalRule,
  h1Rule,
  headingHierarchyRule,
  imageAltRule,
  htmlLangRule,
  robotsRule,
];

/**
 * Runs per-page SEO checks and returns findings in the shared finding format.
 */
export function auditPageSeo(params: {
  url: string;
  status?: number;
  seoData?: SeoDomData;
}): Finding[] {
  const { url, status, seoData } = params;

  // A failed page can't be inspected further, so this short-circuits all rules.
  if (typeof status !== 'number' || status >= 400) {
    return [
      seoFinding(url, {
        ruleId: 'http-status-error',
        impact:
          typeof status === 'number' && status >= 500 ? 'critical' : 'serious',
        help: `Page returned HTTP status ${status ?? 'unknown'}`,
      }),
    ];
  }

  if (!seoData) return [];
  return RULES.flatMap((rule) => rule(seoData, url));
}
