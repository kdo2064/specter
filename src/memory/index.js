// Specter AI - Memory System
// Two-tier: In-memory session state + SQLite persistent storage

import { createRequire } from 'module';
import { getDbDir, ensureSpecterDir } from '../auth/storage.js';
import path from 'path';
import { randomUUID } from 'crypto';

const require = createRequire(import.meta.url);

let db = null;

export async function initDb() {
  await ensureSpecterDir();
  const dbPath = path.join(getDbDir(), 'specter.db');

  try {
    const Database = require('better-sqlite3');
    db = new Database(dbPath);
    db.pragma('journal_mode = WAL');
    db.pragma('foreign_keys = ON');
    createSchema();
    return db;
  } catch (err) {
    console.error('DB init failed:', err.message);
    return null;
  }
}

function createSchema() {
  db.exec(`
    CREATE TABLE IF NOT EXISTS sessions (
      id TEXT PRIMARY KEY,
      target TEXT NOT NULL,
      scope TEXT,
      objective TEXT,
      status TEXT DEFAULT 'active',
      created_at INTEGER,
      updated_at INTEGER,
      state_json TEXT
    );

    CREATE TABLE IF NOT EXISTS findings (
      id TEXT PRIMARY KEY,
      session_id TEXT,
      severity TEXT,
      title TEXT,
      description TEXT,
      evidence TEXT,
      cve TEXT,
      host TEXT,
      port INTEGER,
      service TEXT,
      timestamp INTEGER,
      FOREIGN KEY (session_id) REFERENCES sessions(id)
    );

    CREATE TABLE IF NOT EXISTS credentials (
      id TEXT PRIMARY KEY,
      session_id TEXT,
      username TEXT,
      password TEXT,
      hash TEXT,
      service TEXT,
      host TEXT,
      port INTEGER,
      valid INTEGER DEFAULT 0,
      timestamp INTEGER,
      FOREIGN KEY (session_id) REFERENCES sessions(id)
    );

    CREATE TABLE IF NOT EXISTS shells (
      id TEXT PRIMARY KEY,
      session_id TEXT,
      host TEXT,
      user TEXT,
      type TEXT,
      access_level TEXT,
      timestamp INTEGER,
      FOREIGN KEY (session_id) REFERENCES sessions(id)
    );

    CREATE TABLE IF NOT EXISTS action_log (
      id TEXT PRIMARY KEY,
      session_id TEXT,
      tool TEXT,
      command TEXT,
      output_summary TEXT,
      success INTEGER,
      duration INTEGER,
      timestamp INTEGER,
      FOREIGN KEY (session_id) REFERENCES sessions(id)
    );

    CREATE TABLE IF NOT EXISTS ttps (
      id TEXT PRIMARY KEY,
      mitre_technique_id TEXT,
      mitre_tactic TEXT,
      description TEXT,
      tool_sequence TEXT,
      target_conditions TEXT,
      success_count INTEGER DEFAULT 0,
      fail_count INTEGER DEFAULT 0,
      avg_time_ms INTEGER DEFAULT 0,
      last_used INTEGER
    );

    CREATE TABLE IF NOT EXISTS known_facts (
      id TEXT PRIMARY KEY,
      session_id TEXT,
      fact_type TEXT,
      fact_key TEXT,
      fact_value TEXT,
      timestamp INTEGER,
      FOREIGN KEY (session_id) REFERENCES sessions(id)
    );
  `);
}

export class SessionMemory {
  constructor(sessionId, target, scope, objective) {
    this.sessionId = sessionId || randomUUID();
    this.target = target;
    this.scope = scope;
    this.objective = objective;
    this.phase = 'recon';
    this.openPorts = {};
    this.services = {};
    this.credentials = [];
    this.vulns = [];
    this.shells = [];
    this.actionHistory = [];
    this.objectives = [];
    this.facts = {};
    this.compressionHistory = [];
    this.iterationCount = 0;
    this.startTime = Date.now();
  }

  toJSON() {
    return {
      sessionId: this.sessionId,
      target: this.target,
      scope: this.scope,
      objective: this.objective,
      phase: this.phase,
      openPorts: this.openPorts,
      services: this.services,
      credentials: this.credentials,
      vulns: this.vulns,
      shells: this.shells,
      actionHistory: this.actionHistory,
      objectives: this.objectives,
      facts: this.facts,
      iterationCount: this.iterationCount,
      startTime: this.startTime,
    };
  }

  addFinding(finding) {
    this.vulns.push({ ...finding, timestamp: Date.now() });
    if (db) {
      try {
        db.prepare(`INSERT OR REPLACE INTO findings VALUES (?,?,?,?,?,?,?,?,?,?,?)`).run(
          randomUUID(), this.sessionId, finding.severity, finding.title,
          finding.description, JSON.stringify(finding.evidence || ''),
          finding.cve || null, finding.host || null, finding.port || null,
          finding.service || null, Date.now()
        );
      } catch { /* ignore DB errors */ }
    }
  }

  addCredential(cred) {
    this.credentials.push({ ...cred, timestamp: Date.now() });
    if (db) {
      try {
        db.prepare(`INSERT OR REPLACE INTO credentials VALUES (?,?,?,?,?,?,?,?,?,?)`).run(
          randomUUID(), this.sessionId, cred.username, cred.password || null,
          cred.hash || null, cred.service, cred.host, cred.port || null, 1, Date.now()
        );
      } catch { /* ignore */ }
    }
  }

  addShell(shell) {
    this.shells.push({ ...shell, timestamp: Date.now() });
    if (db) {
      try {
        db.prepare(`INSERT INTO shells VALUES (?,?,?,?,?,?,?)`).run(
          randomUUID(), this.sessionId, shell.host, shell.user,
          shell.type, shell.accessLevel, Date.now()
        );
      } catch { /* ignore */ }
    }
  }

  addAction(action) {
    this.actionHistory.push({ ...action, timestamp: Date.now() });
    this.iterationCount++;
    if (db) {
      try {
        db.prepare(`INSERT INTO action_log VALUES (?,?,?,?,?,?,?,?)`).run(
          randomUUID(), this.sessionId, action.tool, action.command,
          (action.outputSummary || '').slice(0, 500),
          action.success ? 1 : 0, action.duration || 0, Date.now()
        );
      } catch { /* ignore */ }
    }
  }

  addPort(host, port, service, version) {
    if (!this.openPorts[host]) this.openPorts[host] = {};
    this.openPorts[host][port] = { service, version };
    if (!this.services[service]) this.services[service] = [];
    this.services[service].push({ host, port, version });
  }

  setFact(key, value) {
    this.facts[key] = value;
  }

  save() {
    if (!db) return;
    try {
      db.prepare(`INSERT OR REPLACE INTO sessions VALUES (?,?,?,?,?,?,?,?)`).run(
        this.sessionId, this.target, this.scope, this.objective,
        'active', this.startTime, Date.now(), JSON.stringify(this.toJSON())
      );
    } catch { /* ignore */ }
  }

  static async load(sessionId) {
    if (!db) await initDb();
    if (!db) return null;
    try {
      const row = db.prepare(`SELECT * FROM sessions WHERE id = ?`).get(sessionId);
      if (!row) return null;
      const state = JSON.parse(row.state_json);
      const mem = new SessionMemory(state.sessionId, state.target, state.scope, state.objective);
      Object.assign(mem, state);
      return mem;
    } catch {
      return null;
    }
  }

  static listSessions() {
    if (!db) return [];
    try {
      return db.prepare(`SELECT id, target, scope, status, created_at, updated_at FROM sessions ORDER BY updated_at DESC`).all();
    } catch {
      return [];
    }
  }
}

export function getTTPStore() {
  return {
    save(ttp) {
      if (!db) return;
      try {
        const existing = db.prepare(`SELECT * FROM ttps WHERE mitre_technique_id = ? AND description = ?`).get(ttp.mitreId, ttp.description);
        if (existing) {
          db.prepare(`UPDATE ttps SET success_count = success_count + ?, fail_count = fail_count + ?, last_used = ? WHERE id = ?`).run(
            ttp.success ? 1 : 0, ttp.success ? 0 : 1, Date.now(), existing.id
          );
        } else {
          db.prepare(`INSERT INTO ttps VALUES (?,?,?,?,?,?,?,?,?,?)`).run(
            randomUUID(), ttp.mitreId || null, ttp.tactic || null,
            ttp.description, JSON.stringify(ttp.toolSequence || []),
            JSON.stringify(ttp.targetConditions || {}),
            ttp.success ? 1 : 0, ttp.success ? 0 : 1, ttp.duration || 0, Date.now()
          );
        }
      } catch { /* ignore */ }
    },

    getForTarget(targetConditions) {
      if (!db) return [];
      try {
        return db.prepare(`SELECT * FROM ttps WHERE success_count > 0 ORDER BY (success_count * 1.0 / (success_count + fail_count)) DESC LIMIT 20`).all();
      } catch {
        return [];
      }
    },

    listAll() {
      if (!db) return [];
      try {
        return db.prepare(`SELECT * FROM ttps ORDER BY last_used DESC`).all();
      } catch {
        return [];
      }
    },
  };
}
