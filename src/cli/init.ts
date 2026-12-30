#!/usr/bin/env node
/**
 * shanaxon init — Zero-friction setup.
 *
 * Auto-detects which AI agents are installed, writes the MCP server block
 * into the right config file for each, and prints "restart your agent."
 * Completes in under 60 seconds with no questions asked.
 *
 * Flags:
 *   --yes | -y          Non-interactive: write to all detected agents
 *   --agent <name>      Only configure a specific agent
 *   --dry-run           Print what would be written without writing anything
 *   --workspace <path>  Override workspace root (default: cwd)
 */

import * as path from 'path';
import { promises as fs, existsSync } from 'fs';
import * as os from 'os';
import * as readline from 'readline';
import * as child_process from 'child_process';
import { getPackageVersion } from '../version';

// ─── Agent definitions ────────────────────────────────────────────────────────

export interface AgentConfig {
  name: string;
  displayName: string;
  configPaths: string[]; // checked in order; first existing or first writable is used
  mergeKey: string;      // JSON key under which mcpServers lives
}

function homeDir(): string {
  return os.homedir();
}

function appData(): string {
  return process.env.APPDATA || path.join(homeDir(), 'AppData', 'Roaming');
}

function xdgConfig(): string {
  return process.env.XDG_CONFIG_HOME || path.join(homeDir(), '.config');
}

export function getAgentDefinitions(): AgentConfig[] {
  const home = homeDir();
  return [
    {
      name: 'claude-code',
      displayName: 'Claude Code',
      configPaths: [
        path.join(home, '.claude', 'settings.json'),
      ],
      mergeKey: 'mcpServers',
    },
    {
      name: 'kiro',
      displayName: 'Kiro',
      configPaths: [
        path.join(home, '.kiro', 'settings', 'mcp.json'),
      ],
      mergeKey: 'mcpServers',
    },
    {
      name: 'gemini-cli',
      displayName: 'Gemini CLI',
      configPaths: [
        path.join(home, '.gemini', 'settings.json'),
      ],
      mergeKey: 'mcpServers',
    },
    {
      name: 'cursor',
      displayName: 'Cursor',
      configPaths:
        process.platform === 'win32'
          ? [path.join(appData(), 'Cursor', 'User', 'settings.json')]
          : process.platform === 'darwin'
            ? [path.join(home, 'Library', 'Application Support', 'Cursor', 'User', 'settings.json')]
            : [path.join(xdgConfig(), 'Cursor', 'User', 'settings.json')],
      mergeKey: 'mcpServers',
    },
    {
      name: 'continue',
      displayName: 'Continue.dev',
      configPaths: [
        path.join(home, '.continue', 'config.json'),
      ],
      mergeKey: 'mcpServers',
    },
    {
      name: 'claude-desktop',
      displayName: 'Claude Desktop',
      configPaths:
        process.platform === 'win32'
          ? [path.join(appData(), 'Claude', 'claude_desktop_config.json')]
          : process.platform === 'darwin'
            ? [path.join(home, 'Library', 'Application Support', 'Claude', 'claude_desktop_config.json')]
            : [path.join(xdgConfig(), 'Claude', 'claude_desktop_config.json')],
      mergeKey: 'mcpServers',
    },
  ];
}

/** Returns agents whose config file already exists on disk. */
export function detectInstalledAgents(agents: AgentConfig[]): AgentConfig[] {
  return agents.filter((a) => a.configPaths.some((p) => existsSync(p)));
}

/** Resolves which config file path to use for an agent (first existing, or first). */
function resolveConfigPath(agent: AgentConfig): string {
  for (const p of agent.configPaths) {
    if (existsSync(p)) return p;
  }
  return agent.configPaths[0];
}

// ─── MCP server block ─────────────────────────────────────────────────────────

function buildServerBlock(): object {
  return {
    command: 'npx',
    args: ['-y', 'shanaxon'],
  };
}

// ─── Config writer ────────────────────────────────────────────────────────────

export interface WriteResult {
  agent: string;
  configPath: string;
  status: 'written' | 'already_present' | 'skipped' | 'error';
  diff?: string;
  error?: string;
}

export async function writeAgentConfig(
  agent: AgentConfig,
  options: { dryRun?: boolean } = {},
): Promise<WriteResult> {
  const configPath = resolveConfigPath(agent);

  try {
    // Read existing config (or start fresh).
    let configData: Record<string, any> = {};
    if (existsSync(configPath)) {
      try {
        const raw = await fs.readFile(configPath, 'utf-8');
        configData = JSON.parse(raw);
      } catch {
        configData = {};
      }
    }

    // Check if already present to avoid duplicate writes.
    const servers = configData[agent.mergeKey];
    if (servers && typeof servers === 'object' && servers['shanaxon']) {
      return { agent: agent.name, configPath, status: 'already_present' };
    }

    // Merge — never overwrite existing keys.
    if (!configData[agent.mergeKey]) configData[agent.mergeKey] = {};
    configData[agent.mergeKey]['shanaxon'] = buildServerBlock();

    const newContent = JSON.stringify(configData, null, 2);
    const diff = `  + "shanaxon": { "command": "npx", "args": ["-y", "shanaxon"] }`;

    if (options.dryRun) {
      return { agent: agent.name, configPath, status: 'written', diff };
    }

    // Atomic write: temp file → rename.
    const dir = path.dirname(configPath);
    await fs.mkdir(dir, { recursive: true });
    const tmp = `${configPath}.${Date.now()}.tmp`;
    try {
      await fs.writeFile(tmp, newContent, 'utf-8');
      await fs.rename(tmp, configPath);
    } catch (writeErr) {
      await fs.unlink(tmp).catch(() => {});
      throw writeErr;
    }

    return { agent: agent.name, configPath, status: 'written', diff };
  } catch (err: any) {
    return {
      agent: agent.name,
      configPath,
      status: 'error',
      error: err?.message || String(err),
    };
  }
}

// ─── Self-test ────────────────────────────────────────────────────────────────

function selfTest(): boolean {
  try {
    child_process.execFileSync(process.execPath, [
      path.resolve(__dirname, '..', '..', 'dist', 'index.js'),
      '--version',
    ], { timeout: 5000, stdio: 'pipe' });
    return true;
  } catch {
    // Try the ts-node path in development.
    try {
      child_process.execFileSync(
        process.execPath,
        [path.resolve(__dirname, '..', 'index.ts'), '--version'],
        { timeout: 5000, stdio: 'pipe' },
      );
      return true;
    } catch {
      return false;
    }
  }
}

// ─── Interactive single-pick menu ─────────────────────────────────────────────

async function pickAgents(detected: AgentConfig[], all: AgentConfig[]): Promise<AgentConfig[]> {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  const question = (q: string): Promise<string> =>
    new Promise((resolve) => rl.question(q, resolve));

  console.log('');
  console.log('  Detected AI agents on this machine:');
  console.log('');

  const displayList = detected.length > 0 ? detected : all;
  displayList.forEach((a, i) => {
    const installed = existsSync(resolveConfigPath(a));
    console.log(`    ${i + 1})  ${a.displayName}${installed ? '' : '  (not detected)'}`);
  });
  console.log('');

  const answer = await question(
    '  Enter numbers to configure (e.g. 1 2 3), or press Enter to configure all detected: ',
  );
  rl.close();

  if (!answer.trim()) return detected;

  const indices = answer
    .trim()
    .split(/\s+/)
    .map((n) => parseInt(n, 10) - 1)
    .filter((i) => i >= 0 && i < displayList.length);

  return indices.map((i) => displayList[i]);
}

// ─── Main entry point ─────────────────────────────────────────────────────────

export async function runInit(argv: string[] = []): Promise<void> {
  let nonInteractive = argv.includes('--yes') || argv.includes('-y');
  let dryRun = argv.includes('--dry-run');
  let specificAgent: string | null = null;

  for (let i = 0; i < argv.length; i++) {
    if ((argv[i] === '--agent' || argv[i] === '-a') && argv[i + 1]) {
      specificAgent = argv[++i];
    }
  }

  const allAgents = getAgentDefinitions();
  const detectedAgents = detectInstalledAgents(allAgents);

  console.log('');
  console.log('  Shanaxon setup');
  console.log('  ──────────────────────────────────────────────────');

  if (dryRun) {
    console.log('  --dry-run: showing what would be written, not writing.');
  }

  // Determine which agents to configure.
  let targetAgents: AgentConfig[];

  if (specificAgent) {
    const found = allAgents.find((a) => a.name === specificAgent || a.displayName.toLowerCase() === specificAgent.toLowerCase());
    if (!found) {
      console.error(`  Unknown agent: "${specificAgent}"`);
      console.error(`  Known agents: ${allAgents.map((a) => a.name).join(', ')}`);
      process.exitCode = 1;
      return;
    }
    targetAgents = [found];
    nonInteractive = true;
  } else if (nonInteractive || detectedAgents.length === 0) {
    targetAgents = detectedAgents.length > 0 ? detectedAgents : allAgents;
  } else if (detectedAgents.length === 1) {
    // Single detected agent — just use it, no menu needed.
    targetAgents = detectedAgents;
    nonInteractive = true;
  } else {
    // Multiple detected — show menu.
    targetAgents = await pickAgents(detectedAgents, allAgents);
  }

  if (targetAgents.length === 0) {
    console.log('');
    console.log('  No agents selected. Here is the JSON block to add manually:');
    console.log('');
    console.log('  "mcpServers": {');
    console.log('    "shanaxon": {');
    console.log('      "command": "npx",');
    console.log('      "args": ["-y", "shanaxon"]');
    console.log('    }');
    console.log('  }');
    console.log('');
    return;
  }

  // Write configs.
  console.log('');
  if (dryRun) {
    console.log('  Would write to:');
  } else {
    console.log('  Writing MCP config...');
  }
  console.log('');

  const results: WriteResult[] = [];
  for (const agent of targetAgents) {
    const result = await writeAgentConfig(agent, { dryRun });
    results.push(result);
  }

  for (const r of results) {
    if (r.status === 'written') {
      console.log(`  ✓  ${r.agent.padEnd(20)} ${r.configPath}`);
      if (r.diff) console.log(`     ${r.diff}`);
    } else if (r.status === 'already_present') {
      console.log(`  ✓  ${r.agent.padEnd(20)} already configured`);
    } else if (r.status === 'error') {
      console.log(`  ✗  ${r.agent.padEnd(20)} failed: ${r.error}`);
    }
  }

  const written = results.filter((r) => r.status === 'written');
  const failed = results.filter((r) => r.status === 'error');

  if (failed.length > 0 && !dryRun) {
    console.log('');
    console.log('  Some configs could not be written. Add this block manually:');
    console.log('');
    console.log(JSON.stringify({ mcpServers: { shanaxon: buildServerBlock() } }, null, 2)
      .split('\n')
      .map((l) => `  ${l}`)
      .join('\n'));
  }

  if (dryRun || written.length === 0) return;

  // Self-test.
  console.log('');
  process.stdout.write('  Checking shanaxon binary… ');
  const ok = selfTest();
  console.log(ok ? '✓' : '✗ (run npx shanaxon --version to check)');

  // Final instructions.
  console.log('');
  console.log('  ──────────────────────────────────────────────────');
  console.log('  Done. Restart your agent to activate Shanaxon.');
  console.log('');
  console.log('  After your first session, run:');
  console.log('    shanaxon gain        — tokens saved this session');
  console.log('    shanaxon last        — which files were compressed');
  console.log('    shanaxon verify <f>  — inspect any compressed file');
  console.log('');
}

if (require.main === module) {
  runInit(process.argv.slice(2)).catch((err) => {
    console.error('shanaxon init failed:', err);
    process.exit(1);
  });
}
