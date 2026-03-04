// Specter AI - Telegram Notifier
import { loadSettings } from '../auth/storage.js';
import { existsSync, readFileSync } from 'fs';

let _bot = null;
let _chatId = null;
let _enabled = false;

async function getBot() {
  if (_bot) return { bot: _bot, chatId: _chatId };

  const settings = await loadSettings();
  const token = settings?.telegram?.bot_token || process.env.TELEGRAM_BOT_TOKEN;
  const chatId = settings?.telegram?.chat_id || process.env.TELEGRAM_CHAT_ID;

  if (!token || !chatId) {
    return { bot: null, chatId: null };
  }

  const { default: TelegramBot } = await import('node-telegram-bot-api');
  _bot = new TelegramBot(token, { polling: false });
  _chatId = chatId;
  _enabled = true;

  return { bot: _bot, chatId: _chatId };
}

export function isTelegramEnabled() {
  return _enabled;
}

/**
 * Send a text message to Telegram
 */
export async function sendMessage(text, opts = {}) {
  try {
    const { bot, chatId } = await getBot();
    if (!bot) return false;

    const truncated = text.length > 4096 ? text.slice(0, 4000) + '\n...(truncated)' : text;

    await bot.sendMessage(chatId, truncated, {
      parse_mode: opts.parseMode || 'Markdown',
      disable_notification: opts.silent || false,
    });
    return true;
  } catch (err) {
    // Fail silently — Telegram is bonus feature
    return false;
  }
}

/**
 * Send a photo/screenshot to Telegram
 */
export async function sendPhoto(filePath, caption = '') {
  try {
    const { bot, chatId } = await getBot();
    if (!bot) return false;
    if (!existsSync(filePath)) return false;

    await bot.sendPhoto(chatId, readFileSync(filePath), {
      caption: caption.slice(0, 1024),
      parse_mode: 'Markdown',
    });
    return true;
  } catch {
    return false;
  }
}

/**
 * Send a document/file to Telegram
 */
export async function sendDocument(filePath, caption = '') {
  try {
    const { bot, chatId } = await getBot();
    if (!bot) return false;
    if (!existsSync(filePath)) return false;

    await bot.sendDocument(chatId, readFileSync(filePath), {
      caption: caption.slice(0, 1024),
    });
    return true;
  } catch {
    return false;
  }
}

/**
 * Send a finding alert to Telegram
 */
export async function sendFinding(finding) {
  const severityEmoji = {
    critical: '🔴',
    high: '🟠',
    medium: '🟡',
    low: '🔵',
    info: '⚪',
  };

  const emoji = severityEmoji[finding.severity?.toLowerCase()] || '⚪';
  const msg = [
    `${emoji} *[${finding.severity?.toUpperCase() || 'FINDING'}]* ${finding.title}`,
    ``,
    `*Target:* \`${finding.target || 'unknown'}\``,
    finding.description ? `*Details:* ${finding.description.slice(0, 500)}` : null,
    finding.evidence ? `*Evidence:* \`${finding.evidence.slice(0, 200)}\`` : null,
    ``,
    `_${new Date().toLocaleString()}_`,
  ]
    .filter(Boolean)
    .join('\n');

  return sendMessage(msg);
}

/**
 * Send a credential captured notification
 */
export async function sendCredential(cred) {
  const msg = [
    `🔑 *Credential Captured*`,
    ``,
    `*Target:* \`${cred.target || 'unknown'}\``,
    `*Type:* ${cred.type || 'unknown'}`,
    cred.username ? `*User:* \`${cred.username}\`` : null,
    cred.password ? `*Pass:* \`${cred.password}\`` : null,
    cred.hash ? `*Hash:* \`${cred.hash.slice(0, 80)}\`` : null,
    ``,
    `_${new Date().toLocaleString()}_`,
  ]
    .filter(Boolean)
    .join('\n');

  return sendMessage(msg);
}

/**
 * Send a shell/access notification
 */
export async function sendShell(shell) {
  const msg = [
    `💻 *Shell Access Gained*`,
    ``,
    `*Host:* \`${shell.host || 'unknown'}\``,
    `*Type:* ${shell.type || 'shell'}`,
    shell.user ? `*User:* \`${shell.user}\`` : null,
    shell.privileges ? `*Privileges:* ${shell.privileges}` : null,
    ``,
    `_${new Date().toLocaleString()}_`,
  ]
    .filter(Boolean)
    .join('\n');

  return sendMessage(msg);
}

/**
 * Send pentest phase transition
 */
export async function sendPhase(phase, target, summary = '') {
  const msg = [
    `⚡ *Phase: ${phase}*`,
    `*Target:* \`${target}\``,
    summary ? `\n${summary.slice(0, 500)}` : null,
  ]
    .filter(Boolean)
    .join('\n');

  return sendMessage(msg);
}

/**
 * Send final pentest report
 */
export async function sendReport(stats, reportPath = null) {
  const msg = [
    `📊 *Pentest Complete*`,
    ``,
    `*Critical:* ${stats.critical || 0} | *High:* ${stats.high || 0} | *Medium:* ${stats.medium || 0} | *Low:* ${stats.low || 0}`,
    `*Credentials:* ${stats.credentials || 0}`,
    `*Shells:* ${stats.shells || 0}`,
    `*Duration:* ${stats.duration || 'N/A'}`,
    ``,
    `_${new Date().toLocaleString()}_`,
  ]
    .filter(Boolean)
    .join('\n');

  await sendMessage(msg);

  if (reportPath && existsSync(reportPath)) {
    await sendDocument(reportPath, 'Full pentest report');
  }
}
