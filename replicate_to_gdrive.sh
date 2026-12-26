#!/bin/bash
# ==============================================================================
# NEXUS POS - 24/7 Google Drive Near-Real-Time Replication Script (rclone)
# Runs unattended on Contabo VPS via cron (every 5-15 mins) — no browser needed!
#
# Usage:
#   chmod +x replicate_to_gdrive.sh
#   ./replicate_to_gdrive.sh --setup      # Install rclone (if missing) & cron job
#   ./replicate_to_gdrive.sh              # Run replication cycle (for cron)
#   ./replicate_to_gdrive.sh --force-db   # Force fresh MySQL dump + sync right now
#   ./replicate_to_gdrive.sh --status     # Check remote, cron & last sync log
# ==============================================================================

set -euo pipefail
export PATH="/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin:${PATH:-}"

APP_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$APP_DIR"

get_env_val() {
    if [ -f "${APP_DIR}/.env" ]; then
        grep -E "^$1=" "${APP_DIR}/.env" | tail -n1 | cut -d'=' -f2- | tr -d '\r"' || true
    fi
}

REMOTE_NAME="${GDRIVE_RCLONE_REMOTE:-$(get_env_val GDRIVE_RCLONE_REMOTE)}"
REMOTE_FOLDER="${GDRIVE_REMOTE_FOLDER:-$(get_env_val GDRIVE_REMOTE_FOLDER)}"
DB_INTERVAL_MINS="${GDRIVE_MYSQL_DUMP_INTERVAL_MINS:-$(get_env_val GDRIVE_MYSQL_DUMP_INTERVAL_MINS)}"
CRON_INTERVAL_MINS="${GDRIVE_CRON_INTERVAL_MINS:-$(get_env_val GDRIVE_CRON_INTERVAL_MINS)}"

REMOTE_NAME="${REMOTE_NAME:-gdrive}"
REMOTE_FOLDER="${REMOTE_FOLDER:-NexusPOS_Replication}"
DB_INTERVAL_MINS="${DB_INTERVAL_MINS:-30}"
CRON_INTERVAL_MINS="${CRON_INTERVAL_MINS:-5}"

REMOTE_BASE="${REMOTE_NAME}:${REMOTE_FOLDER}"
BACKUP_DIR="${APP_DIR}/backups"
LOG_FILE="${APP_DIR}/logs/gdrive_replication.log"
STAMP_FILE="${BACKUP_DIR}/.last_gdrive_db_dump"
LOCK_FILE="/tmp/nexus_gdrive_replicate.lock"
LATEST_DB_FILE="${BACKUP_DIR}/nexus_pos_latest.sql.gz"

mkdir -p "$BACKUP_DIR" "$(dirname "$LOG_FILE")"

log_msg() {
    local ts
    ts="$(date '+%Y-%m-%d %H:%M:%S')"
    echo "[$ts] $*" | tee -a "$LOG_FILE"
}

check_rclone() {
    if ! command -v rclone >/dev/null 2>&1; then
        echo "❌ rclone haijapatikana. Endesha: ./replicate_to_gdrive.sh --setup"
        exit 1
    fi
}

check_remote_configured() {
    if ! rclone listremotes 2>/dev/null | grep -qx "${REMOTE_NAME}:"; then
        echo "❌ Remote ya rclone '${REMOTE_NAME}:' haijasanidiwa bado."
        echo "   Endesha: rclone config   (au soma GDRIVE_REPLICATION_GUIDE.md)"
        exit 1
    fi
}

install_cron_job() {
    local cron_cmd="*/${CRON_INTERVAL_MINS} * * * * ${APP_DIR}/replicate_to_gdrive.sh >> ${LOG_FILE} 2>&1"
    local existing
    existing="$(crontab -l 2>/dev/null || true)"
    if echo "$existing" | grep -Fq "${APP_DIR}/replicate_to_gdrive.sh"; then
        echo "ℹ️  Cron job ya replication tayari ipo."
    else
        (echo "$existing" | grep -v '^$' || true; echo "$cron_cmd") | crontab -
        echo "✅ Cron job imewekwa (kila dakika ${CRON_INTERVAL_MINS}):"
        echo "   $cron_cmd"
    fi
}

ACTION="${1:-run}"

if [ "$ACTION" = "--setup" ]; then
    echo "🔧 Inakagua na kuandaa rclone kwa Google Drive replication..."
    if ! command -v rclone >/dev/null 2>&1; then
        echo "📦 Inasakinisha rclone..."
        curl -fsSL https://rclone.org/install.sh | bash
    else
        echo "✅ rclone tayari ipo: $(rclone version | head -n1)"
    fi

    if ! rclone listremotes 2>/dev/null | grep -qx "${REMOTE_NAME}:"; then
        echo ""
        echo "⚠️  Sasa unganisha akaunti yako ya Google Drive kwa jina '${REMOTE_NAME}':"
        echo "   1. Endesha: rclone config"
        echo "   2. Chagua: n (New remote) -> name: ${REMOTE_NAME} -> storage: drive"
        echo "   3. Client ID/Secret: acha wazi (Enter) -> scope: 1 (Full access)"
        echo "   4. Kwenye VPS isiyo na browser: chagua 'n' kwa auto config, kisha fuata"
        echo "      amri ya 'rclone authorize \"drive\"' kwenye kompyuta yako na bandika token."
        echo "   5. Baada ya kumaliza, endesha tena: ./replicate_to_gdrive.sh --setup"
        exit 0
    fi

    echo "🔗 Inajaribu kuwasiliana na '${REMOTE_BASE}'..."
    rclone mkdir "$REMOTE_BASE"
    echo "✅ Google Drive '${REMOTE_BASE}' imeunganishwa kikamilifu!"
    install_cron_job
    echo "🚀 Inafanya replication ya kwanza sasa hivi..."
    bash "${APP_DIR}/replicate_to_gdrive.sh" --force-db
    exit 0
fi

if [ "$ACTION" = "--status" ]; then
    check_rclone
    echo "=== Hali ya Google Drive Replication ==="
    echo "Remote:            ${REMOTE_BASE}"
    echo "Muda wa DB Dump:   kila dakika ${DB_INTERVAL_MINS}"
    echo "Cron entry:"
    crontab -l 2>/dev/null | grep -F "replicate_to_gdrive.sh" || echo "  (Haijawekwa bado)"
    echo ""
    echo "Remotes zilizopo:"
    rclone listremotes 2>/dev/null || true
    echo ""
    echo "Mistari 15 ya mwisho ya log (${LOG_FILE}):"
    if [ -f "$LOG_FILE" ]; then
        tail -n 15 "$LOG_FILE"
    else
        echo "  (Hakuna log bado)"
    fi
    exit 0
fi

# Prevent overlapping cron runs
exec 9>"$LOCK_FILE"
if ! flock -n 9; then
    exit 0
fi

check_rclone
check_remote_configured

FORCE_DB=0
if [ "$ACTION" = "--force-db" ]; then
    FORCE_DB=1
fi

# Rotate log file gently if it grows over 5MB
if [ -f "$LOG_FILE" ] && [ "$(stat -c%s "$LOG_FILE" 2>/dev/null || echo 0)" -gt 5242880 ]; then
    mv -f "$LOG_FILE" "${LOG_FILE}.old"
fi

RCLONE_FLAGS=(
    --fast-list
    --transfers=4
    --checkers=8
    --contimeout=20s
    --timeout=120s
    --retries=3
    --low-level-retries=5
)

log_msg "🔄 Kuanza replication kwenda ${REMOTE_BASE}..."

# 1. Replicate live tenant JSON partitions (near real-time on every run)
if [ -d "${APP_DIR}/tenants" ]; then
    rclone copy "${APP_DIR}/tenants" "${REMOTE_BASE}/live/tenants" --update "${RCLONE_FLAGS[@]}"
fi

# 2. Replicate product images / uploaded assets
if [ -d "${APP_DIR}/public/uploads" ]; then
    rclone copy "${APP_DIR}/public/uploads" "${REMOTE_BASE}/live/uploads" --update "${RCLONE_FLAGS[@]}"
fi

# 3. Replicate non-secret runtime business/state JSON files (never upload .env or .session_secret)
RUNTIME_STAGE="$(mktemp -d)"
trap 'rm -rf "$RUNTIME_STAGE"' EXIT
HAS_RUNTIME=0
for f in nexus_settings.json dalipay_transactions.json visitor_analytics.json db_*.json; do
    if [ -f "${APP_DIR}/${f}" ]; then
        cp -p "${APP_DIR}/${f}" "${RUNTIME_STAGE}/"
        HAS_RUNTIME=1
    fi
done
if [ "$HAS_RUNTIME" -eq 1 ]; then
    rclone copy "$RUNTIME_STAGE" "${REMOTE_BASE}/live/config" --update "${RCLONE_FLAGS[@]}"
fi

# 4. Periodic MySQL dump + upload (runs immediately if --force-db or interval elapsed)
SHOULD_DUMP=0
NOW_EPOCH="$(date +%s)"
if [ "$FORCE_DB" -eq 1 ] || [ ! -f "$STAMP_FILE" ]; then
    SHOULD_DUMP=1
else
    LAST_EPOCH="$(cat "$STAMP_FILE" 2>/dev/null || echo 0)"
    ELAPSED_MINS=$(( (NOW_EPOCH - LAST_EPOCH) / 60 ))
    if [ "$ELAPSED_MINS" -ge "$DB_INTERVAL_MINS" ]; then
        SHOULD_DUMP=1
    fi
fi

if [ "$SHOULD_DUMP" -eq 1 ] && [ -f "${APP_DIR}/backup_mysql.sh" ]; then
    log_msg "💾 Inachukua MySQL snapshot mpya..."
    chmod +x "${APP_DIR}/backup_mysql.sh" 2>/dev/null || true
    if bash "${APP_DIR}/backup_mysql.sh" >> "$LOG_FILE" 2>&1; then
        echo "$NOW_EPOCH" > "$STAMP_FILE"
        NEWEST_DUMP="$(ls -1t "${BACKUP_DIR}"/*.sql.gz 2>/dev/null | grep -v 'nexus_pos_latest.sql.gz' | head -n1 || true)"
        if [ -n "$NEWEST_DUMP" ] && [ -f "$NEWEST_DUMP" ]; then
            cp -f "$NEWEST_DUMP" "$LATEST_DB_FILE"
            rclone copyto "$NEWEST_DUMP" "${REMOTE_BASE}/latest/nexus_pos_latest.sql.gz" "${RCLONE_FLAGS[@]}"
        fi
    else
        log_msg "⚠️  MySQL backup imeshindikana — angalia mipangilio ya MySQL kwenye .env."
    fi
fi

# 5. Replicate backups directory (excludes internal hidden stamp file)
if [ -d "$BACKUP_DIR" ]; then
    rclone copy "$BACKUP_DIR" "${REMOTE_BASE}/backups" \
        --update \
        --exclude ".*" \
        --exclude "nexus_pos_latest.sql.gz" \
        "${RCLONE_FLAGS[@]}"
fi

log_msg "✅ Replication imekamilika kikamilifu kwenda ${REMOTE_BASE}"
