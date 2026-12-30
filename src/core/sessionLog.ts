/**
 * SessionLog — per-session transparency record.
 *
 * Written atomically to .shanaxon/last_session.json at the end of each
 * read_optimized_file call. `shanaxon last` and `shanaxon verify` read this
 * file to show the developer exactly what Shanaxon did during the last session.
 */

import { promises as fs } from 'fs';
import * as path from 'path';

export interface SessionLogEntry {
  filePath: string;
  relativePath: string;
  tier: 'normal' | 'medium' | 'aggressive' | 'omitted' | 'baseline';
  baselineReason?: string; // why we served baseline: 'too_small' | 'economic_gate' | 'quality_fallback' | 'economics_disabled'
  originalTokens: number;
  compressedTokens: number;
  reductionPct: number;
  qualityScore: number;
  qualityPassed: boolean;
  retrieveHash: string | null; // hash from [shanaxon:retrieve hash=...] marker, or null
  timestamp: string;
}

export interface SessionLog {
  sessionId: string;
  startedAt: string;
  workspaceRoot: string;
  entries: SessionLogEntry[];
}

// ─── Write queue (serialized per workspace root) ──────────────────────────────

const writeQueues = new Map<string, Promise<void>>();

function enqueueWrite(key: string, task: () => Promise<void>): Promise<void> {
  const prev = writeQueues.get(key) ?? Promise.resolve();
  const next = prev.catch(() => {}).then(task);
  writeQueues.set(key, next);
  return next;
}

// ─── In-memory session accumulator (singleton per process) ───────────────────

let currentSession: SessionLog | null = null;

function ensureSession(workspaceRoot: string): SessionLog {
  if (!currentSession || currentSession.workspaceRoot !== workspaceRoot) {
    currentSession = {
      sessionId: `session_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
      startedAt: new Date().toISOString(),
      workspaceRoot,
      entries: [],
    };
  }
  return currentSession;
}

/**
 * Appends a file-compression result to the in-memory session and flushes to
 * .shanaxon/last_session.json.
 * Non-blocking: errors are silently swallowed so they never affect MCP responses.
 */
export function appendSessionEntry(
  workspaceRoot: string,
  entry: SessionLogEntry,
): void {
  const session = ensureSession(workspaceRoot);
  session.entries.push(entry);
  flushSession(workspaceRoot, session).catch(() => {});
}

async function flushSession(workspaceRoot: string, session: SessionLog): Promise<void> {
  const logPath = path.resolve(workspaceRoot, '.shanaxon', 'last_session.json');
  await enqueueWrite(logPath, async () => {
    try {
      const dir = path.dirname(logPath);
      await fs.mkdir(dir, { recursive: true });
      const tmp = `${logPath}.${Date.now()}.${Math.random().toString(36).slice(2, 6)}.tmp`;
      try {
        await fs.writeFile(tmp, JSON.stringify(session, null, 2), 'utf-8');
        await fs.rename(tmp, logPath);
      } catch {
        await fs.unlink(tmp).catch(() => {});
      }
    } catch {}
  });
}

/**
 * Reads the last session log from .shanaxon/last_session.json.
 * Returns null if no session has been recorded yet.
 */
export async function readLastSession(workspaceRoot: string): Promise<SessionLog | null> {
  const logPath = path.resolve(workspaceRoot, '.shanaxon', 'last_session.json');
  try {
    const raw = await fs.readFile(logPath, 'utf-8');
    return JSON.parse(raw) as SessionLog;
  } catch {
    return null;
  }
}

/**
 * Extracts the retrieve hash from a [shanaxon:retrieve hash=XXXXXXXX] marker,
 * or returns null if the marker is not present.
 */
export function extractRetrieveHash(content: string): string | null {
  const match = content.match(/\[shanaxon:retrieve hash=([a-f0-9]{8})\]/i);
  return match ? match[1] : null;
}

/** Resets in-memory session — for testing only. */
export function _resetSessionForTests(): void {
  currentSession = null;
  writeQueues.clear();
}
