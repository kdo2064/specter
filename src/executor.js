// Specter AI - Tool Executor
// Async subprocess runner with sudo, streaming, blocked command check, screenshot triggers

import { spawn } from 'child_process';
import { isCommandBlocked } from './safety.js';
import { loadSettings } from './auth/storage.js';
import chalk from 'chalk';

export class Executor {
  constructor(ui) {
    this.ui = ui; // UI instance for streaming output
  }

  async run(command, args = [], opts = {}) {
    const fullCmd = [command, ...args].join(' ');

    // Safety check
    const blockCheck = await isCommandBlocked(fullCmd);
    if (blockCheck.blocked) {
      const msg = `🚫 BLOCKED: ${blockCheck.reason}`;
      this.ui?.error(msg);
      return { stdout: '', stderr: msg, exitCode: -1, blocked: true, duration: 0 };
    }

    const settings = await loadSettings().catch(() => ({ agent: {} }));
    const sudoPassword = settings.agent?.sudo_password;

    let finalCommand = command;
    let finalArgs = [...args];

    // Sudo handling
    if (opts.sudo && sudoPassword) {
      finalArgs = ['-S', command, ...args];
      finalCommand = 'sudo';
    }

    const startTime = Date.now();
    let stdout = '';
    let stderr = '';

    return new Promise((resolve) => {
      const proc = spawn(finalCommand, finalArgs, {
        shell: true,
        env: { ...process.env, TERM: 'xterm-256color' },
        timeout: opts.timeout || 300000, // 5 min default
      });

      // Pipe sudo password
      if (opts.sudo && sudoPassword) {
        proc.stdin.write(sudoPassword + '\n');
        proc.stdin.end();
      }

      proc.stdout.on('data', (data) => {
        const text = data.toString();
        stdout += text;
        if (!opts.silent) {
          this.ui?.toolOutput(text);
        }
      });

      proc.stderr.on('data', (data) => {
        const text = data.toString();
        stderr += text;
        if (!opts.silent) {
          this.ui?.toolError(text);
        }
      });

      proc.on('close', (code) => {
        const duration = Date.now() - startTime;
        resolve({
          command: fullCmd,
          stdout: stdout.trim(),
          stderr: stderr.trim(),
          exitCode: code ?? 0,
          duration,
          blocked: false,
        });
      });

      proc.on('error', (err) => {
        const duration = Date.now() - startTime;
        resolve({
          command: fullCmd,
          stdout: '',
          stderr: err.message,
          exitCode: -1,
          duration,
          blocked: false,
          error: err.message,
        });
      });
    });
  }

  // Install a missing tool via apt-get
  async installTool(toolName) {
    this.ui?.info(`Installing missing tool: ${chalk.cyan(toolName)}`);
    return this.run('apt-get', ['install', '-y', toolName], { sudo: true, timeout: 120000 });
  }

  // Check if a tool is available
  async toolExists(toolName) {
    const result = await this.run('which', [toolName], { silent: true });
    return result.exitCode === 0;
  }

  // Ensure tool is installed, install if missing
  async ensureTool(toolName) {
    if (!(await this.toolExists(toolName))) {
      await this.installTool(toolName);
    }
    return this.toolExists(toolName);
  }

  // Run command with retry + exponential backoff
  async runWithRetry(command, args, opts = {}, maxRetries = 3) {
    let lastResult;
    for (let attempt = 0; attempt < maxRetries; attempt++) {
      lastResult = await this.run(command, args, opts);
      if (lastResult.exitCode === 0) return lastResult;
      if (lastResult.blocked) return lastResult;
      if (attempt < maxRetries - 1) {
        await new Promise(r => setTimeout(r, Math.pow(2, attempt) * 1000));
      }
    }
    return lastResult;
  }
}
