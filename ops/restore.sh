#!/usr/bin/env bash
# Script de restauration PrésenceQR sur une machine cible (P1-D04, RC-39)
# Usage : sudo ./ops/restore.sh /chemin/vers/presenceqr_backup_XXX.tar.gz
set -euo pipefail

if [ $# -lt 1 ]; then
  echo "Usage: $0 <archive.tar.gz>" >&2
  exit 1
fi

ARCHIVE="$1"
APP_DIR="/opt/presenceqr"
START_EPOCH=$(date +%s)

if [ ! -f "$ARCHIVE" ]; then
  echo "Archive introuvable : $ARCHIVE" >&2
  exit 1
fi

echo "Arrêt du service..."
systemctl stop presenceqr.service || true

if [ -d "${APP_DIR}/pb_data" ]; then
  mv "${APP_DIR}/pb_data" "${APP_DIR}/pb_data.pre_restore.$(date +%s)"
fi

tar -xzf "$ARCHIVE" -C "$APP_DIR"
chown -R presenceqr:presenceqr "${APP_DIR}/pb_data"
chmod 700 "${APP_DIR}/pb_data"

echo "Redémarrage du service..."
systemctl start presenceqr.service
sleep 2

curl -fsS "http://127.0.0.1:8090/api/presence/health"
echo ""
END_EPOCH=$(date +%s)
echo "Restauration réussie et vérifiée en $((END_EPOCH - START_EPOCH))s."
