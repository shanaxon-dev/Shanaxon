import * as path from 'path';
import Parser from 'web-tree-sitter';
import { ImportGraph } from './importGraph';

/**
 * Cache entry storing a fully-built ImportGraph alongside the timestamp it was
 * constructed, keyed by workspace root.
 */
interface CacheEntry {
  graph: ImportGraph;
  builtAt: number;
}

/**
 * ImportGraphCache — per-workspace-root TTL cache for ImportGraph instances.
 *
 * Problem this solves:
 *   The original server code stored a single shared ImportGraph on the server
 *   instance. Any two concurrent tool calls that needed the graph would race:
 *   the first call does `graph.clear()` and starts rebuilding; the second call
 *   hits the same instance mid-rebuild and gets an empty or partial graph.
 *
 * Solution:
 *   Each call to `getOrBuild` checks whether a usable cached graph exists for
 *   that workspace root within the TTL window. If yes, it returns the cached
 *   instance immediately. If no, it builds a *new* graph instance (never
 *   mutating an in-use cache entry), then stores it. The build itself is
 *   serialised per workspace root via a pending-promise map so that N concurrent
 *   first-time callers only trigger one build, not N parallel rebuilds.
 */
export class ImportGraphCache {
  private static instance: ImportGraphCache;

  /** TTL in milliseconds before the cached graph is considered stale. */
  static TTL_MS = 60_000;

  private cache = new Map<string, CacheEntry>();
  private building = new Map<string, Promise<ImportGraph>>();

  private constructor() {}

  public static getInstance(): ImportGraphCache {
    if (!ImportGraphCache.instance) {
      ImportGraphCache.instance = new ImportGraphCache();
    }
    return ImportGraphCache.instance;
  }

  /**
   * Returns a fresh or cached ImportGraph for the given workspace root.
   *
   * @param workspaceRoot  Absolute path to the workspace root.
   * @param parser         The Tree-Sitter parser instance (from the engine).
   * @param buildFn        Async function that populates a fresh ImportGraph.
   *                       Receives the new, empty graph to fill in.
   * @param forceRebuild   If true, bypasses the TTL and forces a rebuild.
   */
  public async getOrBuild(
    workspaceRoot: string,
    parser: Parser,
    buildFn: (graph: ImportGraph) => Promise<void>,
    forceRebuild = false,
  ): Promise<ImportGraph> {
    const key = path.resolve(workspaceRoot);
    const now = Date.now();

    // 1. Return cached entry if still fresh and no force-rebuild requested.
    if (!forceRebuild) {
      const entry = this.cache.get(key);
      if (entry && now - entry.builtAt < ImportGraphCache.TTL_MS) {
        return entry.graph;
      }
    }

    // 2. If a build is already in-flight for this key, wait for it.
    const inflight = this.building.get(key);
    if (inflight) {
      return inflight;
    }

    // 3. Start a new build, serialise concurrent callers behind it.
    const buildPromise = (async (): Promise<ImportGraph> => {
      const freshGraph = new ImportGraph(parser);
      await buildFn(freshGraph);
      this.cache.set(key, { graph: freshGraph, builtAt: Date.now() });
      return freshGraph;
    })();

    this.building.set(key, buildPromise);

    try {
      const result = await buildPromise;
      return result;
    } finally {
      this.building.delete(key);
    }
  }

  /**
   * Invalidates the cached graph for a workspace root, forcing the next call
   * to `getOrBuild` to trigger a rebuild regardless of TTL.
   */
  public invalidate(workspaceRoot: string): void {
    this.cache.delete(path.resolve(workspaceRoot));
  }

  /**
   * Invalidates all cached graphs. Used by `reindex_workspace`.
   */
  public invalidateAll(): void {
    this.cache.clear();
  }

  /** For tests only — resets singleton state. */
  public static _resetForTests(): void {
    ImportGraphCache.instance = undefined as unknown as ImportGraphCache;
  }
}
