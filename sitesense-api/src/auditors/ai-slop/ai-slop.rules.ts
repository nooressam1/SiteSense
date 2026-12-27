import { Finding, Severity } from '../../scans/audit.types.js';
import { makeFinding } from '../../scans/finding.factory.js';
import { AiSlopDomData } from './ai-slop.extractor.js';

const AI_CLICHE_PHRASES = [
  'elevate your',
  'unlock the power',
  'unlock your',
  "in today's fast-paced world",
  'seamless experience',
  'seamlessly integrate',
  'revolutionize your',
  'cutting-edge',
  'game-changer',
  'unleash your',
  'delve into',
  'digital tapestry',
  'empower your',
  'next-level',
  'transform your workflow',
  'supercharge your',
  'streamline your',
  'tailored solutions',
  'harness the power',
];

const PLACEHOLDER_PATTERNS: { label: string; regex: RegExp }[] = [
  { label: 'Lorem ipsum', regex: /\blorem ipsum\b/i },
  { label: 'Template bracket placeholder', regex: /\[your [a-z\s]{2,25}\]/i },
  { label: 'example@example.com', regex: /example@example\.com/i },
  { label: 'Acme Corp', regex: /\bacme\s+(corp|inc|co)\b/i },
  { label: 'Generic Company Name footer', regex: /©\s*\d{4}\s*(company name|your company|brand name)/i },
  { label: 'TODO/TBD marker', regex: /\b(TODO|TBD)\b/ },
  { label: 'Fake 555 phone number', regex: /\(555\)\s*\d{3}[-.\s]\d{4}/ },
  { label: 'John/Jane Doe placeholder', regex: /\b(john|jane)\s+doe\b/i },
];

const GENERIC_CTA_TEXT = /^(get started|learn more|start free|try now|read more|sign up)$/i;

/** A single rule: inspects extracted DOM signals, returns zero or more findings. */
type Rule = (data: AiSlopDomData, url: string) => Finding[];

interface FindingInput {
  ruleId: string;
  category: 'design' | 'usability';
  impact: Severity;
  help: string;
  selector?: string | null;
  html?: string;
}

const finding = (url: string, input: FindingInput): Finding[] => [
  makeFinding({ pageUrl: url, source: 'custom', ...input }),
];

const clicheCopyRule: Rule = (data, url) => {
  const text = `${data.headingsText.join(' ')} ${data.bodyText}`.toLowerCase();
  const matched = AI_CLICHE_PHRASES.filter((p) => text.includes(p));
  if (matched.length < 2) return [];
  return finding(url, {
    ruleId: 'ai-cliche-copy',
    category: 'design',
    impact: matched.length >= 4 ? 'serious' : 'moderate',
    help: `Page contains ${matched.length} common AI-generated copy clichés (${matched.slice(0, 4).join(', ')}). Replace generic buzzwords with specific product outcomes, numbers, or customer language.`,
    selector: 'main, body',
    html: matched.join(', '),
  });
};

const placeholderContentRule: Rule = (data, url) => {
  const text = `${data.bodyText}\n${data.footerText}`;
  const matched = PLACEHOLDER_PATTERNS.filter((p) => p.regex.test(text)).map(
    (p) => p.label,
  );
  if (matched.length === 0) return [];
  return finding(url, {
    ruleId: 'placeholder-content',
    category: 'usability',
    impact: 'serious',
    help: `Leftover template/placeholder content detected (${matched.join(', ')}). Replace all dummy copy and brand placeholders before publishing.`,
    selector: 'body',
    html: matched.join(', '),
  });
};

const deadCtaRule: Rule = (data, url) => {
  const dead = data.ctaLinks.filter((link) => {
    const href = link.href.trim();
    return (href === '#' || href.startsWith('javascript:')) && link.text.length > 0;
  });
  if (dead.length === 0) return [];
  const hasGeneric = dead.some((d) => GENERIC_CTA_TEXT.test(d.text));
  return finding(url, {
    ruleId: 'dead-cta-links',
    category: 'usability',
    impact: hasGeneric ? 'serious' : 'moderate',
    help: `Found ${dead.length} link(s) pointing to "#" or "javascript:" (e.g. "${dead[0].text}"). Wire every CTA to a real route, modal, or form.`,
    selector: 'a[href="#"]',
    html: dead[0].html,
  });
};

const deadButtonRule: Rule = (data, url) => {
  const dead = data.deadButtons ?? [];
  if (dead.length === 0) return [];
  return finding(url, {
    ruleId: 'dead-buttons',
    category: 'usability',
    impact: 'moderate',
    help: `Found ${dead.length} button(s) that appear unwired or disabled (e.g. "${dead[0].text}"). Ensure every visible button triggers a real action or remove unused buttons.`,
    selector: 'button',
    html: dead[0].html,
  });
};

const deadFormRule: Rule = (data, url) => {
  const dead = data.deadForms ?? [];
  if (dead.length === 0) return [];
  return finding(url, {
    ruleId: 'dead-form-action',
    category: 'usability',
    impact: 'serious',
    help: `Found ${dead.length} form(s) with no action URL or submit handler (action="${dead[0].action || '(empty)'}"). Connect forms to a real backend endpoint or client-side handler.`,
    selector: 'form',
    html: dead[0].html,
  });
};

const emojiHeadingsRule: Rule = (data, url) => {
  if (data.emojiHeadings.length < 3) return [];
  return finding(url, {
    ruleId: 'excessive-emoji-headings',
    category: 'design',
    impact: 'minor',
    help: `Found ${data.emojiHeadings.length} headings decorated with emojis (e.g. "${data.emojiHeadings[0].text}"). Consider using a consistent custom icon set instead of default emojis for a more intentional brand feel.`,
    selector: 'h2, h3, h4',
    html: data.emojiHeadings[0].html,
  });
};

const missingFaviconRule: Rule = (data, url) =>
  data.hasFavicon
    ? []
    : finding(url, {
      ruleId: 'missing-favicon',
      category: 'design',
      impact: 'minor',
      help: 'Page is missing a custom favicon (<link rel="icon">), which makes the site look like an unfinished template in browser tabs.',
      selector: 'head',
    });

const missingOgImageRule: Rule = (data, url) =>
  data.hasOgImage
    ? []
    : finding(url, {
      ruleId: 'missing-og-image',
      category: 'design',
      impact: 'minor',
      help: 'Page is missing an og:image meta tag, so shared links on Slack/LinkedIn/X will lack a branded preview card.',
      selector: 'head',
    });

const verboseCopyRule: Rule = (data, url) => {
  const words = data.wordCount ?? 0;
  const longParagraphs = data.longParagraphCount ?? 0;
  if (words <= 2500 && longParagraphs < 4) return [];
  return finding(url, {
    ruleId: 'overly-verbose-copy',
    category: 'design',
    impact: 'moderate',
    help: `Page copy appears overly verbose (${words} words, ${longParagraphs} long paragraph(s) over 90 words). Tighten copy into scannable bullets and concise value propositions.`,
    selector: 'main, body',
  });
};

const gradientRule: Rule = (data, url) => {
  const v = data.visualSlop;
  if (!v || v.purpleBlueGradients < 2) return [];
  return finding(url, {
    ruleId: 'ai-gradient-slop',
    category: 'design',
    impact: 'minor',
    help: `Detected ${v.purpleBlueGradients} elements using purple-to-blue gradients, a common AI-generated template cliché. Consider a more distinctive, brand-specific color palette.`,
    selector: 'section, button, h1',
    html: v.sampleHtml ?? '',
  });
};

const glassmorphismRule: Rule = (data, url) => {
  const v = data.visualSlop;
  if (!v || v.glassmorphismElements < 3) return [];
  return finding(url, {
    ruleId: 'glassmorphism-overuse',
    category: 'design',
    impact: 'minor',
    help: `Detected ${v.glassmorphismElements} glassmorphism (blur + translucent background) elements. Overusing frosted-glass cards can hurt readability and feel template-driven.`,
    selector: 'section, div',
    html: v.sampleHtml ?? '',
  });
};

const heavyShadowRule: Rule = (data, url) => {
  const v = data.visualSlop;
  if (!v || (v.heavyGlowShadows < 3 && v.neonOnDarkCards < 2)) return [];
  return finding(url, {
    ruleId: 'heavy-glow-shadows',
    category: 'design',
    impact: 'minor',
    help: `Detected ${v.heavyGlowShadows} heavy/glow box-shadows and ${v.neonOnDarkCards} neon-on-dark card(s). Reduce heavy glows and use subtle elevation for cleaner visual hierarchy.`,
    selector: 'button, div, section',
    html: v.sampleHtml ?? '',
  });
};

const RULES: Rule[] = [
  clicheCopyRule,
  placeholderContentRule,
  deadCtaRule,
  deadButtonRule,
  deadFormRule,
  emojiHeadingsRule,
  missingFaviconRule,
  missingOgImageRule,
  verboseCopyRule,
  gradientRule,
  glassmorphismRule,
  heavyShadowRule,
];

/**
 * Evaluates extracted DOM signals for AI-template / unfinished-boilerplate issues.
 */
export function auditPageAiSlop(params: {
  url: string;
  data: AiSlopDomData;
}): Finding[] {
  return RULES.flatMap((rule) => rule(params.data, params.url));
}
