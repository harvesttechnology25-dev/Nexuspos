#!/bin/bash
# ==============================================================================
# NEXUS POS - Quick Contabo VPS Update Script (Pull from GitHub + Zero-Downtime Reload)
# Usage: chmod +x update_vps.sh && ./update_vps.sh
# ==============================================================================

set -euo pipefail

APP_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$APP_DIR"

echo "🔄 Inavuta mabadiliko mapya kutoka GitHub..."

if [ -d .git ]; then
    CURRENT_BRANCH="$(git rev-parse --abbrev-ref HEAD)"
    git fetch origin "$CURRENT_BRANCH"
    git pull --ff-only origin "$CURRENT_BRANCH"
fi

echo "📦 Inasasisha dependencies na kujenga production bundle..."
npm ci --include=dev || npm install --include=dev
npm run build

echo "🚀 Inaanzisha upya Nexus POS kupitia PM2..."
pm2 reload ecosystem.config.cjs --update-env
pm2 save

echo "✅ Mfumo umesasishwa kikamilifu kutoka GitHub! Kagua hali kwa: pm2 status"
