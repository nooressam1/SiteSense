import type { Page } from 'playwright';
import { StyleSample, VisualSlopSignals } from './visual-heuristics.js';
import { analyzeVisualStyles } from './visual-heuristics.js';

export type { VisualSlopSignals };

export interface AiSlopDomData {
  headingsText: string[];
  bodyText: string;
  ctaLinks: { text: string; href: string; html: string }[];
  footerText: string;
  generator: string | null;
  hasFavicon: boolean;
  hasOgImage: boolean;
  emojiHeadings: { text: string; html: string }[];
  wordCount?: number;
  longParagraphCount?: number;
  deadButtons?: { text: string; html: string }[];
  deadForms?: { action: string; html: string }[];
  visualSlop?: VisualSlopSignals;
}

type ContentSignals = Omit<
  AiSlopDomData,
  'deadButtons' | 'deadForms' | 'visualSlop'
>;
type InteractiveSignals = Required<
  Pick<AiSlopDomData, 'deadButtons' | 'deadForms'>
>;

/**
 * NOTE: callbacks passed to `page.evaluate` are serialized and run in the
 * browser, so they cannot reference anything from this module's scope.
 */

/** Copy, structure and metadata signals. */
function extractContent(page: Page): Promise<ContentSignals> {
  return page.evaluate(() => {
    const headingsText = [...document.querySelectorAll('h1, h2, h3')]
      .map((h) => (h.textContent ?? '').trim())
      .filter(Boolean);

    const rawBodyText = document.body?.innerText ?? '';
    const wordCount = rawBodyText.trim()
      ? rawBodyText.trim().split(/\s+/).length
      : 0;

    const longParagraphCount = [...document.querySelectorAll('p')].filter(
      (p) => {
        const text = (p.innerText ?? '').trim();
        return text ? text.split(/\s+/).length > 90 : false;
      },
    ).length;

    const ctaLinks = [...document.querySelectorAll('a[href], button')].map(
      (el) => ({
        text: (el.textContent ?? '').trim().slice(0, 80),
        href: el.getAttribute('href') ?? '',
        html: el.outerHTML.slice(0, 300),
      }),
    );

    const footerText = (
      document.querySelector('footer')?.innerText ?? ''
    )
      .trim()
      .slice(0, 1000);

    const generator =
      document
        .querySelector('meta[name="generator" i]')
        ?.getAttribute('content') ?? null;

    const hasFavicon = Boolean(
      document.querySelector('link[rel*="icon" i][href]'),
    );

    const ogImageContent =
      document
        .querySelector('meta[property="og:image" i]')
        ?.getAttribute('content') ?? '';

    const emojiRegex = /\p{Extended_Pictographic}/u;
    const emojiHeadings = [...document.querySelectorAll('h2, h3, h4')]
      .filter((h) => emojiRegex.test(h.textContent ?? ''))
      .map((h) => ({
        text: (h.textContent ?? '').trim().slice(0, 120),
        html: h.outerHTML.slice(0, 300),
      }));

    return {
      headingsText,
      bodyText: rawBodyText.slice(0, 15000),
      ctaLinks,
      footerText,
      generator,
      hasFavicon,
      hasOgImage: ogImageContent.trim().length > 0,
      emojiHeadings,
      wordCount,
      longParagraphCount,
    };
  });
}

/** Buttons and forms that look interactive but aren't wired to anything. */
function extractInteractive(page: Page): Promise<InteractiveSignals> {
  return page.evaluate(() => {
    const deadButtons = [...document.querySelectorAll('button')]
      .filter((btn) => {
        const type = (btn.getAttribute('type') ?? '').toLowerCase();
        const inForm = Boolean(btn.closest('form'));
        const isSubmit = inForm && (type === '' || type === 'submit');
        if (isSubmit) return false;

        const hasLabel = (btn.textContent ?? '').trim().length > 0;
        const hasInlineHandler = btn.hasAttribute('onclick');
        const hasInteractiveAttr =
          btn.hasAttribute('aria-controls') ||
          btn.hasAttribute('aria-expanded') ||
          btn.hasAttribute('data-action') ||
          btn.hasAttribute('data-bs-toggle') ||
          btn.hasAttribute('data-toggle');

        return (
          (btn.disabled && hasLabel) ||
          (!hasInlineHandler &&
            !hasInteractiveAttr &&
            type === 'button' &&
            hasLabel &&
            !inForm)
        );
      })
      .slice(0, 10)
      .map((btn) => ({
        text: (btn.textContent ?? '').trim().slice(0, 80),
        html: btn.outerHTML.slice(0, 300),
      }));

    const deadForms = [...document.querySelectorAll('form')]
      .filter((form) => {
        const action = (form.getAttribute('action') ?? '').trim();
        return (action === '' || action === '#') && !form.hasAttribute('onsubmit');
      })
      .slice(0, 10)
      .map((form) => ({
        action: (form.getAttribute('action') ?? '').trim(),
        html: form.outerHTML.slice(0, 300),
      }));

    return { deadButtons, deadForms };
  });
}

/** Raw computed styles for key layout/interactive elements (analysed in Node). */
function extractStyleSamples(page: Page): Promise<StyleSample[]> {
  return page.evaluate(() => {
    const candidates = [
      ...document.querySelectorAll(
        'header, main, section, article, div, a, button, h1, h2',
      ),
    ].slice(0, 150);

    const samples: {
      backgroundImage: string;
      backdropFilter: string;
      backgroundColor: string;
      boxShadow: string;
      borderTopColor: string;
      html: string;
    }[] = [];

    for (const el of candidates) {
      const style = window.getComputedStyle(el);
      if (style.display === 'none' || style.visibility === 'hidden') continue;

      samples.push({
        backgroundImage: style.backgroundImage,
        backdropFilter:
          style.backdropFilter ||
          (style as CSSStyleDeclaration & { webkitBackdropFilter?: string })
            .webkitBackdropFilter ||
          '',
        backgroundColor: style.backgroundColor,
        boxShadow: style.boxShadow,
        borderTopColor: style.borderTopColor,
        html: el.outerHTML.slice(0, 300),
      });
    }
    return samples;
  });
}

/**
 * Extracts raw content, CTA, interactive, and visual-style signals from the
 * loaded Playwright page.
 */
export async function extractAiSlopData(page: Page): Promise<AiSlopDomData> {
  const [content, interactive, styleSamples] = await Promise.all([
    extractContent(page),
    extractInteractive(page),
    extractStyleSamples(page),
  ]);

  return {
    ...content,
    ...interactive,
    visualSlop: analyzeVisualStyles(styleSamples),
  };
}
