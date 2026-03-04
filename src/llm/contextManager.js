// Specter AI - Context Manager
// Handles token budgeting, sliding window compression, session continuation

import { getClient } from './client.js';

const MAX_MESSAGES_BEFORE_COMPRESS = 40;
const KEEP_RECENT_MESSAGES = 10;

export class ContextManager {
  constructor(llm) {
    this.llm = llm || null;
    this.messages = [];
    this.systemPrompt = '';
    this.compressionCount = 0;
  }

  setSystemPrompt(prompt) {
    this.systemPrompt = prompt;
  }

  // Accept both (msgObject) and (role, content) calling styles
  addMessage(roleOrMsg, content) {
    if (typeof roleOrMsg === 'object' && roleOrMsg !== null) {
      // Called as addMessage({ role, content, tool_calls?, ... })
      this.messages.push(roleOrMsg);
    } else {
      // Called as addMessage('user', 'hello')
      this.messages.push({ role: roleOrMsg, content });
    }
  }

  addToolCall(toolCallId, name, args) {
    this.messages.push({
      role: 'assistant',
      content: null,
      tool_calls: [{
        id: toolCallId,
        type: 'function',
        function: { name, arguments: JSON.stringify(args) },
      }],
    });
  }

  // Accept both (id, result) and (id, name, result) calling styles
  addToolResult(toolCallId, nameOrContent, result) {
    const content = result !== undefined ? result : nameOrContent;
    this.messages.push({
      role: 'tool',
      tool_call_id: toolCallId,
      content: typeof content === 'string' ? content : JSON.stringify(content),
    });
  }

  getFullMessages() {
    const msgs = [];
    if (this.systemPrompt) {
      msgs.push({ role: 'system', content: this.systemPrompt });
    }
    msgs.push(...this.messages);
    return msgs;
  }

  // Alias used by core.js
  getMessages() {
    return this.getFullMessages();
  }

  // Accept optional client arg (core.js passes it, old code does not)
  isNearLimit(clientArg) {
    const client = clientArg || this.llm;
    if (!client) return false;
    return client.isNearTokenLimit(this.getFullMessages());
  }

  // Compress old context into summary, keep recent messages
  async compress(pentestState) {
    if (this.messages.length < MAX_MESSAGES_BEFORE_COMPRESS) return;

    const toCompress = this.messages.slice(0, -KEEP_RECENT_MESSAGES);
    const recent = this.messages.slice(-KEEP_RECENT_MESSAGES);

    const summaryPrompt = `You are summarizing a penetration testing session.
Compress the following conversation history into a structured YAML pentest state.
CRITICAL: Keep ALL credentials found, ALL open ports, ALL confirmed vulnerabilities, ALL CVEs, ALL tool outputs that contained findings, complete action history.

Conversation to compress:
${JSON.stringify(toCompress, null, 2)}

Current known state:
${JSON.stringify(pentestState, null, 2)}

Output ONLY a YAML block with this structure:
\`\`\`yaml
target: <target>
phase: <current phase>
completed_phases: [...]
open_ports: {host: [port/service, ...]}
credentials: [{user: ..., pass: ..., service: ..., host: ...}]
confirmed_vulns: [{cve: ..., description: ..., severity: ..., host: ..., port: ...}]
shells_obtained: [{host: ..., user: ..., type: shell/meterpreter}]
action_history: [<brief summary of each major action taken>]
next_objectives: [<what needs to be done next>]
findings_summary: <paragraph summary of all findings>
\`\`\``;

    try {
      const summary = await this.llm.complete(summaryPrompt, '', { temperature: 0.1, maxTokens: 2048 });
      this.compressionCount++;

      const compressionNote = {
        role: 'system',
        content: `[CONTEXT COMPRESSED - Iteration ${this.compressionCount}]\nPrevious session state:\n${summary}\n[Resume from this state]`,
      };

      this.messages = [compressionNote, ...recent];
      return summary;
    } catch (err) {
      // If compression fails, just trim oldest messages
      this.messages = this.messages.slice(-KEEP_RECENT_MESSAGES * 2);
    }
  }

  // Build session resume context from saved state
  buildResumeContext(sessionState) {
    const yaml = `target: ${sessionState.target}
phase: ${sessionState.phase}
open_ports: ${JSON.stringify(sessionState.openPorts || {})}
credentials: ${JSON.stringify(sessionState.credentials || [])}
confirmed_vulns: ${JSON.stringify(sessionState.vulns || [])}
shells_obtained: ${JSON.stringify(sessionState.shells || [])}
action_history: ${JSON.stringify(sessionState.actionHistory || [])}
next_objectives: ${JSON.stringify(sessionState.objectives || [])}`;

    this.messages = [{
      role: 'system',
      content: `[RESUMED SESSION]\nPrevious pentest state:\n\`\`\`yaml\n${yaml}\n\`\`\`\nContinue from where you left off. Do not repeat completed actions.`,
    }];
  }

  getMessageCount() {
    return this.messages.length;
  }

  clear() {
    this.messages = [];
  }
}
