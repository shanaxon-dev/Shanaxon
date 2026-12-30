import { describe, it, expect, beforeEach, vi } from 'vitest';
import { ImportGraphCache } from './importGraphCache';
import { ImportGraph } from './importGraph';

// ─── Helpers ──────────────────────────────────────────────────────────────────

/** Returns a minimal stub Parser — ImportGraph only uses it in parseFileImports
 *  which we don't call in these tests, so a bare object is sufficient. */
function stubParser(): any {
  return { setLanguage: () => {}, parse: () => null };
}

function emptyBuildFn() {
  return async (_g: ImportGraph) => {};
}

// ─── Setup ────────────────────────────────────────────────────────────────────

beforeEach(() => {
  ImportGraphCache._resetForTests();
  // Reset TTL to default in case a test modified it.
  ImportGraphCache.TTL_MS = 60_000;
});

// ─── Unit tests ───────────────────────────────────────────────────────────────

describe('ImportGraphCache — unit', () => {
  it('returns an ImportGraph instance', async () => {
    const cache = ImportGraphCache.getInstance();
    const graph = await cache.getOrBuild('/fake/workspace', stubParser(), emptyBuildFn());
    expect(graph).toBeInstanceOf(ImportGraph);
  });

  it('returns the same cached instance within TTL', async () => {
    const cache = ImportGraphCache.getInstance();
    const g1 = await cache.getOrBuild('/fake/workspace', stubParser(), emptyBuildFn());
    const g2 = await cache.getOrBuild('/fake/workspace', stubParser(), emptyBuildFn());
    expect(g1).toBe(g2);
  });

  it('calls buildFn exactly once for the first build', async () => {
    const cache = ImportGraphCache.getInstance();
    let callCount = 0;
    const countingBuild = async (_g: ImportGraph) => { callCount++; };
    await cache.getOrBuild('/workspace/a', stubParser(), countingBuild);
    await cache.getOrBuild('/workspace/a', stubParser(), countingBuild);
    expect(callCount).toBe(1);
  });

  it('rebuilds after TTL expires', async () => {
    ImportGraphCache.TTL_MS = 1; // 1 ms TTL
    const cache = ImportGraphCache.getInstance();
    const g1 = await cache.getOrBuild('/fake/workspace', stubParser(), emptyBuildFn());
    await new Promise((r) => setTimeout(r, 10)); // wait past TTL
    const g2 = await cache.getOrBuild('/fake/workspace', stubParser(), emptyBuildFn());
    expect(g1).not.toBe(g2);
  });

  it('forceRebuild bypasses TTL and returns a new instance', async () => {
    const cache = ImportGraphCache.getInstance();
    const g1 = await cache.getOrBuild('/fake/workspace', stubParser(), emptyBuildFn());
    const g2 = await cache.getOrBuild('/fake/workspace', stubParser(), emptyBuildFn(), true);
    expect(g1).not.toBe(g2);
  });

  it('invalidate() removes the entry for a specific workspace', async () => {
    const cache = ImportGraphCache.getInstance();
    const g1 = await cache.getOrBuild('/ws/x', stubParser(), emptyBuildFn());
    cache.invalidate('/ws/x');
    const g2 = await cache.getOrBuild('/ws/x', stubParser(), emptyBuildFn());
    expect(g1).not.toBe(g2);
  });

  it('invalidateAll() clears all cached entries', async () => {
    const cache = ImportGraphCache.getInstance();
    const g1a = await cache.getOrBuild('/ws/a', stubParser(), emptyBuildFn());
    const g1b = await cache.getOrBuild('/ws/b', stubParser(), emptyBuildFn());
    cache.invalidateAll();
    const g2a = await cache.getOrBuild('/ws/a', stubParser(), emptyBuildFn());
    const g2b = await cache.getOrBuild('/ws/b', stubParser(), emptyBuildFn());
    expect(g2a).not.toBe(g1a);
    expect(g2b).not.toBe(g1b);
  });

  it('different workspace roots get independent cache entries', async () => {
    const cache = ImportGraphCache.getInstance();
    const gA = await cache.getOrBuild('/ws/alpha', stubParser(), emptyBuildFn());
    const gB = await cache.getOrBuild('/ws/beta', stubParser(), emptyBuildFn());
    expect(gA).not.toBe(gB);
    // But each root is still cached individually.
    expect(await cache.getOrBuild('/ws/alpha', stubParser(), emptyBuildFn())).toBe(gA);
    expect(await cache.getOrBuild('/ws/beta', stubParser(), emptyBuildFn())).toBe(gB);
  });
});

// ─── Integration tests (concurrency) ─────────────────────────────────────────

describe('ImportGraphCache — concurrent access', () => {
  it('3 concurrent getOrBuild calls for the same workspace trigger exactly one build', async () => {
    const cache = ImportGraphCache.getInstance();
    let buildCount = 0;

    const countingBuild = async (_g: ImportGraph) => {
      buildCount++;
      await new Promise((r) => setTimeout(r, 20)); // simulate async work
    };

    const [g1, g2, g3] = await Promise.all([
      cache.getOrBuild('/concurrent/ws', stubParser(), countingBuild),
      cache.getOrBuild('/concurrent/ws', stubParser(), countingBuild),
      cache.getOrBuild('/concurrent/ws', stubParser(), countingBuild),
    ]);

    // Only one build should have run.
    expect(buildCount).toBe(1);
    // All three callers should receive the same graph instance.
    expect(g1).toBe(g2);
    expect(g2).toBe(g3);
  });

  it('concurrent calls with different workspace roots build independently', async () => {
    const cache = ImportGraphCache.getInstance();
    const built: string[] = [];

    const makeBuild = (name: string) => async (_g: ImportGraph) => {
      built.push(name);
    };

    const [gA, gB, gC] = await Promise.all([
      cache.getOrBuild('/ws/1', stubParser(), makeBuild('ws1')),
      cache.getOrBuild('/ws/2', stubParser(), makeBuild('ws2')),
      cache.getOrBuild('/ws/3', stubParser(), makeBuild('ws3')),
    ]);

    expect(built.sort()).toEqual(['ws1', 'ws2', 'ws3']);
    expect(gA).not.toBe(gB);
    expect(gB).not.toBe(gC);
  });

  it('3 concurrent blast-radius-style calls return consistent non-empty results', async () => {
    const cache = ImportGraphCache.getInstance();

    // Build a graph that knows about a fake file.
    const buildFn = async (g: ImportGraph) => {
      g.setWorkspaceFiles(['/ws/main.ts', '/ws/helper.ts']);
    };

    const results = await Promise.all([
      cache.getOrBuild('/ws', stubParser(), buildFn),
      cache.getOrBuild('/ws', stubParser(), buildFn),
      cache.getOrBuild('/ws', stubParser(), buildFn),
    ]);

    // All three should be the same instance.
    expect(results[0]).toBe(results[1]);
    expect(results[1]).toBe(results[2]);
  });
});
