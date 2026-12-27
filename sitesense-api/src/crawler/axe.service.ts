import { AxeBuilder } from '@axe-core/playwright';
import { Injectable } from '@nestjs/common';
import type { Page } from 'playwright';
import { Finding } from '../scans/audit.types.js';
import { makeFinding } from '../scans/finding.factory.js';

/** Runs axe-core on a loaded page and maps violations to findings. */
@Injectable()
export class AxeService {
  async audit(
    page: Page,
    url: string,
  ): Promise<{ findings: Finding[]; violationCount: number }> {
    const { violations } = await new AxeBuilder({ page }).analyze();
    const findings = violations.flatMap((v) =>
      v.nodes.map((n) =>
        makeFinding({
          pageUrl: url,
          source: 'axe',
          ruleId: v.id,
          impact: v.impact,
          help: v.help,
          helpUrl: v.helpUrl,
          selector: n.target.join(' '),
          html: n.html,
        }),
      ),
    );
    return { findings, violationCount: violations.length };
  }
}
