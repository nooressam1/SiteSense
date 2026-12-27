export interface CrawledPage {
  url: string;
  depth: number;
  template: string;
  status?: number;
  contentType?: string;
  redirectedTo?: string | null;
  title?: string;
  metaDescription?: string;
  a11yIssues?: number;
  seoIssues?: number;
  inlinks?: number;
  error?: string;
  skippedReason?: 'auth_required' | 'bot_blocked';
  skippedMessage?: string;
}

export type Severity = 'critical' | 'serious' | 'moderate' | 'minor';

export interface Finding {
  pageUrl: string;
  scope?: 'site';
  source: 'seo' | 'axe' | 'custom';
  category?: 'accessibility' | 'seo' | 'performance' | 'usability' | 'design';
  ruleId: string;
  impact: Severity | null | undefined;
  help: string;
  helpUrl?: string;
  selector: string | null;
  html: string;
  affectedUrls?: string[];
}

export interface SelectedPage {
  url: string;
  template: string;
  score: number | null;
  reason: string;
}

export interface CrawlResult {
  startUrl: string;
  origin: string;
  pages: CrawledPage[];
  findings: Finding[];
  picks: SelectedPage[];
}
