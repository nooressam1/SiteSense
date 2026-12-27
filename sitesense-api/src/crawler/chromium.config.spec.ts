import { describe, expect, it } from 'vitest';
import { getChromiumLaunchArgs } from './chromium.config.js';

describe('getChromiumLaunchArgs', () => {
  it('adds container sandbox and shm flags on Linux', () => {
    expect(getChromiumLaunchArgs(['--remote-debugging-port=9222'], 'linux')).toEqual([
      '--no-sandbox',
      '--disable-setuid-sandbox',
      '--disable-dev-shm-usage',
      '--remote-debugging-port=9222',
    ]);
  });

  it('returns only extra args on non-Linux platforms', () => {
    expect(getChromiumLaunchArgs(['--remote-debugging-port=9222'], 'win32')).toEqual([
      '--remote-debugging-port=9222',
    ]);
    expect(getChromiumLaunchArgs([], 'win32')).toEqual([]);
  });
});
