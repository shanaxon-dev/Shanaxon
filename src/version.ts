import * as fs from 'fs';
import * as path from 'path';

const FALLBACK_VERSION = '6.1.3';

/**
 * Reads the package version from the repository/package root so the MCP server
 * and CLI report the same version as package.json.
 */
export function getPackageVersion(): string {
  try {
    const pkgPath = path.resolve(__dirname, '../package.json');
    const parsed = JSON.parse(fs.readFileSync(pkgPath, 'utf-8'));
    return typeof parsed.version === 'string' && parsed.version.trim().length > 0
      ? parsed.version
      : FALLBACK_VERSION;
  } catch {
    return FALLBACK_VERSION;
  }
}
