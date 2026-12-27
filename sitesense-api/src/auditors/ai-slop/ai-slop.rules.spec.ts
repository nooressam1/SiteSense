import { describe, expect, it } from 'vitest';
import { auditPageAiSlop } from './ai-slop.rules.js';
import type { AiSlopDomData } from './ai-slop.extractor.js';

function cleanData(overrides: Partial<AiSlopDomData> = {}): AiSlopDomData {
  return {
    headingsText: ['Ship faster with clear audit reports'],
    bodyText: 'SiteSense crawls your site and surfaces concrete issues.',
    footerText: '© 2026 SiteSense',
    ctaLinks: [{ text: 'View Pricing', href: '/pricing', html: '<a href="/pricing">View Pricing</a>' }],
    generator: null,
    emojiHeadings: [],
    hasFavicon: true,
    hasOgImage: true,
    ...overrides,
  };
}

describe('auditPageAiSlop', () => {
  it('returns no findings for a clean page', () => {
    expect(
      auditPageAiSlop({ url: 'https://example.com', data: cleanData() }),
    ).toEqual([]);
  });

  it('flags AI cliché density as moderate (2-3) or serious (4+)', () => {
    const one = auditPageAiSlop({
      url: 'https://example.com',
      data: cleanData({ bodyText: 'This is a game-changer for teams.' }),
    });
    expect(one).toEqual([]);

    const two = auditPageAiSlop({
      url: 'https://example.com',
      data: cleanData({
        bodyText: 'Elevate your stack with a cutting-edge platform.',
      }),
    });
    expect(two).toHaveLength(1);
    expect(two[0]).toMatchObject({
      source: 'custom',
      ruleId: 'ai-cliche-copy',
      impact: 'moderate',
    });

    const four = auditPageAiSlop({
      url: 'https://example.com',
      data: cleanData({
        bodyText:
          'Elevate your team, unlock the power of next-level tools, and unleash your cutting-edge product.',
      }),
    });
    expect(four[0]).toMatchObject({
      ruleId: 'ai-cliche-copy',
      impact: 'serious',
    });
  });

  it('flags leftover placeholder content in body or footer', () => {
    const findings = auditPageAiSlop({
      url: 'https://example.com',
      data: cleanData({
        bodyText: 'Lorem ipsum dolor sit amet. Contact example@example.com.',
        footerText: '© 2026 Company Name',
      }),
    });
    expect(findings).toHaveLength(1);
    expect(findings[0]).toMatchObject({
      ruleId: 'placeholder-content',
      impact: 'serious',
    });
    expect(findings[0].html).toContain('Lorem ipsum');
    expect(findings[0].html).toContain('example@example.com');
  });

  it('flags dead CTA links as serious for generic CTAs and moderate otherwise', () => {
    const generic = auditPageAiSlop({
      url: 'https://example.com',
      data: cleanData({
        ctaLinks: [{ text: 'Get Started', href: '#', html: '<a href="#">Get Started</a>' }],
      }),
    });
    expect(generic[0]).toMatchObject({
      ruleId: 'dead-cta-links',
      impact: 'serious',
    });

    const custom = auditPageAiSlop({
      url: 'https://example.com',
      data: cleanData({
        ctaLinks: [{ text: 'Open Docs', href: 'javascript:void(0)', html: '<a href="javascript:void(0)">Open Docs</a>' }],
      }),
    });
    expect(custom[0]).toMatchObject({
      ruleId: 'dead-cta-links',
      impact: 'moderate',
    });
  });

  it('flags excessive emoji headings, missing favicon, and missing og:image', () => {
    const findings = auditPageAiSlop({
      url: 'https://example.com',
      data: cleanData({
        emojiHeadings: [
          { text: '🚀 Fast', html: '<h3>🚀 Fast</h3>' },
          { text: '✨ Clean', html: '<h3>✨ Clean</h3>' },
          { text: '🔒 Safe', html: '<h3>🔒 Safe</h3>' },
        ],
        hasFavicon: false,
        hasOgImage: false,
      }),
    });

    expect(findings.map((f) => f.ruleId)).toEqual([
      'excessive-emoji-headings',
      'missing-favicon',
      'missing-og-image',
    ]);
  });

  it('flags dead buttons, dead forms, overly verbose copy, and visual slop', () => {
    const findings = auditPageAiSlop({
      url: 'https://example.com',
      data: cleanData({
        deadButtons: [{ text: 'Submit', html: '<button type="button">Submit</button>' }],
        deadForms: [{ action: '#', html: '<form action="#"></form>' }],
        wordCount: 2800,
        longParagraphCount: 5,
        visualSlop: {
          purpleBlueGradients: 2,
          glassmorphismElements: 3,
          heavyGlowShadows: 3,
          neonOnDarkCards: 2,
          sampleHtml: '<div class="hero"></div>',
        },
      }),
    });

    expect(findings.map((f) => f.ruleId)).toEqual([
      'dead-buttons',
      'dead-form-action',
      'overly-verbose-copy',
      'ai-gradient-slop',
      'glassmorphism-overuse',
      'heavy-glow-shadows',
    ]);
  });
});
