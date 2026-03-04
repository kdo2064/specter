// Specter AI - Safety Layer
// Blocked command enforcement, scope validation, legal disclaimer

import chalk from 'chalk';
import { existsSync } from 'fs';
import { loadSettings } from './auth/storage.js';

const DEFAULT_BLOCKED = [
  'rm -rf /',
  'rm -rf /*',
  'mkfs',
  'dd if=/dev/zero of=/',
  'dd if=/dev/random of=/',
  ':(){:|:&};:',
  'shutdown now',
  'shutdown -h now',
  'halt',
  'init 0',
  'poweroff',
  'fdisk /dev/',
  'wipefs',
  'shred /dev/',
  'format c:',
];

export function printLegalDisclaimer() {
  console.log(chalk.red('╔══════════════════════════════════════════════════════════════╗'));
  console.log(chalk.red('║          ⚠  SPECTER — AUTHORIZED USE ONLY  ⚠                ║'));
  console.log(chalk.red('╠══════════════════════════════════════════════════════════════╣'));
  console.log(chalk.yellow('║  This tool is for AUTHORIZED penetration testing ONLY.       ║'));
  console.log(chalk.yellow('║  Unauthorized use is ILLEGAL and unethical.                  ║'));
  console.log(chalk.yellow('║  You are responsible for ensuring proper authorization.       ║'));
  console.log(chalk.yellow('║  By using --i-have-permission you confirm written auth.       ║'));
  console.log(chalk.red('╚══════════════════════════════════════════════════════════════╝'));
  console.log();
}

export async function isCommandBlocked(command) {
  const settings = await loadSettings().catch(() => ({ agent: {} }));
  const blocked = [...DEFAULT_BLOCKED, ...(settings.agent?.blocked_commands || [])];

  const cmdLower = command.toLowerCase().trim();
  for (const pattern of blocked) {
    if (cmdLower.includes(pattern.toLowerCase())) {
      return { blocked: true, reason: `Command matches blocked pattern: "${pattern}"` };
    }
  }
  return { blocked: false };
}

export function validateTarget(target) {
  if (!target) return { valid: false, reason: 'No target specified' };

  // Extract hostname from URL for validation
  let hostname = target;
  try {
    if (target.startsWith('http://') || target.startsWith('https://')) {
      hostname = new URL(target).hostname;
    }
  } catch {}

  // Check for obviously dangerous targets
  const dangerousPatterns = [
    /\b(8\.8\.8\.8|1\.1\.1\.1)\b/,  // Public DNS
    /\b(google|facebook|amazon|microsoft|apple)\.(com|net|org)\b/i,
  ];

  for (const pattern of dangerousPatterns) {
    if (pattern.test(hostname)) {
      return {
        valid: false,
        reason: `Target "${target}" appears to be a major public service. Only test systems you own or have explicit permission for.`,
      };
    }
  }

  return { valid: true };
}

// Detect target type from input string
export function detectTargetType(target) {
  if (!target) return { type: 'unknown', display: 'Unknown' };

  // APK file path
  if (target.toLowerCase().endsWith('.apk')) {
    return { type: 'mobile', display: '📱 Android APK', icon: '📱' };
  }

  // URL
  if (/^https?:\/\//i.test(target)) {
    return { type: 'web', display: '🌐 Web Application', icon: '🌐' };
  }

  // IP address or CIDR
  if (/^\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}/.test(target)) {
    return { type: 'network', display: '🖥️  Network/Infrastructure', icon: '🖥️' };
  }

  // Domain name (has dots, no spaces)
  if (/^[a-zA-Z0-9][a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/.test(target)) {
    return { type: 'web', display: '🌐 Web Application', icon: '🌐' };
  }

  // Default to network
  return { type: 'network', display: '🖥️  Network/Infrastructure', icon: '🖥️' };
}

// Validate APK file path
export function validateApkPath(filePath) {
  if (!filePath) return { valid: false, reason: 'No file path specified' };
  if (!filePath.toLowerCase().endsWith('.apk')) return { valid: false, reason: 'File must be an .apk file' };
  if (!existsSync(filePath)) return { valid: false, reason: `File not found: ${filePath}` };
  return { valid: true };
}

export function isLocalhostTarget(target) {
  return /^(localhost|127\.|192\.168\.|10\.|172\.(1[6-9]|2[0-9]|3[01])\.)/i.test(target);
}

export function requirePermissionFlag(target, hasPermission) {
  if (!hasPermission && !isLocalhostTarget(target)) {
    return {
      allowed: false,
      reason: `For non-localhost targets, you must pass --i-have-permission to confirm you have written authorization to test "${target}".`,
    };
  }
  return { allowed: true };
}
