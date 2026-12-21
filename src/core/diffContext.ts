import { execFile } from 'child_process';
import * as path from 'path';
import * as fs from 'fs';

/**
 * Returns only the changed git hunks of a file (with configurable context lines)
 * rather than sending the full file. Safe against missing git CLI binaries & non-git directories.
 */
export async function getFileDiffContext(
  filePath: string,
  workspaceRoot: string,
  contextLines = 10
): Promise<string> {
  const absPath = path.resolve(filePath);
  const relPath = path.relative(workspaceRoot, absPath).replace(/\\/g, '/');

  const gitDir = path.join(workspaceRoot, '.git');
  if (!fs.existsSync(gitDir)) {
    return `[Shanaxon Diff Mode] Git repository uninitialized in workspace.`;
  }

  const safeContextLines = Math.max(0, Math.floor(Number(contextLines) || 10));
  const noChangesMessage = `[Shanaxon Diff Mode] No uncommitted changes detected for: ${relPath}`;

  const runGit = (args: string[]): Promise<{ err: any; stdout: string }> =>
    new Promise((resolve) => {
      execFile('git', args, { cwd: workspaceRoot }, (err, stdout) => {
        resolve({ err, stdout: stdout ? stdout.toString() : '' });
      });
    });

  // `git diff HEAD` includes both staged and unstaged changes relative to the
  // last commit. Fall back to the staged diff for unborn HEAD (fresh repos).
  const headDiff = await runGit(['diff', `-U${safeContextLines}`, 'HEAD', '--', relPath]);
  if (headDiff.err && (headDiff.err as any).code === 'ENOENT') {
    return `[Shanaxon Diff Mode] Git executable not found on system PATH.`;
  }
  if (!headDiff.err && headDiff.stdout.trim()) {
    return headDiff.stdout.trim();
  }

  if (headDiff.err) {
    const stagedDiff = await runGit(['diff', `-U${safeContextLines}`, '--cached', '--', relPath]);
    if (stagedDiff.err && (stagedDiff.err as any).code === 'ENOENT') {
      return `[Shanaxon Diff Mode] Git executable not found on system PATH.`;
    }
    if (!stagedDiff.err && stagedDiff.stdout.trim()) {
      return stagedDiff.stdout.trim();
    }

    const plainDiff = await runGit(['diff', `-U${safeContextLines}`, '--', relPath]);
    if (plainDiff.err && (plainDiff.err as any).code === 'ENOENT') {
      return `[Shanaxon Diff Mode] Git executable not found on system PATH.`;
    }
    if (!plainDiff.err && plainDiff.stdout.trim()) {
      return plainDiff.stdout.trim();
    }
  }

  return noChangesMessage;
}
