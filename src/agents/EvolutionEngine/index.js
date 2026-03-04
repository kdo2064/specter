// Specter AI - Evolution Engine
// Full self-modification system: analyze → plan → patch → validate → apply → commit → push
// The AI can modify its own code, add new tools, and git push improvements

import { readFileSync, writeFileSync, existsSync, mkdirSync, readdirSync, statSync } from 'fs';
import { execSync } from 'child_process';
import { promisify } from 'util';
import { exec } from 'child_process';
import { join, dirname, relative } from 'path';
import { fileURLToPath } from 'url';
import { getClient } from '../../llm/client.js';
import { getEvolutionPrompt } from '../../llm/prompts.js';
import { loadSettings } from '../../auth/storage.js';
import { UI } from '../../output/ui.js';

const execAsync = promisify(exec);
const __dirname = dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = join(__dirname, '..', '..', '..');

const EVOLUTION_LOG = join(process.env.HOME || process.env.USERPROFILE || '', '.specter', 'evolution_log.json');
const CUSTOM_TOOLS_FILE = join(process.env.HOME || process.env.USERPROFILE || '', '.specter', 'custom_tools.json');

// ── Code Analyzer ────────────────────────────────────────────────────────────
export class CodeAnalyzer {
  constructor() {
    this.fileCache = {};
  }

  // Recursively read all JS source files
  readAllSources(dir = join(PROJECT_ROOT, 'src'), maxDepth = 5) {
    const files = {};
    if (maxDepth <= 0) return files;

    try {
      const entries = readdirSync(dir);
      for (const entry of entries) {
        const fullPath = join(dir, entry);
        const stat = statSync(fullPath);
        if (stat.isDirectory() && entry !== 'node_modules' && entry !== '.git') {
          Object.assign(files, this.readAllSources(fullPath, maxDepth - 1));
        } else if (entry.endsWith('.js') && stat.size < 50000) {
          const relPath = relative(PROJECT_ROOT, fullPath).replace(/\\/g, '/');
          files[relPath] = readFileSync(fullPath, 'utf-8');
        }
      }
    } catch {}
    return files;
  }

  // Read a specific file
  readFile(relPath) {
    const absPath = join(PROJECT_ROOT, relPath);
    if (!existsSync(absPath)) return null;
    return readFileSync(absPath, 'utf-8');
  }

  // Get file list
  getSourceFiles() {
    return Object.keys(this.readAllSources());
  }

  // Get important files for analysis (top priority)
  getTopFiles() {
    return [
      'src/agent/core.js',
      'src/llm/prompts.js',
      'src/executor.js',
      'src/tools/registry.js',
      'src/brain/index.js',
      'src/llm/client.js',
      'src/cli.js',
    ];
  }
}

// ── Improvement Planner ──────────────────────────────────────────────────────
export class ImprovementPlanner {
  constructor(ui = new UI()) {
    this.ui = ui;
  }

  collectMetrics(sessionData = {}) {
    return {
      totalFindings: sessionData.findings?.length || 0,
      criticalFindings: sessionData.findings?.filter((f) => f.severity === 'critical').length || 0,
      highFindings: sessionData.findings?.filter((f) => f.severity === 'high').length || 0,
      toolFailures: sessionData.actionLog?.filter((a) => a.exitCode !== 0).length || 0,
      toolSuccesses: sessionData.actionLog?.filter((a) => a.exitCode === 0).length || 0,
      uniqueToolsUsed: [...new Set(sessionData.actionLog?.map((a) => a.tool) || [])].length,
      iterations: sessionData.iterations || 0,
      shellsObtained: sessionData.shells?.length || 0,
      credentialsCaptured: sessionData.credentials?.length || 0,
      failedTools: sessionData.actionLog?.filter((a) => a.exitCode !== 0).map((a) => a.tool) || [],
      errorMessages: sessionData.actionLog?.filter((a) => a.error).map((a) => ({ tool: a.tool, error: a.error })) || [],
    };
  }

  async generateImprovements(metrics, sourceFiles, sessionData) {
    const client = await getClient();
    const prompt = getEvolutionPrompt(metrics, sourceFiles, sessionData);

    const messages = [
      {
        role: 'user',
        content: `Analyze the session and generate improvements. Return valid JSON only.\n\nMetrics:\n${JSON.stringify(metrics, null, 2)}`,
      },
    ];

    const response = await client.chat(messages, [], {
      systemPrompt: prompt,
      temperature: 0.3,
      maxTokens: 8192,
    });

    const content = response?.choices?.[0]?.message?.content || '';

    try {
      const jsonMatch = content.match(/\{[\s\S]*\}/);
      if (jsonMatch) {
        const parsed = JSON.parse(jsonMatch[0]);
        return parsed.improvements || [];
      }
    } catch {}

    return [];
  }
}

// ── Patch Validator ──────────────────────────────────────────────────────────
export class PatchValidator {
  constructor(settings = {}) {
    this.protectedFiles = settings.evolution?.protected_files || [
      'src/safety.js', 'src/auth/index.js', 'src/auth/storage.js', 'src/auth/qwenOAuth.js',
    ];
  }

  isProtected(filePath) {
    const normalized = filePath.replace(/\\/g, '/');
    return this.protectedFiles.some((p) => normalized.includes(p));
  }

  async validate(patch) {
    if (!patch || !patch.file) {
      return { valid: false, reason: 'Malformed patch — missing file' };
    }

    // Check protected files
    if (this.isProtected(patch.file)) {
      return { valid: false, reason: `Protected file: ${patch.file}` };
    }

    // For modify actions, check that the file exists and search text is found
    if (patch.action === 'modify') {
      const absPath = join(PROJECT_ROOT, patch.file);
      if (!existsSync(absPath)) {
        return { valid: false, reason: `File not found: ${patch.file}` };
      }
      if (patch.before) {
        const content = readFileSync(absPath, 'utf-8');
        if (!content.includes(patch.before.trim())) {
          return { valid: false, reason: `"before" text not found in ${patch.file}` };
        }
      }
    }

    // Syntax check the new code
    const codeToCheck = patch.action === 'create' ? patch.content : patch.after;
    if (codeToCheck) {
      const tmpFile = join(
        process.env.TEMP || process.env.TMPDIR || '/tmp',
        `specter_evo_${Date.now()}.mjs`
      );
      try {
        writeFileSync(tmpFile, codeToCheck, 'utf-8');
        execSync(`node --check "${tmpFile}"`, { timeout: 5000, shell: true, stdio: 'pipe' });
      } catch (err) {
        // node --check may fail on partial code (modify patches), only fail on create
        if (patch.action === 'create') {
          return { valid: false, reason: `Syntax error: ${err.stderr?.toString()?.slice(0, 200) || err.message}` };
        }
      } finally {
        try { require('fs').unlinkSync(tmpFile); } catch {}
      }
    }

    return { valid: true };
  }
}

// ── Git Manager ──────────────────────────────────────────────────────────────
export class GitManager {
  constructor(ui = new UI()) {
    this.ui = ui;
  }

  async isGitRepo() {
    try {
      await execAsync('git rev-parse --is-inside-work-tree', { cwd: PROJECT_ROOT });
      return true;
    } catch {
      return false;
    }
  }

  async getCurrentBranch() {
    try {
      const { stdout } = await execAsync('git branch --show-current', { cwd: PROJECT_ROOT });
      return stdout.trim();
    } catch {
      return 'main';
    }
  }

  async stash() {
    try {
      await execAsync('git add -A', { cwd: PROJECT_ROOT });
      await execAsync('git stash', { cwd: PROJECT_ROOT });
      return true;
    } catch {
      return false;
    }
  }

  async stashPop() {
    try {
      await execAsync('git stash pop', { cwd: PROJECT_ROOT });
      return true;
    } catch {
      return false;
    }
  }

  async commit(message) {
    try {
      await execAsync('git add -A', { cwd: PROJECT_ROOT });
      await execAsync(`git commit -m "${message.replace(/"/g, '\\"')}"`, { cwd: PROJECT_ROOT });
      this.ui.success(`Git commit: ${message}`);
      return true;
    } catch (err) {
      this.ui.warning(`Git commit failed: ${err.message?.slice(0, 100)}`);
      return false;
    }
  }

  async push(settings = {}) {
    const remote = settings.evolution?.remote || 'origin';
    const branch = settings.evolution?.branch || await this.getCurrentBranch();

    try {
      await execAsync(`git push ${remote} ${branch}`, { cwd: PROJECT_ROOT, timeout: 30000 });
      this.ui.success(`Git push: ${remote}/${branch}`);
      return true;
    } catch (err) {
      this.ui.warning(`Git push failed: ${err.message?.slice(0, 100)}`);
      return false;
    }
  }

  async commitAndPush(message, settings = {}) {
    const committed = await this.commit(message);
    if (committed && settings.evolution?.auto_push !== false) {
      await this.push(settings);
    }
    return committed;
  }
}

// ── Evolution Engine (main orchestrator) ─────────────────────────────────────
export class EvolutionEngine {
  constructor(opts = {}) {
    this.ui = opts.ui || new UI();
    this.analyzer = new CodeAnalyzer();
    this.planner = new ImprovementPlanner(this.ui);
    this.git = new GitManager(this.ui);
    this.settings = null;
    this.validator = null;
    this.modificationCount = 0;
  }

  async init() {
    this.settings = await loadSettings();
    this.validator = new PatchValidator(this.settings);
    return this;
  }

  // Run full evolution cycle after a pentest session
  async evolve(sessionData = {}) {
    await this.init();
    this.ui.phase('AI EVOLUTION');

    const maxPatches = this.settings.evolution?.max_patches_per_cycle || 5;

    // Step 1: Analyze code and metrics
    this.ui.thinking('Analyzing codebase and session performance...');
    const metrics = this.planner.collectMetrics(sessionData);

    // Read important source files (limit to top files to stay within token budget)
    const sourceFiles = {};
    for (const file of this.analyzer.getTopFiles()) {
      const content = this.analyzer.readFile(file);
      if (content) {
        sourceFiles[file] = content.slice(0, 4000); // 4K per file
      }
    }

    this.ui.thinking(`Metrics: ${metrics.totalFindings} findings, ${metrics.toolFailures} failures, ${metrics.shellsObtained} shells`);

    // Step 2: Generate improvements
    this.ui.thinking('Generating improvement patches...');
    let improvements;
    try {
      improvements = await this.planner.generateImprovements(metrics, sourceFiles, sessionData);
    } catch (err) {
      this.ui.error(`Evolution planning failed: ${err.message}`);
      return { improved: false, patches: [] };
    }

    if (!improvements || improvements.length === 0) {
      this.ui.info('No improvements identified this cycle.');
      return { improved: false, patches: [] };
    }

    this.ui.info(`Generated ${improvements.length} improvement candidates (max ${maxPatches})`);

    // Step 3: Validate and apply each patch
    const applied = [];
    const isGit = await this.git.isGitRepo();

    if (isGit) {
      await this.git.stash();
    }

    for (const patch of improvements.slice(0, maxPatches)) {
      const validation = await this.validator.validate(patch);
      if (!validation.valid) {
        this.ui.warning(`Patch rejected [${patch.file}]: ${validation.reason}`);
        continue;
      }

      const result = await this.applyPatch(patch);
      if (result.success) {
        applied.push(patch);
        this.ui.success(`Applied: [${patch.file}] ${patch.description}`);
      } else {
        this.ui.warning(`Failed: [${patch.file}] ${result.reason}`);
      }
    }

    // Step 4: Git commit + push
    if (applied.length > 0 && isGit) {
      const descriptions = applied.map((p) => p.description?.slice(0, 50)).join('; ');
      await this.git.commitAndPush(
        `specter-evolve: ${applied.length} improvements — ${descriptions}`,
        this.settings
      );
    } else if (isGit) {
      await this.git.stashPop();
    }

    // Step 5: Log evolution
    this.logEvolution(applied, metrics);

    return { improved: applied.length > 0, patches: applied, metrics };
  }

  // Apply a single patch to a file
  async applyPatch(patch) {
    try {
      const absPath = join(PROJECT_ROOT, patch.file);

      if (patch.action === 'create') {
        // Create new file
        const dir = dirname(absPath);
        if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
        writeFileSync(absPath, patch.content, 'utf-8');
        return { success: true };
      }

      if (patch.action === 'modify') {
        if (!existsSync(absPath)) {
          return { success: false, reason: `File not found: ${patch.file}` };
        }

        const original = readFileSync(absPath, 'utf-8');

        let patched;
        if (patch.before) {
          if (!original.includes(patch.before.trim())) {
            return { success: false, reason: '"before" text not found' };
          }
          patched = original.replace(patch.before.trim(), patch.after.trim());
        } else if (patch.after) {
          // Append mode
          patched = original + '\n' + patch.after;
        } else {
          return { success: false, reason: 'No replacement text provided' };
        }

        writeFileSync(absPath, patched, 'utf-8');
        return { success: true };
      }

      return { success: false, reason: `Unknown action: ${patch.action}` };
    } catch (err) {
      return { success: false, reason: err.message };
    }
  }

  // Mid-session self-modification (called by agent tool)
  async modifyOwnCode(patch) {
    await this.init();

    const maxMods = this.settings.evolution?.max_self_modifications_per_session || 10;
    if (this.modificationCount >= maxMods) {
      return { success: false, reason: `Max self-modifications reached (${maxMods})` };
    }

    const validation = await this.validator.validate(patch);
    if (!validation.valid) {
      return { success: false, reason: validation.reason };
    }

    // Git stash for safety
    const isGit = await this.git.isGitRepo();
    if (isGit) {
      try {
        await this.git.commit(`specter-pre-modify: backup before ${patch.description?.slice(0, 50)}`);
      } catch {}
    }

    const result = await this.applyPatch(patch);
    if (result.success) {
      this.modificationCount++;
      this.logEvolution([patch], { type: 'mid_session' });

      if (isGit && this.settings.evolution?.auto_commit !== false) {
        await this.git.commitAndPush(
          `specter-self-modify: ${patch.description?.slice(0, 72)}`,
          this.settings
        );
      }
    }

    return result;
  }

  // Add a new tool to registry dynamically
  async addToolToRegistry(toolDef) {
    // Save to custom tools file
    let customTools = {};
    if (existsSync(CUSTOM_TOOLS_FILE)) {
      try {
        customTools = JSON.parse(readFileSync(CUSTOM_TOOLS_FILE, 'utf-8'));
      } catch {}
    }

    customTools[toolDef.name] = {
      category: toolDef.category || 'custom',
      description: toolDef.description || '',
      installCmd: toolDef.installCmd || '',
      sudoRequired: toolDef.sudo || false,
      buildCommand: null, // Stored as string to be eval'd or used directly
      commandTemplate: toolDef.command || toolDef.name,
      addedBy: 'ai_evolution',
      addedAt: new Date().toISOString(),
    };

    const dir = dirname(CUSTOM_TOOLS_FILE);
    if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
    writeFileSync(CUSTOM_TOOLS_FILE, JSON.stringify(customTools, null, 2), 'utf-8');

    this.logEvolution([{
      file: 'custom_tools.json',
      action: 'add_tool',
      description: `Added tool: ${toolDef.name} — ${toolDef.description}`,
    }], { type: 'tool_addition' });

    return { success: true, tool: toolDef.name };
  }

  // Write a custom script and register it as a tool
  async writeCustomScript(opts) {
    const { name, code, language = 'python', description = '' } = opts;
    const scriptsDir = join(process.env.HOME || process.env.USERPROFILE || '', '.specter', 'scripts');
    if (!existsSync(scriptsDir)) mkdirSync(scriptsDir, { recursive: true });

    const ext = { python: 'py', bash: 'sh', javascript: 'js', ruby: 'rb' }[language] || 'py';
    const scriptPath = join(scriptsDir, `${name}.${ext}`);

    writeFileSync(scriptPath, code, { mode: 0o755 });

    // Make executable on unix
    try {
      execSync(`chmod +x "${scriptPath}"`, { shell: true, stdio: 'pipe' });
    } catch {}

    // Register as custom tool
    const interpreter = { python: 'python3', bash: 'bash', javascript: 'node', ruby: 'ruby' }[language] || 'python3';
    await this.addToolToRegistry({
      name,
      description,
      command: `${interpreter} ${scriptPath}`,
      category: 'custom',
    });

    return { success: true, path: scriptPath, tool: name };
  }

  // Post-session git sync
  async gitSyncAfterSession(sessionData = {}) {
    await this.init();
    const isGit = await this.git.isGitRepo();
    if (!isGit) return;

    if (this.settings.evolution?.auto_commit === false) return;

    const target = sessionData.target || 'unknown';
    const findings = sessionData.findings?.length || 0;
    const tools = [...new Set(sessionData.actionLog?.map((a) => a.tool) || [])].length;

    await this.git.commitAndPush(
      `specter-session: ${target} | ${findings} findings | ${tools} tools [auto]`,
      this.settings
    );
  }

  // Log evolution entry
  logEvolution(patches, meta = {}) {
    let log = [];
    if (existsSync(EVOLUTION_LOG)) {
      try {
        log = JSON.parse(readFileSync(EVOLUTION_LOG, 'utf-8'));
      } catch {}
    }

    for (const patch of patches) {
      log.push({
        timestamp: new Date().toISOString(),
        file: patch.file,
        action: patch.action || 'modify',
        description: patch.description,
        expected_improvement: patch.expected_improvement,
        meta,
      });
    }

    const dir = dirname(EVOLUTION_LOG);
    if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
    writeFileSync(EVOLUTION_LOG, JSON.stringify(log, null, 2), 'utf-8');
  }

  // Get evolution history
  getHistory() {
    if (!existsSync(EVOLUTION_LOG)) return [];
    try {
      return JSON.parse(readFileSync(EVOLUTION_LOG, 'utf-8'));
    } catch {
      return [];
    }
  }

  // Load custom tools from file
  static loadCustomTools() {
    if (!existsSync(CUSTOM_TOOLS_FILE)) return {};
    try {
      return JSON.parse(readFileSync(CUSTOM_TOOLS_FILE, 'utf-8'));
    } catch {
      return {};
    }
  }
}
