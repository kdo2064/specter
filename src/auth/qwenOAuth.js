// Specter AI - Qwen OAuth2 Device Flow
// Mirrors QwenLM/qwen-code's qwenOAuth2.ts exactly

import crypto from 'node:crypto';
import { saveOAuthCreds, loadOAuthCreds, getLockPath, getSpecterDir } from './storage.js';
import fs from 'node:fs/promises';
import path from 'node:path';

// OAuth Constants - same as qwen-code
export const QWEN_OAUTH_BASE_URL = 'https://account.alibabacloud.com';
export const QWEN_OAUTH_AUTH_ENDPOINT = `${QWEN_OAUTH_BASE_URL}/api/v1/oauth2/auth`;
export const QWEN_OAUTH_TOKEN_ENDPOINT = `${QWEN_OAUTH_BASE_URL}/api/v1/oauth2/token`;
export const QWEN_OAUTH_CLIENT_ID = 'f0304373b74a44d2b584a3fb70ca9e56';
export const QWEN_OAUTH_SCOPE = 'openid profile email model.completion';
export const QWEN_OAUTH_GRANT_TYPE = 'urn:ietf:params:oauth:grant-type:device_code';

const TOKEN_REFRESH_BUFFER_MS = 30 * 1000; // 30 seconds
const LOCK_TIMEOUT_MS = 10000;
const POLL_INTERVAL_MS = 3000;

// PKCE utilities - RFC 7636
export function generateCodeVerifier() {
  return crypto.randomBytes(64).toString('base64url').slice(0, 128);
}

export async function generateCodeChallenge(verifier) {
  const hash = crypto.createHash('sha256').update(verifier).digest();
  return hash.toString('base64url');
}

// Acquire file lock for multi-process safety
async function acquireLock() {
  const lockPath = getLockPath();
  const lockId = crypto.randomUUID();
  const expiry = Date.now() + LOCK_TIMEOUT_MS;
  try {
    await fs.writeFile(lockPath, JSON.stringify({ id: lockId, expiry }), { flag: 'wx' });
    return lockId;
  } catch {
    // Check if lock is expired
    try {
      const data = JSON.parse(await fs.readFile(lockPath, 'utf-8'));
      if (data.expiry < Date.now()) {
        await fs.unlink(lockPath);
        await fs.writeFile(lockPath, JSON.stringify({ id: lockId, expiry }), { flag: 'wx' });
        return lockId;
      }
    } catch { /* ignore */ }
    return null;
  }
}

async function releaseLock(lockId) {
  try {
    const lockPath = getLockPath();
    const data = JSON.parse(await fs.readFile(lockPath, 'utf-8'));
    if (data.id === lockId) {
      await fs.unlink(lockPath);
    }
  } catch { /* ignore */ }
}

// Check if credentials are valid and not expired
export function isCredentialValid(creds) {
  if (!creds || !creds.access_token) return false;
  if (!creds.expiry_date) return true;
  return creds.expiry_date > Date.now() + TOKEN_REFRESH_BUFFER_MS;
}

// Refresh access token using refresh_token
export async function refreshAccessToken(creds) {
  const lockId = await acquireLock();
  try {
    const response = await fetch(QWEN_OAUTH_TOKEN_ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'refresh_token',
        refresh_token: creds.refresh_token,
        client_id: QWEN_OAUTH_CLIENT_ID,
      }),
    });

    if (!response.ok) {
      throw new Error(`Token refresh failed: ${response.status} ${response.statusText}`);
    }

    const data = await response.json();
    const newCreds = {
      access_token: data.access_token,
      refresh_token: data.refresh_token || creds.refresh_token,
      token_type: data.token_type || 'Bearer',
      resource_url: data.resource_url || creds.resource_url,
      expiry_date: Date.now() + (data.expires_in || 3600) * 1000,
    };

    await saveOAuthCreds(newCreds);
    return newCreds;
  } finally {
    if (lockId) await releaseLock(lockId);
  }
}

// Get valid access token (refresh if needed)
export async function getValidAccessToken() {
  let creds = await loadOAuthCreds();
  if (!creds) return null;

  if (isCredentialValid(creds)) {
    return creds.access_token;
  }

  if (creds.refresh_token) {
    try {
      creds = await refreshAccessToken(creds);
      return creds.access_token;
    } catch {
      return null;
    }
  }

  return null;
}

// Full device authorization flow
export async function startDeviceFlow(onCode) {
  const codeVerifier = generateCodeVerifier();
  const codeChallenge = await generateCodeChallenge(codeVerifier);

  // Step 1: Request device code
  const authResponse = await fetch(QWEN_OAUTH_AUTH_ENDPOINT, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: QWEN_OAUTH_CLIENT_ID,
      scope: QWEN_OAUTH_SCOPE,
      code_challenge: codeChallenge,
      code_challenge_method: 'S256',
    }),
  });

  if (!authResponse.ok) {
    throw new Error(`Device auth failed: ${authResponse.status} ${authResponse.statusText}`);
  }

  const deviceAuth = await authResponse.json();

  if (!deviceAuth.device_code) {
    throw new Error(`Invalid device auth response: ${JSON.stringify(deviceAuth)}`);
  }

  // Step 2: Show code to user
  if (onCode) {
    onCode({
      userCode: deviceAuth.user_code,
      verificationUri: deviceAuth.verification_uri || deviceAuth.verification_uri_complete,
      expiresIn: deviceAuth.expires_in,
    });
  }

  // Step 3: Poll for token
  const pollEnd = Date.now() + (deviceAuth.expires_in || 300) * 1000;

  while (Date.now() < pollEnd) {
    await new Promise(r => setTimeout(r, POLL_INTERVAL_MS));

    try {
      const tokenResponse = await fetch(QWEN_OAUTH_TOKEN_ENDPOINT, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          grant_type: QWEN_OAUTH_GRANT_TYPE,
          device_code: deviceAuth.device_code,
          client_id: QWEN_OAUTH_CLIENT_ID,
          code_verifier: codeVerifier,
        }),
      });

      const tokenData = await tokenResponse.json();

      if (tokenData.access_token) {
        const creds = {
          access_token: tokenData.access_token,
          refresh_token: tokenData.refresh_token || null,
          token_type: tokenData.token_type || 'Bearer',
          resource_url: tokenData.resource_url || null,
          expiry_date: tokenData.expires_in
            ? Date.now() + tokenData.expires_in * 1000
            : null,
        };
        await saveOAuthCreds(creds);
        return creds;
      }

      // Still waiting
      if (tokenData.error === 'authorization_pending') continue;
      if (tokenData.error === 'slow_down') {
        await new Promise(r => setTimeout(r, 2000));
        continue;
      }
      if (tokenData.error === 'expired_token') {
        throw new Error('Device code expired. Please try again.');
      }
      if (tokenData.error === 'access_denied') {
        throw new Error('Authorization denied by user.');
      }
    } catch (err) {
      if (err.message.includes('expired') || err.message.includes('denied')) throw err;
      // Network error - retry
    }
  }

  throw new Error('Device code expired. Please try /auth again.');
}
