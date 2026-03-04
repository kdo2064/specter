// Specter AI - MITRE ATT&CK Brain + TTP Advisor
import { getClient } from '../llm/client.js';
import { getTTPStore } from '../memory/index.js';

// ATT&CK Tactics ordered by kill chain stage
export const MITRE_TACTICS = [
  { id: 'TA0043', name: 'Reconnaissance', phase: 1 },
  { id: 'TA0042', name: 'Resource Development', phase: 1 },
  { id: 'TA0001', name: 'Initial Access', phase: 2 },
  { id: 'TA0002', name: 'Execution', phase: 3 },
  { id: 'TA0003', name: 'Persistence', phase: 4 },
  { id: 'TA0004', name: 'Privilege Escalation', phase: 4 },
  { id: 'TA0005', name: 'Defense Evasion', phase: 4 },
  { id: 'TA0006', name: 'Credential Access', phase: 5 },
  { id: 'TA0007', name: 'Discovery', phase: 5 },
  { id: 'TA0008', name: 'Lateral Movement', phase: 6 },
  { id: 'TA0009', name: 'Collection', phase: 6 },
  { id: 'TA0010', name: 'Exfiltration', phase: 7 },
  { id: 'TA0011', name: 'Command and Control', phase: 6 },
  { id: 'TA0040', name: 'Impact', phase: 7 },
];

// Common techniques per tactic (high-value subset)
export const MITRE_TECHNIQUES = {
  TA0043: ['T1595', 'T1592', 'T1589', 'T1590', 'T1591', 'T1598', 'T1597', 'T1596', 'T1593', 'T1594'],
  TA0001: ['T1190', 'T1133', 'T1078', 'T1091', 'T1566', 'T1195', 'T1199', 'T1200'],
  TA0002: ['T1059', 'T1203', 'T1106', 'T1047', 'T1053', 'T1072', 'T1129'],
  TA0003: ['T1098', 'T1136', 'T1543', 'T1546', 'T1547', 'T1553', 'T1574'],
  TA0004: ['T1548', 'T1134', 'T1068', 'T1055', 'T1053', 'T1078'],
  TA0005: ['T1548', 'T1140', 'T1562', 'T1070', 'T1036', 'T1027', 'T1055'],
  TA0006: ['T1003', 'T1558', 'T1552', 'T1110', 'T1555', 'T1056', 'T1187', 'T1606'],
  TA0007: ['T1087', 'T1083', 'T1082', 'T1135', 'T1046', 'T1016', 'T1057'],
  TA0008: ['T1021', 'T1534', 'T1550', 'T1563', 'T1080'],
  TA0009: ['T1560', 'T1114', 'T1213', 'T1005', 'T1039'],
  TA0010: ['T1048', 'T1567', 'T1041', 'T1052', 'T1537'],
  TA0011: ['T1071', 'T1573', 'T1090', 'T1095', 'T1572', 'T1008'],
  TA0040: ['T1485', 'T1486', 'T1561', 'T1499', 'T1498'],
};

// Tool → MITRE technique mapping
export const TOOL_TTP_MAP = {
  nmap: ['T1046', 'T1595', 'T1590'],
  masscan: ['T1046', 'T1595'],
  amass: ['T1589', 'T1592'],
  subfinder: ['T1589'],
  theharvester: ['T1589', 'T1597'],
  gobuster: ['T1083', 'T1595'],
  ffuf: ['T1083', 'T1595'],
  nikto: ['T1190', 'T1082'],
  sqlmap: ['T1190', 'T1059'],
  hydra: ['T1110', 'T1078'],
  hashcat: ['T1110'],
  john: ['T1110'],
  searchsploit: ['T1203', 'T1190'],
  msfconsole: ['T1203', 'T1059', 'T1055'],
  msfvenom: ['T1027', 'T1059'],
  responder: ['T1187', 'T1557'],
  'impacket-secretsdump': ['T1003', 'T1552'],
  bloodhound: ['T1087', 'T1482'],
  crackmapexec: ['T1021', 'T1078'],
  netexec: ['T1021', 'T1078'],
  'evil-winrm': ['T1021', 'T1078'],
  kerbrute: ['T1110', 'T1087'],
  'impacket-GetUserSPNs': ['T1558'],
  'impacket-GetNPUsers': ['T1558'],
  'impacket-ntlmrelayx': ['T1557', 'T1187'],
  bettercap: ['T1557', 'T1040'],
  mitm6: ['T1557'],
  tcpdump: ['T1040'],
};

/**
 * Score a pentest state and suggest next TTPs to pursue
 */
export async function suggestNextTTPs(state = {}) {
  const client = getClient();
  const ttpStore = await getTTPStore();
  const pastTTPs = ttpStore ? await ttpStore.getForTarget(state.target) : [];

  const prompt = `You are a MITRE ATT&CK red team advisor. Analyze the current pentest state and suggest the highest-value next attack techniques.

Current State:
- Target: ${state.target}
- Open Ports: ${JSON.stringify(state.ports || [])}
- Services: ${JSON.stringify(state.services || [])}
- OS Detected: ${state.os || 'unknown'}
- Findings so far: ${JSON.stringify((state.findings || []).map((f) => f.title))}
- Credentials captured: ${(state.credentials || []).length}
- Shells/Access: ${(state.shells || []).length}
- Past TTPs used: ${JSON.stringify(pastTTPs.map((t) => t.technique_id))}

Suggest 3-5 next MITRE ATT&CK techniques that:
1. Build on current access/findings
2. Haven't been tried yet
3. Are most likely to advance the objective

Respond as JSON array: [{"technique_id": "T1XXX", "tactic": "...", "name": "...", "reason": "...", "suggested_tool": "..."}]`;

  const response = await client.chat([{ role: 'user', content: prompt }], [], {
    systemPrompt: 'You are a MITRE ATT&CK red team AI. Always respond with valid JSON.',
    temperature: 0.3,
    maxTokens: 1024,
  });

  const content = response?.choices?.[0]?.message?.content || '[]';
  try {
    const jsonMatch = content.match(/\[[\s\S]*\]/);
    return jsonMatch ? JSON.parse(jsonMatch[0]) : [];
  } catch {
    return [];
  }
}

/**
 * Map a tool name to its MITRE techniques
 */
export function getToolTechniques(toolName) {
  return TOOL_TTP_MAP[toolName] || [];
}

/**
 * Build kill chain coverage report from actions taken
 */
export function analyzeKillChainCoverage(actions = []) {
  const covered = new Set();
  for (const action of actions) {
    const tool = action.tool || action.command?.split(' ')[0];
    if (tool && TOOL_TTP_MAP[tool]) {
      TOOL_TTP_MAP[tool].forEach((t) => covered.add(t));
    }
    if (action.mitre_technique) covered.add(action.mitre_technique);
  }

  const coverage = {};
  for (const tactic of MITRE_TACTICS) {
    const techniques = MITRE_TECHNIQUES[tactic.id] || [];
    const hit = techniques.filter((t) => covered.has(t));
    coverage[tactic.name] = {
      tacticId: tactic.id,
      phase: tactic.phase,
      total: techniques.length,
      covered: hit.length,
      percentage: techniques.length ? Math.round((hit.length / techniques.length) * 100) : 0,
      techniques: hit,
    };
  }

  return coverage;
}

/**
 * Suggest privesc paths based on what's known
 */
export async function suggestPrivesc(state = {}) {
  const client = getClient();

  const prompt = `Based on the following information, suggest the most likely privilege escalation vectors:

OS: ${state.os || 'unknown'}
Current User: ${state.user || 'unknown'}
Services Running: ${JSON.stringify(state.services || [])}
SUID Binaries: ${JSON.stringify(state.suid || [])}
Cron Jobs: ${JSON.stringify(state.cron || [])}
Credentials Available: ${JSON.stringify((state.credentials || []).map((c) => ({ type: c.type, user: c.username })))}
Network Info: ${JSON.stringify(state.network || {})}

Suggest top 3 privesc vectors as JSON: [{"vector": "...", "technique": "T1XXX", "command": "...", "likelihood": "high|medium|low"}]`;

  const response = await client.chat([{ role: 'user', content: prompt }], [], {
    systemPrompt: 'You are a privilege escalation expert. Respond with valid JSON.',
    temperature: 0.3,
    maxTokens: 1024,
  });

  const content = response?.choices?.[0]?.message?.content || '[]';
  try {
    const jsonMatch = content.match(/\[[\s\S]*\]/);
    return jsonMatch ? JSON.parse(jsonMatch[0]) : [];
  } catch {
    return [];
  }
}

/**
 * Analyze scan output and extract structured information
 */
export async function analyzeScanOutput(tool, output, target) {
  const client = getClient();

  const prompt = `Analyze this ${tool} output for target ${target} and extract structured findings:

\`\`\`
${output.slice(0, 3000)}
\`\`\`

Extract and return JSON: {
  "open_ports": [{"port": 80, "protocol": "tcp", "service": "http", "version": "Apache 2.4.49"}],
  "os_guess": "string or null",
  "vulnerabilities": [{"name": "...", "severity": "critical|high|medium|low|info", "detail": "..."}],
  "interesting_paths": ["path1", "path2"],
  "credentials": [{"type": "...", "value": "..."}],
  "next_actions": ["action1", "action2"]
}`;

  const response = await client.chat([{ role: 'user', content: prompt }], [], {
    systemPrompt: 'You are a security analyst. Extract structured data from tool output. Respond with valid JSON.',
    temperature: 0.2,
    maxTokens: 2048,
  });

  const content = response?.choices?.[0]?.message?.content || '{}';
  try {
    const jsonMatch = content.match(/\{[\s\S]*\}/);
    return jsonMatch ? JSON.parse(jsonMatch[0]) : {};
  } catch {
    return {};
  }
}
