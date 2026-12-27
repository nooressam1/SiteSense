export const MAX_EMAIL_LENGTH = 254;

const EMAIL_LOCAL_REGEX = /^[a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]+$/;
const DOMAIN_LABEL_REGEX = /^[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?$/;
const TLD_REGEX = /^[a-zA-Z]{2,}$/;

function hasControlOrWhitespace(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code <= 0x1f || code === 0x7f) return true;
  }
  return /\s/.test(value);
}

/** Strict email validation that rejects header-injection characters and normalizes the domain to lowercase. */
export function validateEmailAddress(raw: unknown): string {
  if (typeof raw !== 'string') {
    throw new Error('A valid email is required');
  }

  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > MAX_EMAIL_LENGTH) {
    throw new Error('A valid email is required');
  }

  if (hasControlOrWhitespace(trimmed)) {
    throw new Error('A valid email is required');
  }

  const parts = trimmed.split('@');
  if (parts.length !== 2) {
    throw new Error('A valid email is required');
  }

  const [local, domain] = parts;
  if (
    local.length < 1 ||
    local.length > 64 ||
    local.startsWith('.') ||
    local.endsWith('.') ||
    local.includes('..') ||
    !EMAIL_LOCAL_REGEX.test(local)
  ) {
    throw new Error('A valid email is required');
  }

  if (
    domain.length < 3 ||
    domain.length > 253 ||
    domain.startsWith('.') ||
    domain.endsWith('.') ||
    domain.includes('..') ||
    !domain.includes('.')
  ) {
    throw new Error('A valid email is required');
  }

  const labels = domain.split('.');
  if (
    labels.length < 2 ||
    !labels.every((label) => DOMAIN_LABEL_REGEX.test(label))
  ) {
    throw new Error('A valid email is required');
  }

  const tld = labels[labels.length - 1];
  if (tld.length < 2 || !TLD_REGEX.test(tld)) {
    throw new Error('A valid email is required');
  }

  return `${local}@${domain.toLowerCase()}`;
}
