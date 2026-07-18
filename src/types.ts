/** Severity level of a rule / finding. */
export type Severity = 'high' | 'medium' | 'low';

/** How a rule pattern is interpreted. */
export type PatternType = 'literal' | 'regex';

/** Shipping rule dictionaries. */
export type Domain = 'cosmetics' | 'health_food' | 'common';

/** A single rule entry as stored in data/*.json. */
export interface Rule {
  /** Unique rule id, e.g. `cos-112`. */
  id: string;
  /** Literal phrase or regular expression source. */
  pattern: string;
  pattern_type: PatternType;
  /** Short violation category, e.g. `의약품 오인 표현`. */
  violation: string;
  /** Legal basis (statute / rule / guideline citation). */
  legal_basis: string;
  severity: Severity;
  /** Human-readable explanation of why the expression is problematic. */
  message: string;
  /** Safer replacement suggestions. */
  alternatives: string[];
  /**
   * Context phrases that make the expression acceptable.
   * When one appears near a match, the finding is downgraded to `low`.
   */
  exceptions: string[];
}

/** A rule tagged with the domain dictionary it came from. */
export interface DomainRule extends Rule {
  domain: Domain;
}

/** A single detected violation. */
export interface Finding {
  ruleId: string;
  domain: Domain;
  /** Matched text as it appears in the original input. */
  match: string;
  /** 0-based character offset in the original input. */
  index: number;
  /** 1-based line number in the original input. */
  line: number;
  /** 1-based column number (in characters) in the original input. */
  column: number;
  /** Effective severity (may be downgraded by an exception context). */
  severity: Severity;
  /** Severity as declared by the rule. */
  originalSeverity: Severity;
  violation: string;
  legalBasis: string;
  message: string;
  alternatives: string[];
  /** Present when the finding was downgraded (e.g. exception context nearby). */
  note?: string;
}

export interface LintOptions {
  /** Rule dictionaries to check against. Defaults to all three. */
  domains?: Domain[];
  /** Drop findings below this severity. Defaults to `low` (keep all). */
  minSeverity?: Severity;
  /**
   * When true (default), literal rules also match when spaces, middle dots
   * (·), or hyphens are inserted between characters (e.g. `살 균`, `살-균`).
   */
  normalize?: boolean;
}

export interface LintResult {
  findings: Finding[];
  counts: { high: number; medium: number; low: number };
  /** Number of rules evaluated. */
  ruleCount: number;
}
