import { describe, expect, it } from 'vitest';
import {
  detectResponseAccessGate,
  isAuthRouteUrl,
} from './access-gate.js';

describe('access-gate', () => {
  it('detects common auth route paths', () => {
    expect(isAuthRouteUrl('https://www.instagram.com/accounts/login/')).toBe(
      true,
    );
    expect(isAuthRouteUrl('https://www.linkedin.com/uas/login')).toBe(true);
    expect(isAuthRouteUrl('https://www.linkedin.com/authwall')).toBe(true);
    expect(isAuthRouteUrl('https://example.com/pricing')).toBe(false);
  });

  it('flags 401 and 403 as auth_required', () => {
    expect(
      detectResponseAccessGate({
        requestedUrl: 'https://example.com/dashboard',
        finalUrl: 'https://example.com/dashboard',
        status: 401,
      }),
    ).toEqual({
      reason: 'auth_required',
      message: 'Requires sign-in or authorization (HTTP 401)',
    });

    expect(
      detectResponseAccessGate({
        requestedUrl: 'https://example.com/admin',
        finalUrl: 'https://example.com/admin',
        status: 403,
      }),
    ).toEqual({
      reason: 'auth_required',
      message: 'Requires sign-in or authorization (HTTP 403)',
    });
  });

  it('flags 429 and 999 as bot_blocked', () => {
    expect(
      detectResponseAccessGate({
        requestedUrl: 'https://www.linkedin.com/in/someone',
        finalUrl: 'https://www.linkedin.com/in/someone',
        status: 999,
      }),
    ).toEqual({
      reason: 'bot_blocked',
      message: 'Blocked by target site rate limit or bot protection (HTTP 999)',
    });
  });

  it('flags redirects to login routes as auth_required', () => {
    expect(
      detectResponseAccessGate({
        requestedUrl: 'https://www.instagram.com/explore/',
        finalUrl: 'https://www.instagram.com/accounts/login/?next=%2Fexplore%2F',
        status: 200,
      }),
    ).toEqual({
      reason: 'auth_required',
      redirectedTo:
        'https://www.instagram.com/accounts/login/?next=%2Fexplore%2F',
      message: 'Redirected to a sign-in or verification page',
    });
  });

  it('does not flag normal redirects or explicit login URLs', () => {
    expect(
      detectResponseAccessGate({
        requestedUrl: 'https://example.com/',
        finalUrl: 'https://www.example.com/',
        status: 200,
      }),
    ).toBeNull();

    expect(
      detectResponseAccessGate({
        requestedUrl: 'https://example.com/login',
        finalUrl: 'https://example.com/login',
        status: 200,
      }),
    ).toBeNull();
  });
});

