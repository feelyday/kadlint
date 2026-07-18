import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ALL_DOMAINS, dataDir, loadRules } from '../src/dictionary.js';
import type { Rule } from '../src/types.js';

const SEVERITIES = new Set(['high', 'medium', 'low']);
const PATTERN_TYPES = new Set(['literal', 'regex']);

describe('사전 무결성', () => {
  const rules = loadRules([...ALL_DOMAINS]);

  it('세 도메인 사전이 모두 로드된다 (총 299개 규칙)', () => {
    expect(rules.length).toBe(299);
  });

  it('전 규칙이 필수 필드를 갖는다', () => {
    for (const rule of rules) {
      const label = `${rule.domain}/${rule.id}`;
      expect(typeof rule.id, label).toBe('string');
      expect(rule.id.length, label).toBeGreaterThan(0);
      expect(typeof rule.pattern, label).toBe('string');
      expect(rule.pattern.length, label).toBeGreaterThan(0);
      expect(PATTERN_TYPES.has(rule.pattern_type), label).toBe(true);
      expect(typeof rule.violation, label).toBe('string');
      expect(typeof rule.legal_basis, label).toBe('string');
      expect(rule.legal_basis.length, label).toBeGreaterThan(0);
      expect(SEVERITIES.has(rule.severity), label).toBe(true);
      expect(typeof rule.message, label).toBe('string');
      expect(Array.isArray(rule.alternatives), label).toBe(true);
      expect(Array.isArray(rule.exceptions), label).toBe(true);
    }
  });

  it('regex 규칙이 전부 컴파일된다 (gu 플래그)', () => {
    for (const rule of rules) {
      if (rule.pattern_type !== 'regex') continue;
      expect(
        () => new RegExp(rule.pattern, 'gu'),
        `${rule.domain}/${rule.id}: ${rule.pattern}`,
      ).not.toThrow();
    }
  });

  it('id가 전 도메인에 걸쳐 유일하다', () => {
    const seen = new Set<string>();
    for (const rule of rules) {
      expect(seen.has(rule.id), `중복 id: ${rule.id}`).toBe(false);
      seen.add(rule.id);
    }
  });

  it('백로그(_needs_review.json)도 스키마·컴파일을 만족한다', () => {
    const raw = JSON.parse(
      readFileSync(join(dataDir(), '_needs_review.json'), 'utf8'),
    ) as { rules: Rule[] };
    for (const rule of raw.rules) {
      expect(SEVERITIES.has(rule.severity), rule.id).toBe(true);
      expect(PATTERN_TYPES.has(rule.pattern_type), rule.id).toBe(true);
      if (rule.pattern_type === 'regex') {
        expect(() => new RegExp(rule.pattern, 'gu'), rule.id).not.toThrow();
      }
    }
  });

  it('_needs_review.json은 npm 배포에서 제외된다', () => {
    const pkg = JSON.parse(
      readFileSync(join(dataDir(), '..', 'package.json'), 'utf8'),
    ) as { files: string[] };
    expect(pkg.files).toContain('!data/_needs_review.json');
  });
});
