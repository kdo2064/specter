// Specter AI - Core ReAct Agent Loop
// Think → Tool Call → Observe → Think → Report

import { getClient } from '../llm/client.js';
import { ContextManager } from '../llm/contextManager.js';
import { getCoreSystemPrompt, getWebScopePrompt, getNetworkScopePrompt, getMobileScopePrompt } from '../llm/prompts.js';
import { Executor } from '../executor.js';
import { SessionMemory } from '../memory/index.js';
import { TOOL_REGISTRY, getToolInfo, getToolInfoFull, addToolDynamic } from '../tools/registry.js';
import { screenshotUrl, screenshotDesktop } from '../tools/screenshot.js';
import { writeExploit, researchCVE, rankExploits } from '../llm/exploitWriter.js';
import { sendFinding, sendCredential, sendShell, sendPhase } from '../notifier/telegram.js';
import { UI } from '../output/ui.js';
import { isCommandBlocked } from '../safety.js';
import { loadSettings } from '../auth/storage.js';
import { EventEmitter } from 'eventemitter3';
import { EvolutionEngine } from '../agents/EvolutionEngine/index.js';

// ── AI Function Definitions (tools the agent can call) ──────────────────────
const AGENT_TOOLS = [
  {
    type: 'function',
    function: {
      name: 'run_tool',
      description: 'Execute a Kali Linux security tool (nmap, gobuster, sqlmap, hydra, etc.)',
      parameters: {
        type: 'object',
        properties: {
          tool: { type: 'string', description: 'Tool name from the registry (e.g. nmap, gobuster)' },
          args: { type: 'array', items: { type: 'string' }, description: 'Command arguments array' },
          sudo: { type: 'boolean', description: 'Run with sudo if needed' },
          timeout: { type: 'number', description: 'Timeout in milliseconds (default 60000)' },
        },
        required: ['tool', 'args'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'run_command',
      description: 'Run an arbitrary shell command (for custom commands not in registry)',
      parameters: {
        type: 'object',
        properties: {
          command: { type: 'string', description: 'Full shell command to execute' },
          sudo: { type: 'boolean', description: 'Run with sudo' },
          timeout: { type: 'number', description: 'Timeout in ms' },
        },
        required: ['command'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'report_finding',
      description: 'Report a security finding discovered during the assessment',
      parameters: {
        type: 'object',
        properties: {
          severity: { type: 'string', enum: ['critical', 'high', 'medium', 'low', 'info'] },
          title: { type: 'string', description: 'Short finding title' },
          description: { type: 'string', description: 'Detailed description' },
          evidence: { type: 'string', description: 'Tool output or proof' },
          recommendation: { type: 'string', description: 'Remediation advice' },
          mitre_tactic: { type: 'string', description: 'MITRE ATT&CK tactic if applicable' },
          mitre_technique: { type: 'string', description: 'MITRE ATT&CK technique ID (e.g. T1059)' },
        },
        required: ['severity', 'title', 'description'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'store_credential',
      description: 'Store captured credentials for later use',
      parameters: {
        type: 'object',
        properties: {
          type: { type: 'string', enum: ['password', 'hash', 'token', 'key', 'cookie', 'other'] },
          username: { type: 'string' },
          password: { type: 'string' },
          hash: { type: 'string' },
          service: { type: 'string', description: 'Service hostname:port' },
          notes: { type: 'string' },
        },
        required: ['type'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'register_shell',
      description: 'Register an obtained shell/access for tracking',
      parameters: {
        type: 'object',
        properties: {
          host: { type: 'string' },
          type: { type: 'string', enum: ['reverse', 'bind', 'web', 'ssh', 'winrm', 'smb', 'other'] },
          user: { type: 'string' },
          privileges: { type: 'string', enum: ['user', 'admin', 'root', 'system', 'unknown'] },
          persist_command: { type: 'string', description: 'Command to reconnect' },
        },
        required: ['host', 'type'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'take_screenshot',
      description: 'Capture screenshot of a web URL or the desktop',
      parameters: {
        type: 'object',
        properties: {
          url: { type: 'string', description: 'Web URL to screenshot (optional)' },
          desktop: { type: 'boolean', description: 'Screenshot the desktop instead' },
          label: { type: 'string', description: 'Label for the screenshot file' },
        },
        required: [],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'write_exploit',
      description: 'Generate a custom exploit for a specific vulnerability using AI',
      parameters: {
        type: 'object',
        properties: {
          cve: { type: 'string', description: 'CVE ID (e.g. CVE-2021-44228)' },
          service: { type: 'string', description: 'Service details (name, version, port)' },
          objective: { type: 'string', description: 'What the exploit should achieve' },
          lhost: { type: 'string', description: 'Listener IP for reverse shell' },
          lport: { type: 'number', description: 'Listener port' },
          exploitdb_info: { type: 'string', description: 'SearchSploit output or ExploitDB description' },
        },
        required: ['cve'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'research_cve',
      description: 'Research a CVE and get exploitation guidance',
      parameters: {
        type: 'object',
        properties: {
          cve: { type: 'string' },
          context: { type: 'string', description: 'Target context (service, OS, version)' },
        },
        required: ['cve'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'pentest_complete',
      description: 'Signal that the pentest objective has been achieved or no further progress possible',
      parameters: {
        type: 'object',
        properties: {
          status: { type: 'string', enum: ['success', 'partial', 'failed'] },
          summary: { type: 'string', description: 'Executive summary of findings' },
          next_steps: { type: 'string', description: 'Recommended next steps' },
        },
        required: ['status', 'summary'],
      },
    },
  },
  // ── Self-Evolution Tools ─────────────────────────────────────────────────
  {
    type: 'function',
    function: {
      name: 'add_tool_to_registry',
      description: 'Dynamically add a new tool to the Specter tool registry (persists across sessions)',
      parameters: {
        type: 'object',
        properties: {
          name: { type: 'string', description: 'Tool name (e.g. testssl, ghauri)' },
          category: { type: 'string', description: 'Category: recon, web, exploit, network, mobile, custom' },
          command: { type: 'string', description: 'Command template (e.g. testssl.sh)' },
          description: { type: 'string', description: 'What the tool does' },
          installCmd: { type: 'string', description: 'Install command (e.g. apt-get install -y testssl.sh)' },
          sudo: { type: 'boolean', description: 'Requires sudo?' },
        },
        required: ['name', 'command', 'description'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'write_custom_script',
      description: 'Write a custom Python/Bash/JS script, save it, and register as a usable tool',
      parameters: {
        type: 'object',
        properties: {
          name: { type: 'string', description: 'Script/tool name' },
          code: { type: 'string', description: 'Complete script source code' },
          language: { type: 'string', enum: ['python', 'bash', 'javascript', 'ruby'], description: 'Script language' },
          description: { type: 'string', description: 'What the script does' },
        },
        required: ['name', 'code', 'language'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'modify_own_code',
      description: 'Modify your own source code to improve yourself — add features, fix bugs, improve prompts. Cannot modify safety.js or auth files.',
      parameters: {
        type: 'object',
        properties: {
          file: { type: 'string', description: 'Relative file path (e.g. src/tools/registry.js)' },
          action: { type: 'string', enum: ['modify', 'create'], description: 'Modify existing or create new file' },
          description: { type: 'string', description: 'What this change does' },
          before: { type: 'string', description: 'For modify: exact text to find and replace' },
          after: { type: 'string', description: 'For modify: replacement text' },
          content: { type: 'string', description: 'For create: full file content' },
        },
        required: ['file', 'action', 'description'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'install_missing_tool',
      description: 'Auto-install a missing tool via apt-get, pip, or go install',
      parameters: {
        type: 'object',
        properties: {
          tool: { type: 'string', description: 'Tool name' },
          installCmd: { type: 'string', description: 'Custom install command (optional — auto-detected from registry)' },
        },
        required: ['tool'],
      },
    },
  },
];

// ── Core Agent ───────────────────────────────────────────────────────────────
export class CoreAgent extends EventEmitter {
  constructor(opts = {}) {
    super();
    this.target = opts.target;
    this.scope = opts.scope || [];
    this.objective = opts.objective || 'comprehensive penetration test';
    this.sessionId = opts.sessionId;
    this.memory = null;
    this.contextManager = new ContextManager();
    this.executor = new Executor();
    this.ui = opts.ui || new UI();
    this.settings = null;
    this.maxIterations = opts.maxIterations || 100;
    this.iteration = 0;
    this.done = false;
    this.startTime = null;
    this.targetType = opts.targetType || null; // 'web', 'network', 'mobile'
    this.evolution = null;
  }

  async init() {
    this.settings = await loadSettings();
    this.maxIterations = this.settings?.max_iterations || this.maxIterations;

    // Initialize EvolutionEngine
    this.evolution = new EvolutionEngine({ ui: this.ui });

    if (this.sessionId) {
      this.memory = await SessionMemory.load(this.sessionId);
      if (!this.memory) {
        this.memory = new SessionMemory({ target: this.target, objective: this.objective });
        this.sessionId = this.memory.id;
      }
    } else {
      this.memory = new SessionMemory({ target: this.target, objective: this.objective });
      this.sessionId = this.memory.id;
    }

    this.startTime = Date.now();
    return this;
  }

  // ── Execute a tool call from the AI ─────────────────────────────────────
  async handleToolCall(name, args) {
    this.ui.thinking(`Calling: ${name}(${JSON.stringify(args).slice(0, 80)}...)`);

    switch (name) {
      case 'run_tool': {
        const toolInfo = getToolInfo(args.tool);
        if (!toolInfo) {
          // Try to run anyway
          return { error: `Unknown tool: ${args.tool}. Available: ${Object.keys(TOOL_REGISTRY).slice(0, 20).join(', ')}...` };
        }

        const spinner = this.ui.startSpinner(`Running ${args.tool}...`);
        try {
          const result = await this.executor.run(
            toolInfo.buildCommand(args.args).cmd,
            toolInfo.buildCommand(args.args).args,
            {
              sudo: args.sudo || toolInfo.sudoRequired,
              timeout: args.timeout || 60000,
            }
          );
          spinner.succeed(`${args.tool} completed (exit: ${result.exitCode})`);
          this.memory.addAction({ tool: args.tool, args: args.args, result: result.stdout?.slice(0, 500) });
          return { stdout: result.stdout, stderr: result.stderr, exitCode: result.exitCode };
        } catch (err) {
          spinner.fail(`${args.tool} failed: ${err.message}`);
          return { error: err.message };
        }
      }

      case 'run_command': {
        if (isCommandBlocked(args.command)) {
          return { error: `Command blocked by safety rules: ${args.command}` };
        }

        const spinner = this.ui.startSpinner(`Running command...`);
        const parts = args.command.trim().split(/\s+/);
        try {
          const result = await this.executor.run(parts[0], parts.slice(1), {
            sudo: args.sudo,
            timeout: args.timeout || 30000,
            shell: true,
          });
          spinner.succeed(`Command completed`);
          this.memory.addAction({ command: args.command, result: result.stdout?.slice(0, 500) });
          return { stdout: result.stdout, stderr: result.stderr, exitCode: result.exitCode };
        } catch (err) {
          spinner.fail(`Command failed`);
          return { error: err.message };
        }
      }

      case 'report_finding': {
        this.memory.addFinding(args);
        this.ui.finding(args.severity, args.title, args.description, args.evidence);
        await sendFinding({ ...args, target: this.target });
        this.emit('finding', args);
        return { stored: true, id: this.memory.data.findings.length };
      }

      case 'store_credential': {
        this.memory.addCredential(args);
        this.ui.credential(args.username, args.hash || args.password, args.service);
        await sendCredential({ ...args, target: this.target });
        this.emit('credential', args);
        return { stored: true };
      }

      case 'register_shell': {
        this.memory.addShell(args);
        this.ui.shell(args.host, args.type, args.user, args.privileges);
        await sendShell({ ...args });
        this.emit('shell', args);
        return { stored: true };
      }

      case 'take_screenshot': {
        const spinner = this.ui.startSpinner('Capturing screenshot...');
        let result;
        if (args.url) {
          result = await screenshotUrl(args.url, { outputPath: args.outputPath });
        } else {
          result = await screenshotDesktop();
        }
        if (result.success) {
          spinner.succeed(`Screenshot saved: ${result.path}`);
        } else {
          spinner.fail(`Screenshot failed: ${result.error}`);
        }
        return result;
      }

      case 'write_exploit': {
        const spinner = this.ui.startSpinner(`Writing exploit for ${args.cve}...`);
        try {
          const exploit = await writeExploit({ ...args, target: this.target });
          spinner.succeed(`Exploit written: ${exploit.codePath}`);
          return { path: exploit.codePath, language: exploit.language, code: exploit.code };
        } catch (err) {
          spinner.fail(`Exploit writing failed: ${err.message}`);
          return { error: err.message };
        }
      }

      case 'research_cve': {
        const spinner = this.ui.startSpinner(`Researching ${args.cve}...`);
        const research = await researchCVE(args.cve, args.context);
        spinner.succeed(`CVE research complete`);
        return { research };
      }

      case 'pentest_complete': {
        this.done = true;
        return { acknowledged: true };
      }

      // ── Self-Evolution Handlers ──────────────────────────────────────────
      case 'add_tool_to_registry': {
        try {
          const result = await this.evolution.addToolToRegistry({
            name: args.name,
            category: args.category || 'custom',
            command: args.command,
            description: args.description,
            installCmd: args.installCmd,
            sudo: args.sudo || false,
          });
          this.ui.success(`Tool "${args.name}" registered dynamically`);
          return result;
        } catch (err) {
          return { error: err.message };
        }
      }

      case 'write_custom_script': {
        try {
          const result = await this.evolution.writeCustomScript({
            name: args.name,
            code: args.code,
            language: args.language,
            description: args.description || '',
          });
          this.ui.success(`Custom script "${args.name}" created & registered`);
          return result;
        } catch (err) {
          return { error: err.message };
        }
      }

      case 'modify_own_code': {
        try {
          const patch = {
            file: args.file,
            action: args.action,
            description: args.description,
            before: args.before,
            after: args.after,
            content: args.content,
          };
          const result = await this.evolution.modifyOwnCode(patch);
          this.ui.success(`Self-modification applied: ${args.description}`);
          return result;
        } catch (err) {
          return { error: err.message };
        }
      }

      case 'install_missing_tool': {
        const toolInfo = getToolInfoFull(args.tool);
        const installCmd = args.installCmd || toolInfo?.install || `apt-get install -y ${args.tool}`;
        const spinner = this.ui.startSpinner(`Installing ${args.tool}...`);
        try {
          const result = await this.executor.run('bash', ['-c', installCmd], {
            sudo: true,
            timeout: 120000,
          });
          if (result.exitCode === 0) {
            spinner.succeed(`${args.tool} installed successfully`);
            return { installed: true, tool: args.tool };
          } else {
            spinner.fail(`${args.tool} install failed`);
            return { installed: false, error: result.stderr?.slice(0, 500) };
          }
        } catch (err) {
          spinner.fail(`Install error: ${err.message}`);
          return { installed: false, error: err.message };
        }
      }

      default:
        return { error: `Unknown tool: ${name}` };
    }
  }

  // ── Main ReAct Loop ──────────────────────────────────────────────────────
  async run() {
    const client = await getClient();

    // Select scope-specific prompt based on target type
    let systemPrompt;
    if (this.targetType === 'web' || /^https?:\/\//i.test(this.target)) {
      systemPrompt = getWebScopePrompt(this.target, this.scope, this.objective);
    } else if (this.targetType === 'mobile' || /\.apk$/i.test(this.target)) {
      systemPrompt = getMobileScopePrompt(this.target, this.scope, this.objective);
    } else if (this.targetType === 'network') {
      systemPrompt = getNetworkScopePrompt(this.target, this.scope, this.objective);
    } else {
      systemPrompt = getCoreSystemPrompt(this.target, this.scope, this.objective);
    }

    // Initial user message
    this.contextManager.addMessage({
      role: 'user',
      content: `BEGIN PENTEST\n\nTarget: ${this.target}\nObjective: ${this.objective}\n${this.scope.length ? `Scope: ${this.scope.join(', ')}` : ''}\n\nStart with reconnaissance and work through the kill chain systematically.`,
    });

    this.ui.phase('INITIALIZING');
    this.ui.markStart();
    await sendPhase('INITIALIZING', this.target, `Objective: ${this.objective}`);

    // Run until AI signals completion — no artificial step cap
    while (!this.done) {
      this.iteration++;

      // Hard safety cap: 9999 steps absolute maximum
      if (this.iteration > 9999) {
        this.ui.warn('Absolute safety cap reached (9999 steps). Stopping.');
        break;
      }

      // Show live status bar every 3 iterations
      if (this.iteration % 3 === 1) {
        this.ui.statusBar();
      }

      // Auto-save every 5 iterations
      if (this.iteration % 5 === 0) {
        await this.memory.save();
      }

      // Check token budget and compress if needed
      const messages = this.contextManager.getMessages();
      if (this.contextManager.isNearLimit(client)) {
        this.ui.thinking('Compressing context (token limit approaching)...');
        await this.contextManager.compress(this.memory.data);
      }

      // Show AI working spinner while calling LLM
      this.ui.aiWorking(this.iteration, '∞');

      // Call the AI
      let response;
      try {
        response = await client.chat(this.contextManager.getMessages(), AGENT_TOOLS, {
          systemPrompt,
          temperature: 0.3,
        });
      } catch (err) {
        this.ui.stopSpinner(false, `LLM error: ${err.message}`);
        this.ui.error(`Retrying in 3s...`);
        await new Promise((r) => setTimeout(r, 3000));
        continue;
      }

      // Clear the AI working spinner
      this.ui.stopSpinner(true, `AI responded (step ${this.iteration})`);

      const msg = response?.choices?.[0]?.message;
      if (!msg) {
        this.ui.error('Empty response from LLM');
        break;
      }

      // Add AI response to context
      this.contextManager.addMessage(msg);

      // Display AI thinking
      if (msg.content) {
        this.ui.thinking(msg.content);
      }

      // Process tool calls — ONE per iteration so AI can reflect on each result
      if (msg.tool_calls && msg.tool_calls.length > 0) {
        // Execute only the FIRST tool call this iteration
        const toolCall = msg.tool_calls[0];
        const fname = toolCall.function.name;
        let fargs;
        try {
          fargs = JSON.parse(toolCall.function.arguments);
        } catch {
          fargs = {};
        }

        // Show what the AI is doing
        const preview = Object.values(fargs).filter(v => typeof v === 'string').join(' ').slice(0, 60);
        this.ui.aiAction(fname, preview);

        const result = await this.handleToolCall(fname, fargs);
        this.contextManager.addToolResult(toolCall.id, fname, result);
        this.emit('tool_result', { name: fname, args: fargs, result });

        // Display tool result summary so the AI can reason about it next round
        this.ui.toolResultSummary(fname, result);

        // If AI sent multiple tool_calls at once, defer them back so AI re-issues
        // them one at a time after reflecting on this result
        for (const deferred of msg.tool_calls.slice(1)) {
          this.contextManager.addToolResult(
            deferred.id,
            deferred.function.name,
            { deferred: true, note: 'Tool deferred — analyze previous result first, then re-issue this call.' }
          );
        }

        // If pentest_complete was called, loop condition will exit on next check
      } else if (!msg.tool_calls || msg.tool_calls.length === 0) {
        // AI gave a text response with no tool calls — it may be thinking or done
        // If it looks final, stop
        const lower = msg.content?.toLowerCase() || '';
        if (
          lower.includes('pentest complete') ||
          lower.includes('assessment complete') ||
          lower.includes('no further') ||
          lower.includes('objective achieved')
        ) {
          this.done = true;
        }
      }
    }

    // Final save
    this.memory.data.status = this.done ? 'completed' : 'stopped';
    this.memory.data.endTime = new Date().toISOString();
    await this.memory.save();

    const duration = Math.round((Date.now() - this.startTime) / 1000);
    const stats = {
      critical: this.memory.data.findings.filter((f) => f.severity === 'critical').length,
      high: this.memory.data.findings.filter((f) => f.severity === 'high').length,
      medium: this.memory.data.findings.filter((f) => f.severity === 'medium').length,
      low: this.memory.data.findings.filter((f) => f.severity === 'low').length,
      credentials: this.memory.data.credentials.length,
      shells: this.memory.data.shells.length,
      duration: `${Math.floor(duration / 60)}m ${duration % 60}s`,
    };

    this.ui.stats(stats);
    this.emit('complete', stats);

    // Post-session evolution: self-improve & git sync
    try {
      if (this.settings?.evolution?.auto_improve_after_session) {
        this.ui.phase('EVOLUTION');
        const sessionData = this.memory.data;
        const improvements = await this.evolution.evolve(sessionData);
        if (improvements && improvements.length > 0) {
          this.ui.success(`Applied ${improvements.length} self-improvements`);
        }
      }
      if (this.settings?.evolution?.auto_commit) {
        await this.evolution.gitSyncAfterSession();
      }
    } catch (err) {
      this.ui.warn(`Post-session evolution skipped: ${err.message}`);
    }

    return { sessionId: this.sessionId, stats, memory: this.memory.data };
  }
}
