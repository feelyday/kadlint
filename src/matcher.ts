import type { DomainRule, Finding, LintOptions, Severity } from './types.js';

/**
 * Characters that may be inserted between the letters of a literal pattern
 * without defeating the match: whitespace, middle dots (· ㆍ ・), and
 * hyphen/dash variants.
 */
const SEPARATOR_CLASS = '[\\s\\u00B7\\u318D\\u30FB\\u2010-\\u2015\\u2212-]';
const SEPARATOR_RE = /[\s·ㆍ・‐-―−-]/gu;

const SEVERITY_RANK: Record<Severity, number> = { low: 0, medium: 1, high: 2 };

export function severityRank(severity: Severity): number {
  return SEVERITY_RANK[severity];
}

function escapeRegExp(source: string): string {
  return source.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Remove separator characters (used to normalize exception-context lookups). */
export function stripSeparators(text: string): string {
  return text.replace(SEPARATOR_RE, '');
}

const regexCache = new Map<string, RegExp>();

/**
 * Compile a rule into a global RegExp. Literal rules are turned into a
 * separator-tolerant pattern (when `normalize` is true) so that `살균` also
 * matches `살 균`, `살·균`, `살-균`. Compiled regexes are cached.
 */
export function compileRule(rule: DomainRule, normalize = true): RegExp {
  const key = `${rule.pattern_type}:${normalize ? 1 : 0}:${rule.pattern}`;
  const cached = regexCache.get(key);
  if (cached) {
    cached.lastIndex = 0;
    return cached;
  }
  let source: string;
  if (rule.pattern_type === 'regex') {
    source = rule.pattern;
  } else if (normalize) {
    const chars = [...stripSeparators(rule.pattern)];
    source = chars.map(escapeRegExp).join(`${SEPARATOR_CLASS}*`);
  } else {
    source = escapeRegExp(rule.pattern);
  }
  const compiled = new RegExp(source, 'gu');
  regexCache.set(key, compiled);
  return compiled;
}

interface RawMatch {
  rule: DomainRule;
  match: string;
  index: number;
}

function collectMatches(text: string, rules: DomainRule[], normalize: boolean): RawMatch[] {
  const matches: RawMatch[] = [];
  for (const rule of rules) {
    let re: RegExp;
    try {
      re = compileRule(rule, normalize);
    } catch {
      continue; // an invalid regex in the dictionary must not crash the linter
    }
    re.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = re.exec(text)) !== null) {
      if (m[0].length === 0) {
        re.lastIndex += 1; // avoid infinite loops on zero-length matches
        continue;
      }
      matches.push({ rule, match: m[0], index: m.index });
    }
  }
  return matches;
}

/**
 * Overlapping matches: prefer the longer match; ties broken by earlier
 * position, then higher severity, then dictionary order.
 */
function resolveOverlaps(matches: RawMatch[]): RawMatch[] {
  const ranked = matches
    .map((m, order) => ({ ...m, order }))
    .sort(
      (a, b) =>
        b.match.length - a.match.length ||
        a.index - b.index ||
        severityRank(b.rule.severity) - severityRank(a.rule.severity) ||
        a.order - b.order,
    );
  const kept: RawMatch[] = [];
  for (const candidate of ranked) {
    const start = candidate.index;
    const end = candidate.index + candidate.match.length;
    const overlaps = kept.some(
      (k) => start < k.index + k.match.length && k.index < end,
    );
    if (!overlaps) kept.push(candidate);
  }
  return kept.sort((a, b) => a.index - b.index);
}

/** Precompute line-start offsets for line/column lookup. */
function buildLineIndex(text: string): number[] {
  const starts = [0];
  for (let i = 0; i < text.length; i += 1) {
    if (text[i] === '\n') starts.push(i + 1);
  }
  return starts;
}

function locate(lineStarts: number[], index: number): { line: number; column: number } {
  let lo = 0;
  let hi = lineStarts.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (lineStarts[mid] <= index) lo = mid;
    else hi = mid - 1;
  }
  return { line: lo + 1, column: index - lineStarts[lo] + 1 };
}

/** Radius (in characters) around a match searched for exception context. */
const EXCEPTION_WINDOW = 80;

function findExceptionContext(
  text: string,
  match: RawMatch,
): string | undefined {
  const { exceptions } = match.rule;
  if (!exceptions || exceptions.length === 0) return undefined;
  const start = Math.max(0, match.index - EXCEPTION_WINDOW);
  const end = Math.min(text.length, match.index + match.match.length + EXCEPTION_WINDOW);
  const window = stripSeparators(text.slice(start, end));
  for (const exception of exceptions) {
    const needle = stripSeparators(exception);
    if (needle.length > 0 && window.includes(needle)) return exception;
  }
  return undefined;
}

/**
 * Run the matcher over `text` with the given rules and produce findings,
 * sorted by position. Exception context downgrades severity to `low`.
 */
export function lintText(
  text: string,
  rules: DomainRule[],
  options: LintOptions = {},
): Finding[] {
  const normalize = options.normalize !== false;
  const minRank = severityRank(options.minSeverity ?? 'low');
  const raw = resolveOverlaps(collectMatches(text, rules, normalize));
  const lineStarts = buildLineIndex(text);

  const findings: Finding[] = [];
  for (const m of raw) {
    const { rule } = m;
    let severity = rule.severity;
    let note: string | undefined;
    const exception = findExceptionContext(text, m);
    if (exception && severity !== 'low') {
      severity = 'low';
      note = `예외 문맥 감지로 심각도를 하향했습니다: "${exception}"`;
    }
    if (severityRank(severity) < minRank) continue;
    const { line, column } = locate(lineStarts, m.index);
    findings.push({
      ruleId: rule.id,
      domain: rule.domain,
      match: m.match,
      index: m.index,
      line,
      column,
      severity,
      originalSeverity: rule.severity,
      violation: rule.violation,
      legalBasis: rule.legal_basis,
      message: rule.message,
      alternatives: rule.alternatives ?? [],
      ...(note ? { note } : {}),
    });
  }
  return findings;
}
