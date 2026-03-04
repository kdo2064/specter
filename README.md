# SPECTER — Autonomous AI Penetration Testing Agent

```
  ███████╗██████╗ ███████╗ ██████╗████████╗███████╗██████╗ 
  ██╔════╝██╔══██╗██╔════╝██╔════╝╚══██╔══╝██╔════╝██╔══██╗
  ███████╗██████╔╝█████╗  ██║        ██║   █████╗  ██████╔╝
  ╚════██║██╔═══╝ ██╔══╝  ██║        ██║   ██╔══╝  ██╔══██╗
  ███████║██║     ███████╗╚██████╗   ██║   ███████╗██║  ██║
  ╚══════╝╚═╝     ╚══════╝ ╚═════╝   ╚═╝   ╚══════╝╚═╝  ╚═╝
```

**Specter** is a fully autonomous AI-powered penetration testing agent that uses Qwen AI (or GitHub Copilot) to plan and execute real attacks against authorized targets, using 60+ Kali Linux tools, a MITRE ATT&CK brain, multi-agent parallelism, and self-improvement capabilities.

---

## Installation

```bash
# Linux / Kali
bash install.sh

# Or manually:
npm install
npm link   # makes `specter` available globally
```

**Requirements:** Node.js 20+, Kali Linux (or any Linux with pentest tools)

---

## Quick Start

### 1. Authenticate
```bash
# OAuth (like Qwen Code — opens browser for login):
specter auth

# Or set an API key directly:
specter auth --api-key sk-xxxxxxxx

# Or use GitHub Copilot:
specter auth --copilot
```

### 2. Run a Pentest
```bash
# Single-agent mode (deep, sequential)
specter run --target 10.10.10.1 --i-have-permission

# With custom objective:
specter run --target 192.168.1.0/24 --objective "find domain admin" --i-have-permission

# Parallel multi-agent mode (faster, concurrent):
specter run --target 10.10.10.1 --mode parallel --i-have-permission
```

### 3. Interactive Mode
Just run `specter` with no arguments for the interactive TUI:
```bash
specter
# Opens: specter> prompt with slash commands
```

---

## Commands

| Command | Description |
|---------|-------------|
| `specter auth` | OAuth login / API key setup |
| `specter run -t <target> --i-have-permission` | Start autonomous pentest |
| `specter run --mode parallel -t <target> --i-have-permission` | Multi-agent parallel mode |
| `specter session list` | List all saved sessions |
| `specter session resume <id> -t <target> --i-have-permission` | Resume a session |
| `specter tools list` | List all 60+ tools by category |
| `specter tools check` | Check which tools are installed |
| `specter self improve` | Run AI self-improvement cycle |
| `specter self history` | Show improvement history |
| `specter brain ttps -t <target>` | Get MITRE ATT&CK TTP suggestions |
| `specter brain coverage <sessionId>` | Kill chain coverage report |
| `specter config init` | Interactive configuration wizard |
| `specter config show` | Show current config |

---

## Architecture

```
src/
├── cli.js                    # Main entry point (Commander.js + interactive TUI)
├── auth/
│   ├── index.js              # Auth facade (env > copilot > apikey > oauth)
│   ├── qwenOAuth.js          # Device Flow OAuth2 (mirrors qwen-code)
│   └── storage.js            # ~/.specter/ path management
├── llm/
│   ├── client.js             # Unified LLM client (Qwen + Copilot)
│   ├── contextManager.js     # Token budget + sliding window compression
│   ├── prompts.js            # Black-hat system prompts
│   └── exploitWriter.js      # AI-generated custom exploits
├── agent/
│   └── core.js               # ReAct loop (Think → Tool → Observe)
├── agents/
│   └── SelfImproveAgent/
│       └── index.js          # SelfReflector + PatchGenerator + Validator + HotReloader
├── orchestrator/
│   └── index.js              # Multi-agent parallel orchestration (worker_threads)
├── brain/
│   └── index.js              # MITRE ATT&CK advisor + TTP mapping + privesc suggester
├── tools/
│   ├── registry.js           # 60+ tool definitions
│   └── screenshot.js         # Playwright (web) + scrot (desktop)
├── memory/
│   └── index.js              # SQLite schema + SessionMemory class
├── notifier/
│   └── telegram.js           # Telegram bot notifications
├── output/
│   └── ui.js                 # Terminal UI (SPECTER banner, ora, chalk)
├── executor.js               # Subprocess runner with sudo/retry
└── safety.js                 # Blocked commands, target validation, legal banner
```

---

## Tool Categories (60+ tools)

| Category | Tools |
|----------|-------|
| **Recon** | nmap, masscan, rustscan, amass, subfinder, theharvester, dnsenum, dnsrecon, fierce, whois, netdiscover, eyewitness |
| **Web** | nikto, gobuster, ffuf, feroxbuster, sqlmap, xsser, whatweb, wafw00f, nuclei, wpscan, wfuzz, arjun, sslscan, wapiti |
| **Exploit** | msfconsole, msfvenom, searchsploit, beef-xss |
| **Post-Exploit** | impacket-psexec, impacket-secretsdump, netexec, crackmapexec, evil-winrm, bloodhound |
| **Password** | hydra, medusa, hashcat, john, crunch, cewl, responder |
| **Network** | tcpdump, tshark, bettercap, ettercap, netcat, socat, mitm6 |
| **Wireless** | airmon-ng, airodump-ng, aireplay-ng, aircrack-ng, wifite, reaver, wifiphisher |
| **Active Directory** | kerbrute, impacket-GetNPUsers, impacket-GetUserSPNs, impacket-ntlmrelayx, ldapdomaindump |
| **Exploit Dev** | checksec, ropper, gdb, pwntools |

---

## Configuration

Config file: `~/.specter/settings.json`

```json
{
  "model": "qwen-max",
  "max_iterations": 100,
  "token_budget_percent": 0.70,
  "auto_self_improve": true,
  "telegram": {
    "bot_token": "YOUR_BOT_TOKEN",
    "chat_id": "YOUR_CHAT_ID"
  },
  "blocked_commands": ["rm -rf /", "mkfs", "dd if=/dev/zero"]
}
```

---

## AI Features

### ReAct Agent Loop
The agent uses the ReAct pattern (Reasoning + Acting): it thinks, calls tools, observes output, and iterates until the objective is achieved or max iterations reached.

### Token Limit Handling
When context approaches the token limit, the ContextManager automatically compresses old messages into a YAML state summary, enabling unlimited session length.

### Self-Improvement
After each pentest, Specter analyzes its own performance metrics and source code, generates patches via AI, validates them in an isolated-vm sandbox, and applies them via git commit with automatic rollback safety.

### MITRE ATT&CK Brain
The brain module maps every tool action to ATT&CK techniques, suggests next attack vectors based on current state, and generates kill chain coverage reports.

### Telegram Notifications
Set `telegram.bot_token` and `telegram.chat_id` in config to receive real-time alerts for findings, credentials, shells, and phase transitions.

---

## Legal Disclaimer

> **This tool is for authorized security testing only.**
> Use only on systems you own or have explicit written permission to test.
> Unauthorized use is illegal and unethical. The authors accept no liability.

---

## Auth System

Specter uses the **exact same authentication system as [Qwen Code](https://github.com/QwenLM/qwen-code)**:
- OAuth Device Flow via Alibaba Cloud
- Client ID: `f0304373b74a44d2b584a3fb70ca9e56`
- Credentials stored at `~/.specter/oauth_creds.json`
- Settings at `~/.specter/settings.json`
