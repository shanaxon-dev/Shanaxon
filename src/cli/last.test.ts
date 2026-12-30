import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import * as os from 'os';
import * as path from 'path';
import * as fs from 'fs';
import { renderLastReport } from './last';
import { appendSessionEntry, readLastSession, _resetSessionForTests } from '../core/sessionLog';
import type { SessionLogEntry } from '../core/sessionLog';

// ─── Helpers ──────────────────────────────────────────────────────────────────

function tmpDir(): string {
  const d = path.join(os.tmpdir(), `shanaxon_last_test_${Date.now()}_${Math.random().toString(36).slice(2)}`);
  fs.mkdirSync(d, { recursive: true });
  return d;
}

function makeEntry(overrides: Partial<SessionLogEntry> = {}): SessionLogEntry {
  return {
    filePath: '/workspace/src/server.ts',
    relativePath: 'src/server.ts',
    tier: 'medium',
    originalTokens: 1840,
    compressedTokens: 589,
    reductionPct: 68.0,
    qualityScore: 0.918,
    qualityPassed: true,
    retrieveHash: '7de55277',
    timestamp: new Date().toISOString(),
    ...overrides,
  };
}

// ─── Unit: renderLastReport ───────────────────────────────────────────────────

describe('renderLastReport — unit', () => {
  it('shows file count in header', () => {
    const entries = [makeEntry(), makeEntry({ relativePath: 'src/core/parser.ts' })];
    const text = renderLastReport(entries);
    expect(text).toContain('2 files');
  });

  it('shows compressed and baseline counts in footer', () => {
    const entries = [
      makeEntry({ tier: 'medium' }),
      makeEntry({ tier: 'baseline', baselineReason: 'too_small', relativePath: 'src/tiny.ts' }),
    ];
    const text = renderLastReport(entries);
    expect(text).toContain('1 compressed');
    expect(text).toContain('1 served as-is');
  });

  it('shows tokens saved in footer', () => {
    const entries = [makeEntry({ originalTokens: 1000, compressedTokens: 600 })];
    const text = renderLastReport(entries);
    expect(text).toContain('400'); // 1000-600 = 400 tokens saved
  });

  it('renders baseline reason correctly', () => {
    const entry = makeEntry({ tier: 'baseline', baselineReason: 'too_small', relativePath: 'src/tiny.ts' });
    const text = renderLastReport([entry]);
    expect(text).toContain('too small');
  });

  it('renders economic gate baseline reason', () => {
    const entry = makeEntry({ tier: 'baseline', baselineReason: 'economic_gate', relativePath: 'src/a.ts' });
    const text = renderLastReport([entry]);
    expect(text).toContain('no savings');
  });

  it('renders quality fallback baseline reason', () => {
    const entry = makeEntry({ tier: 'baseline', baselineReason: 'quality_fallback', relativePath: 'src/a.ts' });
    const text = renderLastReport([entry]);
    expect(text).toContain('quality'); // "baseline (quality gate)" is now fully visible
  });

  it('shows hint to run shanaxon verify', () => {
    const text = renderLastReport([makeEntry()]);
    expect(text).toContain('shanaxon verify');
  });

  it('shows hint to run shanaxon gain', () => {
    const text = renderLastReport([makeEntry()]);
    expect(text).toContain('shanaxon gain');
  });

  it('sorts by tokens saved descending by default', () => {
    const entries = [
      makeEntry({ relativePath: 'src/small.ts', originalTokens: 200, compressedTokens: 180 }),
      makeEntry({ relativePath: 'src/big.ts', originalTokens: 2000, compressedTokens: 500 }),
    ];
    const text = renderLastReport(entries);
    // big.ts (1500 saved) should appear before small.ts (20 saved)
    expect(text.indexOf('big.ts')).toBeLessThan(text.indexOf('small.ts'));
  });

  it('--all shows all files without truncation', () => {
    const entries = Array.from({ length: 15 }, (_, i) =>
      makeEntry({ relativePath: `src/file${i}.ts` }),
    );
    const text = renderLastReport(entries, { all: true });
    for (let i = 0; i < 15; i++) {
      expect(text).toContain(`file${i}.ts`);
    }
    expect(text).not.toContain('and ');
  });

  it('without --all shows truncation hint for >10 files', () => {
    const entries = Array.from({ length: 12 }, (_, i) =>
      makeEntry({ relativePath: `src/file${i}.ts`, originalTokens: 100 + i, compressedTokens: 50 }),
    );
    const text = renderLastReport(entries);
    expect(text).toContain('and 2 more');
    expect(text).toContain('--all');
  });
});

// ─── Integration: sessionLog round-trip ──────────────────────────────────────

describe('SessionLog — integration', () => {
  let dir: string;

  beforeEach(() => {
    dir = tmpDir();
    _resetSessionForTests();
  });

  afterEach(() => {
    _resetSessionForTests();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('readLastSession returns null when no session file exists', async () => {
    const result = await readLastSession(dir);
    expect(result).toBeNull();
  });

  it('appendSessionEntry writes last_session.json', async () => {
    appendSessionEntry(dir, makeEntry({ filePath: path.join(dir, 'src/a.ts'), relativePath: 'src/a.ts' }));

    // Wait for async write to complete.
    await new Promise((r) => setTimeout(r, 600));

    const session = await readLastSession(dir);
    expect(session).not.toBeNull();
    expect(session!.entries).toHaveLength(1);
    expect(session!.entries[0].relativePath).toBe('src/a.ts');
  }, 10_000);

  it('multiple appendSessionEntry calls accumulate in the same session', async () => {
    appendSessionEntry(dir, makeEntry({ filePath: path.join(dir, 'src/a.ts'), relativePath: 'src/a.ts' }));
    appendSessionEntry(dir, makeEntry({ filePath: path.join(dir, 'src/b.ts'), relativePath: 'src/b.ts' }));
    appendSessionEntry(dir, makeEntry({ filePath: path.join(dir, 'src/c.ts'), relativePath: 'src/c.ts' }));

    await new Promise((r) => setTimeout(r, 600));

    const session = await readLastSession(dir);
    expect(session).not.toBeNull();
    expect(session!.entries).toHaveLength(3);
  }, 10_000);

  it('session file is valid JSON after concurrent writes', async () => {
    for (let i = 0; i < 8; i++) {
      appendSessionEntry(dir, makeEntry({
        filePath: path.join(dir, `src/f${i}.ts`),
        relativePath: `src/f${i}.ts`,
      }));
    }

    await new Promise((r) => setTimeout(r, 800));

    const logPath = path.join(dir, '.shanaxon', 'last_session.json');
    expect(fs.existsSync(logPath)).toBe(true);
    const raw = fs.readFileSync(logPath, 'utf-8');
    expect(() => JSON.parse(raw)).not.toThrow();
    const parsed = JSON.parse(raw);
    expect(parsed.entries).toHaveLength(8);
  }, 10_000);

  it('session has sessionId and startedAt fields', async () => {
    appendSessionEntry(dir, makeEntry({ filePath: path.join(dir, 'src/x.ts'), relativePath: 'src/x.ts' }));
    await new Promise((r) => setTimeout(r, 600));
    const session = await readLastSession(dir);
    expect(session!.sessionId).toBeTruthy();
    expect(session!.startedAt).toBeTruthy();
    expect(() => new Date(session!.startedAt).toISOString()).not.toThrow();
  }, 10_000);
});
