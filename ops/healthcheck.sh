#!/usr/bin/env bash
# Surveillance minimale PrésenceQR (P1-D09)
set -euo pipefail

URL="${1:-http://127.0.0.1:8090/api/presence/health}"

echo "=== Vérification HTTP ==="
if curl -fsS --max-time 3 "$URL"; then
  echo ""
  echo "Statut : OK"
else
  echo "Statut : ERREUR — le service ne répond pas sur $URL" >&2
  exit 1
fi

echo "=== État systemd et journaux ==="
echo "Commande journaux : journalctl -u presenceqr.service -n 50 --no-pager"
echo "Journaux PocketBase : /opt/presenceqr/pb_data/auxiliary.db"
