#!/bin/bash
# ==============================================================================
# NEXUS POS - Automated Contabo VPS Deployment Script
# Supports: Ubuntu 20.04 / 22.04 / 24.04 LTS, Debian 11 / 12
# Usage:    chmod +x deploy_vps.sh && ./deploy_vps.sh [optional-domain.com]
# ==============================================================================

set -euo pipefail

DOMAIN="${1:-nexuspos.co.tz}"
APP_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$APP_DIR"

RED='\033[0;31m'
GREEN='\033[0;32m'
BLUE='\033[0;34m'
YELLOW='\033[1;33m'
NC='\033[0m'

# Helper for sudo when running as non-root or root
SUDO=""
if [ "$(id -u)" -ne 0 ]; then
    SUDO="sudo"
fi

echo -e "${BLUE}=================================================================${NC}"
echo -e "${GREEN}🚀 INAANZA KUANDAA CONTABO VPS KWA AJILI YA NEXUS POS...${NC}"
echo -e "${BLUE}=================================================================${NC}"

# 0. Ensure 2GB Swap on VPS (prevents Vite/esbuild out-of-memory during build)
if [ "$(swapon --show | wc -l)" -eq 0 ] && [ ! -f /swapfile ]; then
    echo -e "\n${YELLOW}[0/7] Inatengeneza 2GB Swap memory kwa uimara wa build...${NC}"
    $SUDO fallocate -l 2G /swapfile || $SUDO dd if=/dev/zero of=/swapfile bs=1M count=2048
    $SUDO chmod 600 /swapfile
    $SUDO mkswap /swapfile
    $SUDO swapon /swapfile
    if ! grep -q '/swapfile' /etc/fstab; then
        echo '/swapfile none swap sw 0 0' | $SUDO tee -a /etc/fstab >/dev/null
    fi
fi

# 1. Update OS & Install Required Packages (Nginx, Certbot, UFW, MySQL)
echo -e "\n${YELLOW}[1/7] Inasasisha Ubuntu/Debian na kusakinisha Nginx, MySQL, Certbot, UFW...${NC}"
$SUDO apt-get update -y
DEBIAN_FRONTEND=noninteractive $SUDO apt-get install -y \
    curl wget git unzip build-essential openssl \
    nginx certbot python3-certbot-nginx ufw cron
if ! DEBIAN_FRONTEND=noninteractive $SUDO apt-get install -y mysql-server; then
    DEBIAN_FRONTEND=noninteractive $SUDO apt-get install -y default-mysql-server
fi

# 2. Install Node.js 20 LTS
echo -e "\n${YELLOW}[2/7] Inahakikisha Node.js 20 LTS ipo tayari...${NC}"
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
echo -e "Node.js: $(node -v) | NPM: $(npm -v)"

# 3. Install PM2 Globally
echo -e "\n${YELLOW}[3/7] Inasakinisha PM2 Process Manager...${NC}"
$SUDO npm install -g pm2

# 4. Configure MySQL Database, Production Tuning & .env Secrets
echo -e "\n${YELLOW}[4/7] Inasanidi MySQL Database, tuning ya Contabo na faili la .env...${NC}"
if [ -f /etc/init.d/mysql ] || [ -f /lib/systemd/system/mysql.service ] || [ -f /usr/lib/systemd/system/mysql.service ]; then
    DB_SERVICE="mysql"
elif [ -f /etc/init.d/mariadb ] || [ -f /lib/systemd/system/mariadb.service ] || [ -f /usr/lib/systemd/system/mariadb.service ]; then
    DB_SERVICE="mariadb"
else
    DB_SERVICE="mysql"
fi
$SUDO systemctl enable --now "$DB_SERVICE"

# Calculate safe InnoDB buffer pool (~25% of RAM, clamped 128M..1024M)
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

if [ ! -f .env ]; then
    if [ -f .env.example ]; then
        cp .env.example .env
    else
        touch .env
    fi
    if [ -f /root/.nexus_pos_mysql.env ]; then
        while IFS='=' read -r k v; do
            [ -n "$k" ] && sed -i "s|^${k}=.*|${k}=${v}|" .env || true
        done < /root/.nexus_pos_mysql.env
    fi
fi

get_env_val() {
    grep -E "^$1=" .env | tail -n1 | cut -d'=' -f2- | tr -d '\r"' || true
}

set_env_val() {
    local key="$1"
    local val="$2"
    if grep -qE "^${key}=" .env; then
        sed -i "s|^${key}=.*|${key}=${val}|" .env
    else
        echo "${key}=${val}" >> .env
    fi
}

SESSION_SEC=$(get_env_val "SESSION_SECRET")
if [ -z "$SESSION_SEC" ]; then
    SESSION_SEC=$(openssl rand -hex 32)
    set_env_val "SESSION_SECRET" "$SESSION_SEC"
fi

MYSQL_DB=$(get_env_val "MYSQL_DATABASE")
MYSQL_DB="${MYSQL_DB:-nexus_pos}"
MYSQL_USR=$(get_env_val "MYSQL_USER")
if [ -z "$MYSQL_USR" ] || [ "$MYSQL_USR" = "root" ]; then
    MYSQL_USR="nexus_pos"
fi
MYSQL_PWD_VAL=$(get_env_val "MYSQL_PASSWORD")
if [ -z "$MYSQL_PWD_VAL" ]; then
    MYSQL_PWD_VAL=$(openssl rand -hex 16)
fi

set_env_val "NODE_ENV" "production"
set_env_val "PORT" "3000"
set_env_val "MYSQL_HOST" "127.0.0.1"
set_env_val "MYSQL_PORT" "3306"
set_env_val "MYSQL_USER" "$MYSQL_USR"
set_env_val "MYSQL_PASSWORD" "$MYSQL_PWD_VAL"
set_env_val "MYSQL_DATABASE" "$MYSQL_DB"

if [ -n "$DOMAIN" ]; then
    set_env_val "APP_URL" "https://${DOMAIN}"
fi

chmod 600 .env

# Create MySQL database and user safely on Contabo Ubuntu/Debian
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

# Verify application DB user connection
MYSQL_PWD="$MYSQL_PWD_VAL" mysql -h 127.0.0.1 -P 3306 -u "$MYSQL_USR" "$MYSQL_DB" -e "SELECT 1 AS mysql_ready;" >/dev/null
echo -e "${GREEN}✔ Muunganisho wa MySQL (${MYSQL_USR}@127.0.0.1/${MYSQL_DB}) umethibitishwa!${NC}"

cat > mysql_config.json <<EOF
{
  "host": "127.0.0.1",
  "port": 3306,
  "user": "${MYSQL_USR}",
  "password": "${MYSQL_PWD_VAL}",
  "database": "${MYSQL_DB}"
}
EOF
chmod 600 mysql_config.json

# Register automated daily MySQL backup at 02:30 AM (14-day retention)
chmod +x "${APP_DIR}/backup_mysql.sh"
mkdir -p "${APP_DIR}/backups"
CRON_JOB="30 2 * * * ${APP_DIR}/backup_mysql.sh >> ${APP_DIR}/logs/mysql_backup.log 2>&1"
((crontab -l 2>/dev/null || true) | grep -Fv "${APP_DIR}/backup_mysql.sh" || true; echo "$CRON_JOB") | crontab -

# 5. Create runtime directories, install dependencies & build production bundle
echo -e "\n${YELLOW}[5/7] Inatengeneza mafolda ya mfumo na kujenga production bundle...${NC}"
mkdir -p logs backups tenants public/uploads public/reports
NODE_OPTIONS="${NODE_OPTIONS:-} --dns-result-order=ipv4first" npm ci --include=dev --no-audit --no-fund || \
NODE_OPTIONS="${NODE_OPTIONS:-} --dns-result-order=ipv4first" npm install --include=dev --legacy-peer-deps --no-audit --no-fund --fetch-retries=5 --fetch-retry-mintimeout=20000 --fetch-retry-maxtimeout=120000
npm run build

# 6. Configure Nginx Reverse Proxy & Firewall (UFW)
echo -e "\n${YELLOW}[6/7] Inasanidi Nginx Reverse Proxy na Firewall (UFW)...${NC}"
$SUDO cp nginx-pos.conf /etc/nginx/sites-available/nexus-pos
if [ -n "$DOMAIN" ]; then
    $SUDO sed -i -E "s|server_name .*;|server_name ${DOMAIN} www.${DOMAIN};|g" /etc/nginx/sites-available/nexus-pos
fi
$SUDO rm -f /etc/nginx/sites-enabled/default
$SUDO ln -sf /etc/nginx/sites-available/nexus-pos /etc/nginx/sites-enabled/nexus-pos
$SUDO nginx -t
$SUDO systemctl enable --now nginx
$SUDO systemctl reload nginx

$SUDO ufw allow 22/tcp || true
$SUDO ufw allow 80/tcp || true
$SUDO ufw allow 443/tcp || true
$SUDO ufw --force enable || true

# 7. Start / Restart Application via PM2
echo -e "\n${YELLOW}[7/7] Inawasha Nexus POS masaa 24/7 kupitia PM2...${NC}"
pm2 delete nexus-pos >/dev/null 2>&1 || true
pm2 start ecosystem.config.cjs --update-env
pm2 save
$SUDO env PATH="$PATH:/usr/bin" pm2 startup systemd -u "$(whoami)" --hp "$HOME" || true

SERVER_IP=$(curl -s --max-time 5 ifconfig.me || hostname -I | awk '{print $1}')

echo -e "\n${BLUE}=================================================================${NC}"
echo -e "${GREEN}✅ HONGERA! NEXUS POS IKO TAYARI KWENYE CONTABO VPS!${NC}"
echo -e "${BLUE}=================================================================${NC}"
echo -e "Anwani ya IP ya VPS:         http://${SERVER_IP}"
echo -e "Ukaguzi wa Afya (Health):     http://${SERVER_IP}/api/health"
if [ -n "$DOMAIN" ]; then
    echo -e "Domain yako:                  https://${DOMAIN} (http://${DOMAIN})"
    echo -e "Washa SSL (HTTPS) sasa kwa:   sudo certbot --nginx -d ${DOMAIN} -d www.${DOMAIN}"
else
    echo -e "Washa Domain & SSL baadaye:   Badilisha 'server_name _;' kwenye"
    echo -e "                              /etc/nginx/sites-available/nexus-pos"
    echo -e "                              kisha run: sudo certbot --nginx -d domainyako.com"
fi
echo -e "Faili la siri & DB config:    ${APP_DIR}/.env"
echo -e "Amri za PM2:                  pm2 status | pm2 logs nexus-pos"
echo -e "${BLUE}=================================================================${NC}"
