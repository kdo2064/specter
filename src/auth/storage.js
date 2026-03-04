// Specter AI - Autonomous Pentest Agent
// Auth Storage Layer - mirrors Qwen Code's storage pattern

import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'os';

export const SPECTER_DIR = '.specter';
export const OAUTH_CREDS_FILE = 'oauth_creds.json';
export const SETTINGS_FILE = 'settings.json';
export const OAUTH_LOCK_FILE = 'oauth_creds.lock';
export const SESSIONS_DIR = 'sessions';
export const DB_DIR = 'db';
export const SCREENSHOTS_DIR = 'screenshots';

export function getSpecterDir() {
  return path.join(os.homedir(), SPECTER_DIR);
}

export function getOAuthCredsPath() {
  return path.join(getSpecterDir(), OAUTH_CREDS_FILE);
}

export function getSettingsPath() {
  return path.join(getSpecterDir(), SETTINGS_FILE);
}

export function getLockPath() {
  return path.join(getSpecterDir(), OAUTH_LOCK_FILE);
}

export function getSessionsDir() {
  return path.join(getSpecterDir(), SESSIONS_DIR);
}

export function getDbDir() {
  return path.join(getSpecterDir(), DB_DIR);
}

export function getScreenshotsDir() {
  return path.join(getSpecterDir(), SCREENSHOTS_DIR);
}

export async function ensureSpecterDir() {
  const dirs = [
    getSpecterDir(),
    getSessionsDir(),
    getDbDir(),
    getScreenshotsDir(),
  ];
  for (const dir of dirs) {
    await fs.mkdir(dir, { recursive: true, mode: 0o700 });
  }
}

export async function loadOAuthCreds() {
  try {
    const content = await fs.readFile(getOAuthCredsPath(), 'utf-8');
    return JSON.parse(content);
  } catch {
    return null;
  }
}

export async function saveOAuthCreds(creds) {
  await ensureSpecterDir();
  await fs.writeFile(
    getOAuthCredsPath(),
    JSON.stringify(creds, null, 2),
    { mode: 0o600 }
  );
}

export async function loadSettings() {
  try {
    const content = await fs.readFile(getSettingsPath(), 'utf-8');
    return JSON.parse(content);
  } catch {
    return getDefaultSettings();
  }
}

export async function saveSettings(settings) {
  await ensureSpecterDir();
  await fs.writeFile(
    getSettingsPath(),
    JSON.stringify(settings, null, 2),
    { mode: 0o600 }
  );
}

export function getDefaultSettings() {
  return {
    modelProviders: {
      openai: [
        {
          id: 'qwen-max',
          name: 'qwen-max',
          baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
          description: 'Qwen Max via Dashscope',
          envKey: 'DASHSCOPE_API_KEY',
        },
      ],
    },
    env: {},
    security: {
      auth: {
        selectedType: null,
      },
    },
    model: {
      name: 'qwen-max',
    },
    telegram: {
      bot_token: null,
      chat_id: null,
    },
    agent: {
      max_iterations: 100,
      token_budget_percent: 0.70,
      sudo_password: null,
      blocked_commands: ['rm -rf /', 'mkfs', 'dd if=/dev/zero of=/dev/', 'shutdown', 'reboot', 'fdisk', ':(){:|:&};:'],
      auto_screenshot: true,
      screenshot_on_finding: true,
      telegram_update_every: 5,
    },
    evolution: {
      auto_commit: true,
      auto_push: true,
      auto_improve_after_session: true,
      max_patches_per_cycle: 5,
      max_self_modifications_per_session: 10,
      protected_files: ['src/safety.js', 'src/auth/index.js', 'src/auth/storage.js', 'src/auth/qwenOAuth.js'],
      remote: 'origin',
      branch: null,
    },
  };
}
