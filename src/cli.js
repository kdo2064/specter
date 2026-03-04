#!/usr/bin/env node
// Specter AI - CLI Entry Point
// Usage: specter run --target <ip> --i-have-permission
//        specter /auth
//        specter config init | show
//        specter session list | resume <id>
//        specter tools check | list
//        specter self improve | history
//        specter brain ttps --target <ip>

import { Command } from 'commander';
import chalk from 'chalk';
import inquirer from 'inquirer';
import { createInterface } from 'readline';
import { existsSync, writeFileSync } from 'fs';
import { join } from 'path';

import { UI } from './output/ui.js';
import { loadCredentials, AuthType, testConnection, fetchModels } from './auth/index.js';
import { startDeviceFlow } from './auth/qwenOAuth.js';
import { loadSettings, saveSettings, getDefaultSettings, getSettingsPath, getOAuthCredsPath } from './auth/storage.js';
import { CoreAgent } from './agent/core.js';
import { Orchestrator } from './orchestrator/index.js';
import { SelfImproveAgent } from './agents/SelfImproveAgent/index.js';
import { suggestNextTTPs, analyzeKillChainCoverage } from './brain/index.js';
import { SessionMemory } from './memory/index.js';
import { getToolsByCategory, listTools } from './tools/registry.js';
import { printLegalDisclaimer, validateTarget, detectTargetType } from './safety.js';
import { Executor } from './executor.js';

const ui = new UI();
const program = new Command();

// ── Version + Global Config ──────────────────────────────────────────────────
program
  .name('specter')
  .description(chalk.red('SPECTER') + ' — Autonomous AI Penetration Testing Agent')
  .version('1.0.0', '-v, --version', 'Output current version');

// ── /auth Command ────────────────────────────────────────────────────────────
program
  .command('auth')
  .alias('/auth')
  .description('Authenticate with Qwen AI via OAuth or set an API key')
  .option('--api-key <key>', 'Set a Qwen/DashScope API key directly')
  .option('--copilot', 'Use GitHub Copilot token (reads from gh auth)')
  .option('--show', 'Show current auth status')
  .action(async (opts) => {
    ui.banner();

    if (opts.show) {
      await showAuthStatus();
      return;
    }

    if (opts.apiKey) {
      const settings = await loadSettings();
      settings.api_key = opts.apiKey;
      await saveSettings(settings);
      ui.success('API key saved to ~/.specter/settings.json');
      return;
    }

    if (opts.copilot) {
      ui.thinking('Reading GitHub Copilot token from gh CLI...');
      try {
        const { execSync } = await import('child_process');
        const token = execSync('gh auth token', { encoding: 'utf-8' }).trim();
        const settings = await loadSettings();
        settings.github_copilot_token = token;
        await saveSettings(settings);
        ui.success('GitHub Copilot token saved.');
      } catch (err) {
        ui.error('Could not get GitHub Copilot token. Make sure `gh` CLI is installed and authenticated.');
      }
      return;
    }

    // Default: Qwen OAuth device flow
    ui.info('Starting Qwen OAuth authentication...');
    ui.info('This uses the same auth system as Qwen Code.\n');

    try {
      const creds = await startDeviceFlow((code, verificationUri) => {
        console.log();
        console.log(chalk.yellow('  ╔══════════════════════════════════════╗'));
        console.log(chalk.yellow('  ║       SPECTER AUTHENTICATION         ║'));
        console.log(chalk.yellow('  ╚══════════════════════════════════════╝'));
        console.log();
        console.log(chalk.white('  Open this URL in your browser:'));
        console.log(chalk.cyan(`  ${verificationUri}`));
        console.log();
        console.log(chalk.white('  Enter this code when prompted:'));
        console.log(chalk.green.bold(`  ${code}`));
        console.log();
        console.log(chalk.gray('  Waiting for authorization...'));
      });

      ui.success('Authentication successful!');
      ui.info(`Credentials saved to: ${getOAuthCredsPath()}`);
    } catch (err) {
      ui.error(`Authentication failed: ${err.message}`);
      process.exit(1);
    }
  });

// ── config Command ───────────────────────────────────────────────────────────
const configCmd = program.command('config').description('Manage Specter configuration');

configCmd
  .command('init')
  .description('Initialize default configuration')
  .action(async () => {
    ui.banner();
    const settingsPath = getSettingsPath();

    if (existsSync(settingsPath)) {
      const { overwrite } = await inquirer.prompt([
        {
          type: 'confirm',
          name: 'overwrite',
          message: 'Config already exists. Overwrite?',
          default: false,
        },
      ]);
      if (!overwrite) return;
    }

    const defaults = getDefaultSettings();

    // Interactive setup
    const answers = await inquirer.prompt([
      {
        type: 'input',
        name: 'model',
        message: 'Default LLM model:',
        default: defaults.model,
      },
      {
        type: 'input',
        name: 'telegram_bot_token',
        message: 'Telegram bot token (optional, press Enter to skip):',
        default: '',
      },
      {
        type: 'input',
        name: 'telegram_chat_id',
        message: 'Telegram chat ID (optional):',
        default: '',
      },
      {
        type: 'number',
        name: 'max_iterations',
        message: 'Max agent iterations per session:',
        default: defaults.max_iterations,
      },
    ]);

    const settings = {
      ...defaults,
      model: answers.model,
      max_iterations: answers.max_iterations,
      telegram: {
        bot_token: answers.telegram_bot_token || null,
        chat_id: answers.telegram_chat_id || null,
      },
    };

    await saveSettings(settings);
    ui.success(`Configuration saved to ${settingsPath}`);
  });

configCmd
  .command('show')
  .description('Display current configuration')
  .action(async () => {
    const settings = await loadSettings();
    console.log(chalk.cyan('\nCurrent Configuration:'));
    const display = { ...settings };
    if (display.api_key) display.api_key = display.api_key.slice(0, 8) + '...';
    if (display.github_copilot_token) display.github_copilot_token = '***';
    if (display.telegram?.bot_token) display.telegram.bot_token = '***';
    console.log(JSON.stringify(display, null, 2));
  });

// ── run Command ──────────────────────────────────────────────────────────────
program
  .command('run')
  .description('Start an autonomous pentest session')
  .requiredOption('-t, --target <target>', 'Target IP, hostname, or CIDR range')
  .option('-o, --objective <text>', 'Pentest objective', 'comprehensive penetration test')
  .option('--scope <items>', 'Comma-separated scope (IPs, domains, paths)', '')
  .option('--mode <mode>', 'Execution mode: single | parallel', 'single')
  .option('--resume <sessionId>', 'Resume a previous session')
  .option('--max-iter <n>', 'Maximum agent iterations', '100')
  .option('--no-telegram', 'Disable Telegram notifications for this session')
  .option('--i-have-permission', 'REQUIRED: Confirm you have written authorization')
  .action(async (opts) => {
    ui.banner();

    // Legal check
    if (!opts.iHavePermission) {
      printLegalDisclaimer();
      ui.error('You must include --i-have-permission to confirm written authorization.');
      ui.info('Example: specter run --target 10.0.0.1 --i-have-permission');
      process.exit(1);
    }

    // Validate target
    const targetValidation = validateTarget(opts.target);
    if (!targetValidation.valid) {
      ui.error(`Invalid target: ${targetValidation.reason}`);
      process.exit(1);
    }

    // Check auth
    ui.thinking('Checking authentication...');
    let creds;
    try {
      creds = await loadCredentials();
      ui.success(`Authenticated via ${creds.type} (model: ${creds.model})`);
    } catch (err) {
      ui.error(`Authentication failed: ${err.message}`);
      ui.info('Run `specter auth` to authenticate.');
      process.exit(1);
    }

    const scope = opts.scope ? opts.scope.split(',').map((s) => s.trim()).filter(Boolean) : [];
    const maxIter = parseInt(opts.maxIter) || 100;

    if (opts.mode === 'parallel') {
      // Multi-agent parallel mode
      ui.phase('PARALLEL MODE — MULTI-AGENT ORCHESTRATION');

      // First run a quick nmap to get ports
      ui.startSpinner('Running initial port scan...');
      const executor = new Executor();
      let ports = [];
      try {
        const nmapResult = await executor.run('nmap', ['-sV', '--top-ports', '1000', '-T4', opts.target], {
          sudo: true,
          timeout: 120000,
        });
        // Extract ports from output
        const portMatches = nmapResult.stdout.matchAll(/^(\d+)\/(tcp|udp)\s+open/gm);
        ports = [...portMatches].map((m) => m[1]);
        ui.info(`Found ${ports.length} open ports: ${ports.join(', ')}`);
      } catch (err) {
        ui.warning(`Initial scan failed: ${err.message}. Proceeding with default tasks.`);
      }

      const orchestrator = new Orchestrator({
        target: opts.target,
        scope,
        maxWorkers: 4,
        ui,
      });

      orchestrator.planFromPorts(ports);

      // Pipe events to UI
      orchestrator.on('finding', (f) => ui.finding(f.severity, f.title, f.description));
      orchestrator.on('credential', (c) => ui.credential(c.username, c.password || c.hash, c.service));
      orchestrator.on('shell', (s) => ui.shell(s.host, s.type, s.user, s.privileges));

      const results = await orchestrator.run();
      ui.success('All subagents complete.');
    } else {
      // Single-agent mode (default)
      const agent = new CoreAgent({
        target: opts.target,
        scope,
        objective: opts.objective,
        sessionId: opts.resume,
        maxIterations: maxIter,
        ui,
      });

      await agent.init();

      if (opts.resume) {
        ui.success(`Resuming session: ${opts.resume}`);
      }

      try {
        const result = await agent.run();

        // Offer self-improvement after session
        const settings = await loadSettings();
        if (settings.auto_self_improve !== false) {
          const selfAgent = new SelfImproveAgent({ ui });
          await selfAgent.run(result.memory);
        }
      } catch (err) {
        ui.error(`Agent error: ${err.message}`);
        if (process.env.DEBUG) console.error(err);
        process.exit(1);
      }
    }
  });

// ── session Command ──────────────────────────────────────────────────────────
const sessionCmd = program.command('session').description('Manage pentest sessions');

sessionCmd
  .command('list')
  .description('List all saved sessions')
  .action(async () => {
    const sessions = await SessionMemory.listSessions();
    if (!sessions || sessions.length === 0) {
      ui.info('No saved sessions found.');
      return;
    }
    ui.table(
      ['ID', 'Target', 'Status', 'Findings', 'Started'],
      sessions.map((s) => [
        s.id.slice(0, 8),
        s.target,
        s.status,
        String(s.findingCount || 0),
        s.startTime ? new Date(s.startTime).toLocaleString() : 'N/A',
      ])
    );
  });

sessionCmd
  .command('show <id>')
  .description('Show details of a session')
  .action(async (id) => {
    const mem = await SessionMemory.load(id);
    if (!mem) {
      ui.error(`Session not found: ${id}`);
      return;
    }
    console.log(JSON.stringify(mem.data, null, 2));
  });

sessionCmd
  .command('resume <id>')
  .description('Resume a previous session (shortcut for specter run --resume)')
  .requiredOption('-t, --target <target>', 'Target (must match original session)')
  .option('--i-have-permission', 'Confirm authorization')
  .action(async (id, opts) => {
    if (!opts.iHavePermission) {
      ui.error('You must include --i-have-permission');
      process.exit(1);
    }
    const agent = new CoreAgent({
      target: opts.target,
      sessionId: id,
      ui,
    });
    await agent.init();
    await agent.run();
  });

// ── tools Command ────────────────────────────────────────────────────────────
const toolsCmd = program.command('tools').description('Manage and check pentest tools');

toolsCmd
  .command('list')
  .description('List all available tools by category')
  .option('--category <cat>', 'Filter by category')
  .action(async (opts) => {
    const byCategory = getToolsByCategory();
    if (opts.category) {
      const tools = byCategory[opts.category] || [];
      ui.info(`Tools in ${opts.category}: ${tools.join(', ')}`);
      return;
    }
    for (const [cat, tools] of Object.entries(byCategory)) {
      console.log(chalk.cyan(`\n${cat.toUpperCase()}`) + chalk.gray(` (${tools.length})`));
      console.log(tools.map((t) => chalk.white(`  • ${t}`)).join('\n'));
    }
  });

toolsCmd
  .command('check')
  .description('Check which tools are installed on the system')
  .action(async () => {
    ui.startSpinner('Checking tool availability...');
    const tools = listTools();
    const { execSync } = await import('child_process');
    const results = [];

    for (const tool of tools) {
      try {
        execSync(`which ${tool} 2>/dev/null || where ${tool} 2>nul`, { encoding: 'utf-8', timeout: 2000 });
        results.push([tool, chalk.green('✓ installed')]);
      } catch {
        results.push([tool, chalk.red('✗ missing')]);
      }
    }

    ui.table(['Tool', 'Status'], results);
  });

// ── self Command ─────────────────────────────────────────────────────────────
const selfCmd = program.command('self').description('Self-improvement engine');

selfCmd
  .command('improve')
  .description('Run self-improvement cycle (analyze own code and apply patches)')
  .action(async () => {
    ui.banner();
    const agent = new SelfImproveAgent({ ui });
    const result = await agent.run({});
    if (result.improved) {
      ui.success(`Improvement applied: ${result.patch?.description}`);
    } else {
      ui.info('No improvements applied this cycle.');
    }
  });

selfCmd
  .command('history')
  .description('Show self-improvement history')
  .action(async () => {
    const agent = new SelfImproveAgent({ ui });
    const history = await agent.showHistory();
    if (!history.length) {
      ui.info('No self-improvements recorded yet.');
      return;
    }
    ui.table(
      ['Timestamp', 'File', 'Description'],
      history.map((h) => [new Date(h.timestamp).toLocaleString(), h.file, h.description?.slice(0, 60)])
    );
  });

// ── brain Command ─────────────────────────────────────────────────────────────
const brainCmd = program.command('brain').description('MITRE ATT&CK brain and TTP analysis');

brainCmd
  .command('ttps')
  .description('Suggest next TTPs for a target')
  .requiredOption('-t, --target <target>', 'Target to analyze')
  .action(async (opts) => {
    ui.banner();
    ui.thinking(`Analyzing attack surface for ${opts.target}...`);
    const tips = await suggestNextTTPs({ target: opts.target });
    if (!tips.length) {
      ui.info('No TTP suggestions generated.');
      return;
    }
    ui.table(
      ['Technique', 'Tactic', 'Name', 'Tool', 'Reason'],
      tips.map((t) => [t.technique_id, t.tactic, t.name, t.suggested_tool || '-', t.reason?.slice(0, 50)])
    );
  });

brainCmd
  .command('coverage')
  .description('Show kill chain coverage from a session')
  .argument('<sessionId>', 'Session ID to analyze')
  .action(async (sessionId) => {
    const mem = await SessionMemory.load(sessionId);
    if (!mem) {
      ui.error(`Session not found: ${sessionId}`);
      return;
    }
    const coverage = analyzeKillChainCoverage(mem.data.actionLog || []);
    console.log(chalk.cyan('\nMITRE ATT&CK Kill Chain Coverage\n'));
    for (const [tactic, info] of Object.entries(coverage)) {
      const bar = '█'.repeat(Math.floor(info.percentage / 10)) + '░'.repeat(10 - Math.floor(info.percentage / 10));
      const color = info.percentage > 50 ? chalk.green : info.percentage > 20 ? chalk.yellow : chalk.red;
      console.log(`  ${tactic.padEnd(30)} ${color(bar)} ${info.percentage}% (${info.covered}/${info.total})`);
    }
  });

// ── Interactive Wizard Mode ──────────────────────────────────────────────────

// ── Auth Wizard ──────────────────────────────────────────────────────────────
// ── Model Selection Wizard ───────────────────────────────────────────────────
async function modelSelectWizard(creds) {
  ui.info('Fetching available models...');
  const models = await fetchModels(creds);

  if (!models || models.length === 0) {
    ui.warning('Could not fetch model list — using default model.');
    return creds;
  }

  // Sort: put popular/known models on top
  const popular = ['gpt-4o', 'claude-3.5-sonnet', 'claude-3-opus', 'gpt-4-turbo', 'o1-preview', 'qwen-max'];
  models.sort((a, b) => {
    const aIdx = popular.indexOf(a.id);
    const bIdx = popular.indexOf(b.id);
    if (aIdx !== -1 && bIdx !== -1) return aIdx - bIdx;
    if (aIdx !== -1) return -1;
    if (bIdx !== -1) return 1;
    return (a.name || a.id).localeCompare(b.name || b.id);
  });

  // Build choices
  const choices = models.map(m => ({
    name: m.name !== m.id ? `${m.name} (${m.id})` : m.id,
    value: m.id,
  }));

  // Mark current model as default
  const currentModel = creds.model || 'gpt-4o';
  const defaultIdx = choices.findIndex(c => c.value === currentModel);

  const { selectedModel } = await inquirer.prompt([
    {
      type: 'list',
      name: 'selectedModel',
      message: `Select model (${models.length} available):`,
      choices,
      default: defaultIdx >= 0 ? defaultIdx : 0,
      pageSize: 15,
    },
  ]);

  // Save selected model to settings
  const settings = await loadSettings();
  settings.model = settings.model || {};
  settings.model.name = selectedModel;
  await saveSettings(settings);

  creds.model = selectedModel;
  ui.success(`Model set: ${selectedModel}`);
  return creds;
}

async function authWizard() {
  // Check existing credentials first
  try {
    const creds = await loadCredentials();
    if (creds && creds.token) {
      ui.success(`Authenticated: ${creds.type} (model: ${creds.model})`);

      // Ask if they want to change model
      const { changeModel } = await inquirer.prompt([
        {
          type: 'confirm',
          name: 'changeModel',
          message: 'Change AI model?',
          default: false,
        },
      ]);
      if (changeModel) {
        return await modelSelectWizard(creds);
      }
      return creds;
    }
  } catch {}

  console.log();
  console.log(chalk.yellow('  ╔══════════════════════════════════════╗'));
  console.log(chalk.yellow('  ║        SETUP AI PROVIDER             ║'));
  console.log(chalk.yellow('  ╚══════════════════════════════════════╝'));
  console.log();

  const { provider } = await inquirer.prompt([
    {
      type: 'list',
      name: 'provider',
      message: 'Choose your AI provider:',
      choices: [
        { name: '🤖 Qwen (DashScope API Key)', value: 'qwen' },
        { name: '🐙 GitHub Copilot', value: 'copilot' },
        { name: '🔧 OpenAI-Compatible (Custom URL)', value: 'custom' },
        { name: '🔑 Qwen OAuth (Device Flow)', value: 'oauth' },
      ],
    },
  ]);

  const settings = await loadSettings();

  if (provider === 'qwen') {
    const { apiKey } = await inquirer.prompt([
      {
        type: 'password',
        name: 'apiKey',
        message: 'Enter your DashScope API key (sk-...):',
        mask: '*',
        validate: (v) => v.length > 5 ? true : 'API key too short',
      },
    ]);
    settings.env = settings.env || {};
    settings.env.DASHSCOPE_API_KEY = apiKey;
    settings.security = settings.security || {};
    settings.security.auth = { selectedType: 'openai', apiKey };
    await saveSettings(settings);

    ui.info('Verifying connection...');
    let creds = await loadCredentials();
    if (creds) {
      const test = await testConnection(creds);
      if (test.ok) {
        ui.success(`Connected ✓`);
        return await modelSelectWizard(creds);
      } else {
        ui.warning(`Connection test: ${test.error}. Key saved — may still work.`);
        return await modelSelectWizard(creds);
      }
    }
  } else if (provider === 'copilot') {
    ui.info('Reading GitHub Copilot token from gh CLI...');
    let token;
    try {
      const { execSync } = await import('child_process');
      token = execSync('gh auth token', { encoding: 'utf-8' }).trim();
    } catch {
      ui.error('Could not get token. Make sure `gh` CLI is installed.');
      const ans = await inquirer.prompt([
        { type: 'password', name: 'token', message: 'Paste GitHub token manually:', mask: '*' },
      ]);
      token = ans.token;
    }
    settings.env = settings.env || {};
    settings.env.GITHUB_TOKEN = token;
    await saveSettings(settings);
    ui.success('GitHub Copilot token saved ✓');

    const creds = await loadCredentials();
    // Show model selector with GitHub's available models
    return await modelSelectWizard(creds);
  } else if (provider === 'custom') {
    const answers = await inquirer.prompt([
      { type: 'input', name: 'baseUrl', message: 'API Base URL:', default: 'http://localhost:11434/v1' },
      { type: 'password', name: 'apiKey', message: 'API Key:', mask: '*', default: 'sk-none' },
    ]);
    settings.modelProviders = settings.modelProviders || {};
    settings.modelProviders.openai = [{ id: 'custom', name: 'custom', baseUrl: answers.baseUrl }];
    settings.env = settings.env || {};
    settings.env.DASHSCOPE_API_KEY = answers.apiKey;
    settings.security = settings.security || {};
    settings.security.auth = { selectedType: 'openai', apiKey: answers.apiKey };
    await saveSettings(settings);

    const creds = await loadCredentials();
    // Try to fetch and let user select model
    return await modelSelectWizard(creds);
  } else if (provider === 'oauth') {
    try {
      const creds = await startDeviceFlow((code, verificationUri) => {
        console.log(chalk.white('\n  Open: ') + chalk.cyan(verificationUri));
        console.log(chalk.white('  Code: ') + chalk.green.bold(code));
        console.log(chalk.gray('  Waiting...\n'));
      });
      ui.success('Authenticated via OAuth ✓');
      return await modelSelectWizard(creds);
    } catch (err) {
      ui.error(`OAuth failed: ${err.message}`);
      ui.info('Try using an API key instead.');
      return authWizard();
    }
  }

  return null;
}

// ── Target Wizard ────────────────────────────────────────────────────────────
async function targetWizard() {
  console.log();
  const { target } = await inquirer.prompt([
    {
      type: 'input',
      name: 'target',
      message: chalk.cyan('Enter your target') + chalk.gray(' (URL, IP, domain, or APK file path)') + chalk.cyan(':'),
      validate: (v) => {
        if (!v.trim()) return 'Target cannot be empty';
        const validation = validateTarget(v.trim());
        return validation.valid ? true : validation.reason;
      },
    },
  ]);

  const targetInfo = detectTargetType(target.trim());
  console.log(chalk.green(`  Detected: ${targetInfo.display}`));

  // If it looks like a domain without protocol, ask if web
  let finalTarget = target.trim();
  if (targetInfo.type === 'web' && !finalTarget.startsWith('http')) {
    finalTarget = `https://${finalTarget}`;
    ui.info(`Using: ${finalTarget}`);
  }

  return { target: finalTarget, ...targetInfo };
}

// ── Scope Wizard ─────────────────────────────────────────────────────────────
async function scopeWizard(targetType) {
  console.log();

  const scopeOptions = {
    web: [
      { name: '🎯 Full Web Pentest (A to Z)', value: 'full_web' },
      { name: '💉 SQL Injection & Database Hacking', value: 'sqli' },
      { name: '🔓 Authentication & Session Attacks', value: 'auth_attack' },
      { name: '📝 XSS & Client-Side Attacks', value: 'xss' },
      { name: '🔌 API Security Testing', value: 'api' },
      { name: '🕵️ Recon & Information Gathering', value: 'recon' },
      { name: '✏️  Custom objective (type your own)', value: 'custom' },
    ],
    network: [
      { name: '🎯 Full Network Pentest (A to Z)', value: 'full_network' },
      { name: '🔍 Port Scanning & Service Enum', value: 'scan' },
      { name: '💥 Exploit & Gain Access', value: 'exploit' },
      { name: '⬆️  Privilege Escalation', value: 'privesc' },
      { name: '🏢 Active Directory Attacks', value: 'ad' },
      { name: '🔑 Password & Credential Attacks', value: 'passwords' },
      { name: '✏️  Custom objective (type your own)', value: 'custom' },
    ],
    mobile: [
      { name: '🎯 Full APK Analysis', value: 'full_mobile' },
      { name: '🔗 Endpoint & URL Extraction', value: 'endpoints' },
      { name: '🔐 Hardcoded Secrets & Keys', value: 'secrets' },
      { name: '📋 Permission & Manifest Analysis', value: 'permissions' },
      { name: '✏️  Custom objective (type your own)', value: 'custom' },
    ],
  };

  const choices = scopeOptions[targetType] || scopeOptions.network;

  const { scope } = await inquirer.prompt([
    {
      type: 'list',
      name: 'scope',
      message: 'What do you want to test?',
      choices,
    },
  ]);

  if (scope === 'custom') {
    const { customObjective } = await inquirer.prompt([
      { type: 'input', name: 'customObjective', message: 'Describe your objective:' },
    ]);
    return { scope: 'custom', objective: customObjective };
  }

  // Map scope to detailed objectives
  const objectiveMap = {
    full_web: 'Comprehensive web application penetration test — OWASP Top 10, SQLi, XSS, CSRF, IDOR, SSRF, auth bypass, file upload, RCE, information disclosure, directory traversal. Test ALL endpoints.',
    sqli: 'Focus on SQL injection — find all injectable parameters, extract database names, tables, columns, dump sensitive data. Test blind SQLi, time-based, union-based, error-based. Attempt database access for credentials.',
    auth_attack: 'Focus on authentication and session management — brute force, credential stuffing, session hijacking, JWT attacks, OAuth flaws, password reset bypass, 2FA bypass, privilege escalation through auth.',
    xss: 'Focus on Cross-Site Scripting — reflected XSS, stored XSS, DOM-based XSS. Test all input fields, URL parameters, headers. Attempt cookie theft, session hijacking, keylogging via XSS.',
    api: 'API security testing — discover all API endpoints, test authentication, authorization (IDOR/BOLA), rate limiting, injection, mass assignment, SSRF, GraphQL introspection, JWT abuse.',
    recon: 'Deep reconnaissance — subdomain enumeration, directory discovery, technology fingerprinting, email harvesting, exposed credentials, git leaks, S3 buckets, open ports, WAF detection.',
    full_network: 'Comprehensive network penetration test — full port scan, service enumeration, vulnerability scanning, exploit research, initial access, privilege escalation, lateral movement, credential dumping, data exfiltration simulation.',
    scan: 'Port scanning and service enumeration — full TCP/UDP scan, service version detection, OS fingerprinting, script scanning, network mapping.',
    exploit: 'Exploit vulnerable services — use found CVEs, searchsploit, metasploit modules. Attempt initial access through exposed services. Try default credentials.',
    privesc: 'Privilege escalation — SUID binaries, sudo misconfigs, kernel exploits, cron jobs, writable paths, LinPEAS/WinPEAS, service misconfigurations.',
    ad: 'Active Directory attack — AS-REP roasting, Kerberoasting, NTLM relay, bloodhound enumeration, Golden/Silver ticket, DC sync, pass-the-hash, lateral movement.',
    passwords: 'Password and credential attacks — brute force SSH/FTP/HTTP/SMB, hashcat, john, credential dumping, password spraying, responder, hash cracking.',
    full_mobile: 'Full Android APK analysis — decompile, extract endpoints/URLs, find hardcoded secrets/API keys, analyze permissions, check for insecure storage, identify vulnerable libraries.',
    endpoints: 'Extract all endpoints, URLs, and API calls from the APK — decompile with apktool/jadx, grep for http/https URLs, API paths, WebSocket connections.',
    secrets: 'Find hardcoded secrets — API keys, passwords, tokens, Firebase URLs, AWS keys, private keys, database credentials in decompiled APK source.',
    permissions: 'Analyze AndroidManifest.xml — dangerous permissions, exported activities/services/receivers, intent filters, backup settings, debuggable flag.',
  };

  return { scope, objective: objectiveMap[scope] || 'comprehensive penetration test' };
}

// ── Confirm & Run ────────────────────────────────────────────────────────────
async function confirmAndRun(config) {
  console.log();
  console.log(chalk.green('  ╔═══════════════════════════════════════════════════╗'));
  console.log(chalk.green('  ║             ATTACK PLAN SUMMARY                  ║'));
  console.log(chalk.green('  ╠═══════════════════════════════════════════════════╣'));
  console.log(chalk.green('  ║') + chalk.white(`  TARGET:  ${config.target.padEnd(38)}`) + chalk.green('║'));
  console.log(chalk.green('  ║') + chalk.white(`  TYPE:    ${config.display.padEnd(38)}`) + chalk.green('║'));
  console.log(chalk.green('  ║') + chalk.white(`  SCOPE:   ${(config.scope || 'full').padEnd(38)}`) + chalk.green('║'));
  console.log(chalk.green('  ║') + chalk.white(`  AI:      ${(config.model || 'qwen-max').padEnd(38)}`) + chalk.green('║'));
  console.log(chalk.green('  ╚═══════════════════════════════════════════════════╝'));
  console.log();

  // Authorization confirmation
  printLegalDisclaimer();
  const { hasPermission } = await inquirer.prompt([
    {
      type: 'confirm',
      name: 'hasPermission',
      message: chalk.red('Do you have WRITTEN AUTHORIZATION to test this target?'),
      default: false,
    },
  ]);

  if (!hasPermission) {
    ui.error('You must have written authorization. Aborting.');
    return null;
  }

  // Advanced options
  const { wantAdvanced } = await inquirer.prompt([
    { type: 'confirm', name: 'wantAdvanced', message: 'Configure advanced options?', default: false },
  ]);

  let maxIter = 100;
  let mode = 'single';

  if (wantAdvanced) {
    const advanced = await inquirer.prompt([
      { type: 'number', name: 'maxIter', message: 'Max iterations:', default: 100 },
      {
        type: 'list', name: 'mode', message: 'Execution mode:', choices: [
          { name: 'Single Agent (recommended)', value: 'single' },
          { name: 'Parallel Multi-Agent', value: 'parallel' },
        ],
      },
    ]);
    maxIter = advanced.maxIter;
    mode = advanced.mode;
  }

  // Final confirmation
  const { startNow } = await inquirer.prompt([
    { type: 'confirm', name: 'startNow', message: chalk.cyan('Start pentest now?'), default: true },
  ]);

  if (!startNow) return null;

  return { ...config, maxIter, mode };
}

// ── Execute Pentest ──────────────────────────────────────────────────────────
async function executePentest(config) {
  // For web URL targets, parallel mode doesn't work well — use single agent
  const isWebUrl = /^https?:\/\//i.test(config.target);
  if (isWebUrl && config.mode === 'parallel') {
    ui.warning('Web URL target — switching to Single Agent mode (better for web apps).');
    config.mode = 'single';
  }

  if (config.mode === 'parallel') {
    ui.phase('PARALLEL MODE — MULTI-AGENT ORCHESTRATION');

    // Extract hostname so nmap works (can't scan full URLs)
    let nmapTarget = config.target;
    try {
      if (/^https?:\/\//i.test(config.target)) {
        nmapTarget = new URL(config.target).hostname;
      }
    } catch {}

    const spinner = ui.startSpinner(`Running initial port scan on ${nmapTarget}...`);
    const executor = new Executor();
    let ports = [];
    try {
      const nmapResult = await executor.run('nmap', ['-sV', '--top-ports', '1000', '-T4', nmapTarget], {
        sudo: false, timeout: 120000,
      });
      const portMatches = nmapResult.stdout.matchAll(/(\d+)\/(tcp|udp)\s+open/gm);
      ports = [...portMatches].map((m) => m[1]);
      spinner.succeed(`Port scan done — found ${ports.length} open port(s)${ports.length ? ': ' + ports.join(', ') : ''}`);
    } catch (err) {
      spinner.fail(`Port scan skipped: ${err.message}. Planning from target type.`);
    }

    const orchestrator = new Orchestrator({ target: config.target, scope: [], maxWorkers: 3, ui, objective: config.objective });
    const planned = orchestrator.planFromPorts(ports);
    ui.info(`Planned ${planned.length} agent task(s):`);
    for (const t of planned) {
      ui.info(`  • [${t.role.toUpperCase()}] ${t.objective.slice(0, 80)}`);
    }

    orchestrator.on('finding', (f) => ui.finding(f.severity, f.title, f.description));
    orchestrator.on('credential', (c) => ui.credential(c.username, c.password || c.hash, c.service));
    orchestrator.on('shell', (s) => ui.shell(s.host, s.type, s.user, s.privileges));
    const results = await orchestrator.run();
    ui.success(`All ${planned.length} agent(s) complete.`);
    return results;
  } else {
    // ── Single Agent Mode ──────────────────────────────────────────────────────
    ui.phase('AI AGENT — STARTING');
    ui.info(`Target:     ${config.target}`);
    ui.info(`Type:       ${config.display || config.type}`);
    ui.info(`Objective:  ${config.objective}`);
    ui.info(`Max steps:  ${config.maxIter}`);
    const creds = await loadCredentials().catch(() => null);
    ui.info(`Model:      ${creds?.model || 'unknown'}`);
    console.log();

    const agent = new CoreAgent({
      target: config.target,
      scope: [],
      objective: config.objective,
      maxIterations: config.maxIter,
      targetType: config.type, // web, network, mobile
      ui,
    });

    await agent.init();

    try {
      const result = await agent.run();

      // Auto self-improvement after session
      const settings = await loadSettings();
      if (settings.evolution?.auto_improve_after_session !== false) {
        ui.info('Running post-session self-improvement...');
        const selfAgent = new SelfImproveAgent({ ui });
        await selfAgent.run(result.memory);
      }

      return result;
    } catch (err) {
      ui.error(`Agent error: ${err.message}`);
      if (process.env.DEBUG) console.error(err);
      return null;
    }
  }
}

// ── Post-Session Menu ────────────────────────────────────────────────────────
// ── Config Wizard (Telegram, Evolution, Agent settings) ──────────────────────
async function configWizard() {
  console.log();
  console.log(chalk.yellow('  ╔══════════════════════════════════════╗'));
  console.log(chalk.yellow('  ║          ⚙️  CONFIGURATION            ║'));
  console.log(chalk.yellow('  ╚══════════════════════════════════════╝'));
  console.log();

  const settings = await loadSettings();

  const { sections } = await inquirer.prompt([
    {
      type: 'checkbox',
      name: 'sections',
      message: 'What do you want to configure?',
      choices: [
        { name: '📲 Telegram Notifications', value: 'telegram', checked: true },
        { name: '🤖 AI Provider / API Key', value: 'auth' },
        { name: '🧬 Evolution / Self-Improve', value: 'evolution' },
        { name: '🛡️ Agent Settings (iterations, sudo)', value: 'agent' },
      ],
    },
  ]);

  // ─── Telegram ────────────────────────────────────────────
  if (sections.includes('telegram')) {
    console.log();
    console.log(chalk.cyan('  ── Telegram Bot Setup ──'));
    console.log(chalk.dim('  Get a bot token from @BotFather on Telegram'));
    console.log(chalk.dim('  Get your chat ID from @userinfobot'));
    console.log();

    const currentToken = settings.telegram?.bot_token;
    const currentChatId = settings.telegram?.chat_id;

    if (currentToken) {
      ui.info(`Current token: ${currentToken.slice(0, 8)}...${currentToken.slice(-4)}`);
    }
    if (currentChatId) {
      ui.info(`Current chat ID: ${currentChatId}`);
    }

    const tg = await inquirer.prompt([
      {
        type: 'input',
        name: 'botToken',
        message: 'Telegram Bot Token:',
        default: currentToken || '',
        validate: (v) => {
          if (!v || v.trim() === '') return true; // allow empty to skip
          return v.includes(':') ? true : 'Invalid token format (should be 123456:ABC-DEF...)';
        },
      },
      {
        type: 'input',
        name: 'chatId',
        message: 'Telegram Chat ID:',
        default: currentChatId || '',
      },
    ]);

    settings.telegram = settings.telegram || {};
    if (tg.botToken.trim()) settings.telegram.bot_token = tg.botToken.trim();
    if (tg.chatId.trim()) settings.telegram.chat_id = tg.chatId.trim();

    // Test Telegram connection
    if (settings.telegram.bot_token && settings.telegram.chat_id) {
      await saveSettings(settings);
      ui.info('Testing Telegram connection...');
      try {
        const { sendMessage } = await import('./notifier/telegram.js');
        const ok = await sendMessage('🔴 *Specter AI* connected successfully!\\n_Test message_');
        if (ok) {
          ui.success('Telegram connected ✓ (check your bot chat)');
        } else {
          ui.warning('Could not send test message — check token & chat ID');
        }
      } catch (err) {
        ui.warning(`Telegram test failed: ${err.message}`);
      }
    }
  }

  // ─── Auth ────────────────────────────────────────────────
  if (sections.includes('auth')) {
    await authWizard();
    return; // authWizard handles settings already
  }

  // ─── Evolution ───────────────────────────────────────────
  if (sections.includes('evolution')) {
    console.log();
    console.log(chalk.cyan('  ── Self-Evolution Settings ──'));

    const evo = await inquirer.prompt([
      {
        type: 'confirm',
        name: 'autoImprove',
        message: 'Auto self-improve after each session?',
        default: settings.evolution?.auto_improve_after_session ?? true,
      },
      {
        type: 'confirm',
        name: 'autoCommit',
        message: 'Auto git commit after successful changes?',
        default: settings.evolution?.auto_commit ?? true,
      },
      {
        type: 'confirm',
        name: 'autoPush',
        message: 'Auto git push after commit?',
        default: settings.evolution?.auto_push ?? true,
      },
      {
        type: 'number',
        name: 'maxPatches',
        message: 'Max patches per evolution cycle:',
        default: settings.evolution?.max_patches_per_cycle || 5,
      },
    ]);

    settings.evolution = settings.evolution || {};
    settings.evolution.auto_improve_after_session = evo.autoImprove;
    settings.evolution.auto_commit = evo.autoCommit;
    settings.evolution.auto_push = evo.autoPush;
    settings.evolution.max_patches_per_cycle = evo.maxPatches;
  }

  // ─── Agent ───────────────────────────────────────────────
  if (sections.includes('agent')) {
    console.log();
    console.log(chalk.cyan('  ── Agent Settings ──'));

    const ag = await inquirer.prompt([
      {
        type: 'number',
        name: 'maxIter',
        message: 'Max iterations per session:',
        default: settings.agent?.max_iterations || 100,
      },
      {
        type: 'confirm',
        name: 'autoScreenshot',
        message: 'Auto-screenshot on findings?',
        default: settings.agent?.screenshot_on_finding ?? true,
      },
      {
        type: 'password',
        name: 'sudoPass',
        message: 'Sudo password (for privilege escalation tools):',
        mask: '*',
        default: '',
      },
    ]);

    settings.agent = settings.agent || {};
    settings.agent.max_iterations = ag.maxIter;
    settings.agent.screenshot_on_finding = ag.autoScreenshot;
    if (ag.sudoPass && ag.sudoPass.trim()) {
      settings.agent.sudo_password = ag.sudoPass.trim();
    }
  }

  await saveSettings(settings);
  ui.success('Configuration saved ✓');

  // Show summary
  console.log();
  console.log(chalk.dim('  ── Current Config ──'));
  const display = { ...settings };
  // Mask sensitive values
  if (display.telegram?.bot_token) display.telegram.bot_token = display.telegram.bot_token.slice(0, 8) + '...' ;
  if (display.agent?.sudo_password) display.agent.sudo_password = '***';
  if (display.env?.DASHSCOPE_API_KEY) display.env.DASHSCOPE_API_KEY = '***';
  if (display.env?.GITHUB_TOKEN) display.env.GITHUB_TOKEN = '***';
  if (display.security?.auth?.apiKey) display.security.auth.apiKey = '***';

  console.log(chalk.dim(JSON.stringify(display, null, 2).split('\n').map(l => '  ' + l).join('\n')));
  console.log();
}

async function postSessionMenu() {
  console.log();
  const { action } = await inquirer.prompt([
    {
      type: 'list',
      name: 'action',
      message: 'What next?',
      choices: [
        { name: '🎯 Start new pentest', value: 'new' },
        { name: '📋 View saved sessions', value: 'sessions' },
        { name: '🤖 Change AI model', value: 'model' },
        { name: '🔧 Change AI settings', value: 'settings' },
        { name: '🧠 Run self-improvement cycle', value: 'improve' },
        { name: '📊 View AI evolution history', value: 'evolution' },
        { name: '🚪 Exit', value: 'exit' },
      ],
    },
  ]);

  switch (action) {
    case 'sessions': {
      const sessions = await SessionMemory.listSessions();
      if (!sessions?.length) {
        ui.info('No saved sessions.');
      } else {
        ui.table(
          ['ID', 'Target', 'Status', 'Findings'],
          sessions.map((s) => [s.id?.slice(0, 8), s.target, s.status, String(s.findingCount || 0)])
        );
      }
      return 'continue';
    }
    case 'settings':
      await configWizard();
      return 'continue';
    case 'model': {
      try {
        const creds = await loadCredentials();
        if (creds) {
          await modelSelectWizard(creds);
        } else {
          ui.warning('Authenticate first to select a model.');
        }
      } catch (err) {
        ui.error(`Model selection failed: ${err.message}`);
      }
      return 'continue';
    }
    case 'improve': {
      const selfAgent = new SelfImproveAgent({ ui });
      await selfAgent.run({});
      return 'continue';
    }
    case 'evolution': {
      const selfAgent = new SelfImproveAgent({ ui });
      const history = await selfAgent.showHistory();
      if (!history.length) {
        ui.info('No AI evolution history yet.');
      } else {
        ui.table(
          ['Date', 'File', 'Change'],
          history.map((h) => [new Date(h.timestamp).toLocaleDateString(), h.file, (h.description || '').slice(0, 50)])
        );
      }
      return 'continue';
    }
    case 'exit':
      return 'exit';
    case 'new':
    default:
      return 'new';
  }
}

// ── Main Interactive Flow ────────────────────────────────────────────────────
async function interactiveMode() {
  ui.banner();

  // Main loop
  let nextAction = 'auth';

  while (true) {
    try {
      if (nextAction === 'auth' || nextAction === 'new') {
        // Step 1: Auth
        if (nextAction === 'auth') {
          const creds = await authWizard();
          if (!creds) {
            ui.error('Authentication required to continue.');
            continue;
          }
        }

        // Step 2: Target
        const targetInfo = await targetWizard();

        // Step 3: Scope
        const scopeInfo = await scopeWizard(targetInfo.type);

        // Step 4: Confirm & Run
        const config = await confirmAndRun({
          ...targetInfo,
          ...scopeInfo,
          model: (await loadCredentials())?.model || 'qwen-max',
        });

        if (config) {
          // Step 5: Execute
          await executePentest(config);
        }
      }

      // Step 6: Post-session menu
      nextAction = await postSessionMenu();
      if (nextAction === 'exit') {
        console.log(chalk.gray('\nGoodbye.\n'));
        process.exit(0);
      }
    } catch (err) {
      ui.error(`Error: ${err.message}`);
      if (process.env.DEBUG) console.error(err);
      nextAction = await postSessionMenu();
      if (nextAction === 'exit') {
        console.log(chalk.gray('\nGoodbye.\n'));
        process.exit(0);
      }
    }
  }
}

// ── Entry Point ──────────────────────────────────────────────────────────────
const args = process.argv.slice(2);

if (args.length === 0) {
  interactiveMode().catch((err) => {
    console.error(chalk.red('Fatal error:'), err.message);
    process.exit(1);
  });
} else {
  program.parseAsync(process.argv).catch((err) => {
    console.error(chalk.red('Error:'), err.message);
    process.exit(1);
  });
}
