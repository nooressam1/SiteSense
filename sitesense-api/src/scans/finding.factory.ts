import { Finding } from './audit.types.js';

const MAX_HTML_LEN = 300;

/** Single place that builds a Finding and enforces the html snippet limit. */
export function makeFinding(
  input: Omit<Finding, 'html' | 'selector'> & {
    html?: string;
    selector?: string | null;
  },
): Finding {
  return {
    ...input,
    selector: input.selector ?? null,
    html: String(input.html ?? '').slice(0, MAX_HTML_LEN),
  };
}
