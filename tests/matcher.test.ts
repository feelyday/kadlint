import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { lint, lintFile, stripHtml } from '../src/index.js';

const FIXTURES = join(dirname(fileURLToPath(import.meta.url)), 'fixtures');

describe('도메인별 대표 규칙 매칭', () => {
  it('화장품: 의약품 오인 표현(여드름 치료)을 탐지한다', () => {
    const { findings } = lint('여드름 치료에 탁월한 크림', { domains: ['cosmetics'] });
    expect(findings.length).toBeGreaterThan(0);
    const f = findings[0];
    expect(f.ruleId).toBe('cos-113');
    expect(f.severity).toBe('high');
    expect(f.match).toBe('여드름 치료');
    expect(f.legalBasis).toContain('화장품법');
    expect(f.line).toBe(1);
    expect(f.column).toBe(1);
  });

  it('건강기능식품: 질병 예방·치료 표방을 탐지한다', () => {
    const { findings } = lint('이 유산균은 아토피에 좋습니다', { domains: ['health_food'] });
    expect(findings.some((f) => f.ruleId === 'hf-049')).toBe(true);
  });

  it('공통: 허위 한정판매·최상급 표현을 탐지한다', () => {
    const { findings } = lint('오늘만 특가! 국내 최초 판매 1위', { domains: ['common'] });
    const ids = findings.map((f) => f.ruleId);
    expect(ids).toContain('com-001');
    expect(ids).toContain('com-004');
  });

  it('domains 옵션은 해당 사전만 검사한다', () => {
    const { findings } = lint('여드름 치료 크림', { domains: ['common'] });
    expect(findings.some((f) => f.domain !== 'common')).toBe(false);
  });

  it('라인·컬럼은 원본 텍스트 기준으로 계산된다', () => {
    const { findings } = lint('안전한 첫 줄입니다\n둘째 줄에 여드름 치료 표현', {
      domains: ['cosmetics'],
    });
    const f = findings.find((x) => x.ruleId === 'cos-113');
    expect(f).toBeDefined();
    expect(f!.line).toBe(2);
    expect(f!.column).toBe(7);
  });
});

describe('정규화 매칭 (공백·중간점·하이픈 삽입)', () => {
  it("literal 규칙 '여드름'은 '여 드 름'도 매칭한다", () => {
    const { findings } = lint('여 드 름 전용 크림', { domains: ['cosmetics'] });
    const f = findings.find((x) => x.ruleId === 'cos-112');
    expect(f).toBeDefined();
    expect(f!.match).toBe('여 드 름');
    expect(f!.index).toBe(0);
  });

  it("하이픈 삽입('아토-피')과 중간점 삽입('아토·피')도 매칭한다", () => {
    for (const text of ['아토-피 케어', '아토·피 케어']) {
      const { findings } = lint(text, { domains: ['cosmetics'] });
      expect(findings.some((f) => f.ruleId === 'cos-157'), text).toBe(true);
    }
  });

  it('normalize: false면 분리 표기는 매칭되지 않는다', () => {
    const { findings } = lint('여 드 름 전용 크림', {
      domains: ['cosmetics'],
      normalize: false,
    });
    expect(findings.some((f) => f.ruleId === 'cos-112')).toBe(false);
  });
});

describe('예외 문맥 강등', () => {
  it('예외 문구가 80자 내에 있으면 severity가 low로 강등되고 note가 붙는다', () => {
    const text =
      '최저가 보장! 비교 대상 채널·시점을 명시하고 해당 시점 가격 비교 자료를 보관한 경우에 한합니다';
    const { findings } = lint(text, { domains: ['common'] });
    const f = findings.find((x) => x.ruleId === 'com-010');
    expect(f).toBeDefined();
    expect(f!.severity).toBe('low');
    expect(f!.originalSeverity).toBe('medium');
    expect(f!.note).toContain('예외 문맥');
  });

  it('예외 문구가 없으면 원래 severity를 유지한다', () => {
    const { findings } = lint('최저가 보장!', { domains: ['common'] });
    const f = findings.find((x) => x.ruleId === 'com-010');
    expect(f).toBeDefined();
    expect(f!.severity).toBe('medium');
    expect(f!.note).toBeUndefined();
  });
});

describe('안전 카피 무탐지', () => {
  it("'약산성 데일리 케어로 산뜻하게 청결 관리'는 위반이 아니다", () => {
    const { findings } = lint('약산성 데일리 케어로 산뜻하게 청결 관리');
    expect(findings).toEqual([]);
  });

  it('clean.txt 픽스처 전체가 무탐지다', () => {
    const text = readFileSync(join(FIXTURES, 'clean.txt'), 'utf8');
    const { findings } = lint(text);
    expect(findings).toEqual([]);
  });
});

describe('겹치는 매치는 더 긴 매치 우선', () => {
  it("'여드름 치료'에서 literal '여드름'(cos-112)보다 긴 regex 매치가 남는다", () => {
    const { findings } = lint('여드름 치료', { domains: ['cosmetics'] });
    expect(findings).toHaveLength(1);
    expect(findings[0].match).toBe('여드름 치료');
  });
});

describe('violations.txt 픽스처', () => {
  it('모든 라인에서 최소 1건 이상 탐지된다', () => {
    const lines = readFileSync(join(FIXTURES, 'violations.txt'), 'utf8')
      .trim()
      .split('\n');
    expect(lines.length).toBeGreaterThanOrEqual(10);
    for (const line of lines) {
      const { findings } = lint(line);
      expect(findings.length, `무탐지 라인: ${line}`).toBeGreaterThan(0);
    }
  });

  it('minSeverity 필터가 동작한다', () => {
    const text = readFileSync(join(FIXTURES, 'violations.txt'), 'utf8');
    const all = lint(text);
    const highOnly = lint(text, { minSeverity: 'high' });
    expect(highOnly.findings.length).toBeLessThan(all.findings.length);
    expect(highOnly.findings.every((f) => f.severity === 'high')).toBe(true);
  });
});

describe('lintFile / stripHtml', () => {
  it('violations.txt 파일을 직접 검사한다', () => {
    const result = lintFile(join(FIXTURES, 'violations.txt'));
    expect(result.findings.length).toBeGreaterThanOrEqual(10);
    expect(result.counts.high).toBeGreaterThan(0);
  });

  it('stripHtml은 오프셋을 보존하며 태그를 제거한다', () => {
    const html = '<p class="x">여드름 <b>치료</b></p>';
    const stripped = stripHtml(html);
    expect(stripped.length).toBe(html.length);
    expect(stripped).not.toContain('<');
    const { findings } = lint(stripped, { domains: ['cosmetics'] });
    expect(findings.some((f) => f.ruleId === 'cos-113' || f.ruleId === 'cos-158')).toBe(true);
  });
});
