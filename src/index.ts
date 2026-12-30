#!/usr/bin/env node
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { McpCompressionServer } from './server';
import { getPackageVersion } from './version';

function printHelp(version: string): void {
  console.log(`Shanaxon v${version} — Open-Source Local Context Optimization & FinOps MCP Server

Usage:
  shanaxon                         Start the MCP server over stdio (default for IDE/agent clients)
  shanaxon gain [options]          Show tokens saved and cost estimate across all sessions
  shanaxon last [options]          Show which files Shanaxon compressed in your last agent session
  shanaxon verify <file> [opts]    Inspect exactly what was preserved/elided in a compressed file
  shanaxon init [--yes | -y]       Generate .shanaxon.json and register workspace MCP configs
  shanaxon read <file> [options]   Compress one file for an LLM (works without an MCP client)
  shanaxon map [dir] [options]     Compress a directory map (default: current directory)
  shanaxon pack <paths...>         Pack files/directories into one compressed context bundle
  shanaxon impact <file> [--hops N] Show forward/reverse dependency blast radius
  shanaxon restore <hash>          Restore original source from a [shanaxon:retrieve hash=...] marker
  shanaxon report [--last N]       Show telemetry savings with recent per-operation breakdown
  shanaxon benchmark               Run AST compression benchmark against ./src in current workspace
  shanaxon export [options]        Export telemetry_ledger.json (--format json|csv --out <file>)
  shanaxon dashboard [--port N]    Start the local web analytics dashboard (default port: 3333)
  shanaxon --version | -v          Print version and exit
  shanaxon --help | -h             Show this help message and exit

shanaxon gain options:
  --model <name>                   Show cost estimate (e.g. --model claude-sonnet-4)
  --today                          Filter to today only
  --week                           Filter to last 7 days
  --graph                          Show ASCII bar chart (last 30 days)
  --workspace                      Use workspace ledger instead of global (~/.shanaxon)
  --json                           Machine-readable JSON output

shanaxon last options:
  --all                            Show all files (default: top 10)
  --json                           Machine-readable JSON output

shanaxon verify options:
  --json                           Machine-readable JSON output

Standalone workflow options:
  --root <dir>                     Run against another repository without changing directory
  --tier normal|medium|aggressive  Compression tier (default: workspace config, usually medium)
  --budget <tokens>                Hard cap for emitted output (minimum 4)
  --out <file>                     Write output inside the workspace ("-" for stdout)
  --json                           Emit structured JSON
  --raw                            Emit original uncompressed content
  --no-footer                      Omit the context receipt footer

Examples:
  shanaxon read src/billing/calculator.ts --tier normal
  shanaxon map src --budget 4000 --out context-map.txt
  shanaxon pack src/a.ts src/b.ts --tier medium
  shanaxon impact src/billing/calculator.ts --hops 2
  shanaxon report --last 10
`);
}

function parsePortArg(args: string[], defaultPort = 3333): number {
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--port' && args[i + 1]) {
      const parsed = Number(args[i + 1]);
      if (Number.isInteger(parsed) && parsed > 0 && parsed <= 65535) return parsed;
    } else if (args[i].startsWith('--port=')) {
      const parsed = Number(args[i].split('=')[1]);
      if (Number.isInteger(parsed) && parsed > 0 && parsed <= 65535) return parsed;
    }
  }
  return defaultPort;
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const cmd = args[0];

  if (cmd === '--version' || cmd === '-v') {
    console.log(getPackageVersion());
    process.exit(0);
  }

  if (cmd === '--help' || cmd === '-h' || cmd === 'help') {
    printHelp(getPackageVersion());
    process.exit(0);
  }

  if (cmd === 'init') {
    const { runInit } = await import('./cli/init');
    await runInit(args.slice(1));
    return;
  }

  if (cmd === 'gain') {
    const { runGain } = await import('./cli/gain');
    await runGain(args.slice(1));
    return;
  }

  if (cmd === 'last') {
    const { runLast } = await import('./cli/last');
    await runLast(args.slice(1));
    return;
  }

  if (cmd === 'verify') {
    const { runVerify } = await import('./cli/verify');
    await runVerify(args.slice(1));
    return;
  }

  if (cmd === 'benchmark') {
    const { runBenchmarkCli } = await import('./core/benchmarkReal');
    await runBenchmarkCli(process.cwd());
    return;
  }

  if (cmd === 'export') {
    const { runExport } = await import('./cli/export');
    await runExport(args.slice(1));
    return;
  }

  if (cmd && ['read', 'map', 'pack', 'impact', 'restore', 'report'].includes(cmd)) {
    const { runWorkflowCommand } = await import('./cli/workflow');
    await runWorkflowCommand(cmd, args.slice(1));
    return;
  }

  if (cmd === 'dashboard') {
    const port = parsePortArg(args.slice(1), 3333);
    const { startDashboardServer } = await import('./dashboard/server');
    const server = startDashboardServer(process.cwd(), port);
    server.on('listening', () => {
      const addr = server.address();
      const activePort = typeof addr === 'object' && addr ? addr.port : port;
      console.log(`Shanaxon Analytics Dashboard listening at http://localhost:${activePort}`);
    });
    return;
  }

  if (cmd && cmd.startsWith('-')) {
    console.error(`Unknown option: ${cmd}`);
    console.error('Run "shanaxon --help" for usage.');
    process.exit(1);
  }

  if (cmd) {
    console.error(`Unknown command: ${cmd}`);
    console.error('Run "shanaxon --help" for usage.');
    process.exit(1);
  }

  const mcpServer = new McpCompressionServer();
  const transport = new StdioServerTransport();

  await mcpServer.server.connect(transport);
  console.error('Shanaxon MCP server running on stdio');
}

main().catch((error) => {
  const message = error instanceof Error ? error.message : String(error);
  console.error(message);
  if (process.env.SHANAXON_DEBUG === '1' && error instanceof Error && error.stack) {
    console.error(error.stack);
  }
  process.exit(1);
});
