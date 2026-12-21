import * as path from 'path';
import { promises as fs } from 'fs';
import Parser from 'web-tree-sitter';
import { getLanguageInfoForFile } from './languageRegistry';

export interface BlastRadiusReport {
  targetFile: string;
  forwardDeps: Map<number, string[]>;
  reverseDeps: Map<number, string[]>;
  totalAffectedFiles: number;
  riskLevel: 'low' | 'medium' | 'high' | 'critical';
}

export class ImportGraph {
  // Map of absolute filePath -> Set of absolute imported filePaths
  private graph = new Map<string, Set<string>>();
  private parser: Parser;
  // Workspace files are used to resolve bare Python modules and package-relative
  // imports whose target is not adjacent to the importing file.
  private workspaceFiles: string[] = [];
  private workspaceFileKeys = new Set<string>();

  constructor(parser: Parser) {
    this.parser = parser;
  }

  /**
   * Registers the indexed workspace files so bare module imports (for example
   * `from compare_baselines import ...`) can be resolved by unique path suffix.
   */
  setWorkspaceFiles(files: string[]): void {
    this.workspaceFiles = Array.from(new Set(files.map((file) => path.resolve(file))));
    this.workspaceFileKeys = new Set(this.workspaceFiles.map((file) => this.normalizeKey(file)));
  }

  /**
   * Clears the dependency graph and the workspace file registry.
   */
  clear() {
    this.graph.clear();
    this.workspaceFiles = [];
    this.workspaceFileKeys.clear();
  }

  private normalizeKey(filePath: string): string {
    const normalized = path.resolve(filePath).replace(/\\/g, '/');
    return process.platform === 'win32' ? normalized.toLowerCase() : normalized;
  }

  private async fileExists(candidate: string): Promise<boolean> {
    try {
      const stat = await fs.stat(candidate);
      return stat.isFile();
    } catch {
      return false;
    }
  }

  /**
   * Resolves a Python module specifier to one or more workspace files.
   * Handles absolute (`pkg.mod`), explicit relative (`..pkg.mod`), and
   * package-relative (`from . import helper`) forms. When a bare module is not
   * adjacent to the importing file, a unique workspace path suffix is used.
   */
  private async resolvePythonModule(moduleName: string, fileDir: string): Promise<string[]> {
    if (!moduleName || moduleName === '__future__') return [];

    const leadingDots = (moduleName.match(/^\.+/) || [''])[0].length;
    let baseDir = fileDir;
    let rest = moduleName;

    if (leadingDots > 0) {
      rest = moduleName.slice(leadingDots);
      // One leading dot means the current package directory (the importing
      // file's directory); each additional dot walks up one package level.
      for (let i = 1; i < leadingDots; i++) {
        baseDir = path.dirname(baseDir);
      }
    }

    const candidates: string[] = [];
    const restPath = rest.replace(/\./g, '/');

    if (restPath) {
      candidates.push(path.resolve(baseDir, `${restPath}.py`));
      candidates.push(path.resolve(baseDir, restPath, '__init__.py'));
    }

    for (const candidate of candidates) {
      if (await this.fileExists(candidate)) {
        return [candidate];
      }
    }

    const workspaceMatch = this.findWorkspacePythonModule(rest || moduleName);
    return workspaceMatch ? [workspaceMatch] : [];
  }

  /**
   * Finds a workspace Python file for a dotted module by unique path suffix,
   * then by unique basename. Ambiguous matches are intentionally ignored to
   * avoid inventing dependencies in monorepos.
   */
  private findWorkspacePythonModule(moduleName: string): string | null {
    const segments = moduleName.split('.').filter(Boolean);
    if (segments.length === 0) return null;

    const dottedPath = segments.join('/');
    const suffixFile = `/${dottedPath}.py`;
    const suffixInit = `/${dottedPath}/__init__.py`;
    const keySuffixFile = process.platform === 'win32' ? suffixFile.toLowerCase() : suffixFile;
    const keySuffixInit = process.platform === 'win32' ? suffixInit.toLowerCase() : suffixInit;

    const suffixMatches = this.workspaceFiles.filter((file) => {
      const key = this.normalizeKey(file);
      return key.endsWith(keySuffixFile) || key.endsWith(keySuffixInit);
    });
    if (suffixMatches.length === 1) return suffixMatches[0];
    if (suffixMatches.length > 1) return null;

    const baseName = segments[segments.length - 1];
    const normalizedBase = process.platform === 'win32' ? baseName.toLowerCase() : baseName;
    const baseMatches = this.workspaceFiles.filter((file) => {
      const parsed = path.parse(file);
      const fileName = process.platform === 'win32' ? parsed.name.toLowerCase() : parsed.name;
      if (fileName === normalizedBase) return true;
      if (parsed.name === '__init__') {
        const dirName = path.basename(parsed.dir);
        const normalizedDir = process.platform === 'win32' ? dirName.toLowerCase() : dirName;
        return normalizedDir === normalizedBase;
      }
      return false;
    });

    return baseMatches.length === 1 ? baseMatches[0] : null;
  }

  /**
   * Parses a file, extracts its imports/require statements, and updates the dependency graph.
   */
  async parseFileImports(filePath: string, code: string, loadedLanguages: Map<string, Parser.Language>): Promise<void> {
    const absPath = path.resolve(filePath);
    const langInfo = getLanguageInfoForFile(filePath);
    if (!langInfo) return;

    const language = loadedLanguages.get(langInfo.grammarName);
    if (!language) return;

    this.parser.setLanguage(language);
    const tree = this.parser.parse(code);
    if (!tree) return;

    const imports = new Set<string>();
    const fileDir = path.dirname(absPath);
    const isPython =
      path.extname(filePath).toLowerCase() === '.py' ||
      (langInfo.grammarName || '').toLowerCase().includes('python');

    const traverse = (node: Parser.SyntaxNode) => {
      const type = node.type;

      if (type === 'import_statement') {
        if (isPython) {
          for (let i = 0; i < node.childCount; i++) {
            const child = node.child(i)!;
            if (child.type === 'dotted_name') {
              imports.add(child.text);
            } else if (child.type === 'aliased_import') {
              const moduleNode = child.child(0);
              if (moduleNode) imports.add(moduleNode.text);
            }
          }
        } else {
          for (let i = 0; i < node.childCount; i++) {
            const child = node.child(i)!;
            if (child.type === 'string') {
              const rawPath = child.text.replace(/['"]/g, '');
              imports.add(rawPath);
            }
          }
        }
      } else if (isPython && type === 'import_from_statement') {
        let moduleName = '';
        const importedNames: string[] = [];

        for (let i = 0; i < node.childCount; i++) {
          const child = node.child(i)!;
          if (child.type === 'relative_import') {
            moduleName = child.text;
          } else if (child.type === 'dotted_name') {
            if (!moduleName) {
              moduleName = child.text;
            } else {
              importedNames.push(child.text);
            }
          } else if (child.type === 'aliased_import') {
            const nameNode = child.child(0);
            if (nameNode) importedNames.push(nameNode.text);
          }
        }

        if (moduleName && moduleName !== '__future__') {
          imports.add(moduleName);
        }

        // `from . import helper, other` imports modules from the current
        // package, so each imported name is a potential module target.
        if (/^\.+$/.test(moduleName)) {
          for (const importedName of importedNames) {
            imports.add(`${moduleName}${importedName}`);
          }
        }
      } else if (type === 'call_expression') {
        const funcNode = node.child(0);
        const argsNode = node.child(1);
        if (funcNode && funcNode.text === 'require' && argsNode && argsNode.type === 'arguments') {
          for (let i = 0; i < argsNode.childCount; i++) {
            const arg = argsNode.child(i)!;
            if (arg.type === 'string') {
              const rawPath = arg.text.replace(/['"]/g, '');
              imports.add(rawPath);
            }
          }
        }
      }

      for (let i = 0; i < node.childCount; i++) {
        traverse(node.child(i)!);
      }
    };

    traverse(tree.rootNode);

    const resolvedImports = new Set<string>();
    const possibleExtensions = ['.ts', '.tsx', '.js', '.jsx', '.py', '.go', '.rs'];

    for (const rawPath of imports) {
      if (isPython) {
        const pythonMatches = await this.resolvePythonModule(rawPath, fileDir);
        for (const match of pythonMatches) {
          resolvedImports.add(path.resolve(match));
        }
        continue;
      }

      if (!rawPath.startsWith('.')) continue;

      const resolvedBase = path.resolve(fileDir, rawPath);
      const currentExt = path.extname(rawPath).toLowerCase();
      const candidates: string[] = [];

      if (currentExt && possibleExtensions.includes(currentExt)) {
        candidates.push(resolvedBase);
        const withoutExt = resolvedBase.slice(0, -currentExt.length);
        for (const ext of possibleExtensions) {
          if (ext !== currentExt) candidates.push(withoutExt + ext);
        }
      } else {
        for (const ext of possibleExtensions) {
          candidates.push(resolvedBase + ext);
        }
        candidates.push(resolvedBase);
      }

      for (const candidate of candidates) {
        if (await this.fileExists(candidate)) {
          resolvedImports.add(path.resolve(candidate));
          break;
        }
      }
    }

    this.graph.set(absPath, resolvedImports);
  }

  /**
   * Retrieves the 1-hop dependencies of a file that exist in the workspace.
   */
  async getDirectDependencies(filePath: string): Promise<string[]> {
    const absPath = path.resolve(filePath);
    const deps = this.graph.get(absPath);
    if (!deps) return [];

    const activeDeps: string[] = [];
    for (const dep of deps) {
      try {
        const stat = await fs.stat(dep);
        if (stat.isFile()) {
          activeDeps.push(dep);
        }
      } catch {}
    }
    return activeDeps;
  }

  /**
   * Builds reverse dependency map: targetFilePath -> Set of source filePaths that import target.
   */
  buildReverseGraph(): Map<string, Set<string>> {
    const reverseGraph = new Map<string, Set<string>>();

    for (const [source, targets] of this.graph.entries()) {
      for (const target of targets) {
        let sources = reverseGraph.get(target);
        if (!sources) {
          sources = new Set<string>();
          reverseGraph.set(target, sources);
        }
        sources.add(source);
      }
    }

    return reverseGraph;
  }

  /**
   * Returns all files within N hops of forward dependencies (what this file imports).
   */
  getNHopDependencies(filePath: string, maxHops = 3): Map<number, string[]> {
    const absPath = path.resolve(filePath);
    const result = new Map<number, string[]>();
    const visited = new Set<string>([absPath]);

    let currentLevel = [absPath];

    for (let hop = 1; hop <= maxHops; hop++) {
      const nextLevel: string[] = [];
      for (const node of currentLevel) {
        const targets = this.graph.get(node);
        if (targets) {
          for (const target of targets) {
            if (!visited.has(target)) {
              visited.add(target);
              nextLevel.push(target);
            }
          }
        }
      }

      if (nextLevel.length === 0) break;
      result.set(hop, nextLevel);
      currentLevel = nextLevel;
    }

    return result;
  }

  /**
   * Returns all files within N hops of reverse dependencies (what files import this file).
   */
  getReverseDependencies(filePath: string, maxHops = 3): Map<number, string[]> {
    const absPath = path.resolve(filePath);
    const reverseGraph = this.buildReverseGraph();
    const result = new Map<number, string[]>();
    const visited = new Set<string>([absPath]);

    let currentLevel = [absPath];

    for (let hop = 1; hop <= maxHops; hop++) {
      const nextLevel: string[] = [];
      for (const node of currentLevel) {
        const sources = reverseGraph.get(node);
        if (sources) {
          for (const source of sources) {
            if (!visited.has(source)) {
              visited.add(source);
              nextLevel.push(source);
            }
          }
        }
      }

      if (nextLevel.length === 0) break;
      result.set(hop, nextLevel);
      currentLevel = nextLevel;
    }

    return result;
  }

  /**
   * Computes the full Blast Radius for a file modification.
   */
  getBlastRadius(filePath: string, maxHops = 3): BlastRadiusReport {
    const absPath = path.resolve(filePath);
    const forwardDeps = this.getNHopDependencies(absPath, maxHops);
    const reverseDeps = this.getReverseDependencies(absPath, maxHops);

    const affectedSet = new Set<string>();

    for (const files of forwardDeps.values()) {
      for (const f of files) affectedSet.add(f);
    }
    for (const files of reverseDeps.values()) {
      for (const f of files) affectedSet.add(f);
    }

    const totalAffectedFiles = affectedSet.size;
    let riskLevel: 'low' | 'medium' | 'high' | 'critical' = 'low';

    if (totalAffectedFiles > 15) riskLevel = 'critical';
    else if (totalAffectedFiles > 7) riskLevel = 'high';
    else if (totalAffectedFiles > 2) riskLevel = 'medium';

    return {
      targetFile: absPath,
      forwardDeps,
      reverseDeps,
      totalAffectedFiles,
      riskLevel,
    };
  }

  /**
   * Returns all known file node paths in the dependency graph.
   */
  getAllNodes(): Set<string> {
    const nodes = new Set<string>();
    for (const [source, targets] of this.graph.entries()) {
      nodes.add(source);
      for (const target of targets) {
        nodes.add(target);
      }
    }
    return nodes;
  }

  /**
   * Computes the in-degree count (how many files import each file).
   */
  getInDegreeMap(): Map<string, number> {
    const inDegrees = new Map<string, number>();
    for (const node of this.getAllNodes()) {
      inDegrees.set(node, 0);
    }
    for (const [, targets] of this.graph.entries()) {
      for (const target of targets) {
        inDegrees.set(target, (inDegrees.get(target) || 0) + 1);
      }
    }
    return inDegrees;
  }

  /**
   * Returns a map of source file -> Set of imported target files (out-edges).
   */
  getOutEdgesMap(): Map<string, Set<string>> {
    return this.graph;
  }
}
