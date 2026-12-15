#!/bin/bash
# ==============================================================================
# NEXUS POS - Contabo VPS Initial Preparation Script (Run BEFORE git clone)
# Prepares: Swap (2GB), Timezone, UFW Firewall, Fail2Ban, Node.js 20, PM2,
#           MySQL 8 / MariaDB (tuned + DB/User ready), Nginx, Certbot & Git
# Usage:    bash prepare_vps.sh [optional-domain.com]
# ==============================================================================

set -euo pipefail

DOMAIN="${1:-nexuspos.co.tz}"

RED='\033[0;31m'
GREEN='\033[0;32m'
BLUE='\033[0;34m'
YELLOW='\033[1;33m'
NC='\033[0m'

SUDO=""
if [ "$(id -u)" -ne 0 ]; then
    SUDO="sudo"
fi

echo -e "${BLUE}=================================================================${NC}"
echo -e "${GREEN}🛠️  INAANDAA CONTABO VPS YAKO KWA AJILI YA NEXUS POS...${NC}"
echo -e "${BLUE}=================================================================${NC}"

# 1. Timezone & 2GB Swap
echo -e "\n${YELLOW}[1/7] Inaweka saa (Africa/Dar_es_Salaam) na 2GB Swap memory...${NC}"
$SUDO timedatectl set-timezone Africa/Dar_es_Salaam || true

if [ "$(swapon --show | wc -l)" -eq 0 ] && [ ! -f /swapfile ]; then
    $SUDO fallocate -l 2G /swapfile || $SUDO dd if=/dev/zero of=/swapfile bs=1M count=2048
    $SUDO chmod 600 /swapfile
    $SUDO mkswap /swapfile
    $SUDO swapon /swapfile
    if ! grep -q '/swapfile' /etc/fstab; then
        echo '/swapfile none swap sw 0 0' | $SUDO tee -a /etc/fstab >/dev/null
    fi
fi

# 2. Update OS & Install Base Packages
echo -e "\n${YELLOW}[2/7] Inasasisha mfumo na kusakinisha Git, Nginx, Certbot, UFW, Fail2Ban...${NC}"
$SUDO apt-get update -y
DEBIAN_FRONTEND=noninteractive $SUDO apt-get upgrade -y
DEBIAN_FRONTEND=noninteractive $SUDO apt-get install -y \
    curl wget git unzip build-essential openssl dnsutils \
    nginx certbot python3-certbot-nginx ufw fail2ban cron
if ! DEBIAN_FRONTEND=noninteractive $SUDO apt-get install -y mysql-server; then
    DEBIAN_FRONTEND=noninteractive $SUDO apt-get install -y default-mysql-server
fi

# 3. Node.js 20 LTS & PM2
echo -e "\n${YELLOW}[3/7] Inasakinisha Node.js 20 LTS na PM2...${NC}"
NEED_NODE=1
if command -v node >/dev/null 2>&1; then
    NODE_MAJOR=$(node -v | sed 's/v\([0-9]*\).*/\1/')
    if [ "$NODE_MAJOR" -ge 20 ]; then
        NEED_NODE=0
    fi
fi
if [ "$NEED_NODE" -eq 1 ]; then
    curl -fsSL https://deb.nodesource.com/setup_20.x | $SUDO -E bash -
    $SUDO apt-get install -y nodejs
fi
$SUDO npm install -g pm2
echo -e "Node: $(node -v) | NPM: $(npm -v) | PM2: $(pm2 -v)"

# 4. Firewall (UFW) & SSH Brute-Force Protection (Fail2Ban)
echo -e "\n${YELLOW}[4/7] Inafungua ports (22, 80, 443) na kuwasha Fail2Ban...${NC}"
$SUDO ufw allow OpenSSH || $SUDO ufw allow 22/tcp || true
$SUDO ufw allow 80/tcp || true
$SUDO ufw allow 443/tcp || true
$SUDO ufw --force enable || true
$SUDO systemctl enable --now fail2ban || true

# 5. MySQL Production Tuning & Database Setup
echo -e "\n${YELLOW}[5/7] Inasanidi MySQL Server, database 'nexus_pos' na mtumiaji salama...${NC}"
if [ -f /etc/init.d/mysql ] || [ -f /lib/systemd/system/mysql.service ] || [ -f /usr/lib/systemd/system/mysql.service ]; then
    DB_SERVICE="mysql"
elif [ -f /etc/init.d/mariadb ] || [ -f /lib/systemd/system/mariadb.service ] || [ -f /usr/lib/systemd/system/mariadb.service ]; then
    DB_SERVICE="mariadb"
else
    DB_SERVICE="mysql"
fi
$SUDO systemctl enable --now "$DB_SERVICE"

TOTAL_RAM_MB=$(free -m | awk '/^Mem:/{print $2}')
BUFFER_POOL_MB=256
if [ "${TOTAL_RAM_MB:-1024}" -ge 4096 ]; then
    BUFFER_POOL_MB=1024
elif [ "${TOTAL_RAM_MB:-1024}" -ge 2048 ]; then
    BUFFER_POOL_MB=512
fi

MYSQL_CONF_DIR="/etc/mysql/mysql.conf.d"
if [ -d "/etc/mysql/mariadb.conf.d" ] && [ ! -d "/etc/mysql/mysql.conf.d" ]; then
    MYSQL_CONF_DIR="/etc/mysql/mariadb.conf.d"
fi
if [ -d "$MYSQL_CONF_DIR" ]; then
    $SUDO tee "${MYSQL_CONF_DIR}/99-nexus-pos.cnf" >/dev/null <<EOF
[mysqld]
bind-address = 127.0.0.1
max_allowed_packet = 256M
max_connections = 150
character-set-server = utf8mb4
collation-server = utf8mb4_unicode_ci
innodb_buffer_pool_size = ${BUFFER_POOL_MB}M
innodb_flush_log_at_trx_commit = 2
EOF
    $SUDO systemctl restart "$DB_SERVICE"
fi

PRE_ENV="/root/.nexus_pos_mysql.env"
if [ -f "$PRE_ENV" ]; then
    source "$PRE_ENV"
fi
MYSQL_DB="${MYSQL_DATABASE:-nexus_pos}"
MYSQL_USR="${MYSQL_USER:-nexus_pos}"
MYSQL_PWD_VAL="${MYSQL_PASSWORD:-$(openssl rand -hex 16)}"

$SUDO mysql <<EOSQL
CREATE DATABASE IF NOT EXISTS \`${MYSQL_DB}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE USER IF NOT EXISTS '${MYSQL_USR}'@'localhost' IDENTIFIED BY '${MYSQL_PWD_VAL}';
CREATE USER IF NOT EXISTS '${MYSQL_USR}'@'127.0.0.1' IDENTIFIED BY '${MYSQL_PWD_VAL}';
ALTER USER '${MYSQL_USR}'@'localhost' IDENTIFIED BY '${MYSQL_PWD_VAL}';
ALTER USER '${MYSQL_USR}'@'127.0.0.1' IDENTIFIED BY '${MYSQL_PWD_VAL}';
GRANT ALL PRIVILEGES ON \`${MYSQL_DB}\`.* TO '${MYSQL_USR}'@'localhost';
GRANT ALL PRIVILEGES ON \`${MYSQL_DB}\`.* TO '${MYSQL_USR}'@'127.0.0.1';
FLUSH PRIVILEGES;
EOSQL

$SUDO tee "$PRE_ENV" >/dev/null <<EOF
MYSQL_HOST=127.0.0.1
MYSQL_PORT=3306
MYSQL_USER=${MYSQL_USR}
MYSQL_PASSWORD=${MYSQL_PWD_VAL}
MYSQL_DATABASE=${MYSQL_DB}
EOF
$SUDO chmod 600 "$PRE_ENV"

MYSQL_PWD="$MYSQL_PWD_VAL" mysql -h 127.0.0.1 -P 3306 -u "$MYSQL_USR" "$MYSQL_DB" -e "SELECT 1;" >/dev/null
echo -e "${GREEN}✔ MySQL tayari (${MYSQL_USR}@127.0.0.1 / DB: ${MYSQL_DB})${NC}"

# 6. Prepare Empty App Parent Directory (Ready for git clone) & Optional GitHub Deploy Key
echo -e "\n${YELLOW}[6/7] Inaandaa folda /var/www na SSH Deploy Key ya GitHub...${NC}"
$SUDO mkdir -p /var/www
$SUDO chown -R "$(whoami)":"$(whoami)" /var/www
$SUDO systemctl enable --now nginx

if [ ! -f "$HOME/.ssh/id_ed25519" ]; then
    mkdir -p "$HOME/.ssh"
    chmod 700 "$HOME/.ssh"
    ssh-keygen -t ed25519 -N "" -f "$HOME/.ssh/id_ed25519" -C "contabo-vps-nexus-pos" >/dev/null
    ssh-keyscan -H github.com >> "$HOME/.ssh/known_hosts" 2>/dev/null || true
fi

# 7. DNS Check
SERVER_IP=$(curl -s --max-time 5 ifconfig.me || hostname -I | awk '{print $1}')
echo -e "\n${YELLOW}[7/7] Ukaguzi wa IP na Domain DNS...${NC}"
echo -e "IP ya Contabo VPS: ${GREEN}${SERVER_IP}${NC}"
if [ -n "$DOMAIN" ]; then
    DOMAIN_IP=$(dig +short A "$DOMAIN" | tail -n1 || true)
    WWW_IP=$(dig +short A "www.$DOMAIN" | tail -n1 || true)
    if [ "$DOMAIN_IP" = "$SERVER_IP" ]; then
        echo -e "DNS Check (${DOMAIN}): ${GREEN}✔ Sahihi (${DOMAIN_IP})${NC}"
    else
        echo -e "DNS Check (${DOMAIN}): ${YELLOW}⚠️ Bado inaelekeza '${DOMAIN_IP:-hakuna}' badala ya '${SERVER_IP}'. Hakikisha A Record iko sawa.${NC}"
    fi
    if [ "$WWW_IP" = "$SERVER_IP" ]; then
        echo -e "DNS Check (www.${DOMAIN}): ${GREEN}✔ Sahihi (${WWW_IP})${NC}"
    else
        echo -e "DNS Check (www.${DOMAIN}): ${YELLOW}⚠️ A Record ya 'www' bado haijaelekeza '${SERVER_IP}' (sasa: '${WWW_IP:-hakuna}').${NC}"
    fi
fi

echo -e "\n${BLUE}=================================================================${NC}"
echo -e "${GREEN}✅ CONTABO VPS YAKO IKO TAYARI KWA AJILI YA KUVUTA CODE KUTOKA GITHUB!${NC}"
echo -e "${BLUE}=================================================================${NC}"
echo -e "Kama GitHub repo yako ni PRIVATE, ongeza Deploy Key hii kwenye GitHub"
echo -e "(Repo -> Settings -> Deploy keys -> Add deploy key):"
echo -e "${YELLOW}$(cat "$HOME/.ssh/id_ed25519.pub")${NC}"
echo -e "\nHatua inayofuata baada ya kuweka code GitHub (Public Repo):"
echo -e "  git clone https://github.com/harvesttechnology25-dev/Nexuspos.git /var/www/nexus-pos"
echo -e "  cd /var/www/nexus-pos && chmod +x deploy_vps.sh update_vps.sh backup_mysql.sh && ./deploy_vps.sh ${DOMAIN:-nexuspos.co.tz}"
echo -e "${BLUE}=================================================================${NC}"
