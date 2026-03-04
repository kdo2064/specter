// Specter AI - Multi-Agent Orchestrator
// Spawns specialized subagents via worker_threads for parallel execution
import { Worker, isMainThread, parentPort, workerData } from 'worker_threads';
import { EventEmitter } from 'eventemitter3';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';
import { UI } from '../output/ui.js';

const __dirname = dirname(fileURLToPath(import.meta.url));

// Specialized agent roles
export const AGENT_ROLES = {
  RECON: 'recon',
  WEB: 'web',
  EXPLOIT: 'exploit',
  POSTEXPLOIT: 'postexploit',
  PASSWORD: 'password',
  AD: 'activedirectory',
};

// Task queue entry
class Task {
  constructor(opts = {}) {
    this.id = opts.id || crypto.randomUUID();
    this.role = opts.role;
    this.target = opts.target;
    this.subtarget = opts.subtarget; // e.g. specific port/service
    this.objective = opts.objective;
    this.priority = opts.priority || 5; // 1 (highest) → 10 (lowest)
    this.status = 'pending'; // pending | running | done | failed
    this.result = null;
    this.error = null;
    this.startedAt = null;
    this.completedAt = null;
  }
}

// Round-robin task item
class TaskQueue {
  constructor() {
    this._queue = [];
  }

  push(task) {
    // Insert by priority (lower number = higher priority)
    let i = 0;
    while (i < this._queue.length && this._queue[i].priority <= task.priority) i++;
    this._queue.splice(i, 0, task);
  }

  pop() {
    return this._queue.shift() || null;
  }

  get length() {
    return this._queue.length;
  }
}

// ── Orchestrator ─────────────────────────────────────────────────────────────
export class Orchestrator extends EventEmitter {
  constructor(opts = {}) {
    super();
    this.target = opts.target;
    this.scope = opts.scope || [];
    this.objective = opts.objective || 'comprehensive penetration test';
    this.maxWorkers = opts.maxWorkers || 4;
    this.ui = opts.ui || new UI();
    this.taskQueue = new TaskQueue();
    this.activeWorkers = new Map(); // taskId → Worker
    this.results = [];
    this.done = false;
  }

  // Create initial task plan from discovered services
  planFromPorts(ports = [], services = []) {
    const tasks = [];

    // If target is a URL, ALWAYS add a web task (don't wait for port scan)
    const isWebUrl = /^https?:\/\//i.test(this.target);
    if (isWebUrl) {
      tasks.push(
        new Task({
          role: AGENT_ROLES.WEB,
          target: this.target,
          subtarget: this.target,
          objective: `Full web application penetration test on ${this.target} — enumerate endpoints, test OWASP Top 10, find authentication bypasses, injection vulns, XSS, IDOR, misconfigurations`,
          priority: 1,
        })
      );
    }

    // Add tasks based on open ports found
    const webPorts = ports.filter((p) => [80, 443, 8080, 8443, 8000, 3000].includes(Number(p)));
    for (const port of webPorts) {
      // Don't duplicate if already added from URL
      if (!isWebUrl) {
        tasks.push(
          new Task({
            role: AGENT_ROLES.WEB,
            target: this.target,
            subtarget: `${this.target}:${port}`,
            objective: `Enumerate web app on ${this.target}:${port} — find vulns, interesting paths, auth bypass`,
            priority: 2,
          })
        );
      }
    }

    // SSH brute force if detected
    if (ports.includes(22) || ports.includes('22')) {
      tasks.push(
        new Task({
          role: AGENT_ROLES.PASSWORD,
          target: this.target,
          subtarget: 'ssh:22',
          objective: 'Brute force SSH service with common credentials',
          priority: 4,
        })
      );
    }

    // SMB/AD if detected
    if (ports.some((p) => ['445', '139', '88', '389', '3389'].includes(String(p)))) {
      tasks.push(
        new Task({
          role: AGENT_ROLES.AD,
          target: this.target,
          subtarget: 'smb/ad',
          objective: 'Enumerate AD, dump credentials, check Kerberos, SMB shares',
          priority: 2,
        })
      );
    }

    // FTP if detected
    if (ports.includes(21) || ports.includes('21')) {
      tasks.push(
        new Task({
          role: AGENT_ROLES.RECON,
          target: this.target,
          subtarget: 'ftp:21',
          objective: 'Check FTP anonymous access, enumerate files',
          priority: 3,
        })
      );
    }

    // If NOTHING was found at all, add a generic recon task
    if (tasks.length === 0) {
      tasks.push(
        new Task({
          role: AGENT_ROLES.RECON,
          target: this.target,
          subtarget: this.target,
          objective: `Full reconnaissance of ${this.target} — port scan, service enum, vuln identification`,
          priority: 1,
        })
      );
    }

    for (const task of tasks) this.taskQueue.push(task);
    return tasks;
  }

  // Add results listener that feeds back into main context
  onTaskResult(task, result) {
    this.results.push({ taskId: task.id, role: task.role, target: task.subtarget, result });
    this.emit('task_complete', { task, result });

    // Auto-spawn follow-up tasks based on results
    const followups = this._generateFollowupTasks(task, result);
    for (const ft of followups) {
      this.ui.thinking(`Spawning follow-up task: ${ft.role} → ${ft.objective}`);
      this.taskQueue.push(ft);
    }
  }

  _generateFollowupTasks(completedTask, result) {
    const tasks = [];
    if (!result || result.error) return tasks;

    const output = result.output || result.stdout || '';

    // If web scan found SQL injection — spawn sqlmap task
    if (completedTask.role === AGENT_ROLES.WEB && output.toLowerCase().includes('injection')) {
      tasks.push(
        new Task({
          role: AGENT_ROLES.EXPLOIT,
          target: this.target,
          subtarget: completedTask.subtarget,
          objective: 'Exploit detected SQL injection with sqlmap, extract credentials',
          priority: 1,
        })
      );
    }

    // If credentials found — try them on other services
    if (result.credentials && result.credentials.length > 0) {
      tasks.push(
        new Task({
          role: AGENT_ROLES.PASSWORD,
          target: this.target,
          subtarget: 'credential-spray',
          objective: `Spray these credentials across all services: ${JSON.stringify(result.credentials)}`,
          priority: 1,
        })
      );
    }

    // If exploit succeeded — spawn post-exploit task
    if (completedTask.role === AGENT_ROLES.EXPLOIT && result.shells && result.shells.length > 0) {
      tasks.push(
        new Task({
          role: AGENT_ROLES.POSTEXPLOIT,
          target: this.target,
          subtarget: result.shells[0]?.host || this.target,
          objective: 'Enumerate system, escalate privileges, dump credentials, establish persistence',
          priority: 1,
        })
      );
    }

    return tasks;
  }

  // Run all queued tasks in parallel, up to maxWorkers
  async run() {
    this.ui.phase('PARALLEL ORCHESTRATION');

    return new Promise((resolve) => {
      const tick = () => {
        // Fill up to maxWorkers
        while (this.activeWorkers.size < this.maxWorkers && this.taskQueue.length > 0) {
          const task = this.taskQueue.pop();
          this._runTask(task);
        }

        // Check completion
        if (this.taskQueue.length === 0 && this.activeWorkers.size === 0) {
          this.emit('all_complete', this.results);
          resolve(this.results);
        } else {
          setTimeout(tick, 500);
        }
      };

      tick();
    });
  }

  _runTask(task) {
    task.status = 'running';
    task.startedAt = Date.now();

    this.ui.info(`[Worker:${task.role}] Starting: ${task.objective.slice(0, 70)}`);
    this.ui.startSpinner(`[${task.role.toUpperCase()}] Running...`);

    // For now, run inline (Worker thread support requires a worker script)
    const workerPromise = this._runInlineTask(task);

    this.activeWorkers.set(task.id, workerPromise);

    workerPromise
      .then((result) => {
        task.status = 'done';
        task.result = result;
        task.completedAt = Date.now();
        const dur = Math.round((task.completedAt - task.startedAt) / 1000);
        this.activeWorkers.delete(task.id);
        this.ui.success(`[${task.role.toUpperCase()}] Completed in ${dur}s`);
        this.onTaskResult(task, result);
        this.emit('task_done', { task, result });
      })
      .catch((err) => {
        task.status = 'failed';
        task.error = err.message;
        task.completedAt = Date.now();
        this.activeWorkers.delete(task.id);
        this.ui.error(`[${task.role.toUpperCase()}] Failed: ${err.message}`);
        this.emit('task_failed', { task, error: err.message });
      });
  }

  async _runInlineTask(task) {
    // Import CoreAgent dynamically to avoid circular deps
    const { CoreAgent } = await import('../agent/core.js');

    const isWebUrl = /^https?:\/\//i.test(task.subtarget || task.target);
    const agent = new CoreAgent({
      target: task.subtarget || task.target,
      scope: this.scope,
      objective: task.objective,
      maxIterations: 25, // Subagents get more iterations
      targetType: isWebUrl ? 'web' : null,
      ui: this.ui,
    });

    await agent.init();

    // Pipe findings up to orchestrator
    agent.on('finding', (f) => this.emit('finding', f));
    agent.on('credential', (c) => this.emit('credential', c));
    agent.on('shell', (s) => this.emit('shell', s));

    return agent.run();
  }
}

// ── Sub-Agent Worker Script (for worker_threads) ──────────────────────────
// This runs when the file is executed as a worker
if (!isMainThread && parentPort) {
  const { task, authConfig } = workerData || {};

  async function runWorkerAgent() {
    try {
      const { CoreAgent } = await import('../agent/core.js');

      const agent = new CoreAgent({
        target: task.subtarget || task.target,
        objective: task.objective,
        maxIterations: 20,
      });

      await agent.init();

      const result = await agent.run();
      parentPort.postMessage({ type: 'complete', taskId: task.id, result });
    } catch (err) {
      parentPort.postMessage({ type: 'error', taskId: task.id, error: err.message });
    }
  }

  runWorkerAgent();
}
