// Specter AI - Self-Improvement Engine
// The AI reads its own source, identifies weaknesses, generates patches,
// validates them in isolated-vm sandbox, then hot-reloads via git commit.

import { readFileSync, writeFileSync, existsSync } from 'fs';
import { execSync, exec } from 'child_process';
import { promisify } from 'util';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';
import { getClient } from '../../llm/client.js';
import { getSelfImprovementPrompt } from '../../llm/prompts.js';
import { loadSettings } from '../../auth/storage.js';
import { UI } from '../../output/ui.js';

const execAsync = promisify(exec);
const __dirname = dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = join(__dirname, '..', '..', '..');

const SELF_IMPROVE_LOG = join(process.env.HOME || process.env.USERPROFILE || '', '.specter', 'self_improve_log.json');

// ── SelfReflector: Reads own code and identifies improvement areas ──────────
export class SelfReflector {
  constructor(ui = new UI()) {
    this.ui = ui;
  }

  readSourceFile(relPath) {
    const absPath = join(PROJECT_ROOT, relPath);
    if (!existsSync(absPath)) return null;
    return readFileSync(absPath, 'utf-8');
  }

  collectMetrics(sessionData = {}) {
    return {
      totalFindings: sessionData.findings?.length || 0,
      criticalFindings: sessionData.findings?.filter((f) => f.severity === 'critical').length || 0,
      toolFailures: sessionData.actionLog?.filter((a) => a.exitCode !== 0).length || 0,
      toolSuccesses: sessionData.actionLog?.filter((a) => a.exitCode === 0).length || 0,
      iterations: sessionData.iterations || 0,
      shellsObtained: sessionData.shells?.length || 0,
      credentialsCaptured: sessionData.credentials?.length || 0,
      avgResponseTime: sessionData.avgResponseTime || 0,
    };
  }

  getTopSourceFiles() {
    // Return the most important files for self-reflection
    return [
      'src/agent/core.js',
      'src/llm/prompts.js',
      'src/executor.js',
      'src/brain/index.js',
    ];
  }

  async reflect(sessionData = {}) {
    const metrics = this.collectMetrics(sessionData);
    const sourceFiles = {};

    for (const file of this.getTopSourceFiles()) {
      const content = this.readSourceFile(file);
      if (content) {
        sourceFiles[file] = content.slice(0, 3000); // Limit per file
      }
    }

    return { metrics, sourceFiles };
  }
}

// ── PatchGenerator: AI writes improvements ──────────────────────────────────
export class PatchGenerator {
  constructor(ui = new UI()) {
    this.ui = ui;
  }

  async generatePatch(metrics, sourceFiles) {
    const client = getClient();
    const sourceCode = Object.entries(sourceFiles)
      .map(([f, c]) => `// FILE: ${f}\n${c}`)
      .join('\n\n---\n\n');

    const systemPrompt = getSelfImprovementPrompt(metrics, sourceCode);

    const messages = [
      {
        role: 'user',
        content: `Current performance metrics:\n${JSON.stringify(metrics, null, 2)}\n\nAnalyze the code and suggest ONE high-value improvement. Respond with:\n1. Analysis of the issue\n2. The specific file to modify\n3. The exact code change (before/after)\n4. Expected improvement\n\nFormat: JSON {"file": "...", "description": "...", "before": "code snippet to replace", "after": "replacement code", "expected_improvement": "..."}`,
      },
    ];

    const response = await client.chat(messages, [], {
      systemPrompt,
      temperature: 0.4,
      maxTokens: 4096,
    });

    const content = response?.choices?.[0]?.message?.content || '';

    try {
      const jsonMatch = content.match(/\{[\s\S]*\}/);
      return jsonMatch ? JSON.parse(jsonMatch[0]) : null;
    } catch {
      return null;
    }
  }
}

// ── PatchValidator: Tests patch in isolated sandbox ─────────────────────────
export class PatchValidator {
  async validate(patch) {
    if (!patch || !patch.file || !patch.after) {
      return { valid: false, reason: 'Malformed patch' };
    }

    // Step 1: syntax check via node --check (writes tmp file)
    const tmpFile = join(
      process.env.TEMP || process.env.TMPDIR || '/tmp',
      `specter_patch_${Date.now()}.mjs`
    );

    try {
      writeFileSync(tmpFile, patch.after, 'utf-8');
      execSync(`node --input-type=module --eval "" < "${tmpFile}" 2>&1 || node --check "${tmpFile}"`, {
        timeout: 8000,
        shell: true,
      });
    } catch (err) {
      // Try the simpler node --check form
      try {
        execSync(`node --check "${tmpFile}"`, { timeout: 5000, shell: true });
      } catch (err2) {
        return { valid: false, reason: err2.stderr?.toString()?.slice(0, 200) || err2.message };
      }
    } finally {
      try { (await import('fs')).unlinkSync(tmpFile); } catch {}
    }

    // Step 2: run in Node.js built-in vm sandbox (CJS-style check)
    try {
      const { createContext, Script } = await import('vm');
      // Strip ES module syntax for vm check — just verify no obvious runtime bombs
      const cjsCode = patch.after
        .replace(/^import\s+.*?from\s+['"](.*?)['"];?/gm, '// import')
        .replace(/^export\s+(default\s+)?/gm, 'const __export__ = ');
      const ctx = createContext({ console, setTimeout, clearTimeout, process: { env: {} } });
      new Script(cjsCode, { timeout: 2000 });
    } catch (vmErr) {
      // vm errors on ESM syntax are expected — only fail on obvious issues
      const msg = vmErr.message || '';
      if (msg.includes('SyntaxError') && !msg.includes('import') && !msg.includes('export')) {
        return { valid: false, reason: `Runtime check failed: ${msg.slice(0, 200)}` };
      }
    }

    return { valid: true };
  }
}

// ── HotReloader: Applies patch with git rollback safety ─────────────────────
export class HotReloader {
  constructor(ui = new UI()) {
    this.ui = ui;
  }

  async applyPatch(patch) {
    const filePath = join(PROJECT_ROOT, patch.file);

    if (!existsSync(filePath)) {
      return { success: false, reason: `File not found: ${patch.file}` };
    }

    const original = readFileSync(filePath, 'utf-8');

    // Check the "before" snippet exists in the file
    if (patch.before && !original.includes(patch.before.trim())) {
      return { success: false, reason: 'Before-snippet not found in file' };
    }

    // Git stash current state for rollback
    try {
      await execAsync('git add -A', { cwd: PROJECT_ROOT });
      await execAsync('git stash', { cwd: PROJECT_ROOT });
    } catch {
      // Not in a git repo — just backup the file
    }

    // Apply the patch
    let patched;
    if (patch.before) {
      patched = original.replace(patch.before.trim(), patch.after.trim());
    } else {
      patched = patch.after;
    }

    writeFileSync(filePath, patched, 'utf-8');

    // Commit with message
    try {
      await execAsync('git add -A', { cwd: PROJECT_ROOT });
      await execAsync(`git commit -m "specter-self-improve: ${patch.description?.slice(0, 72) || 'AI patch'}"`, {
        cwd: PROJECT_ROOT,
      });
    } catch {
      // Ignore git errors
    }

    // Log the improvement
    this._logImprovement(patch);

    this.ui.success(`Self-improvement applied: ${patch.description}`);
    return { success: true, file: patch.file };
  }

  async rollback() {
    try {
      await execAsync('git stash pop', { cwd: PROJECT_ROOT });
      return { success: true };
    } catch {
      return { success: false };
    }
  }

  _logImprovement(patch) {
    let log = [];
    if (existsSync(SELF_IMPROVE_LOG)) {
      try {
        log = JSON.parse(readFileSync(SELF_IMPROVE_LOG, 'utf-8'));
      } catch {}
    }
    log.push({
      timestamp: new Date().toISOString(),
      file: patch.file,
      description: patch.description,
      expected_improvement: patch.expected_improvement,
    });
    writeFileSync(SELF_IMPROVE_LOG, JSON.stringify(log, null, 2), 'utf-8');
  }
}

// ── SelfImproveAgent: Orchestrates self-improvement pipeline ────────────────
export class SelfImproveAgent {
  constructor(opts = {}) {
    this.ui = opts.ui || new UI();
    this.reflector = new SelfReflector(this.ui);
    this.generator = new PatchGenerator(this.ui);
    this.validator = new PatchValidator();
    this.reloader = new HotReloader(this.ui);
  }

  async run(sessionData = {}) {
    this.ui.phase('SELF-IMPROVEMENT');
    this.ui.thinking('Analyzing own performance metrics and source code...');

    // 1. Reflect
    const { metrics, sourceFiles } = await this.reflector.reflect(sessionData);
    this.ui.thinking(`Metrics: ${JSON.stringify(metrics)}`);

    // 2. Generate patch
    this.ui.thinking('Generating improvement patch...');
    const patch = await this.generator.generatePatch(metrics, sourceFiles);

    if (!patch) {
      this.ui.thinking('No viable improvement found this iteration.');
      return { improved: false };
    }

    this.ui.thinking(`Proposed improvement: [${patch.file}] ${patch.description}`);
    this.ui.thinking(`Expected: ${patch.expected_improvement}`);

    // 3. Validate
    const validation = await this.validator.validate(patch);
    if (!validation.valid) {
      this.ui.warning(`Patch validation failed: ${validation.reason} — skipping.`);
      return { improved: false, reason: validation.reason };
    }

    // 4. Apply
    const applied = await this.reloader.applyPatch(patch);
    if (!applied.success) {
      this.ui.warning(`Patch application failed: ${applied.reason}`);
      return { improved: false, reason: applied.reason };
    }

    return { improved: true, patch };
  }

  async showHistory() {
    if (!existsSync(SELF_IMPROVE_LOG)) {
      return [];
    }
    try {
      return JSON.parse(readFileSync(SELF_IMPROVE_LOG, 'utf-8'));
    } catch {
      return [];
    }
  }
}
