import { CrawledPage } from './audit.types.js';

/** A page that loaded successfully (2xx), wasn't redirected, and is HTML. */
export function isSuccessfulHtmlPage(p: CrawledPage): boolean {
  return (
    !p.error &&
    !p.skippedReason &&
    !p.redirectedTo &&
    typeof p.status === 'number' &&
    p.status >= 200 &&
    p.status < 300 &&
    (p.contentType ?? '').includes('text/html')
  );
}