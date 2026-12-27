import { Injectable } from '@nestjs/common';
import type { Page, Response } from 'playwright';
import { AxeService } from '../crawler/axe.service.js';
import { CrawledPage, Finding } from '../scans/audit.types.js';
import { AiSlopService } from './ai-slop/ai-slop.service.js';
import { extractSeoData } from './seo/seo.extractor.js';
import { auditPageSeo } from './seo/seo.page-rules.js';
import { auditSiteFiles } from './seo/seo.site-files.js';
import { auditCrawlSeo } from './seo/seo.site-rules.js';

export interface PageAuditResult {
  findings: Finding[];
  title: string;
  metaDescription: string;
  a11yIssues: number;
  seoIssues: number;
}

/**
 * Facade over all auditors. The crawler asks "audit this page / this site"
 * and does not need to know which auditors exist.
 */
@Injectable()
export class AuditRunner {
  constructor(
    private readonly aiSlop: AiSlopService,
    private readonly axe: AxeService,
  ) {}

  /** Audits a successfully loaded HTML page with every auditor. */
  async auditPage(
    page: Page,
    response: Response | null,
    url: string,
    status?: number,
  ): Promise<PageAuditResult> {
    const title = await page.title();

    const seoData = await extractSeoData(page, response);
    const seoFindings = auditPageSeo({ url, status, seoData });

    const aiSlopFindings = this.aiSlop.auditPageAiSlop({
      url,
      data: await this.aiSlop.extractAiSlopData(page),
    });

    const axe = await this.axe.audit(page, url);

    return {
      findings: [...seoFindings, ...aiSlopFindings, ...axe.findings],
      title,
      metaDescription:
        seoData.metaDescriptions.find((m) => m.content.trim())?.content.trim() ??
        '',
      a11yIssues: axe.violationCount,
      seoIssues: seoFindings.length,
    };
  }

  /** Findings for a page that returned an HTTP error status. */
  auditErrorPage(url: string, status: number): Finding[] {
    return auditPageSeo({ url, status });
  }

  /** Site-wide checks run once after the crawl completes. */
  async auditSite(params: {
    origin: string;
    pages: CrawledPage[];
    inlinks: Map<string, Set<string>>;
  }): Promise<Finding[]> {
    return [
      ...auditCrawlSeo(params),
      ...(await auditSiteFiles(params.origin)),
    ];
  }
}
