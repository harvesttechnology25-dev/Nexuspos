#!/bin/bash
# ==============================================================================
# NEXUS POS - Safe Contabo VPS Update Script
# Automatically backs up MySQL + runtime config/data BEFORE pulling & rebuilding
# Usage: chmod +x update_vps.sh && ./update_vps.sh
# ==============================================================================

set -euo pipefail
export PATH="/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin:${PATH:-}"

APP_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$APP_DIR"

TIMESTAMP="$(date +%Y-%m-%d_%H%M%S)"
mkdir -p "${APP_DIR}/backups"

# 1. Check GitHub first (avoid redundant backups if there are no new updates)
if [ -d .git ]; then
    git config core.fileMode false 2>/dev/null || true
    CURRENT_BRANCH="$(git rev-parse --abbrev-ref HEAD)"
    git fetch origin "$CURRENT_BRANCH"
    LOCAL_HASH="$(git rev-parse HEAD)"
    REMOTE_HASH="$(git rev-parse "origin/${CURRENT_BRANCH}")"
    if [ "$LOCAL_HASH" = "$REMOTE_HASH" ] && [ "${FORCE_REBUILD:-0}" != "1" ]; then
        echo "✅ Hakuna update mpya GitHub kwa sasa."
        exit 0
    fi
fi

# 2. Automatic Pre-Update Backup (MySQL + runtime configs/JSON/tenants) BEFORE applying update
echo "💾 [1/4] Inachukua backup ya moja kwa moja kabla ya update..."
if [ -f "${APP_DIR}/backup_mysql.sh" ]; then
    chmod +x "${APP_DIR}/backup_mysql.sh" 2>/dev/null || true
    bash "${APP_DIR}/backup_mysql.sh"
fi

RUNTIME_FILES=()
for f in .env mysql_config.json nexus_settings.json dalipay_transactions.json visitor_analytics.json .session_secret db_*.json; do
    if [ -e "$f" ]; then
        RUNTIME_FILES+=("$f")
    fi
done
if [ -d tenants ] && [ "$(ls -A tenants 2>/dev/null || true)" != "" ]; then
    RUNTIME_FILES+=("tenants")
fi
if [ "${#RUNTIME_FILES[@]}" -gt 0 ]; then
    RUNTIME_TAR="${APP_DIR}/backups/runtime_${TIMESTAMP}.tar.gz"
    tar -czf "$RUNTIME_TAR" "${RUNTIME_FILES[@]}"
    chmod 600 "$RUNTIME_TAR"
    find "${APP_DIR}/backups" -name "runtime_*.tar.gz" -type f -mtime +14 -delete
    echo "✅ Backup ya mipangilio/runtime imehifadhiwa: ${RUNTIME_TAR}"
fi

# 3. Pull latest code safely from GitHub (never touches ignored data files)
echo "🔄 [2/4] Inavuta mabadiliko mapya kutoka GitHub..."
if [ -d .git ]; then
    if ! git diff --quiet || ! git diff --cached --quiet; then
        echo "ℹ️  Inahifadhi mabadiliko ya muda ya code (git stash) kabla ya pull..."
        git stash push -m "auto-pre-update-${TIMESTAMP}" >/dev/null || true
    fi
    git pull --ff-only origin "$CURRENT_BRANCH"
    chmod +x "${APP_DIR}"/*.sh 2>/dev/null || true
fi

# 3. Install dependencies & build with rollback protection for dist/
echo "📦 [3/4] Inasasisha dependencies na kujenga production bundle..."
NODE_OPTIONS="${NODE_OPTIONS:-} --dns-result-order=ipv4first" npm ci --include=dev --no-audit --no-fund || \
NODE_OPTIONS="${NODE_OPTIONS:-} --dns-result-order=ipv4first" npm install --include=dev --legacy-peer-deps --no-audit --no-fund --fetch-retries=5 --fetch-retry-mintimeout=20000 --fetch-retry-maxtimeout=120000

rm -rf "${APP_DIR}/dist.bak"
if [ -d "${APP_DIR}/dist" ]; then
    cp -a "${APP_DIR}/dist" "${APP_DIR}/dist.bak"
fi

if ! npm run build; then
    echo "❌ Build imeshindikana! Inarejesha toleo la awali (dist.bak) ili mfumo usisimame..."
    if [ -d "${APP_DIR}/dist.bak" ]; then
        rm -rf "${APP_DIR}/dist"
        mv "${APP_DIR}/dist.bak" "${APP_DIR}/dist"
    fi
    exit 1
fi
rm -rf "${APP_DIR}/dist.bak"

# 4. Zero-downtime PM2 reload
echo "🚀 [4/4] Inaanzisha upya Nexus POS kupitia PM2..."
pm2 reload ecosystem.config.cjs --update-env
pm2 save

echo "✅ Mfumo umesasishwa kikamilifu kutoka GitHub na backup ipo salama! Kagua: pm2 status"

