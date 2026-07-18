#!/usr/bin/env node
import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
} from '@modelcontextprotocol/sdk/types.js';
import { isDomain, lint } from './index.js';
import type { Domain, LintResult } from './types.js';

const DISCLAIMER =
  '이 결과는 법률 자문이 아니며, 광고 표현의 최종 법적 책임은 광고주에게 있습니다. ' +
  '탐지되지 않은 표현이 적법함을 보장하지 않습니다(false negative 가능).';

const server = new Server(
  {
    name: 'kadlint',
    version: '0.1.0',
    description:
      'Korean ad-compliance linter for cosmetics and health-food marketing copy. ' +
      `주의: ${DISCLAIMER}`,
  },
  { capabilities: { tools: {} } },
);

server.setRequestHandler(ListToolsRequestSchema, async () => ({
  tools: [
    {
      name: 'check_ad_copy',
      description:
        '한국 화장품·건강기능식품 광고 카피에서 금지·주의 표현을 탐지합니다. ' +
        '각 발견 항목에 위반 유형, 법적 근거 조항, 심각도(high/medium/low), 대체 표현을 제공합니다. ' +
        `주의: ${DISCLAIMER}`,
      inputSchema: {
        type: 'object',
        properties: {
          text: {
            type: 'string',
            description: '검사할 광고 카피 텍스트',
          },
          domain: {
            type: 'string',
            enum: ['cosmetics', 'health_food', 'common'],
            description:
              '제품 도메인. cosmetics(화장품) 또는 health_food(건강기능식품)를 지정하면 ' +
              '해당 도메인 규칙과 공통(common) 규칙을 함께 검사합니다. 생략 시 전체 규칙 검사.',
          },
        },
        required: ['text'],
      },
    },
  ],
}));

function summaryLine(result: LintResult): string {
  const { findings, counts, ruleCount } = result;
  if (findings.length === 0) {
    return `위반 표현이 발견되지 않았습니다 (규칙 ${ruleCount}개 검사). ${DISCLAIMER}`;
  }
  return (
    `총 ${findings.length}건 발견 (high ${counts.high} · medium ${counts.medium} · low ${counts.low}, ` +
    `규칙 ${ruleCount}개 검사). ${DISCLAIMER}`
  );
}

server.setRequestHandler(CallToolRequestSchema, async (request) => {
  if (request.params.name !== 'check_ad_copy') {
    return {
      content: [{ type: 'text', text: `Unknown tool: ${request.params.name}` }],
      isError: true,
    };
  }
  const args = (request.params.arguments ?? {}) as { text?: unknown; domain?: unknown };
  if (typeof args.text !== 'string' || args.text.length === 0) {
    return {
      content: [{ type: 'text', text: "'text' 인자(문자열)가 필요합니다." }],
      isError: true,
    };
  }
  let domains: Domain[] | undefined;
  if (args.domain !== undefined) {
    if (typeof args.domain !== 'string' || !isDomain(args.domain)) {
      return {
        content: [
          { type: 'text', text: "'domain'은 cosmetics|health_food|common 중 하나여야 합니다." },
        ],
        isError: true,
      };
    }
    domains = args.domain === 'common' ? ['common'] : [args.domain, 'common'];
  }

  const result = lint(args.text, { domains });
  const structured = {
    summary: summaryLine(result),
    counts: result.counts,
    findings: result.findings.map((f) => ({
      ruleId: f.ruleId,
      domain: f.domain,
      match: f.match,
      line: f.line,
      column: f.column,
      severity: f.severity,
      violation: f.violation,
      legalBasis: f.legalBasis,
      message: f.message,
      alternatives: f.alternatives,
      ...(f.note ? { note: f.note } : {}),
    })),
  };
  return {
    content: [
      { type: 'text', text: `${structured.summary}\n\n${JSON.stringify(structured, null, 2)}` },
    ],
    structuredContent: structured,
  };
});

const transport = new StdioServerTransport();
await server.connect(transport);
