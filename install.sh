#!/usr/bin/env bash
# Specter AI - Installation Script
set -e

GREEN='\033[0;32m'
CYAN='\033[0;36m'
RED='\033[0;31m'
YELLOW='\033[1;33m'
NC='\033[0m'

echo ""
echo -e "${RED}  ███████╗██████╗ ███████╗ ██████╗████████╗███████╗██████╗ ${NC}"
echo -e "${RED}  ██╔════╝██╔══██╗██╔════╝██╔════╝╚══██╔══╝██╔════╝██╔══██╗${NC}"
echo -e "${RED}  ███████╗██████╔╝█████╗  ██║        ██║   █████╗  ██████╔╝${NC}"
echo -e "${RED}  ╚════██║██╔═══╝ ██╔══╝  ██║        ██║   ██╔══╝  ██╔══██╗${NC}"
echo -e "${RED}  ███████║██║     ███████╗╚██████╗   ██║   ███████╗██║  ██║${NC}"
echo -e "${RED}  ╚══════╝╚═╝     ╚══════╝ ╚═════╝   ╚═╝   ╚══════╝╚═╝  ╚═╝${NC}"
echo ""
echo -e "${CYAN}  Autonomous AI Penetration Testing Agent${NC}"
echo ""

# Check Node.js version
NODE_VERSION=$(node --version 2>/dev/null | sed 's/v//' | cut -d. -f1)
if [ -z "$NODE_VERSION" ] || [ "$NODE_VERSION" -lt 20 ]; then
    echo -e "${RED}[ERROR] Node.js 20+ is required. Current: $(node --version 2>/dev/null || echo 'not found')${NC}"
    echo "Install via: https://nodejs.org or nvm"
    exit 1
fi
echo -e "${GREEN}[✓] Node.js $(node --version) detected${NC}"

# Install npm dependencies
echo -e "${CYAN}[*] Installing npm dependencies...${NC}"
npm install --no-fund --no-audit

echo -e "${GREEN}[✓] Dependencies installed${NC}"

# Install Playwright browsers (optional, for screenshots)
echo -e "${CYAN}[*] Installing Playwright browsers (for screenshot feature)...${NC}"
npx playwright install chromium --with-deps 2>/dev/null || echo -e "${YELLOW}[!] Playwright install skipped (optional)${NC}"

# Create ~/.specter directory
SPECTER_DIR="$HOME/.specter"
mkdir -p "$SPECTER_DIR/db" "$SPECTER_DIR/screenshots" "$SPECTER_DIR/exploits" "$SPECTER_DIR/reports" "$SPECTER_DIR/traffic" "$SPECTER_DIR/scripts"
echo -e "${GREEN}[✓] Created ~/.specter directories${NC}"

# npm link (install globally as `specter` command)
echo -e "${CYAN}[*] Installing specter globally (npm link)...${NC}"
if npm link 2>/dev/null; then
    echo -e "${GREEN}[✓] specter command installed globally${NC}"
else
    echo -e "${YELLOW}[!] Global install failed (permission issue). Try: sudo npm link${NC}"
    echo -e "${YELLOW}[!] Or run directly: node src/cli.js${NC}"
fi

echo ""
echo -e "${GREEN}╔══════════════════════════════════════════╗${NC}"
echo -e "${GREEN}║       SPECTER INSTALLED SUCCESSFULLY     ║${NC}"
echo -e "${GREEN}╚══════════════════════════════════════════╝${NC}"
echo ""
echo -e "  ${CYAN}Next steps:${NC}"
echo -e "  1. Launch:  ${YELLOW}specter${NC}"
echo -e "     (Guided wizard — no commands to memorize)"
echo -e ""
echo -e "  ${CYAN}Or run directly:${NC}"
echo -e "  ${YELLOW}specter run --target <ip/url/file.apk> --i-have-permission${NC}"
echo ""
echo -e "${RED}  ⚠  Use only on systems you have written authorization to test.${NC}"
echo ""
