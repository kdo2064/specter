// Specter AI - Auth Index
// Unified auth loading: OAuth > API Key > Env Var

import { loadOAuthCreds, loadSettings } from './storage.js';
import { isCredentialValid, getValidAccessToken } from './qwenOAuth.js';

export const AuthType = {
  QWEN_OAUTH: 'qwen_oauth',
  API_KEY: 'openai',
  COPILOT: 'copilot',
};

// Load credentials and return { type, token, baseUrl, model }
export async function loadCredentials() {
  const settings = await loadSettings();

  // Priority 1: Environment variables
  const envKey = process.env.DASHSCOPE_API_KEY || process.env.OPENAI_API_KEY;
  if (envKey) {
    return {
      type: AuthType.API_KEY,
      token: envKey,
      baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
      model: settings.model?.name || 'qwen-max',
      isApiKey: true,
    };
  }

  // Priority 2: GitHub Copilot token
  if (process.env.GITHUB_TOKEN || settings.env?.GITHUB_TOKEN) {
    const token = process.env.GITHUB_TOKEN || settings.env.GITHUB_TOKEN;
    return {
      type: AuthType.COPILOT,
      token,
      baseUrl: 'https://api.githubcopilot.com',
      model: settings.model?.name || 'gpt-4o',
      isApiKey: true,
    };
  }

  // Priority 3: Settings.json API key
  const selectedType = settings.security?.auth?.selectedType;
  if (selectedType === 'openai' || selectedType === 'anthropic') {
    const apiKey = settings.env?.DASHSCOPE_API_KEY ||
                   settings.env?.OPENAI_API_KEY ||
                   settings.security?.auth?.apiKey;
    if (apiKey) {
      const provider = settings.modelProviders?.openai?.[0];
      return {
        type: AuthType.API_KEY,
        token: apiKey,
        baseUrl: provider?.baseUrl || 'https://dashscope.aliyuncs.com/compatible-mode/v1',
        model: settings.model?.name || 'qwen-max',
        isApiKey: true,
      };
    }
  }

  // Priority 4: Qwen OAuth
  if (selectedType === 'qwen_oauth' || !selectedType) {
    const oauthToken = await getValidAccessToken();
    if (oauthToken) {
      const oauthCreds = await loadOAuthCreds();
      return {
        type: AuthType.QWEN_OAUTH,
        token: oauthToken,
        baseUrl: oauthCreds?.resource_url || 'https://dashscope.aliyuncs.com/compatible-mode/v1',
        model: settings.model?.name || 'qwen-max',
        isApiKey: false,
      };
    }
  }

  return null;
}

// Test if credentials work by making a minimal API call
export async function testConnection(creds) {
  if (!creds || !creds.token) return { ok: false, error: 'No credentials provided' };
  try {
    const headers = getAuthHeaders(creds);
    const response = await fetch(`${creds.baseUrl}/models`, {
      method: 'GET',
      headers,
      signal: AbortSignal.timeout(10000),
    });
    if (response.ok) {
      return { ok: true, model: creds.model };
    }
    // Some APIs don't have /models — try a minimal completion
    const chatResponse = await fetch(`${creds.baseUrl}/chat/completions`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        model: creds.model,
        messages: [{ role: 'user', content: 'hi' }],
        max_tokens: 1,
      }),
      signal: AbortSignal.timeout(15000),
    });
    if (chatResponse.ok) return { ok: true, model: creds.model };
    const errText = await chatResponse.text().catch(() => '');
    return { ok: false, error: `API responded ${chatResponse.status}: ${errText.slice(0, 100)}` };
  } catch (err) {
    return { ok: false, error: err.message };
  }
}

// Fetch available models from the provider
export async function fetchModels(creds) {
  if (!creds || !creds.token) return [];
  const headers = getAuthHeaders(creds);

  // GitHub Copilot — use the models endpoint
  if (creds.type === AuthType.COPILOT) {
    try {
      const res = await fetch('https://api.githubcopilot.com/models', {
        method: 'GET',
        headers,
        signal: AbortSignal.timeout(15000),
      });
      if (res.ok) {
        const data = await res.json();
        // data is typically { data: [ { id, name, ... } ] } or an array
        const list = Array.isArray(data) ? data : (data?.data || data?.models || []);
        return list.map(m => ({
          id: m.id || m.name,
          name: m.name || m.id,
          version: m.version || null,
          capabilities: m.capabilities || null,
        }));
      }
    } catch {}
    // Fallback: known GitHub Copilot models
    return [
      { id: 'gpt-4o', name: 'GPT-4o' },
      { id: 'gpt-4o-mini', name: 'GPT-4o Mini' },
      { id: 'gpt-4', name: 'GPT-4' },
      { id: 'gpt-4-turbo', name: 'GPT-4 Turbo' },
      { id: 'gpt-3.5-turbo', name: 'GPT-3.5 Turbo' },
      { id: 'claude-3.5-sonnet', name: 'Claude 3.5 Sonnet' },
      { id: 'claude-3-opus', name: 'Claude 3 Opus' },
      { id: 'claude-3-haiku', name: 'Claude 3 Haiku' },
      { id: 'o1-preview', name: 'o1-preview' },
      { id: 'o1-mini', name: 'o1-mini' },
    ];
  }

  // Generic OpenAI-compatible /models endpoint
  try {
    const res = await fetch(`${creds.baseUrl}/models`, {
      method: 'GET',
      headers,
      signal: AbortSignal.timeout(15000),
    });
    if (res.ok) {
      const data = await res.json();
      const list = Array.isArray(data) ? data : (data?.data || data?.models || []);
      return list.map(m => ({
        id: m.id || m.name,
        name: m.name || m.id,
      }));
    }
  } catch {}

  return [];
}

// Get API headers based on auth type
export function getAuthHeaders(creds) {
  if (creds.type === AuthType.COPILOT) {
    return {
      'Authorization': `Bearer ${creds.token}`,
      'Copilot-Integration-Id': 'vscode-chat',
      'Editor-Version': 'vscode/1.95.0',
      'Content-Type': 'application/json',
    };
  }
  return {
    'Authorization': `Bearer ${creds.token}`,
    'Content-Type': 'application/json',
  };
}
