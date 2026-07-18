import { readFileSync } from 'node:fs';
import { extname } from 'node:path';
import { loadRules } from './dictionary.js';
import { lintText } from './matcher.js';
import type { Finding, LintOptions, LintResult } from './types.js';

export type {
  Domain,
  DomainRule,
  Finding,
  LintOptions,
  LintResult,
  PatternType,
  Rule,
  Severity,
} from './types.js';
export { ALL_DOMAINS, dataDir, isDomain, loadDomain, loadRules } from './dictionary.js';
export { compileRule, lintText, severityRank, stripSeparators } from './matcher.js';

function summarize(findings: Finding[]): LintResult['counts'] {
  const counts = { high: 0, medium: 0, low: 0 };
  for (const f of findings) counts[f.severity] += 1;
  return counts;
}

/**
 * Lint a piece of Korean marketing copy.
 *
 * ```ts
 * const result = lint('여드름 치료에 효과적인 크림', { domains: ['cosmetics'] });
 * ```
 */
export function lint(text: string, options: LintOptions = {}): LintResult {
  const rules = loadRules(options.domains);
  const findings = lintText(text, rules, options);
  return { findings, counts: summarize(findings), ruleCount: rules.length };
}

/**
 * Replace HTML markup with same-length whitespace so that match offsets and
 * line numbers still refer to the original file.
 */
export function stripHtml(html: string): string {
  const blank = (m: string) => m.replace(/[^\n]/g, ' ');
  return html
    .replace(/<script\b[\s\S]*?<\/script\s*>/gi, blank)
    .replace(/<style\b[\s\S]*?<\/style\s*>/gi, blank)
    .replace(/<!--[\s\S]*?-->/g, blank)
    .replace(/<[^>]*>/g, blank)
    .replace(/&(?:nbsp|#160);/gi, (m) => ' '.repeat(m.length));
}

/**
 * Lint a file. `.html` files have their markup removed (offsets preserved)
 * before matching; other files are linted verbatim.
 */
export function lintFile(path: string, options: LintOptions = {}): LintResult {
  let text = readFileSync(path, 'utf8');
  if (extname(path).toLowerCase() === '.html') text = stripHtml(text);
  return lint(text, options);
}
