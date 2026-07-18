#!/usr/bin/env node
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isDomain, loadRules } from './dictionary.js';
import { lintText, severityRank } from './matcher.js';
import { stripHtml } from './index.js';
import type { Domain, Finding, Severity } from './types.js';

const SUPPORTED_EXT = new Set(['.txt', '.md', '.html']);

interface CliOptions {
  targets: string[];
  format: 'pretty' | 'json';
  minSeverity: Severity;
  domains?: Domain[];
}

function pkgVersion(): string {
  const pkgPath = join(dirname(fileURLToPath(import.meta.url)), '..', 'package.json');
  return (JSON.parse(readFileSync(pkgPath, 'utf8')) as { version: string }).version;
}

const HELP = `kadlint — Korean ad-compliance linter (화장품·건강기능식품 광고 카피 검사기)

Usage / 사용법:
  kadlint check <file|dir|-> [options]

Arguments / 인자:
  <file|dir|->            .txt/.md/.html file, a directory (recursive), or '-' for stdin
                          검사할 파일·디렉토리(재귀), '-'는 표준입력

Options / 옵션:
  --format pretty|json    Output format (default: pretty) / 출력 형식
  --min-severity high|medium|low
                          Minimum severity to report (default: low) / 보고할 최소 심각도
  --domain <list>         Comma-separated: cosmetics,health_food,common (default: all)
                          검사 도메인 (쉼표 구분, 기본: 전체)
  --no-normalize          Disable separator-tolerant matching / 정규화 매칭 비활성화
  --version               Print version / 버전 출력
  --help                  Show this help / 도움말

Exit codes / 종료 코드:
  0  no findings at or above --min-severity / 위반 없음
  1  findings detected / 위반 발견
  2  usage or I/O error / 사용법·입출력 오류

Disclaimer / 면책: kadlint는 법률 자문이 아니며, 광고의 최종 법적 책임은 광고주에게 있습니다.
`;

function fail(message: string): never {
  process.stderr.write(`kadlint: ${message}\n`);
  process.exit(2);
}

function parseArgs(argv: string[]): CliOptions & { normalize: boolean } {
  if (argv.includes('--version') || argv.includes('-v')) {
    process.stdout.write(`${pkgVersion()}\n`);
    process.exit(0);
  }
  if (argv.length === 0 || argv.includes('--help') || argv.includes('-h')) {
    process.stdout.write(HELP);
    process.exit(argv.length === 0 ? 2 : 0);
  }
  const [command, ...rest] = argv;
  if (command !== 'check') fail(`unknown command '${command}' — try 'kadlint --help'`);

  const options: CliOptions & { normalize: boolean } = {
    targets: [],
    format: 'pretty',
    minSeverity: 'low',
    normalize: true,
  };
  for (let i = 0; i < rest.length; i += 1) {
    const arg = rest[i];
    const eat = (): string => {
      const value = rest[i + 1];
      if (value === undefined) fail(`missing value for ${arg}`);
      i += 1;
      return value;
    };
    if (arg === '--format') {
      const v = eat();
      if (v !== 'pretty' && v !== 'json') fail(`invalid --format '${v}'`);
      options.format = v;
    } else if (arg.startsWith('--format=')) {
      const v = arg.slice('--format='.length);
      if (v !== 'pretty' && v !== 'json') fail(`invalid --format '${v}'`);
      options.format = v;
    } else if (arg === '--min-severity' || arg.startsWith('--min-severity=')) {
      const v = arg.includes('=') ? arg.split('=')[1] : eat();
      if (v !== 'high' && v !== 'medium' && v !== 'low') fail(`invalid --min-severity '${v}'`);
      options.minSeverity = v;
    } else if (arg === '--domain' || arg.startsWith('--domain=')) {
      const v = arg.includes('=') ? arg.split('=')[1] : eat();
      const domains = v.split(',').map((d) => d.trim()).filter(Boolean);
      for (const d of domains) {
        if (!isDomain(d)) fail(`invalid domain '${d}' (cosmetics|health_food|common)`);
      }
      options.domains = domains as Domain[];
    } else if (arg === '--no-normalize') {
      options.normalize = false;
    } else if (arg === '-') {
      options.targets.push('-');
    } else if (arg.startsWith('-') && arg !== '-') {
      fail(`unknown option '${arg}'`);
    } else {
      options.targets.push(arg);
    }
  }
  if (options.targets.length === 0) fail("no input — pass a file, a directory, or '-' for stdin");
  return options;
}

function collectFiles(target: string): string[] {
  let stats;
  try {
    stats = statSync(target);
  } catch {
    fail(`cannot read '${target}'`);
  }
  if (stats.isDirectory()) {
    const found: string[] = [];
    for (const entry of readdirSync(target, { withFileTypes: true })) {
      if (entry.name.startsWith('.') || entry.name === 'node_modules') continue;
      const full = join(target, entry.name);
      if (entry.isDirectory()) found.push(...collectFiles(full));
      else if (SUPPORTED_EXT.has(extname(entry.name).toLowerCase())) found.push(full);
    }
    return found.sort();
  }
  return [target];
}

async function readStdin(): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of process.stdin) chunks.push(chunk as Buffer);
  return Buffer.concat(chunks).toString('utf8');
}

const useColor = process.stdout.isTTY === true && !process.env.NO_COLOR;
const paint = (code: string, s: string): string => (useColor ? `[${code}m${s}[0m` : s);
const SEVERITY_STYLE: Record<Severity, (s: string) => string> = {
  high: (s) => paint('1;31', s),
  medium: (s) => paint('1;33', s),
  low: (s) => paint('1;36', s),
};

function printPretty(file: string, findings: Finding[]): void {
  for (const f of findings) {
    const location = paint('2', `${file}:${f.line}:${f.column}`);
    const badge = SEVERITY_STYLE[f.severity](`[${f.severity.toUpperCase()}]`);
    process.stdout.write(
      `${location} ${badge} '${f.match}' — ${f.violation} (${f.ruleId})\n`,
    );
    process.stdout.write(`    근거: ${f.legalBasis}\n`);
    if (f.alternatives.length > 0) {
      process.stdout.write(`    대체 표현: ${f.alternatives.join(' / ')}\n`);
    }
    if (f.note) process.stdout.write(`    참고: ${f.note}\n`);
  }
}

async function main(): Promise<void> {
  const options = parseArgs(process.argv.slice(2));
  const rules = loadRules(options.domains);
  const lintOptions = {
    minSeverity: options.minSeverity,
    normalize: options.normalize,
  };

  const results: Array<{ file: string; findings: Finding[] }> = [];
  for (const target of options.targets) {
    if (target === '-') {
      const text = await readStdin();
      results.push({ file: '<stdin>', findings: lintText(text, rules, lintOptions) });
      continue;
    }
    for (const file of collectFiles(target)) {
      let text: string;
      try {
        text = readFileSync(file, 'utf8');
      } catch {
        fail(`cannot read '${file}'`);
      }
      if (extname(file).toLowerCase() === '.html') text = stripHtml(text);
      results.push({ file, findings: lintText(text, rules, lintOptions) });
    }
  }

  const all = results.flatMap((r) => r.findings);
  const counts = { high: 0, medium: 0, low: 0 };
  for (const f of all) counts[f.severity] += 1;

  if (options.format === 'json') {
    process.stdout.write(
      `${JSON.stringify(
        {
          files: results,
          summary: {
            files: results.length,
            findings: all.length,
            counts,
            ruleCount: rules.length,
            minSeverity: options.minSeverity,
          },
        },
        null,
        2,
      )}\n`,
    );
  } else {
    for (const r of results) printPretty(r.file, r.findings);
    if (all.length > 0) process.stdout.write('\n');
    const summary =
      all.length === 0
        ? paint('1;32', `✔ 위반 없음`) +
          paint('2', ` — 파일 ${results.length}개, 규칙 ${rules.length}개 검사`)
        : paint('1;31', `✖ ${all.length}건 발견`) +
          ` (high ${counts.high} · medium ${counts.medium} · low ${counts.low})` +
          paint('2', ` — 파일 ${results.length}개, 규칙 ${rules.length}개 검사`);
    process.stdout.write(`${summary}\n`);
  }

  const min = severityRank(options.minSeverity);
  const failing = all.some((f) => severityRank(f.severity) >= min);
  process.exit(failing ? 1 : 0);
}

main().catch((error: unknown) => {
  process.stderr.write(`kadlint: ${error instanceof Error ? error.message : String(error)}\n`);
  process.exit(2);
});
