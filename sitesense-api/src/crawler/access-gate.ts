import type { Page } from 'playwright';

export type AccessGateReason = 'auth_required' | 'bot_blocked';

export interface AccessGateMatch {
  reason: AccessGateReason;
  message: string;
  redirectedTo?: string | null;
}

const AUTH_PATH_SEGMENT_REGEX =
  /\/(login|log-in|signin|sign-in|auth|authwall|checkpoint|challenge|sso|oauth)(\/|$)/i;

const AUTH_MULTI_SEGMENT_REGEX =
  /\/(accounts\/login|uas\/login|session\/new|users\/sign_in)(\/|$)/i;

const AUTH_TITLE_OR_HEADING_REGEX =
  /\b(log in|sign in|login|sign-in|join linkedin|log in to instagram|create an account)\b/i;

const BOT_CHALLENGE_TITLE_REGEX =
  /\b(just a moment|attention required|verify you are human|access denied|security check)\b/i;

/** Returns true if the URL path looks like a sign-in, auth wall, or verification route. */
export function isAuthRouteUrl(rawUrl: string): boolean {
  try {
    const { pathname } = new URL(rawUrl);
    return (
      AUTH_PATH_SEGMENT_REGEX.test(pathname) ||
      AUTH_MULTI_SEGMENT_REGEX.test(pathname)
    );
  } catch {
    return false;
  }
}

/**
 * Checks HTTP status and redirect target for login walls or bot blocks before
 * auditing a page.
 */
export function detectResponseAccessGate(params: {
  requestedUrl: string;
  finalUrl: string | null;
  status?: number;
}): AccessGateMatch | null {
  const { requestedUrl, finalUrl, status } = params;

  if (status === 401 || status === 403) {
    return {
      reason: 'auth_required',
      message: `Requires sign-in or authorization (HTTP ${status})`,
    };
  }

  if (status === 429 || status === 999) {
    return {
      reason: 'bot_blocked',
      message: `Blocked by target site rate limit or bot protection (HTTP ${status})`,
    };
  }

  if (
    finalUrl &&
    finalUrl !== requestedUrl &&
    isAuthRouteUrl(finalUrl) &&
    !isAuthRouteUrl(requestedUrl)
  ) {
    return {
      reason: 'auth_required',
      redirectedTo: finalUrl,
      message: 'Redirected to a sign-in or verification page',
    };
  }

  return null;
}

/**
 * Inspects rendered DOM signals for in-page login walls (e.g. Instagram/LinkedIn
 * overlays or forms) and anti-bot interstitials.
 */
export async function detectDomAccessGate(
  page: Page,
  requestedUrl: string,
): Promise<AccessGateMatch | null> {
  if (isAuthRouteUrl(requestedUrl)) {
    return null;
  }

  const signals = await page
    .evaluate(() => {
      const title = document.title ?? '';
      const hasPasswordInput = Boolean(
        document.querySelector('input[type="password"]'),
      );
      const hasBotWidget = Boolean(
        document.querySelector(
          '#cf-challenge-running, .cf-turnstile, iframe[src*="challenges.cloudflare.com"], .g-recaptcha, .h-captcha',
        ),
      );
      const mainLinks = document.querySelectorAll('a[href]').length;
      const bodyText = (document.body?.innerText ?? '').slice(0, 1500);

      return { title, hasPasswordInput, hasBotWidget, mainLinks, bodyText };
    })
    .catch(() => null);

  if (!signals) return null;

  if (
    signals.hasBotWidget ||
    (BOT_CHALLENGE_TITLE_REGEX.test(signals.title) && signals.mainLinks < 10)
  ) {
    return {
      reason: 'bot_blocked',
      message: 'Blocked by target site bot or CAPTCHA challenge',
    };
  }

  if (
    signals.hasPasswordInput &&
    (AUTH_TITLE_OR_HEADING_REGEX.test(signals.title) ||
      AUTH_TITLE_OR_HEADING_REGEX.test(signals.bodyText)) &&
    signals.mainLinks < 40
  ) {
    return {
      reason: 'auth_required',
      message: 'Page is gated behind a sign-in form',
    };
  }

  return null;
}

