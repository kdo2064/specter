// Specter AI - Unified LLM Client
// Supports: Qwen (dashscope), GitHub Copilot
// Both use OpenAI-compatible API format with function calling

import { loadCredentials, getAuthHeaders, AuthType } from '../auth/index.js';

const CHAR_PER_TOKEN = 4; // Approximation

export class LLMClient {
  constructor() {
    this.creds = null;
    this.tokenCount = 0;
  }

  async init() {
    this.creds = await loadCredentials();
    if (!this.creds) {
      throw new Error('NOT_AUTHENTICATED');
    }
    return this;
  }

  countTokens(messages) {
    const text = JSON.stringify(messages);
    return Math.ceil(text.length / CHAR_PER_TOKEN);
  }

  getModelMaxTokens() {
    const model = this.creds?.model || 'qwen-max';
    const limits = {
      'qwen-max': 128000,
      'qwen-plus': 128000,
      'qwen-turbo': 128000,
      'qwen3-coder-plus': 256000,
      'qwen2.5-72b-instruct': 128000,
      'gpt-4o': 128000,
      'gpt-4o-mini': 128000,
      'gpt-4-turbo': 128000,
      'gpt-4': 8192,
      'gpt-3.5-turbo': 16385,
      'o1-preview': 128000,
      'o1-mini': 128000,
      'claude-3.5-sonnet': 200000,
      'claude-3-5-sonnet': 200000,
      'claude-3-opus': 200000,
      'claude-3-haiku': 200000,
    };
    for (const [key, val] of Object.entries(limits)) {
      if (model.includes(key)) return val;
    }
    return 32000;
  }

  getTokenBudget() {
    return Math.floor(this.getModelMaxTokens() * 0.70);
  }

  // Main chat completion with function/tool calling
  async chat(messages, tools = [], options = {}) {
    if (!this.creds) await this.init();

    const headers = getAuthHeaders(this.creds);
    const baseUrl = this.creds.baseUrl;
    const model = options.model || this.creds.model;

    // Prepend system prompt if provided and not already in messages
    let finalMessages = messages;
    if (options.systemPrompt) {
      const hasSystem = messages[0]?.role === 'system';
      if (!hasSystem) {
        finalMessages = [{ role: 'system', content: options.systemPrompt }, ...messages];
      }
    }

    const body = {
      model,
      messages: finalMessages,
      stream: false,
      temperature: options.temperature ?? 0.7,
      max_tokens: options.maxTokens ?? 4096,
    };

    if (tools && tools.length > 0) {
      body.tools = tools.map(t => {
        // Support both { type, function: { name, description, parameters } }
        // and flat { name, description, parameters } formats
        const fn = t.function || t;
        return {
          type: 'function',
          function: {
            name: fn.name,
            description: fn.description,
            parameters: fn.parameters,
          },
        };
      });
      body.tool_choice = 'auto';
    }

    const url = `${baseUrl}/chat/completions`;

    let lastError;
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const response = await fetch(url, {
          method: 'POST',
          headers,
          body: JSON.stringify(body),
          signal: options.signal,
        });

        if (!response.ok) {
          const errText = await response.text();
          if (response.status === 401) throw new Error('AUTH_FAILED: ' + errText);
          if (response.status === 429) {
            await new Promise(r => setTimeout(r, 2000 * (attempt + 1)));
            continue;
          }
          throw new Error(`API_ERROR ${response.status}: ${errText}`);
        }

        const data = await response.json();
        this.tokenCount += data.usage?.total_tokens || this.countTokens(messages);
        return data;
      } catch (err) {
        if (err.message?.includes('AUTH_FAILED')) throw err;
        lastError = err;
        await new Promise(r => setTimeout(r, 1000 * (attempt + 1)));
      }
    }
    throw lastError;
  }

  // Streaming chat (returns async generator)
  async *chatStream(messages, tools = [], options = {}) {
    if (!this.creds) await this.init();

    const headers = { ...getAuthHeaders(this.creds), 'Accept': 'text/event-stream' };
    const baseUrl = this.creds.baseUrl;
    const model = options.model || this.creds.model;

    const body = {
      model,
      messages,
      stream: true,
      temperature: options.temperature ?? 0.7,
      max_tokens: options.maxTokens ?? 4096,
    };

    if (tools && tools.length > 0) {
      body.tools = tools.map(t => ({
        type: 'function',
        function: { name: t.name, description: t.description, parameters: t.parameters },
      }));
      body.tool_choice = 'auto';
    }

    const response = await fetch(`${baseUrl}/chat/completions`, {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
    });

    if (!response.ok) {
      const errText = await response.text();
      throw new Error(`Stream API error ${response.status}: ${errText}`);
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop();
      for (const line of lines) {
        if (line.startsWith('data: ')) {
          const data = line.slice(6).trim();
          if (data === '[DONE]') return;
          try {
            yield JSON.parse(data);
          } catch { /* skip malformed */ }
        }
      }
    }
  }

  // Check token usage against budget
  isNearTokenLimit(messages) {
    const used = this.countTokens(messages);
    return used > this.getTokenBudget();
  }

  // Simple completion (no tools)
  async complete(prompt, systemPrompt = '', options = {}) {
    const messages = [];
    if (systemPrompt) messages.push({ role: 'system', content: systemPrompt });
    messages.push({ role: 'user', content: prompt });
    const response = await this.chat(messages, [], options);
    return response.choices?.[0]?.message?.content || '';
  }
}

// Singleton instance
let _client = null;
export async function getClient() {
  if (!_client) {
    _client = new LLMClient();
    await _client.init();
  }
  return _client;
}

export function resetClient() {
  _client = null;
}
