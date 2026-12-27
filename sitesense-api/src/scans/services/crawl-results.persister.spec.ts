import { describe, expect, it, vi } from 'vitest';
import type { PrismaService } from '../../prisma/prisma.service.js';
import type { CrawlResult } from '../audit.types.js';
import { CrawlResultsPersister } from './crawl-results.persister.js';

describe('CrawlResultsPersister', () => {
  it('prepares rows in memory and executes a single non-interactive batch transaction', async () => {
    const prisma = {
      auditPage: {
        createMany: vi.fn().mockReturnValue('op:pages'),
      },
      findingGroup: {
        createMany: vi.fn().mockReturnValue('op:groups'),
      },
      auditFinding: {
        createMany: vi.fn().mockReturnValue('op:findings'),
      },
      audit: {
        update: vi.fn().mockReturnValue('op:audit'),
      },
      $transaction: vi.fn().mockResolvedValue([]),
    };

    const persister = new CrawlResultsPersister(
      prisma as unknown as PrismaService,
    );

    const crawlResult: CrawlResult = {
      pages: [
        {
          url: 'https://example.com/',
          depth: 0,
          inlinks: 0,
          template: '/',
          status: 200,
          contentType: 'text/html',
          title: 'Home',
        },
        {
          url: 'https://example.com/about',
          depth: 1,
          inlinks: 1,
          template: '/about',
          status: 200,
          contentType: 'text/html',
          title: 'About',
        },
      ],
      picks: [
        {
          url: 'https://example.com/',
          template: '/',
          score: null,
          reason: 'Start page',
        },
      ],
      findings: [
        {
          source: 'axe',
          ruleId: 'color-contrast',
          impact: 'serious',
          help: 'Ensure contrast',
          pageUrl: 'https://example.com/',
          scope: 'page',
          selector: '.btn',
          html: '<button class="btn">Hi</button>',
        },
        {
          source: 'seo',
          ruleId: 'missing-robots',
          impact: 'moderate',
          help: 'Add robots.txt',
          pageUrl: 'https://example.com/',
          scope: 'site',
        },
      ],
    };

    const picked = await persister.saveCrawlResults('audit-1', crawlResult);

    expect(prisma.$transaction).toHaveBeenCalledTimes(1);
    expect(prisma.$transaction).toHaveBeenCalledWith([
      'op:pages',
      'op:groups',
      'op:findings',
      'op:audit',
    ]);

    const pageRows = prisma.auditPage.createMany.mock.calls[0][0].data;
    const groupRows = prisma.findingGroup.createMany.mock.calls[0][0].data;
    const findingRows = prisma.auditFinding.createMany.mock.calls[0][0].data;

    const homePageId = pageRows.find(
      (p: { url: string; id: string }) => p.url === 'https://example.com/',
    ).id;
    const axeGroupId = groupRows.find(
      (g: { source: string; ruleId: string; id: string }) =>
        g.source === 'axe' && g.ruleId === 'color-contrast',
    ).id;
    const seoGroupId = groupRows.find(
      (g: { source: string; ruleId: string; id: string }) =>
        g.source === 'seo' && g.ruleId === 'missing-robots',
    ).id;

    expect(homePageId).toMatch(/^[0-9a-f-]{36}$/i);
    expect(axeGroupId).toMatch(/^[0-9a-f-]{36}$/i);
    expect(seoGroupId).toMatch(/^[0-9a-f-]{36}$/i);

    expect(findingRows).toEqual([
      expect.objectContaining({
        auditId: 'audit-1',
        auditPageId: homePageId,
        isSitewide: false,
        groupId: axeGroupId,
        source: 'axe',
        ruleId: 'color-contrast',
      }),
      expect.objectContaining({
        auditId: 'audit-1',
        auditPageId: null,
        isSitewide: true,
        groupId: seoGroupId,
        source: 'seo',
        ruleId: 'missing-robots',
      }),
    ]);

    expect(prisma.audit.update).toHaveBeenCalledWith({
      where: { id: 'audit-1' },
      data: { status: 'analyzing' },
    });
    expect(picked).toEqual([
      {
        url: 'https://example.com/',
        template: '/',
        score: null,
        reason: 'Start page',
        auditPageId: homePageId,
      },
    ]);
  });
});
