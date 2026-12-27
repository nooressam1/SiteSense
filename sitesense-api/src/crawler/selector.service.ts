import { Injectable } from '@nestjs/common';
import { CrawledPage, SelectedPage } from '../scans/audit.types.js';
import { isSuccessfulHtmlPage } from '../scans/page.predicates.js';

const DEFAULT_KEY_PATHS = ['/cart', '/checkout', '/contact', '/pricing'];

const pathOf = (template: string) => template.split('?')[0];

function isEligible(p: CrawledPage): boolean {
  return isSuccessfulHtmlPage(p) && Boolean(p.template);
}

@Injectable()
export class SelectorService {
  /**
   * Collapses sibling paths under the same parent (3+ children) into `parent/:slug`.
   */
  collapseSlugs(pages: CrawledPage[], minSiblings = 3): CrawledPage[] {
    const copies = pages.map((p) => ({ ...p }));
    const children = new Map<string, Set<string>>();

    const split = (p: CrawledPage) => {
      if (!p.template || p.template.includes('?')) return null;
      const segs = p.template.split('/').filter(Boolean);
      if (segs.length < 2) return null;
      return {
        parent: '/' + segs.slice(0, -1).join('/'),
        last: segs[segs.length - 1],
      };
    };

    for (const p of copies) {
      const s = split(p);
      if (!s) continue;
      if (!children.has(s.parent)) children.set(s.parent, new Set());
      children.get(s.parent)!.add(s.last);
    }

    for (const p of copies) {
      const s = split(p);
      if (s && (children.get(s.parent)?.size ?? 0) >= minSiblings) {
        p.template = s.parent + '/:slug';
      }
    }

    return copies;
  }

  groupByTemplate(pages: CrawledPage[]): Map<string, CrawledPage[]> {
    const groups = new Map<string, CrawledPage[]>();
    for (const p of pages) {
      if (!groups.has(p.template)) groups.set(p.template, []);
      groups.get(p.template)!.push(p);
    }
    return groups;
  }

  private scoreGroup(template: string, pages: CrawledPage[], keyPaths: string[]) {
    const shallowest = Math.min(...pages.map((p) => p.depth));
    const size = Math.min(pages.length, 10);
    const depth = Math.max(0, 4 - shallowest);
    const key = keyPaths.includes(pathOf(template)) ? 5 : 0;
    return { size, depth, key, total: size + depth + key };
  }

  private representative(pages: CrawledPage[]): CrawledPage {
    return [...pages].sort(
      (a, b) =>
        a.depth - b.depth ||
        (b.inlinks ?? 0) - (a.inlinks ?? 0) ||
        a.url.localeCompare(b.url),
    )[0];
  }

  /**
   * Selects up to `budget` representative pages across templates for Lighthouse auditing.
   */
  selectPages(
    allPages: CrawledPage[],
    options: { budget?: number; startUrl: string; keyPaths?: string[] },
  ): SelectedPage[] {
    const {
      budget = 5,
      startUrl,
      keyPaths = DEFAULT_KEY_PATHS,
    } = options;

    const pages = this.collapseSlugs(allPages.filter(isEligible));
    const groups = this.groupByTemplate(pages);
    const picks: SelectedPage[] = [];

    const startPage = pages.find((p) => p.url === startUrl);
    if (startPage) {
      picks.push({
        url: startPage.url,
        template: startPage.template,
        score: null,
        reason: 'Start page',
      });
      groups.delete(startPage.template);
    }

    const ranked = [...groups.entries()]
      .map(([template, group]) => ({
        template,
        group,
        s: this.scoreGroup(template, group, keyPaths),
        maxInlinks: Math.max(...group.map((p) => p.inlinks ?? 0)),
      }))
      .sort(
        (a, b) =>
          b.s.total - a.s.total ||
          b.maxInlinks - a.maxInlinks ||
          a.template.localeCompare(b.template),
      );

    for (const r of ranked) {
      if (picks.length >= budget) break;
      const rep = this.representative(r.group);
      picks.push({
        url: rep.url,
        template: r.template,
        score: r.s.total,
        reason: `${r.template}: ${r.group.length} page(s), score ${r.s.total} (size ${r.s.size} + depth ${r.s.depth} + key ${r.s.key})`,
      });
    }

    return picks;
  }
}
