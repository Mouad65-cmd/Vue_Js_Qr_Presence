# Procédure d'installation sur machine vierge (Linux, 1 page — P1-D01)

## Prérequis figés
- OS : Linux (Debian/Ubuntu) avec `systemd`, `ufw`, `curl`, `unzip`, Node.js `v22+` (pour le build initial hors prod ou sur poste de préparation).
- Composants applicatifs : PocketBase `v0.40.6` (`linux_amd64`), application Vue compilée (`pb_public/`), modèle IA (`ml/model/attendance-risk-model.json`).

## 1. Compte système non privilégié et arborescence (P1-D06)
```bash
sudo useradd --system --home /opt/presenceqr --shell /usr/sbin/nologin presenceqr
sudo mkdir -p /opt/presenceqr/pb_data
```
Copier l'archive du dépôt (`pb_hooks/`, `pb_migrations/`, `pb_public/`, `ml/model/`, `ops/`) et le binaire `pocketbase` v0.40.6 dans `/opt/presenceqr/` :
```bash
sudo chown -R presenceqr:presenceqr /opt/presenceqr
sudo chmod 700 /opt/presenceqr/pb_data
```

## 2. Migrations, premier exploitant et premier administrateur métier (P1-F03)
```bash
cd /opt/presenceqr
sudo -u presenceqr ./pocketbase migrate up --dir=/opt/presenceqr/pb_data --migrationsDir=/opt/presenceqr/pb_migrations --hooksDir=/opt/presenceqr/pb_hooks
sudo -u presenceqr ./pocketbase superuser upsert exploitant@ecole.local "MOT_DE_PASSE_EXPLOITANT" --dir=/opt/presenceqr/pb_data
```
Désignation du premier administrateur métier (compte applicatif distinct de l'exploitant) :
- Sur machine de préparation ou en local via l'API superuser temporairement ou `node ops/seed-demo.mjs` (en recette) ou `curl` vers `_superusers` sur `127.0.0.1:8090` après démarrage pour créer le premier compte `users` avec `role: "admin"`, `active: true`, `mustChangePassword: true`.

## 3. Démarrage automatique systemd et pare-feu (P1-D02, P1-D06)
```bash
sudo cp /opt/presenceqr/ops/presenceqr.service /etc/systemd/system/presenceqr.service
sudo systemctl daemon-reload
sudo systemctl enable --now presenceqr.service
sudo ufw allow from 192.168.0.0/16 to any port 8090 proto tcp
sudo ufw enable
```

## 4. Vérification réseau (P1-D03, P1-D09)
- Vérifier le service local : `./ops/healthcheck.sh http://127.0.0.1:8090/api/presence/health`
- Depuis un téléphone connecté au Wi-Fi de l'école, ouvrir `http://<IP_SERVEUR>:8090`.
- Si l'adresse IP du serveur change : aucune recompilation n'est nécessaire (le frontend utilise `window.location.origin`), il suffit d'informer les utilisateurs de la nouvelle IP ; les QR codes générés ensuite utilisent automatiquement la nouvelle IP.
