#!/usr/bin/env bash
# Script de sauvegarde planifiée PrésenceQR (P1-D04, RC-39)
# Usage : sudo ./ops/backup.sh [REPERTOIRE_BACKUP] [DESTINATION_DISTANTE]
set -euo pipefail

APP_DIR="/opt/presenceqr"
BACKUP_DIR="${1:-/var/backups/presenceqr}"
REMOTE_DEST="${2:-}"
TIMESTAMP="$(date -u +%Y%m%dT%H%M%SZ)"
ARCHIVE_NAME="presenceqr_backup_${TIMESTAMP}.tar.gz"
TMP_STAGE="$(mktemp -d)"

mkdir -p "$BACKUP_DIR"

START_EPOCH=$(date +%s)
echo "[$TIMESTAMP] Début de la sauvegarde PrésenceQR..."

# Arrêt bref du service pour garantir la cohérence SQLite (WAL)
systemctl stop presenceqr.service || true

cp -a "${APP_DIR}/pb_data" "${TMP_STAGE}/pb_data"
if [ -d "${APP_DIR}/ml/model" ]; then
  mkdir -p "${TMP_STAGE}/ml"
  cp -a "${APP_DIR}/ml/model" "${TMP_STAGE}/ml/model"
fi

systemctl start presenceqr.service || true

tar -czf "${BACKUP_DIR}/${ARCHIVE_NAME}" -C "${TMP_STAGE}" .
rm -rf "${TMP_STAGE}"

# Rétention locale : conservation de 14 jours
find "$BACKUP_DIR" -name "presenceqr_backup_*.tar.gz" -type f -mtime +14 -delete

# Copie hors machine si configurée (ex: user@192.168.1.50:/srv/backups/presenceqr/)
if [ -n "$REMOTE_DEST" ]; then
  scp -o BatchMode=yes "${BACKUP_DIR}/${ARCHIVE_NAME}" "${REMOTE_DEST}"
  echo "Copie hors machine envoyée vers ${REMOTE_DEST}"
fi

END_EPOCH=$(date +%s)
echo "Sauvegarde terminée : ${BACKUP_DIR}/${ARCHIVE_NAME} (durée : $((END_EPOCH - START_EPOCH))s)"
