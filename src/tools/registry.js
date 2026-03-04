// Specter AI - Master Tool Registry
// 60+ Kali Linux tools mapped to structured wrappers + dynamic custom tools

import { existsSync, readFileSync } from 'fs';
import { join } from 'path';
import { homedir } from 'os';

const CUSTOM_TOOLS_FILE = join(homedir(), '.specter', 'custom_tools.json');

export const TOOL_CATEGORIES = {
  RECON: 'recon',
  WEB: 'web',
  EXPLOIT: 'exploit',
  POSTEXPLOIT: 'postexploit',
  PASSWORD: 'password',
  NETWORK: 'network',
  WIRELESS: 'wireless',
  ACTIVEDIRECTORY: 'activedirectory',
  EXPLOITDEV: 'exploitdev',
  FORENSICS: 'forensics',
  SCREENSHOT: 'screenshot',
  MOBILE: 'mobile',
  CUSTOM: 'custom',
};

// Registry: tool name → { category, description, installCmd, sudoRequired, buildCommand }
export const TOOL_REGISTRY = {
  // ── RECON ────────────────────────────────────────────
  nmap: {
    category: TOOL_CATEGORIES.RECON,
    description: 'Network port scanner and service detector',
    installCmd: 'apt-get install -y nmap',
    sudoRequired: true,
    buildCommand: (args) => ({ cmd: 'nmap', args: args || ['-sV', '-sC'] }),
  },
  masscan: {
    category: TOOL_CATEGORIES.RECON,
    description: 'Fast port scanner',
    installCmd: 'apt-get install -y masscan',
    sudoRequired: true,
    buildCommand: (args) => ({ cmd: 'masscan', args: args || ['--rate=1000'] }),
  },
  rustscan: {
    category: TOOL_CATEGORIES.RECON,
    description: 'Ultra-fast port scanner',
    installCmd: 'cargo install rustscan',
    sudoRequired: false,
    buildCommand: (args) => ({ cmd: 'rustscan', args: args || ['-a'] }),
  },
  amass: {
    category: TOOL_CATEGORIES.RECON,
    description: 'Subdomain enumeration',
    installCmd: 'apt-get install -y amass',
    sudoRequired: false,
    buildCommand: (args) => ({ cmd: 'amass', args: args || ['enum'] }),
  },
  subfinder: {
    category: TOOL_CATEGORIES.RECON,
    description: 'Subdomain discovery',
    installCmd: 'go install github.com/projectdiscovery/subfinder/v2/cmd/subfinder@latest',
    sudoRequired: false,
    buildCommand: (args) => ({ cmd: 'subfinder', args: args || ['-d'] }),
  },
  sublist3r: {
    category: TOOL_CATEGORIES.RECON,
    description: 'Subdomain enumeration tool',
    installCmd: 'apt-get install -y sublist3r',
    sudoRequired: false,
    buildCommand: (args) => ({ cmd: 'sublist3r', args: args || ['-d'] }),
  },
  theharvester: {
    category: TOOL_CATEGORIES.RECON,
    description: 'Email, subdomain, IP harvesting',
    installCmd: 'apt-get install -y theharvester',
    sudoRequired: false,
    buildCommand: (args) => ({ cmd: 'theHarvester', args: args || ['-d'] }),
  },
  'recon-ng': {
    category: TOOL_CATEGORIES.RECON,
    description: 'Modular web reconnaissance framework',
    installCmd: 'apt-get install -y recon-ng',
    sudoRequired: false,
    buildCommand: (args) => ({ cmd: 'recon-ng', args: args || [] }),
  },
  dnsenum: {
    category: TOOL_CATEGORIES.RECON,
    description: 'DNS enumeration',
    installCmd: 'apt-get install -y dnsenum',
    sudoRequired: false,
    buildCommand: (args) => ({ cmd: 'dnsenum', args: args || [] }),
  },
  dnsrecon: {
    category: TOOL_CATEGORIES.RECON,
    description: 'DNS reconnaissance',
    installCmd: 'apt-get install -y dnsrecon',
    sudoRequired: false,
    buildCommand: (args) => ({ cmd: 'dnsrecon', args: args || ['-d'] }),
  },
  fierce: {
    category: TOOL_CATEGORIES.RECON,
    description: 'DNS scanner',
    installCmd: 'apt-get install -y fierce',
    sudoRequired: false,
    buildCommand: (args) => ({ cmd: 'fierce', args: args || ['--domain'] }),
  },
  whois: {
    category: TOOL_CATEGORIES.RECON,
    description: 'Domain WHOIS lookup',
    installCmd: 'apt-get install -y whois',
    sudoRequired: false,
    buildCommand: (args) => ({ cmd: 'whois', args: args || [] }),
  },
  'arp-scan': {
    category: TOOL_CATEGORIES.RECON,
    description: 'ARP network scanner',
    installCmd: 'apt-get install -y arp-scan',
    sudoRequired: true,
    buildCommand: (args) => ({ cmd: 'arp-scan', args: args || ['--localnet'] }),
  },
  netdiscover: {
    category: TOOL_CATEGORIES.RECON,
    description: 'Active/passive ARP scanner',
    installCmd: 'apt-get install -y netdiscover',
    sudoRequired: true,
    buildCommand: (args) => ({ cmd: 'netdiscover', args: args || ['-r'] }),
  },
  dmitry: {
    category: TOOL_CATEGORIES.RECON,
    description: 'Deepmagic information gathering',
    installCmd: 'apt-get install -y dmitry',
    sudoRequired: false,
    buildCommand: (args) => ({ cmd: 'dmitry', args: args || ['-winsepo'] }),
  },
  eyewitness: {
    category: TOOL_CATEGORIES.RECON,
    description: 'Web screenshot enumeration',
    installCmd: 'apt-get install -y eyewitness',
    sudoRequired: false,
    buildCommand: (args) => ({ cmd: 'eyewitness', args: args || ['--web'] }),
  },

  // ── WEB ──────────────────────────────────────────────
  nikto: {
    category: TOOL_CATEGORIES.WEB,
    description: 'Web server vulnerability scanner',
    installCmd: 'apt-get install -y nikto',
    sudoRequired: false,
    buildCommand: (args) => ({ cmd: 'nikto', args: args || ['-h'] }),
  },
  gobuster: {
    category: TOOL_CATEGORIES.WEB,
    description: 'Directory/file brute forcer',
    installCmd: 'apt-get install -y gobuster',
    sudoRequired: false,
    buildCommand: (args) => ({ cmd: 'gobuster', args: args || ['dir', '-u'] }),
  },
  ffuf: {
    category: TOOL_CATEGORIES.WEB,
    description: 'Fast web fuzzer',
    installCmd: 'apt-get install -y ffuf',
    sudoRequired: false,
    buildCommand: (args) => ({ cmd: 'ffuf', args: args || ['-u'] }),
  },
  dirb: {
    category: TOOL_CATEGORIES.WEB,
    description: 'Web content scanner',
    installCmd: 'apt-get install -y dirb',
    sudoRequired: false,
    buildCommand: (args) => ({ cmd: 'dirb', args: args || [] }),
  },
  feroxbuster: {
    category: TOOL_CATEGORIES.WEB,
    description: 'Fast recursive content discovery',
    installCmd: 'apt-get install -y feroxbuster',
    sudoRequired: false,
    buildCommand: (args) => ({ cmd: 'feroxbuster', args: args || ['-u'] }),
  },
  dirsearch: {
    category: TOOL_CATEGORIES.WEB,
    description: 'Web path scanner',
    installCmd: 'pip3 install dirsearch',
    sudoRequired: false,
    buildCommand: (args) => ({ cmd: 'dirsearch', args: args || ['-u'] }),
  },
  wfuzz: {
    category: TOOL_CATEGORIES.WEB,
    description: 'Web application fuzzer',
    installCmd: 'apt-get install -y wfuzz',
    sudoRequired: false,
    buildCommand: (args) => ({ cmd: 'wfuzz', args: args || ['-u'] }),
  },
  sqlmap: {
    category: TOOL_CATEGORIES.WEB,
    description: 'SQL injection automation',
    installCmd: 'apt-get install -y sqlmap',
    sudoRequired: false,
    buildCommand: (args) => ({ cmd: 'sqlmap', args: args || ['-u', '--batch'] }),
  },
  xsser: {
    category: TOOL_CATEGORIES.WEB,
    description: 'XSS vulnerability scanner',
    installCmd: 'apt-get install -y xsser',
    sudoRequired: false,
    buildCommand: (args) => ({ cmd: 'xsser', args: args || ['-u'] }),
  },
  whatweb: {
    category: TOOL_CATEGORIES.WEB,
    description: 'Web technology fingerprinter',
    installCmd: 'apt-get install -y whatweb',
    sudoRequired: false,
    buildCommand: (args) => ({ cmd: 'whatweb', args: args || [] }),
  },
  wafw00f: {
    category: TOOL_CATEGORIES.WEB,
    description: 'WAF detection',
    installCmd: 'pip3 install wafw00f',
    sudoRequired: false,
    buildCommand: (args) => ({ cmd: 'wafw00f', args: args || [] }),
  },
  nuclei: {
    category: TOOL_CATEGORIES.WEB,
    description: 'Template-based vulnerability scanner',
    installCmd: 'go install github.com/projectdiscovery/nuclei/v3/cmd/nuclei@latest',
    sudoRequired: false,
    buildCommand: (args) => ({ cmd: 'nuclei', args: args || ['-u'] }),
  },
  wpscan: {
    category: TOOL_CATEGORIES.WEB,
    description: 'WordPress security scanner',
    installCmd: 'apt-get install -y wpscan',
    sudoRequired: false,
    buildCommand: (args) => ({ cmd: 'wpscan', args: args || ['--url'] }),
  },
  sslscan: {
    category: TOOL_CATEGORIES.WEB,
    description: 'SSL/TLS configuration tester',
    installCmd: 'apt-get install -y sslscan',
    sudoRequired: false,
    buildCommand: (args) => ({ cmd: 'sslscan', args: args || [] }),
  },
  wapiti: {
    category: TOOL_CATEGORIES.WEB,
    description: 'Web application vulnerability scanner',
    installCmd: 'pip3 install wapiti3',
    sudoRequired: false,
    buildCommand: (args) => ({ cmd: 'wapiti', args: args || ['-u'] }),
  },
  arjun: {
    category: TOOL_CATEGORIES.WEB,
    description: 'HTTP parameter discovery',
    installCmd: 'pip3 install arjun',
    sudoRequired: false,
    buildCommand: (args) => ({ cmd: 'arjun', args: args || ['-u'] }),
  },

  // ── EXPLOIT ──────────────────────────────────────────
  searchsploit: {
    category: TOOL_CATEGORIES.EXPLOIT,
    description: 'ExploitDB search tool',
    installCmd: 'apt-get install -y exploitdb',
    sudoRequired: false,
    buildCommand: (args) => ({ cmd: 'searchsploit', args: args || [] }),
  },
  msfconsole: {
    category: TOOL_CATEGORIES.EXPLOIT,
    description: 'Metasploit framework console',
    installCmd: 'apt-get install -y metasploit-framework',
    sudoRequired: false,
    buildCommand: (args) => ({ cmd: 'msfconsole', args: args || ['-q', '-x'] }),
  },
  msfvenom: {
    category: TOOL_CATEGORIES.EXPLOIT,
    description: 'Metasploit payload generator',
    installCmd: 'apt-get install -y metasploit-framework',
    sudoRequired: false,
    buildCommand: (args) => ({ cmd: 'msfvenom', args: args || [] }),
  },
  'beef-xss': {
    category: TOOL_CATEGORIES.EXPLOIT,
    description: 'Browser exploitation framework',
    installCmd: 'apt-get install -y beef-xss',
    sudoRequired: false,
    buildCommand: (args) => ({ cmd: 'beef-xss', args: args || [] }),
  },

  // ── POST-EXPLOITATION ────────────────────────────────
  'impacket-psexec': {
    category: TOOL_CATEGORIES.POSTEXPLOIT,
    description: 'Remote Windows command execution',
    installCmd: 'pip3 install impacket',
    sudoRequired: false,
    buildCommand: (args) => ({ cmd: 'impacket-psexec', args: args || [] }),
  },
  'impacket-secretsdump': {
    category: TOOL_CATEGORIES.POSTEXPLOIT,
    description: 'Dump Windows credentials',
    installCmd: 'pip3 install impacket',
    sudoRequired: false,
    buildCommand: (args) => ({ cmd: 'impacket-secretsdump', args: args || [] }),
  },
  'impacket-wmiexec': {
    category: TOOL_CATEGORIES.POSTEXPLOIT,
    description: 'WMI-based command execution',
    installCmd: 'pip3 install impacket',
    sudoRequired: false,
    buildCommand: (args) => ({ cmd: 'impacket-wmiexec', args: args || [] }),
  },
  'impacket-smbexec': {
    category: TOOL_CATEGORIES.POSTEXPLOIT,
    description: 'SMB-based command execution',
    installCmd: 'pip3 install impacket',
    sudoRequired: false,
    buildCommand: (args) => ({ cmd: 'impacket-smbexec', args: args || [] }),
  },
  netexec: {
    category: TOOL_CATEGORIES.POSTEXPLOIT,
    description: 'Network protocol exploitation',
    installCmd: 'pip3 install netexec',
    sudoRequired: false,
    buildCommand: (args) => ({ cmd: 'netexec', args: args || [] }),
  },
  crackmapexec: {
    category: TOOL_CATEGORIES.POSTEXPLOIT,
    description: 'Post-exploitation tool for AD',
    installCmd: 'pip3 install crackmapexec',
    sudoRequired: false,
    buildCommand: (args) => ({ cmd: 'crackmapexec', args: args || [] }),
  },
  'evil-winrm': {
    category: TOOL_CATEGORIES.POSTEXPLOIT,
    description: 'WinRM shell for pentesting',
    installCmd: 'gem install evil-winrm',
    sudoRequired: false,
    buildCommand: (args) => ({ cmd: 'evil-winrm', args: args || ['-i'] }),
  },
  bloodhound: {
    category: TOOL_CATEGORIES.POSTEXPLOIT,
    description: 'AD attack path visualizer',
    installCmd: 'apt-get install -y bloodhound',
    sudoRequired: false,
    buildCommand: (args) => ({ cmd: 'bloodhound', args: args || [] }),
  },
  'bloodhound-python': {
    category: TOOL_CATEGORIES.POSTEXPLOIT,
    description: 'BloodHound Python collector',
    installCmd: 'pip3 install bloodhound',
    sudoRequired: false,
    buildCommand: (args) => ({ cmd: 'bloodhound-python', args: args || ['-c', 'All'] }),
  },

  // ── PASSWORD ─────────────────────────────────────────
  hydra: {
    category: TOOL_CATEGORIES.PASSWORD,
    description: 'Online password brute-forcer',
    installCmd: 'apt-get install -y hydra',
    sudoRequired: false,
    buildCommand: (args) => ({ cmd: 'hydra', args: args || [] }),
  },
  medusa: {
    category: TOOL_CATEGORIES.PASSWORD,
    description: 'Parallel password brute-forcer',
    installCmd: 'apt-get install -y medusa',
    sudoRequired: false,
    buildCommand: (args) => ({ cmd: 'medusa', args: args || [] }),
  },
  hashcat: {
    category: TOOL_CATEGORIES.PASSWORD,
    description: 'GPU-accelerated hash cracker',
    installCmd: 'apt-get install -y hashcat',
    sudoRequired: false,
    buildCommand: (args) => ({ cmd: 'hashcat', args: args || [] }),
  },
  john: {
    category: TOOL_CATEGORIES.PASSWORD,
    description: 'John the Ripper password cracker',
    installCmd: 'apt-get install -y john',
    sudoRequired: false,
    buildCommand: (args) => ({ cmd: 'john', args: args || [] }),
  },
  crunch: {
    category: TOOL_CATEGORIES.PASSWORD,
    description: 'Wordlist generator',
    installCmd: 'apt-get install -y crunch',
    sudoRequired: false,
    buildCommand: (args) => ({ cmd: 'crunch', args: args || [] }),
  },
  cewl: {
    category: TOOL_CATEGORIES.PASSWORD,
    description: 'Custom wordlist from website',
    installCmd: 'apt-get install -y cewl',
    sudoRequired: false,
    buildCommand: (args) => ({ cmd: 'cewl', args: args || [] }),
  },
  responder: {
    category: TOOL_CATEGORIES.PASSWORD,
    description: 'LLMNR/NBT-NS/MDNS poisoner',
    installCmd: 'apt-get install -y responder',
    sudoRequired: true,
    buildCommand: (args) => ({ cmd: 'responder', args: args || ['-A'] }),
  },

  // ── NETWORK / MITM ───────────────────────────────────
  tcpdump: {
    category: TOOL_CATEGORIES.NETWORK,
    description: 'Packet capture and analyzer',
    installCmd: 'apt-get install -y tcpdump',
    sudoRequired: true,
    buildCommand: (args) => ({ cmd: 'tcpdump', args: args || ['-i', 'any'] }),
  },
  tshark: {
    category: TOOL_CATEGORIES.NETWORK,
    description: 'Wireshark CLI packet analyzer',
    installCmd: 'apt-get install -y tshark',
    sudoRequired: true,
    buildCommand: (args) => ({ cmd: 'tshark', args: args || [] }),
  },
  bettercap: {
    category: TOOL_CATEGORIES.NETWORK,
    description: 'Network attack framework',
    installCmd: 'apt-get install -y bettercap',
    sudoRequired: true,
    buildCommand: (args) => ({ cmd: 'bettercap', args: args || [] }),
  },
  ettercap: {
    category: TOOL_CATEGORIES.NETWORK,
    description: 'MitM attack tool',
    installCmd: 'apt-get install -y ettercap-text-only',
    sudoRequired: true,
    buildCommand: (args) => ({ cmd: 'ettercap', args: args || ['-T', '-q'] }),
  },
  netcat: {
    category: TOOL_CATEGORIES.NETWORK,
    description: 'Reverse/bind shell utility',
    installCmd: 'apt-get install -y netcat-openbsd',
    sudoRequired: false,
    buildCommand: (args) => ({ cmd: 'nc', args: args || [] }),
  },
  socat: {
    category: TOOL_CATEGORIES.NETWORK,
    description: 'Multipurpose relay tool',
    installCmd: 'apt-get install -y socat',
    sudoRequired: false,
    buildCommand: (args) => ({ cmd: 'socat', args: args || [] }),
  },
  mitm6: {
    category: TOOL_CATEGORIES.NETWORK,
    description: 'IPv6 MitM via DHCPv6',
    installCmd: 'pip3 install mitm6',
    sudoRequired: true,
    buildCommand: (args) => ({ cmd: 'mitm6', args: args || ['-d'] }),
  },

  // ── WIRELESS ─────────────────────────────────────────
  'airmon-ng': {
    category: TOOL_CATEGORIES.WIRELESS,
    description: 'Wireless monitor mode manager',
    installCmd: 'apt-get install -y aircrack-ng',
    sudoRequired: true,
    buildCommand: (args) => ({ cmd: 'airmon-ng', args: args || ['start'] }),
  },
  'airodump-ng': {
    category: TOOL_CATEGORIES.WIRELESS,
    description: 'Wireless packet capture',
    installCmd: 'apt-get install -y aircrack-ng',
    sudoRequired: true,
    buildCommand: (args) => ({ cmd: 'airodump-ng', args: args || [] }),
  },
  'aireplay-ng': {
    category: TOOL_CATEGORIES.WIRELESS,
    description: 'Wireless injection/replay',
    installCmd: 'apt-get install -y aircrack-ng',
    sudoRequired: true,
    buildCommand: (args) => ({ cmd: 'aireplay-ng', args: args || [] }),
  },
  'aircrack-ng': {
    category: TOOL_CATEGORIES.WIRELESS,
    description: 'WEP/WPA PSK cracker',
    installCmd: 'apt-get install -y aircrack-ng',
    sudoRequired: false,
    buildCommand: (args) => ({ cmd: 'aircrack-ng', args: args || [] }),
  },
  wifite: {
    category: TOOL_CATEGORIES.WIRELESS,
    description: 'Automated WiFi cracking',
    installCmd: 'apt-get install -y wifite',
    sudoRequired: true,
    buildCommand: (args) => ({ cmd: 'wifite', args: args || [] }),
  },
  reaver: {
    category: TOOL_CATEGORIES.WIRELESS,
    description: 'WPS PIN brute-forcer',
    installCmd: 'apt-get install -y reaver',
    sudoRequired: true,
    buildCommand: (args) => ({ cmd: 'reaver', args: args || [] }),
  },
  wifiphisher: {
    category: TOOL_CATEGORIES.WIRELESS,
    description: 'Rogue AP / evil twin',
    installCmd: 'apt-get install -y wifiphisher',
    sudoRequired: true,
    buildCommand: (args) => ({ cmd: 'wifiphisher', args: args || [] }),
  },

  // ── ACTIVE DIRECTORY ─────────────────────────────────
  kerbrute: {
    category: TOOL_CATEGORIES.ACTIVEDIRECTORY,
    description: 'Kerberos brute-force / user enum',
    installCmd: 'go install github.com/ropnop/kerbrute@latest',
    sudoRequired: false,
    buildCommand: (args) => ({ cmd: 'kerbrute', args: args || [] }),
  },
  'impacket-GetNPUsers': {
    category: TOOL_CATEGORIES.ACTIVEDIRECTORY,
    description: 'AS-REP roasting',
    installCmd: 'pip3 install impacket',
    sudoRequired: false,
    buildCommand: (args) => ({ cmd: 'impacket-GetNPUsers', args: args || [] }),
  },
  'impacket-GetUserSPNs': {
    category: TOOL_CATEGORIES.ACTIVEDIRECTORY,
    description: 'Kerberoasting',
    installCmd: 'pip3 install impacket',
    sudoRequired: false,
    buildCommand: (args) => ({ cmd: 'impacket-GetUserSPNs', args: args || [] }),
  },
  'impacket-ntlmrelayx': {
    category: TOOL_CATEGORIES.ACTIVEDIRECTORY,
    description: 'NTLM relay attacks',
    installCmd: 'pip3 install impacket',
    sudoRequired: false,
    buildCommand: (args) => ({ cmd: 'impacket-ntlmrelayx', args: args || [] }),
  },
  ldapdomaindump: {
    category: TOOL_CATEGORIES.ACTIVEDIRECTORY,
    description: 'LDAP domain information dumper',
    installCmd: 'pip3 install ldapdomaindump',
    sudoRequired: false,
    buildCommand: (args) => ({ cmd: 'ldapdomaindump', args: args || [] }),
  },

  // ── EXPLOIT DEV ──────────────────────────────────────
  checksec: {
    category: TOOL_CATEGORIES.EXPLOITDEV,
    description: 'Binary protection checker',
    installCmd: 'apt-get install -y checksec',
    sudoRequired: false,
    buildCommand: (args) => ({ cmd: 'checksec', args: args || ['--file='] }),
  },
  ropper: {
    category: TOOL_CATEGORIES.EXPLOITDEV,
    description: 'ROP gadget finder',
    installCmd: 'pip3 install ropper',
    sudoRequired: false,
    buildCommand: (args) => ({ cmd: 'ropper', args: args || ['-f'] }),
  },
  gdb: {
    category: TOOL_CATEGORIES.EXPLOITDEV,
    description: 'GNU debugger',
    installCmd: 'apt-get install -y gdb',
    sudoRequired: false,
    buildCommand: (args) => ({ cmd: 'gdb', args: args || [] }),
  },
  pwntools: {
    category: TOOL_CATEGORIES.EXPLOITDEV,
    description: 'Python exploit development framework',
    installCmd: 'pip3 install pwntools',
    sudoRequired: false,
    buildCommand: (args) => ({ cmd: 'python3', args: ['-c', ...(args || [])] }),
  },

  // ── MOBILE ───────────────────────────────────────────
  apktool: {
    category: TOOL_CATEGORIES.MOBILE,
    description: 'Android APK decompiler/recompiler',
    installCmd: 'apt-get install -y apktool',
    sudoRequired: false,
    buildCommand: (args) => ({ cmd: 'apktool', args: args || ['d'] }),
  },
  jadx: {
    category: TOOL_CATEGORIES.MOBILE,
    description: 'DEX to Java decompiler',
    installCmd: 'apt-get install -y jadx',
    sudoRequired: false,
    buildCommand: (args) => ({ cmd: 'jadx', args: args || ['--deobf'] }),
  },
  'aapt2': {
    category: TOOL_CATEGORIES.MOBILE,
    description: 'Android Asset Packaging Tool',
    installCmd: 'apt-get install -y aapt',
    sudoRequired: false,
    buildCommand: (args) => ({ cmd: 'aapt2', args: args || ['dump', 'badging'] }),
  },
  dex2jar: {
    category: TOOL_CATEGORIES.MOBILE,
    description: 'Convert DEX to JAR',
    installCmd: 'apt-get install -y dex2jar',
    sudoRequired: false,
    buildCommand: (args) => ({ cmd: 'd2j-dex2jar', args: args || [] }),
  },

  // ── WEB EXTRAS ───────────────────────────────────────
  dalfox: {
    category: TOOL_CATEGORIES.WEB,
    description: 'XSS scanner and parameter analysis',
    installCmd: 'go install github.com/hahwul/dalfox/v2@latest',
    sudoRequired: false,
    buildCommand: (args) => ({ cmd: 'dalfox', args: args || ['url'] }),
  },
  testssl: {
    category: TOOL_CATEGORIES.WEB,
    description: 'SSL/TLS testing tool',
    installCmd: 'apt-get install -y testssl.sh',
    sudoRequired: false,
    buildCommand: (args) => ({ cmd: 'testssl', args: args || [] }),
  },
  httpx: {
    category: TOOL_CATEGORIES.WEB,
    description: 'Fast HTTP toolkit for probing',
    installCmd: 'go install github.com/projectdiscovery/httpx/cmd/httpx@latest',
    sudoRequired: false,
    buildCommand: (args) => ({ cmd: 'httpx', args: args || [] }),
  },
  katana: {
    category: TOOL_CATEGORIES.WEB,
    description: 'Web crawler for endpoint discovery',
    installCmd: 'go install github.com/projectdiscovery/katana/cmd/katana@latest',
    sudoRequired: false,
    buildCommand: (args) => ({ cmd: 'katana', args: args || ['-u'] }),
  },
};

export function getToolInfo(name) {
  return TOOL_REGISTRY[name] || null;
}

export function listTools(category = null) {
  const tools = Object.entries(TOOL_REGISTRY);
  if (category) {
    return tools.filter(([, info]) => info.category === category).map(([name]) => name);
  }
  return tools.map(([name]) => name);
}

export function getToolsByCategory() {
  const allTools = { ...TOOL_REGISTRY, ...loadCustomTools() };
  const result = {};
  for (const [name, info] of Object.entries(allTools)) {
    const cat = info.category || 'custom';
    if (!result[cat]) result[cat] = [];
    result[cat].push(name);
  }
  return result;
}

// Load custom tools added by AI evolution engine
export function loadCustomTools() {
  try {
    if (!existsSync(CUSTOM_TOOLS_FILE)) return {};
    const custom = JSON.parse(readFileSync(CUSTOM_TOOLS_FILE, 'utf-8'));
    const tools = {};
    for (const [name, def] of Object.entries(custom)) {
      tools[name] = {
        category: def.category || 'custom',
        description: def.description || '',
        installCmd: def.installCmd || '',
        sudoRequired: def.sudoRequired || false,
        buildCommand: (args) => {
          const cmd = def.commandTemplate || name;
          return { cmd, args: args || [] };
        },
        isCustom: true,
      };
    }
    return tools;
  } catch {
    return {};
  }
}

// Dynamically add a tool to the in-memory registry
export function addToolDynamic(name, toolDef) {
  TOOL_REGISTRY[name] = toolDef;
}

// Get tool info from both built-in and custom registries
export function getToolInfoFull(name) {
  const builtin = TOOL_REGISTRY[name];
  if (builtin) return builtin;
  const custom = loadCustomTools();
  return custom[name] || null;
}
