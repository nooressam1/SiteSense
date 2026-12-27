/** Raw computed-style values for one element, collected in the browser. */
export interface StyleSample {
  backgroundImage: string;
  backdropFilter: string;
  backgroundColor: string;
  boxShadow: string;
  borderTopColor: string;
  html: string;
}

export interface VisualSlopSignals {
  purpleBlueGradients: number;
  glassmorphismElements: number;
  heavyGlowShadows: number;
  neonOnDarkCards: number;
  sampleHtml: string | null;
}

interface Rgba {
  r: number;
  g: number;
  b: number;
  a: number;
}

const RGB_RE = /rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)(?:\s*,\s*([\d.]+))?\s*\)/gi;

function parseRgb(color: string): Rgba | null {
  const m = [...color.matchAll(RGB_RE)][0];
  if (!m) return null;
  return {
    r: Number(m[1]),
    g: Number(m[2]),
    b: Number(m[3]),
    a: m[4] !== undefined ? Number(m[4]) : 1,
  };
}

function allRgb(value: string): Rgba[] {
  return [...value.matchAll(RGB_RE)].map((m) => ({
    r: Number(m[1]),
    g: Number(m[2]),
    b: Number(m[3]),
    a: m[4] !== undefined ? Number(m[4]) : 1,
  }));
}

export function hasPurpleBlueGradient(bgImage: string): boolean {
  if (!bgImage || bgImage === 'none' || !bgImage.includes('gradient(')) {
    return false;
  }
  const colors = allRgb(bgImage);
  if (colors.length < 2) return false;

  const hasPurple = colors.some(({ r, g, b }) => b > 140 && r > 90 && g < b);
  const hasBlue = colors.some(({ r, b }) => b > 150 && b - r > 40);
  return hasPurple && hasBlue;
}

export function analyzeBoxShadow(boxShadow: string): {
  heavy: boolean;
  coloredGlow: boolean;
} {
  if (!boxShadow || boxShadow === 'none') {
    return { heavy: false, coloredGlow: false };
  }
  const blurMatches = [
    ...boxShadow.matchAll(
      /-?\d+(?:\.\d+)?px\s+-?\d+(?:\.\d+)?px\s+(\d+(?:\.\d+)?)px/g,
    ),
  ];
  const maxBlur = blurMatches.reduce(
    (max, m) => Math.max(max, Number(m[1])),
    0,
  );
  const hasSaturatedShadow = allRgb(boxShadow).some(
    ({ r, g, b, a }) =>
      a >= 0.25 && Math.max(r, g, b) - Math.min(r, g, b) >= 60,
  );
  return {
    heavy: maxBlur >= 24,
    coloredGlow: maxBlur >= 16 && hasSaturatedShadow,
  };
}

/** Counts AI-template visual tells across the sampled elements. Pure. */
export function analyzeVisualStyles(samples: StyleSample[]): VisualSlopSignals {
  let purpleBlueGradients = 0;
  let glassmorphismElements = 0;
  let heavyGlowShadows = 0;
  let neonOnDarkCards = 0;
  let sampleHtml: string | null = null;

  for (const s of samples) {
    if (hasPurpleBlueGradient(s.backgroundImage)) {
      purpleBlueGradients++;
      sampleHtml ??= s.html;
    }

    const bg = parseRgb(s.backgroundColor);
    if (s.backdropFilter.includes('blur(') && bg && bg.a > 0 && bg.a < 0.9) {
      glassmorphismElements++;
      sampleHtml ??= s.html;
    }

    const shadow = analyzeBoxShadow(s.boxShadow);
    if (shadow.heavy || shadow.coloredGlow) {
      heavyGlowShadows++;
      sampleHtml ??= s.html;
    }

    if (bg && bg.a >= 0.8) {
      const luminance = 0.2126 * bg.r + 0.7152 * bg.g + 0.0722 * bg.b;
      const border = parseRgb(s.borderTopColor);
      const borderSpread = border
        ? Math.max(border.r, border.g, border.b) -
          Math.min(border.r, border.g, border.b)
        : 0;
      if (luminance < 45 && (shadow.coloredGlow || borderSpread >= 80)) {
        neonOnDarkCards++;
        sampleHtml ??= s.html;
      }
    }
  }

  return {
    purpleBlueGradients,
    glassmorphismElements,
    heavyGlowShadows,
    neonOnDarkCards,
    sampleHtml,
  };
}
