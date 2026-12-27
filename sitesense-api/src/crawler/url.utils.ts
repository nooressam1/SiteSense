const NON_HTML_EXT_RE =
  /\.(?:png|jpe?g|gif|webp|svg|avif|ico|bmp|tiff?|pdf|zip|rar|7z|tar|gz|mp4|webm|mov|avi|mp3|wav|ogg|css|mjs|cjs|js|json|xml|rss|atom|woff2?|ttf|otf|eot)$/i;

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isAssetUrl(urlStr: string): boolean {
  try {
    return NON_HTML_EXT_RE.test(new URL(urlStr).pathname);
  } catch {
    return false;
  }
}

/** Resolves and canonicalises a URL (no hash, no trailing slash). Null if not http(s). */
export function normalize(raw: string, base?: string): string | null {
  try {
    const u = new URL(raw, base);
    if (!['http:', 'https:'].includes(u.protocol)) return null;
    u.hash = '';
    if (u.pathname.length > 1 && u.pathname.endsWith('/')) {
      u.pathname = u.pathname.slice(0, -1);
    }
    return u.href;
  } catch {
    return null;
  }
}

/** Replaces id-like path segments so similar pages share a template. */
export function templateKey(urlStr: string): string {
  const segments = new URL(urlStr).pathname
    .split('/')
    .filter(Boolean)
    .map((seg) => {
      if (/^\d+$/.test(seg)) return ':id';
      if (UUID_RE.test(seg)) return ':uuid';
      if (/^[0-9a-f]{16,}$/i.test(seg)) return ':hash';
      return seg;
    });
  return '/' + segments.join('/');
}

/** Groups sibling URLs (same parent path) to cap how many of each get crawled. */
export function crawlPatternKey(urlStr: string): string {
  const segments = new URL(urlStr).pathname.split('/').filter(Boolean);
  if (segments.length >= 2) {
    return '/' + segments.slice(0, -1).join('/') + '/*';
  }
  return '/' + segments.join('/');
}
