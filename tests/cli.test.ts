import { execFileSync, execFileSync as exec } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { beforeAll, describe, expect, it } from 'vitest';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const PKG_VERSION = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')).version;
const CLI = join(ROOT, 'dist', 'cli.js');
const FIXTURES = join(ROOT, 'tests', 'fixtures');

interface RunResult {
  status: number;
  stdout: string;
  stderr: string;
}

function runCli(args: string[], input?: string): RunResult {
  try {
    const stdout = execFileSync(process.execPath, [CLI, ...args], {
      encoding: 'utf8',
      input,
      env: { ...process.env, NO_COLOR: '1' },
    });
    return { status: 0, stdout, stderr: '' };
  } catch (error) {
    const e = error as { status?: number; stdout?: string; stderr?: string };
    return {
      status: e.status ?? -1,
      stdout: String(e.stdout ?? ''),
      stderr: String(e.stderr ?? ''),
    };
  }
}

beforeAll(() => {
  if (!existsSync(CLI)) {
    exec('npx', ['tsup'], { cwd: ROOT, encoding: 'utf8', stdio: 'ignore' });
  }
}, 120_000);

describe('CLI (실제 프로세스 실행)', () => {
  it('위반 파일 검사 시 exit 1', () => {
    const r = runCli(['check', join(FIXTURES, 'violations.txt')]);
    expect(r.status).toBe(1);
    expect(r.stdout).toContain('violations.txt');
    expect(r.stdout).toContain('[HIGH]');
    expect(r.stdout).toContain('건 발견');
  });

  it('안전 파일 검사 시 exit 0', () => {
    const r = runCli(['check', join(FIXTURES, 'clean.txt')]);
    expect(r.status).toBe(0);
    expect(r.stdout).toContain('위반 없음');
  });

  it('--min-severity high는 high 미만을 걸러낸다', () => {
    const r = runCli([
      'check',
      join(FIXTURES, 'violations.txt'),
      '--min-severity',
      'high',
      '--format',
      'json',
    ]);
    expect(r.status).toBe(1);
    const parsed = JSON.parse(r.stdout) as {
      files: Array<{ findings: Array<{ severity: string }> }>;
      summary: { findings: number };
    };
    const findings = parsed.files.flatMap((f) => f.findings);
    expect(findings.length).toBeGreaterThan(0);
    expect(findings.every((f) => f.severity === 'high')).toBe(true);
  });

  it('stdin(-) 입력을 지원한다', () => {
    const bad = runCli(['check', '-'], '여드름 치료 크림');
    expect(bad.status).toBe(1);
    const ok = runCli(['check', '-'], '촉촉한 수분 크림');
    expect(ok.status).toBe(0);
  });

  it('디렉토리를 재귀 검사한다', () => {
    const r = runCli(['check', FIXTURES, '--format', 'json']);
    expect(r.status).toBe(1);
    const parsed = JSON.parse(r.stdout) as { summary: { files: number } };
    expect(parsed.summary.files).toBeGreaterThanOrEqual(2);
  });

  it('--domain 필터가 동작한다', () => {
    const r = runCli(
      ['check', '-', '--domain', 'common', '--format', 'json'],
      '여드름 치료 크림',
    );
    expect(r.status).toBe(0);
  });

  it('--version과 --help가 동작한다', () => {
    const v = runCli(['--version']);
    expect(v.status).toBe(0);
    expect(v.stdout.trim()).toBe(PKG_VERSION);
    const h = runCli(['--help']);
    expect(h.status).toBe(0);
    expect(h.stdout).toContain('Usage');
    expect(h.stdout).toContain('사용법');
  });

  it('잘못된 사용법은 exit 2', () => {
    const r = runCli(['check', join(FIXTURES, 'no-such-file.txt')]);
    expect(r.status).toBe(2);
    const bad = runCli(['frobnicate']);
    expect(bad.status).toBe(2);
  });
});
