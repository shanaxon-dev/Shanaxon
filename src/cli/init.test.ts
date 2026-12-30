import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import * as os from 'os';
import * as path from 'path';
import * as fs from 'fs';
import {
  getAgentDefinitions,
  detectInstalledAgents,
  writeAgentConfig,
  type AgentConfig,
} from './init';

// ─── Helpers ──────────────────────────────────────────────────────────────────

function tmpDir(): string {
  const d = path.join(os.tmpdir(), `shanaxon_init_test_${Date.now()}_${Math.random().toString(36).slice(2)}`);
  fs.mkdirSync(d, { recursive: true });
  return d;
}

function makeTestAgent(dir: string, name = 'test-agent'): AgentConfig {
  return {
    name,
    displayName: `Test Agent (${name})`,
    configPaths: [path.join(dir, 'settings.json')],
    mergeKey: 'mcpServers',
  };
}

// ─── Unit: getAgentDefinitions ────────────────────────────────────────────────

describe('getAgentDefinitions — unit', () => {
  it('returns at least 5 known agents', () => {
    const agents = getAgentDefinitions();
    expect(agents.length).toBeGreaterThanOrEqual(5);
  });

  it('every agent has name, displayName, configPaths, mergeKey', () => {
    for (const a of getAgentDefinitions()) {
      expect(typeof a.name).toBe('string');
      expect(typeof a.displayName).toBe('string');
      expect(Array.isArray(a.configPaths)).toBe(true);
      expect(a.configPaths.length).toBeGreaterThan(0);
      expect(typeof a.mergeKey).toBe('string');
    }
  });

  it('includes claude-code, kiro, gemini-cli, cursor, continue', () => {
    const names = getAgentDefinitions().map((a) => a.name);
    expect(names).toContain('claude-code');
    expect(names).toContain('kiro');
    expect(names).toContain('gemini-cli');
    expect(names).toContain('cursor');
    expect(names).toContain('continue');
  });

  it('configPaths are absolute paths', () => {
    for (const a of getAgentDefinitions()) {
      for (const p of a.configPaths) {
        expect(path.isAbsolute(p)).toBe(true);
      }
    }
  });
});

// ─── Unit: detectInstalledAgents ─────────────────────────────────────────────

describe('detectInstalledAgents — unit', () => {
  let dir: string;

  beforeEach(() => { dir = tmpDir(); });
  afterEach(() => { fs.rmSync(dir, { recursive: true, force: true }); });

  it('returns empty array when no agent config files exist', () => {
    const agents = getAgentDefinitions();
    // Real agents' config paths almost certainly do not exist in a tmp dir.
    const fakeAgents = agents.map((a) => ({
      ...a,
      configPaths: [path.join(dir, `${a.name}.json`)],
    }));
    expect(detectInstalledAgents(fakeAgents)).toHaveLength(0);
  });

  it('detects an agent whose config file exists', () => {
    const configPath = path.join(dir, 'settings.json');
    fs.writeFileSync(configPath, '{}', 'utf-8');
    const fakeAgent = makeTestAgent(dir);
    const detected = detectInstalledAgents([fakeAgent]);
    expect(detected).toHaveLength(1);
    expect(detected[0].name).toBe('test-agent');
  });

  it('returns only agents whose config file exists', () => {
    const present = makeTestAgent(dir, 'present');
    fs.writeFileSync(present.configPaths[0], '{}', 'utf-8');
    const absent = makeTestAgent(tmpDir(), 'absent');
    const detected = detectInstalledAgents([present, absent]);
    expect(detected.map((a) => a.name)).toEqual(['present']);
  });
});

// ─── Unit: writeAgentConfig ───────────────────────────────────────────────────

describe('writeAgentConfig — unit', () => {
  let dir: string;

  beforeEach(() => { dir = tmpDir(); });
  afterEach(() => { fs.rmSync(dir, { recursive: true, force: true }); });

  it('creates config file when it does not exist', async () => {
    const agent = makeTestAgent(dir);
    const result = await writeAgentConfig(agent);
    expect(result.status).toBe('written');
    expect(fs.existsSync(agent.configPaths[0])).toBe(true);
  });

  it('written config contains shanaxon mcpServers entry', async () => {
    const agent = makeTestAgent(dir);
    await writeAgentConfig(agent);
    const raw = fs.readFileSync(agent.configPaths[0], 'utf-8');
    const data = JSON.parse(raw);
    expect(data.mcpServers?.shanaxon).toBeDefined();
    expect(data.mcpServers.shanaxon.command).toBe('npx');
    expect(data.mcpServers.shanaxon.args).toContain('shanaxon');
  });

  it('merges with existing config — does not overwrite existing keys', async () => {
    const agent = makeTestAgent(dir);
    const existing = { mcpServers: { 'other-tool': { command: 'node', args: [] } }, foo: 'bar' };
    fs.writeFileSync(agent.configPaths[0], JSON.stringify(existing), 'utf-8');

    await writeAgentConfig(agent);
    const raw = fs.readFileSync(agent.configPaths[0], 'utf-8');
    const data = JSON.parse(raw);
    expect(data.mcpServers?.['other-tool']).toBeDefined();
    expect(data.mcpServers?.['shanaxon']).toBeDefined();
    expect(data.foo).toBe('bar'); // non-mcp keys preserved
  });

  it('returns already_present when shanaxon is already configured', async () => {
    const agent = makeTestAgent(dir);
    const existing = { mcpServers: { shanaxon: { command: 'npx', args: ['-y', 'shanaxon'] } } };
    fs.writeFileSync(agent.configPaths[0], JSON.stringify(existing), 'utf-8');

    const result = await writeAgentConfig(agent);
    expect(result.status).toBe('already_present');
  });

  it('does not duplicate shanaxon entry on repeated writes', async () => {
    const agent = makeTestAgent(dir);
    await writeAgentConfig(agent);
    await writeAgentConfig(agent); // second write

    const raw = fs.readFileSync(agent.configPaths[0], 'utf-8');
    const data = JSON.parse(raw);
    // Should still be exactly one shanaxon entry
    expect(Object.keys(data.mcpServers).filter((k) => k === 'shanaxon').length).toBe(1);
  });

  it('--dry-run does not write to disk', async () => {
    const agent = makeTestAgent(dir);
    const result = await writeAgentConfig(agent, { dryRun: true });
    expect(result.status).toBe('written');
    expect(result.diff).toBeTruthy();
    expect(fs.existsSync(agent.configPaths[0])).toBe(false); // not written
  });

  it('gracefully handles corrupted JSON in existing config', async () => {
    const agent = makeTestAgent(dir);
    fs.writeFileSync(agent.configPaths[0], '{ corrupted json !!!', 'utf-8');
    // Should not throw — treats corrupted file as empty and rewrites.
    const result = await writeAgentConfig(agent);
    expect(result.status).toBe('written');
    // File must now be valid JSON.
    const raw = fs.readFileSync(agent.configPaths[0], 'utf-8');
    expect(() => JSON.parse(raw)).not.toThrow();
  });

  it('creates parent directory if it does not exist', async () => {
    const agent: AgentConfig = {
      ...makeTestAgent(dir),
      configPaths: [path.join(dir, 'deep', 'nested', 'dir', 'settings.json')],
    };
    const result = await writeAgentConfig(agent);
    expect(result.status).toBe('written');
    expect(fs.existsSync(agent.configPaths[0])).toBe(true);
  });

  it('returns diff string in result', async () => {
    const agent = makeTestAgent(dir);
    const result = await writeAgentConfig(agent);
    expect(typeof result.diff).toBe('string');
    expect(result.diff!.length).toBeGreaterThan(0);
    expect(result.diff).toContain('shanaxon');
  });
});

// ─── Integration: --dry-run shows diff without side effects ──────────────────

describe('writeAgentConfig --dry-run — integration', () => {
  let dir: string;

  beforeEach(() => { dir = tmpDir(); });
  afterEach(() => { fs.rmSync(dir, { recursive: true, force: true }); });

  it('dry-run on existing config shows diff but does not modify file', async () => {
    const agent = makeTestAgent(dir);
    const original = { mcpServers: { 'existing-tool': { command: 'node' } } };
    fs.writeFileSync(agent.configPaths[0], JSON.stringify(original), 'utf-8');

    const result = await writeAgentConfig(agent, { dryRun: true });
    expect(result.status).toBe('written');
    expect(result.diff).toContain('shanaxon');

    // File must be unchanged.
    const after = JSON.parse(fs.readFileSync(agent.configPaths[0], 'utf-8'));
    expect(after.mcpServers?.shanaxon).toBeUndefined();
    expect(after.mcpServers?.['existing-tool']).toBeDefined();
  });
});
