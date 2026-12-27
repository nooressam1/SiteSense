import { Injectable, Logger } from '@nestjs/common';
import { chromium } from 'playwright';
import type { Page } from 'playwright';
import { AuditRunner } from '../auditors/audit-runner.service.js';
import { makeFinding } from '../scans/finding.factory.js';
import { CrawledPage, CrawlResult, Finding } from '../scans/audit.types.js';
import { assertSafeCrawlUrl } from '../security/url-safety.js';
import {
  detectDomAccessGate,
  detectResponseAccessGate,
} from './access-gate.js';
import { SelectorService } from './selector.service.js';
import { getChromiumLaunchArgs } from './chromium.config.js';
import {
  crawlPatternKey,
  isAssetUrl,
  normalize,
  templateKey,
} from './url.utils.js';

const MAX_PAGES = 30;
const MAX_PAGES_PER_TEMPLATE = 3;
const MAX_ATTEMPTS_MULTIPLIER = 3;
const LIGHTHOUSE_BUDGET = 5;

interface QueueItem {
  url: string;
  depth: number;
}

/** Mutable state shared across one crawl run. */
interface CrawlState {
  origin: string;
  queue: QueueItem[];
  seen: Set<string>;
  templateCounts: Map<string, number>;
  inlinks: Map<string, Set<string>>;
}

@Injectable()
export class CrawlerService {
  private readonly logger = new Logger(CrawlerService.name);

  constructor(
    private readonly auditRunner: AuditRunner,
    private readonly selectorService: SelectorService,
  ) { }

  /**
   * Crawls up to `maxPages` same-origin pages, audits each one, runs
   * site-wide SEO checks, and selects representative pages for Lighthouse.
   */
  async crawl(
    startUrl: string,
    maxPages = MAX_PAGES,
    lighthouseBudget = LIGHTHOUSE_BUDGET,
  ): Promise<CrawlResult> {
    const start = normalize(startUrl);
    if (!start) throw new Error(`Invalid startUrl: ${startUrl}`);
    await assertSafeCrawlUrl(start);

    const state: CrawlState = {
      origin: new URL(start).origin,
      queue: [{ url: start, depth: 0 }],
      seen: new Set([start]),
      templateCounts: new Map(),
      inlinks: new Map(),
    };
    const results: CrawledPage[] = [];
    const allFindings: Finding[] = [];

    let auditedCount = 0;
    const browser = await chromium.launch({ args: getChromiumLaunchArgs() });
    try {
      const context = await browser.newContext();
      await context.route('**/*', async (route) => {
        const reqUrl = route.request().url();
        if (
          reqUrl.startsWith('data:') ||
          reqUrl.startsWith('blob:') ||
          reqUrl.startsWith('about:')
        ) {
          await route.continue();
          return;
        }
        try {
          await assertSafeCrawlUrl(reqUrl);
          await route.continue();
        } catch (err) {
          const message = err instanceof Error ? err.message : String(err);
          this.logger.warn(`Blocked unsafe request ${reqUrl}: ${message}`);
          await route.abort('blockedbyclient');
        }
      });
      const page = await context.newPage();
      const maxAttempts = maxPages * MAX_ATTEMPTS_MULTIPLIER;
      let attempts = 0;

      while (
        state.queue.length > 0 &&
        auditedCount < maxPages &&
        attempts < maxAttempts
      ) {
        const { url, depth } = state.queue.shift()!;
        if (!this.reserveTemplateSlot(state, url, depth)) continue;
        attempts += 1;

        try {
          const outcome = await this.crawlPage(page, url, depth, state);
          if (outcome.page) {
            results.push(outcome.page);
            if (depth === 0 && outcome.page.skippedReason) {
              break;
            }
            if (
              !outcome.page.skippedReason &&
              !outcome.page.redirectedTo &&
              !outcome.page.error
            ) {
              auditedCount += 1;
            }
          }
          allFindings.push(...outcome.findings);
        } catch (err) {
          const message = err instanceof Error ? err.message : String(err);
          this.logger.error(`Failed to crawl ${url}: ${message}`);
          allFindings.push(
            makeFinding({
              pageUrl: url,
              source: 'seo',
              ruleId: 'http-status-error',
              impact: 'critical',
              help: `Failed to load page: ${message}`,
            }),
          );
          results.push({
            url,
            depth,
            template: templateKey(url),
            error: message,
          });
        }
      }
    } finally {
      await browser.close();
    }

    for (const r of results) {
      r.inlinks = state.inlinks.get(r.url)?.size ?? 0;
    }

    if (auditedCount > 0) {
      allFindings.push(
        ...(await this.auditRunner.auditSite({
          origin: state.origin,
          pages: results,
          inlinks: state.inlinks,
        })),
      );
    }

    return {
      startUrl: start,
      origin: state.origin,
      pages: results,
      findings: allFindings,
      picks:
        auditedCount > 0
          ? this.selectorService.selectPages(results, {
            budget: lighthouseBudget,
            startUrl: start,
          })
          : [],
    };
  }

  /** Returns false when too many pages of this URL pattern were already visited. */
  private reserveTemplateSlot(
    state: CrawlState,
    url: string,
    depth: number,
  ): boolean {
    const pattern = crawlPatternKey(url);
    const count = state.templateCounts.get(pattern) ?? 0;
    if (depth > 0 && count >= MAX_PAGES_PER_TEMPLATE) return false;
    state.templateCounts.set(pattern, count + 1);
    return true;
  }

  /** Visits one URL and returns its crawled-page record (if any) and findings. */
  private async crawlPage(
    page: Page,
    url: string,
    depth: number,
    state: CrawlState,
  ): Promise<{ page: CrawledPage | null; findings: Finding[] }> {
    const response = await page.goto(url, {
      waitUntil: 'load',
      timeout: 30000,
    });
    await page
      .waitForLoadState('networkidle', { timeout: 5000 })
      .catch(() => { });

    const status = response?.status();
    const contentType = response?.headers()['content-type'] ?? '';
    const template = templateKey(url);

    const finalUrl = normalize(page.url());
    const responseGate = detectResponseAccessGate({
      requestedUrl: url,
      finalUrl,
      status,
    });
    if (responseGate) {
      return {
        page: {
          url,
          depth,
          template,
          status,
          contentType,
          redirectedTo: responseGate.redirectedTo ?? null,
          skippedReason: responseGate.reason,
          skippedMessage: responseGate.message,
        },
        findings: [],
      };
    }

    const redirectedTo =
      depth > 0 && finalUrl && finalUrl !== url ? finalUrl : null;
    if (redirectedTo) {
      this.enqueueRedirect(state, redirectedTo, depth);
      return {
        page: { url, depth, template, status, contentType, redirectedTo },
        findings: [],
      };
    }

    if (contentType && !contentType.toLowerCase().includes('text/html')) {
      return { page: null, findings: [] };
    }

    if (typeof status === 'number' && status >= 400) {
      const findings = this.auditRunner.auditErrorPage(url, status);
      return {
        page: {
          url,
          depth,
          template,
          status,
          contentType,
          seoIssues: findings.length,
        },
        findings,
      };
    }

    const domGate = await detectDomAccessGate(page, url);
    if (domGate) {
      return {
        page: {
          url,
          depth,
          template,
          status,
          contentType,
          skippedReason: domGate.reason,
          skippedMessage: domGate.message,
        },
        findings: [],
      };
    }

    await this.discoverLinks(page, url, depth, state);
    const audit = await this.auditRunner.auditPage(page, response, url, status);
    return {
      page: {
        url,
        depth,
        template,
        status,
        contentType,
        title: audit.title,
        metaDescription: audit.metaDescription,
        a11yIssues: audit.a11yIssues,
        seoIssues: audit.seoIssues,
      },
      findings: audit.findings,
    };
  }

  private enqueueRedirect(state: CrawlState, target: string, depth: number) {
    if (new URL(target).origin === state.origin && !state.seen.has(target)) {
      state.seen.add(target);
      state.queue.push({ url: target, depth: depth + 1 });
    }
  }

  /** Records inlinks and queues new same-origin, non-asset links. */
  private async discoverLinks(
    page: Page,
    url: string,
    depth: number,
    state: CrawlState,
  ) {
    const hrefs = await page.$$eval('a[href]', (as) =>
      as.map((a) => (a as HTMLAnchorElement).href),
    );

    for (const href of hrefs) {
      const next = normalize(href, url);
      if (
        !next ||
        new URL(next).origin !== state.origin ||
        next === url ||
        isAssetUrl(next)
      ) {
        continue;
      }

      if (!state.inlinks.has(next)) state.inlinks.set(next, new Set());
      state.inlinks.get(next)!.add(url);

      if (state.seen.has(next)) continue;
      state.seen.add(next);
      const used = state.templateCounts.get(crawlPatternKey(next)) ?? 0;
      if (used < MAX_PAGES_PER_TEMPLATE) {
        state.queue.push({ url: next, depth: depth + 1 });
      }
    }
  }

}
