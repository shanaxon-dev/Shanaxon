import * as fs from 'fs';
import * as path from 'path';
import { TaskType } from '../types';

export interface CorpusTaskProvenance {
  provenanceType: 'local_workspace_snapshot' | 'synthetic_fixture' | 'external_oss_fixture';
  repository: string;
  commitSha: string;
  license: string;
  language: string;
  projectSize: 'small' | 'medium' | 'large';
  taskType: TaskType;
  workloadType: 'code_small' | 'code_medium' | 'code_large' | 'prose' | 'mixed' | 'minimal' | 'adversarial';
  sourceNote: string;
}

export interface CorpusTask {
  id: string;
  title: string;
  provenance: CorpusTaskProvenance;
  rawContent: string;
  taskQuery?: string;
  expectedMinQualityScore: number;
  tags: string[];
}

export interface CorpusDefinition {
  version: string;
  generatedAt: string;
  totalTasks: number;
  localWorkspaceRatioPct: number;
  syntheticFixtureRatioPct: number;
  provenanceNote: string;
  tasks: CorpusTask[];
}

/**
 * Builds and loads the local validation corpus. It contains:
 * - a nominal 120-task local bucket: snapshots of TypeScript files from this
 *   local workspace (`src/`) with any remaining slots filled by synthetic
 *   minimal/adversarial fixtures, and
 * - 80 self-contained synthetic fixtures generated locally across four languages.
 *
 * No upstream repository is cloned, pinned, or fetched. `commitSha` values are
 * descriptive labels for the local snapshot or synthetic fixture generator,
 * not Git object hashes from third-party repositories.
 */
export class CorpusBuilder {
  private workspaceRoot: string;
  private corpusPath: string;

  constructor(workspaceRoot: string) {
    this.workspaceRoot = workspaceRoot;
    this.corpusPath = path.resolve(workspaceRoot, 'validation', 'corpus', 'corpus_v1.json');
  }

  public async buildAndSaveCorpus(): Promise<CorpusDefinition> {
    const tasks: CorpusTask[] = [];

    // 1. Local bucket (up to 120 tasks; available workspace snapshots, then synthetic fillers)
    const localFiles = this.scanLocalWorkspace();
    let idCounter = 1;

    for (const file of localFiles) {
      if (tasks.length >= 120) break;

      const content = fs.readFileSync(file.fullPath, 'utf-8');
      if (content.length < 50) continue;

      const sizeCategory: 'small' | 'medium' | 'large' =
        content.length < 1500 ? 'small' : content.length < 8000 ? 'medium' : 'large';

      const workloadType =
        content.length < 500
          ? 'code_small'
          : content.length < 5000
          ? 'code_medium'
          : 'code_large';

      const id = `TASK_LOCAL_${String(idCounter++).padStart(3, '0')}`;
      tasks.push({
        id,
        title: `Local Workspace File: ${path.basename(file.fullPath)}`,
        provenance: {
          provenanceType: 'local_workspace_snapshot',
          repository: 'local-workspace',
          commitSha: 'local-workspace-snapshot',
          license: 'local-workspace',
          language: file.ext === '.ts' || file.ext === '.tsx' ? 'typescript' : 'markdown',
          projectSize: sizeCategory,
          taskType: content.includes('class') ? 'refactoring' : 'bug_investigation',
          workloadType,
          sourceNote: 'Snapshot of a TypeScript file from this local workspace src/ directory at corpus build time.',
        },
        rawContent: content,
        taskQuery: `Optimize context for ${path.basename(file.fullPath)} while retaining signatures and types.`,
        expectedMinQualityScore: 0.85,
        tags: ['local_workspace', sizeCategory, file.ext.replace('.', '')],
      });
    }

    // Add synthetic minimal/adversarial fixtures if needed to reach 120
    while (tasks.length < 120) {
      const idx = tasks.length + 1;
      if (idx % 2 === 0) {
        tasks.push({
          id: `TASK_LOCAL_${String(idCounter++).padStart(3, '0')}`,
          title: `Synthetic Minimal Query Fixture ${idx}`,
          provenance: {
            provenanceType: 'synthetic_fixture',
            repository: 'synthetic-fixture',
            commitSha: 'synthetic-fixture-v1',
            license: 'synthetic',
            language: 'typescript',
            projectSize: 'small',
            taskType: 'one_off_query',
            workloadType: 'minimal',
            sourceNote: 'Self-contained synthetic minimal fixture generated locally by CorpusBuilder.',
          },
          rawContent: `function getVersion(): string { return '6.1.1'; }`,
          taskQuery: 'What is the version number?',
          expectedMinQualityScore: 0.90,
          tags: ['synthetic_fixture', 'minimal', 'query'],
        });
      } else {
        tasks.push({
          id: `TASK_LOCAL_${String(idCounter++).padStart(3, '0')}`,
          title: `Synthetic Adversarial Symbol Density Fixture ${idx}`,
          provenance: {
            provenanceType: 'synthetic_fixture',
            repository: 'synthetic-fixture',
            commitSha: 'synthetic-fixture-v1',
            license: 'synthetic',
            language: 'typescript',
            projectSize: 'medium',
            taskType: 'architecture_design',
            workloadType: 'adversarial',
            sourceNote: 'Self-contained synthetic dense-symbol fixture generated locally by CorpusBuilder.',
          },
          rawContent: `export type Key = string; export interface Config { id: Key; flag: boolean; opts: Record<string, number>; } export function exec(c: Config): void { if (c.flag) { console.log(c.id); } }`,
          taskQuery: 'Refactor configuration interfaces and check safety boundaries.',
          expectedMinQualityScore: 0.85,
          tags: ['synthetic_fixture', 'adversarial', 'dense_symbols'],
        });
      }
    }

    // 2. Self-contained synthetic multi-language fixtures (80 tasks)
    const syntheticLanguages = ['javascript', 'python', 'go', 'rust'] as const;

    let syntheticCounter = 1;
    for (let i = 0; i < 80; i++) {
      const language = syntheticLanguages[i % syntheticLanguages.length];
      const workloadType: CorpusTaskProvenance['workloadType'] =
        i % 4 === 0 ? 'code_small' : i % 4 === 1 ? 'code_medium' : i % 4 === 2 ? 'code_large' : 'prose';

      const taskType: TaskType =
        i % 5 === 0
          ? 'architecture_design'
          : i % 5 === 1
          ? 'bug_investigation'
          : i % 5 === 2
          ? 'refactoring'
          : i % 5 === 3
          ? 'new_feature'
          : 'one_off_query';

      const id = `TASK_SYNTHETIC_${String(syntheticCounter++).padStart(3, '0')}`;
      const syntheticCode = this.generateSyntheticFixtureSnippet(language, i);

      tasks.push({
        id,
        title: `Synthetic Fixture ${i + 1}: ${language}`,
        provenance: {
          provenanceType: 'synthetic_fixture',
          repository: 'synthetic-fixture',
          commitSha: 'synthetic-fixture-v1',
          license: 'synthetic',
          language,
          projectSize: 'small',
          taskType,
          workloadType,
          sourceNote: `Self-contained synthetic ${language} fixture generated locally by CorpusBuilder; no third-party repository content.`,
        },
        rawContent: syntheticCode,
        taskQuery: `Analyze and optimize self-contained synthetic ${language} fixture #${i + 1}.`,
        expectedMinQualityScore: 0.85,
        tags: ['synthetic_fixture', language, 'generated'],
      });
    }

    const localSnapshotCount = tasks.filter(t => t.provenance.provenanceType === 'local_workspace_snapshot').length;
    const syntheticCount = tasks.filter(t => t.provenance.provenanceType === 'synthetic_fixture').length;
    const localWorkspaceRatioPct = tasks.length > 0 ? parseFloat(((localSnapshotCount / tasks.length) * 100).toFixed(1)) : 0;
    const syntheticFixtureRatioPct = tasks.length > 0 ? parseFloat(((syntheticCount / tasks.length) * 100).toFixed(1)) : 0;

    const corpusDef: CorpusDefinition = {
      version: '1.1.0',
      generatedAt: new Date().toISOString(),
      totalTasks: tasks.length,
      localWorkspaceRatioPct,
      syntheticFixtureRatioPct,
      provenanceNote:
        'Local workspace snapshots and self-contained synthetic fixtures only. The corpus nominally allocates 120 tasks to the local bucket and 80 to multi-language synthetic fixtures; local bucket slots not filled by eligible workspace files are filled with synthetic minimal/adversarial fixtures, so actual snapshot/synthetic ratios are computed from task provenance. No upstream repositories are pinned, and commitSha values are descriptive local labels rather than external Git commit hashes.',
      tasks,
    };

    // Ensure directory exists
    const dir = path.dirname(this.corpusPath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }

    fs.writeFileSync(this.corpusPath, JSON.stringify(corpusDef, null, 2), 'utf-8');
    return corpusDef;
  }

  public loadCorpus(): CorpusDefinition {
    if (!fs.existsSync(this.corpusPath)) {
      throw new Error(`Corpus file not found at ${this.corpusPath}. Call buildAndSaveCorpus() first.`);
    }
    const raw = fs.readFileSync(this.corpusPath, 'utf-8');
    return JSON.parse(raw);
  }

  private scanLocalWorkspace(): Array<{ fullPath: string; ext: string }> {
    const results: Array<{ fullPath: string; ext: string }> = [];
    const srcDir = path.resolve(this.workspaceRoot, 'src');

    function scan(dir: string) {
      if (!fs.existsSync(dir)) return;
      const entries = fs.readdirSync(dir, { withFileTypes: true });
      for (const entry of entries) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          scan(full);
        } else if (entry.isFile() && (entry.name.endsWith('.ts') || entry.name.endsWith('.tsx'))) {
          results.push({ fullPath: full, ext: path.extname(entry.name) });
        }
      }
    }

    scan(srcDir);
    return results;
  }

  private generateSyntheticFixtureSnippet(language: string, index: number): string {
    if (language === 'python') {
      return `
# Self-Contained Synthetic Benchmark Fixture (Python)
class TaskStore_${index}:
    """In-memory task store fixture for synthetic task ${index}."""

    def __init__(self) -> None:
        self.items: dict[int, str] = {}

    def add(self, item_id: int, label: str) -> bool:
        # TODO: validate duplicate labels
        if item_id in self.items:
            return False
        self.items[item_id] = label
        return True

    def list_labels(self) -> list[str]:
        return [self.items[key] for key in sorted(self.items)]


def helper_calculator_${index}(val: int) -> int:
    # TODO: Refactor helper logic
    return val * ${index + 1}
`.trim();
    }

    if (language === 'go') {
      return `
// Self-Contained Synthetic Benchmark Fixture (Go)
package benchmark

type TaskRecord_${index} struct {
	ID     int
	Status string
	Active bool
}

type TaskStore_${index} struct {
	records map[int]TaskRecord_${index}
}

func NewTaskStore_${index}() *TaskStore_${index} {
	return &TaskStore_${index}{records: make(map[int]TaskRecord_${index})}
}

func (s *TaskStore_${index}) Add(id int, status string) bool {
	// TODO: validate duplicate identifiers
	if _, exists := s.records[id]; exists {
		return false
	}
	s.records[id] = TaskRecord_${index}{ID: id, Status: status, Active: true}
	return true
}
`.trim();
    }

    if (language === 'rust') {
      return `
// Self-Contained Synthetic Benchmark Fixture (Rust)
#[derive(Debug, Clone, PartialEq)]
pub struct TaskRecord_${index} {
    pub task_id: u32,
    pub payload: String,
    pub is_valid: bool,
}

impl TaskRecord_${index} {
    pub fn new(id: u32, text: &str) -> Self {
        // TODO: validate payload length
        Self {
            task_id: id,
            payload: text.to_string(),
            is_valid: true,
        }
    }

    pub fn deactivate(&mut self) {
        self.is_valid = false;
    }
}
`.trim();
    }

    // Default JavaScript fixture
    return `
// Self-Contained Synthetic Benchmark Fixture (JavaScript)
class TaskStore_${index} {
  constructor() {
    this.records = new Map();
  }

  add(id, status) {
    // TODO: validate duplicate identifiers
    if (this.records.has(id)) {
      return false;
    }
    this.records.set(id, { id, status, active: true });
    return true;
  }

  listActive() {
    return Array.from(this.records.values()).filter((record) => record.active);
  }
}

module.exports = { TaskStore_${index} };
`.trim();
  }
}
