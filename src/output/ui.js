// Specter AI - Terminal UI
// chalk colors, ora spinners, phase headers, findings counter, ASCII banner

import chalk from 'chalk';
import ora from 'ora';

export const BANNER = `
${chalk.red('███████╗██████╗ ███████╗ ██████╗████████╗███████╗██████╗')}
${chalk.red('██╔════╝██╔══██╗██╔════╝██╔════╝╚══██╔══╝██╔════╝██╔══██╗')}
${chalk.red('███████╗██████╔╝█████╗  ██║        ██║   █████╗  ██████╔╝')}
${chalk.red('╚════██║██╔═══╝ ██╔══╝  ██║        ██║   ██╔══╝  ██╔══██╗')}
${chalk.red('███████║██║     ███████╗╚██████╗   ██║   ███████╗██║  ██║')}
${chalk.red('╚══════╝╚═╝     ╚══════╝ ╚═════╝   ╚═╝   ╚══════╝╚═╝  ╚═╝')}
${chalk.gray('  Autonomous AI Pentest Agent')} ${chalk.dim('•')} ${chalk.cyan('v1.0.0')} ${chalk.dim('•')} ${chalk.gray('type /help to start')}
`;

export class UI {
  constructor() {
    this.spinner = null;
    this.findingsCount = { critical: 0, high: 0, medium: 0, low: 0, info: 0 };
    this.currentPhase = 'init';
    this.toolsRun = 0;
    this.iteration = 0;
    this.maxIterations = 100;
    this.startTime = null;
    this.lastToolName = '';
    this.activityLog = [];
  }

  banner() {
    console.log(BANNER);
  }

  // ── Elapsed time helper ─────────────────────────
  _elapsed() {
    if (!this.startTime) return '0s';
    const sec = Math.round((Date.now() - this.startTime) / 1000);
    if (sec < 60) return `${sec}s`;
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${m}m${s}s`;
  }

  // ── Status bar (prints a persistent one-liner) ──
  statusBar() {
    const f = this.findingsCount;
    const total = Object.values(f).reduce((a, b) => a + b, 0);
    const bar = [
      chalk.dim('['),
      chalk.cyan(`⏱ ${this._elapsed()}`),
      chalk.dim('|'),
      chalk.white(`Step ${this.iteration}/${this.maxIterations === undefined ? '\u221e' : this.maxIterations}`),
      chalk.dim('|'),
      chalk.blueBright(`Phase: ${this.currentPhase}`),
      chalk.dim('|'),
      chalk.green(`Tools: ${this.toolsRun}`),
      chalk.dim('|'),
      `Findings: ${chalk.red(f.critical)}C ${chalk.yellow(f.high)}H ${chalk.yellow(f.medium)}M ${chalk.green(f.low)}L`,
      chalk.dim(']'),
    ].join(' ');
    console.log(bar);
  }

  setIteration(i, max) {
    this.iteration = i;
    this.maxIterations = max;
  }

  markStart() {
    this.startTime = Date.now();
  }

  phase(name) {
    this.currentPhase = name;
    console.log();
    console.log(chalk.blueBright(`${'═'.repeat(60)}`));
    console.log(chalk.bold.blueBright(`  ◈  PHASE: ${name.toUpperCase()}`));
    console.log(chalk.blueBright(`${'═'.repeat(60)}`));
    console.log();
  }

  startSpinner(text) {
    this.stopSpinner();
    this.spinner = ora({
      text: chalk.cyan(text),
      color: 'cyan',
    }).start();
    return this.spinner; // return so callers can call spinner.succeed()
  }

  stopSpinner(success = true, text = '') {
    if (!this.spinner) return;
    if (success) {
      this.spinner.succeed(text || this.spinner.text);
    } else {
      this.spinner.fail(text || this.spinner.text);
    }
    this.spinner = null;
    this.toolsRun++;
  }

  spinnerFail(text = '') {
    this.stopSpinner(false, text);
  }

  toolOutput(text) {
    if (!text.trim()) return;
    process.stdout.write(chalk.dim.cyan(text));
  }

  toolError(text) {
    if (!text.trim()) return;
    process.stdout.write(chalk.dim.yellow(text));
  }

  thinking(text) {
    this._logActivity('think', text);
    console.log(chalk.magenta(`\n🧠 [AI THINKING] ${text}`));
  }

  // Show AI is actively calling the LLM
  aiWorking(iteration, maxIter) {
    this.setIteration(iteration, maxIter);
    const stepStr = (maxIter === '\u221e' || maxIter === undefined) ? `step ${iteration} / \u221e` : `step ${iteration}/${maxIter}`;
    const spinText = `AI analyzing... (${stepStr} \u00b7 ${this._elapsed()})`;
    this.stopSpinner(); // clear any previous spinner
    this.spinner = ora({
      text: chalk.magentaBright(spinText),
      color: 'magenta',
      spinner: 'dots12',
    }).start();
  }

  // Show a brief summary of a tool result before the AI re-reflects
  toolResultSummary(toolName, result) {
    if (!result) return;
    let preview;
    if (result.error) {
      preview = chalk.red(`ERROR: ${String(result.error).slice(0, 200)}`);
    } else if (result.stdout) {
      const lines = String(result.stdout).trim().split('\n');
      const shown = lines.slice(0, 8).join('\n');
      const extra = lines.length > 8 ? chalk.dim(`\n   ... (+${lines.length - 8} more lines)`) : '';
      preview = chalk.cyan(shown) + extra;
    } else if (result.deferred) {
      preview = chalk.dim(`[deferred — will re-issue after reflection]`);
    } else {
      preview = chalk.dim(JSON.stringify(result).slice(0, 200));
    }
    console.log(chalk.dim('\n\u2500\u2500 RESULT [') + chalk.bold.white(toolName) + chalk.dim('] ') + chalk.dim('\u2500'.repeat(40)));
    console.log(preview);
    console.log(chalk.dim('\u2500'.repeat(60)) + '\n');
  }

  // Show which tool AI decided to run
  aiAction(toolName, argsPreview = '') {
    this.lastToolName = toolName;
    this._logActivity('tool', `${toolName} ${argsPreview}`);
    console.log(
      chalk.yellow(`\n⚡ [ACTION] `) +
      chalk.bold.white(toolName) +
      (argsPreview ? chalk.dim(` — ${argsPreview}`) : '')
    );
  }

  info(text) {
    console.log(chalk.green(`ℹ  ${text}`));
  }

  warn(text) {
    console.log(chalk.yellow(`⚠  ${text}`));
  }

  // Alias for warn — prevents crashes when calling ui.warning()
  warning(text) {
    this.warn(text);
  }

  error(text) {
    console.log(chalk.red(`✗  ${text}`));
  }

  success(text) {
    console.log(chalk.green(`✓  ${text}`));
  }

  _logActivity(type, text) {
    this.activityLog.push({ type, text: text?.slice(0, 120), time: Date.now() });
    if (this.activityLog.length > 50) this.activityLog.shift();
  }

  finding(severity, title, description) {
    const sev = severity.toLowerCase();
    this.findingsCount[sev] = (this.findingsCount[sev] || 0) + 1;

    const colors = {
      critical: chalk.bgRed.white,
      high: chalk.red,
      medium: chalk.yellow,
      low: chalk.green,
      info: chalk.cyan,
    };
    const icons = {
      critical: '🔴',
      high: '🟠',
      medium: '🟡',
      low: '🟢',
      info: '🔵',
    };

    const colorFn = colors[sev] || chalk.white;
    const icon = icons[sev] || '⚪';

    console.log();
    console.log(colorFn(`${icon} [${severity.toUpperCase()}] ${title}`));
    if (description) console.log(chalk.dim(`   ${description}`));
    console.log();
  }

  credential(user, pass, service, host) {
    console.log();
    console.log(chalk.bgGreen.black(`🔑 CREDENTIAL FOUND`));
    console.log(chalk.green(`   User: ${user}`));
    console.log(chalk.green(`   Pass: ${pass}`));
    console.log(chalk.green(`   Service: ${service} @ ${host}`));
    console.log();
  }

  shell(host, user, type) {
    console.log();
    console.log(chalk.bgMagenta.white(`💻 SHELL OBTAINED`));
    console.log(chalk.magenta(`   Host: ${host}`));
    console.log(chalk.magenta(`   User: ${user}`));
    console.log(chalk.magenta(`   Type: ${type}`));
    console.log();
  }

  stats(data = {}) {
    const c = data.critical != null ? data : this.findingsCount;
    const total = (c.critical || 0) + (c.high || 0) + (c.medium || 0) + (c.low || 0);
    const dur = data.duration || this._elapsed();
    const creds = data.credentials || 0;
    const shells = data.shells || 0;

    console.log();
    console.log(chalk.green('╔══════════════════════════════════════════════════╗'));
    console.log(chalk.green('║') + chalk.bold.white('             📊 SESSION RESULTS                   ') + chalk.green('║'));
    console.log(chalk.green('╠══════════════════════════════════════════════════╣'));
    console.log(chalk.green('║') + `  Duration:     ${chalk.cyan(dur).padEnd(42)}` + chalk.green('║'));
    console.log(chalk.green('║') + `  Tools Run:    ${chalk.cyan(this.toolsRun).toString().padEnd(31)}` + chalk.green('║'));
    console.log(chalk.green('║') + `  Findings:     ${chalk.bold(String(total)).padEnd(31)}` + chalk.green('║'));
    console.log(chalk.green('║') + `    ${chalk.red('● Critical')}: ${String(c.critical || 0).padEnd(33)}` + chalk.green('║'));
    console.log(chalk.green('║') + `    ${chalk.yellow('● High')}:     ${String(c.high || 0).padEnd(33)}` + chalk.green('║'));
    console.log(chalk.green('║') + `    ${chalk.yellow('● Medium')}:   ${String(c.medium || 0).padEnd(33)}` + chalk.green('║'));
    console.log(chalk.green('║') + `    ${chalk.green('● Low')}:      ${String(c.low || 0).padEnd(33)}` + chalk.green('║'));
    console.log(chalk.green('║') + `  Credentials:  ${chalk.cyan(String(creds)).padEnd(31)}` + chalk.green('║'));
    console.log(chalk.green('║') + `  Shells:       ${chalk.cyan(String(shells)).padEnd(31)}` + chalk.green('║'));
    console.log(chalk.green('╚══════════════════════════════════════════════════╝'));
    console.log();
  }

  separator(text = '') {
    if (text) {
      console.log(chalk.dim(`\n── ${text} ${'─'.repeat(Math.max(0, 50 - text.length))}\n`));
    } else {
      console.log(chalk.dim('\n' + '─'.repeat(60) + '\n'));
    }
  }

  sessionComplete(summary) {
    console.log();
    console.log(chalk.bgGreen.black.bold('  ✓ PENTEST COMPLETE  '));
    console.log();
    console.log(chalk.bold('Summary:'));
    console.log(chalk.green(summary));
    this.stats();
  }

  table(headers, rows) {
    const widths = headers.map((h, i) => Math.max(h.length, ...rows.map(r => String(r[i] || '').length)));
    const line = widths.map(w => '─'.repeat(w + 2)).join('┼');
    const header = headers.map((h, i) => ` ${chalk.bold(h.padEnd(widths[i]))} `).join('│');
    console.log('┌' + line.replace(/┼/g, '┬') + '┐');
    console.log('│' + header + '│');
    console.log('├' + line + '┤');
    for (const row of rows) {
      const r = row.map((cell, i) => ` ${String(cell || '').padEnd(widths[i])} `).join('│');
      console.log('│' + r + '│');
    }
    console.log('└' + line.replace(/┼/g, '┴') + '┘');
  }
}
