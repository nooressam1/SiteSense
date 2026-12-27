import type { Page, Response } from 'playwright';

export interface SeoDomData {
  title: string;
  metaDescriptions: { content: string; html: string }[];
  canonicals: { href: string; html: string }[];
  headings: { level: number; text: string; selector: string; html: string }[];
  images: {
    hasAlt: boolean;
    alt: string;
    decorative: boolean;
    selector: string;
    html: string;
  }[];
  htmlLang: string | null;
  robotsMeta: { name: string; content: string; html: string }[];
  xRobotsTag: string | null;
}

/**
 * Extracts raw SEO signals from the currently loaded Playwright page.
 */
export async function extractSeoData(
  page: Page,
  response: Response | null,
): Promise<SeoDomData> {
  const dom = await page.evaluate(() => {
    const cssPath = (el: Element | null): string => {
      if (!el || el.nodeType !== 1) return '';
      if (el.id) return `#${el.id}`;
      const tag = el.tagName.toLowerCase();
      const cls =
        typeof el.className === 'string'
          ? el.className
            .trim()
            .split(/\s+/)
            .filter(Boolean)
            .slice(0, 2)
            .map((c) => `.${c}`)
            .join('')
          : '';
      return `${tag}${cls}`;
    };

    const title = document.title ?? '';

    const metaDescriptions = [...document.querySelectorAll('meta[name]')]
      .filter(
        (m) => (m.getAttribute('name') ?? '').toLowerCase() === 'description',
      )
      .map((m) => ({
        content: m.getAttribute('content') ?? '',
        html: m.outerHTML.slice(0, 300),
      }));

    const canonicals = [...document.querySelectorAll('link[rel]')]
      .filter((l) =>
        (l.getAttribute('rel') ?? '')
          .toLowerCase()
          .split(/\s+/)
          .includes('canonical'),
      )
      .map((l) => ({
        href: l.getAttribute('href') ?? '',
        html: l.outerHTML.slice(0, 300),
      }));

    const headings = [
      ...document.querySelectorAll('h1, h2, h3, h4, h5, h6'),
    ].map((h) => ({
      level: Number(h.tagName.slice(1)),
      text: (h.textContent ?? '').trim(),
      selector: cssPath(h),
      html: h.outerHTML.slice(0, 300),
    }));

    const images = [...document.querySelectorAll('img')].map((img) => {
      const role = (img.getAttribute('role') ?? '').toLowerCase();
      const decorative =
        img.getAttribute('aria-hidden') === 'true' ||
        role === 'presentation' ||
        role === 'none';
      return {
        hasAlt: img.hasAttribute('alt'),
        alt: img.getAttribute('alt') ?? '',
        decorative,
        selector: cssPath(img),
        html: img.outerHTML.slice(0, 300),
      };
    });

    const htmlLang = document.documentElement.getAttribute('lang');

    const robotsMeta = [...document.querySelectorAll('meta[name]')]
      .filter((m) => {
        const name = (m.getAttribute('name') ?? '').toLowerCase();
        return name === 'robots' || name === 'googlebot';
      })
      .map((m) => ({
        name: (m.getAttribute('name') ?? '').toLowerCase(),
        content: m.getAttribute('content') ?? '',
        html: m.outerHTML.slice(0, 300),
      }));

    return {
      title,
      metaDescriptions,
      canonicals,
      headings,
      images,
      htmlLang,
      robotsMeta,
    };
  });

  const xRobotsTag = response?.headers()?.['x-robots-tag'] ?? null;
  return { ...dom, xRobotsTag };
}
