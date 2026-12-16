#!/bin/bash
# ==============================================================================
# NEXUS POS - Contabo VPS MySQL Backup & Restore Script
# Backup:  ./backup_mysql.sh
# Restore: ./backup_mysql.sh --restore backups/nexus_pos_YYYY-MM-DD_HHMMSS.sql.gz
# ==============================================================================

set -euo pipefail

APP_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$APP_DIR"

BACKUP_DIR="${APP_DIR}/backups"
RETENTION_DAYS="${BACKUP_RETENTION_DAYS:-14}"
mkdir -p "$BACKUP_DIR"

get_env_val() {
    if [ -f .env ]; then
        grep -E "^$1=" .env | tail -n1 | cut -d'=' -f2- | tr -d '\r"' || true
    fi
}

MYSQL_HOST="$(get_env_val MYSQL_HOST)"
MYSQL_PORT="$(get_env_val MYSQL_PORT)"
MYSQL_USER="$(get_env_val MYSQL_USER)"
MYSQL_PASSWORD="$(get_env_val MYSQL_PASSWORD)"
MYSQL_DATABASE="$(get_env_val MYSQL_DATABASE)"

MYSQL_HOST="${MYSQL_HOST:-127.0.0.1}"
MYSQL_PORT="${MYSQL_PORT:-3306}"
MYSQL_USER="${MYSQL_USER:-nexus_pos}"
MYSQL_DATABASE="${MYSQL_DATABASE:-nexus_pos}"

if [ -n "$MYSQL_PASSWORD" ]; then
    export MYSQL_PWD="$MYSQL_PASSWORD"
fi

if [ "${1:-}" = "--restore" ]; then
    RESTORE_FILE="${2:-}"
    if [ -z "$RESTORE_FILE" ] || [ ! -f "$RESTORE_FILE" ]; then
        echo "❌ Tafadhali weka njia sahihi ya faili la backup (.sql au .sql.gz)."
        echo "Mfano: ./backup_mysql.sh --restore backups/nexus_pos_2026-01-01_023000.sql.gz"
        exit 1
    fi

    echo "🔄 Inarejesha MySQL database '${MYSQL_DATABASE}' kutoka '${RESTORE_FILE}'..."
    if [[ "$RESTORE_FILE" == *.gz ]]; then
        gunzip -c "$RESTORE_FILE" | mysql -h "$MYSQL_HOST" -P "$MYSQL_PORT" -u "$MYSQL_USER" "$MYSQL_DATABASE"
    else
        mysql -h "$MYSQL_HOST" -P "$MYSQL_PORT" -u "$MYSQL_USER" "$MYSQL_DATABASE" < "$RESTORE_FILE"
    fi
    echo "✅ Database imerejeshwa kikamilifu!"
    exit 0
fi

TIMESTAMP="$(date +%Y-%m-%d_%H%M%S)"
OUT_FILE="${BACKUP_DIR}/${MYSQL_DATABASE}_${TIMESTAMP}.sql.gz"

echo "💾 Inachukua backup ya MySQL '${MYSQL_DATABASE}'..."
mysqldump \
    -h "$MYSQL_HOST" \
    -P "$MYSQL_PORT" \
    -u "$MYSQL_USER" \
    --no-tablespaces \
    --single-transaction \
    --quick \
    --routines \
    --triggers \
    --hex-blob \
    --default-character-set=utf8mb4 \
    "$MYSQL_DATABASE" | gzip -9 > "$OUT_FILE"

chmod 600 "$OUT_FILE"
find "$BACKUP_DIR" -name "${MYSQL_DATABASE}_*.sql.gz" -type f -mtime +"$RETENTION_DAYS" -delete

echo "✅ Backup imehifadhiwa: ${OUT_FILE} (Retention: siku ${RETENTION_DAYS})"
