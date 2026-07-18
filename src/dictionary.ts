import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Domain, DomainRule, Rule } from './types.js';

/**
 * Resolve the data directory relative to this module so that it works both
 * from `src/` (dev / vitest) and from `dist/` (built package): in both cases
 * the dictionaries live at `../data`.
 */
const DATA_DIR = join(dirname(fileURLToPath(import.meta.url)), '..', 'data');

export const ALL_DOMAINS: readonly Domain[] = ['cosmetics', 'health_food', 'common'];

const cache = new Map<Domain, DomainRule[]>();

export function isDomain(value: string): value is Domain {
  return (ALL_DOMAINS as readonly string[]).includes(value);
}

/** Absolute path of the bundled data directory. */
export function dataDir(): string {
  return DATA_DIR;
}

/** Load (and cache) all rules of one domain dictionary. */
export function loadDomain(domain: Domain): DomainRule[] {
  const cached = cache.get(domain);
  if (cached) return cached;
  const file = join(DATA_DIR, `${domain}.json`);
  const parsed = JSON.parse(readFileSync(file, 'utf8')) as { rules: Rule[] };
  const rules: DomainRule[] = parsed.rules.map((rule) => ({ ...rule, domain }));
  cache.set(domain, rules);
  return rules;
}

/** Load rules for the given domains (all shipping domains by default). */
export function loadRules(domains?: Domain[]): DomainRule[] {
  const wanted = domains && domains.length > 0 ? domains : ALL_DOMAINS;
  return wanted.flatMap((domain) => loadDomain(domain));
}
