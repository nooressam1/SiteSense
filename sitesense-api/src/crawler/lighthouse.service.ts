import { Injectable } from '@nestjs/common';
import lighthouse from 'lighthouse';
import { chromium } from 'playwright';
import { assertSafeCrawlUrl } from '../security/url-safety.js';
import { getChromiumLaunchArgs } from './chromium.config.js';

export interface LighthouseAuditResult {
  url: string;
  performanceScore: number | null;
  lcp: string | null;
  cls: string | null;
  tbt: string | null;
  lcpMs: number | null;
  fcpMs: number | null;
  tbtMs: number | null;
  clsValue: number | null;
  speedIndexMs: number | null;
  durationMs: number;
}

function roundMs(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value)
    ? Math.round(value)
    : null;
}

@Injectable()
export class LighthouseService {
  /**
   * Launches Chromium with remote debugging enabled and runs a Lighthouse performance audit.
   */
  async audit(url: string, port = 9222): Promise<LighthouseAuditResult> {
    await assertSafeCrawlUrl(url);
    const startedAt = Date.now();
    const browser = await chromium.launch({
      args: getChromiumLaunchArgs([`--remote-debugging-port=${port}`]),
    });

    try {
      const result = await lighthouse(url, {
        port,
        output: 'json',
        onlyCategories: ['performance'],
      });

      const lhr = result?.lhr;
      const rawScore = lhr?.categories?.performance?.score;
      const audits = lhr?.audits;
      const rawCls = audits?.['cumulative-layout-shift']?.numericValue;

      return {
        url,
        performanceScore:
          typeof rawScore === 'number' ? Math.round(rawScore * 100) : null,
        lcp: audits?.['largest-contentful-paint']?.displayValue ?? null,
        cls: audits?.['cumulative-layout-shift']?.displayValue ?? null,
        tbt: audits?.['total-blocking-time']?.displayValue ?? null,
        lcpMs: roundMs(audits?.['largest-contentful-paint']?.numericValue),
        fcpMs: roundMs(audits?.['first-contentful-paint']?.numericValue),
        tbtMs: roundMs(audits?.['total-blocking-time']?.numericValue),
        clsValue:
          typeof rawCls === 'number' && Number.isFinite(rawCls)
            ? Number(rawCls.toFixed(3))
            : null,
        speedIndexMs: roundMs(audits?.['speed-index']?.numericValue),
        durationMs: Date.now() - startedAt,
      };
    } finally {
      await browser.close();
    }
  }
}
