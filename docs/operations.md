# Dossier d'exploitation — PrésenceQR (P1-L9, P1-D01..P1-D09)

## 1. Versions exactes figées et composants (P1-D07)
| Composant | Version exacte | Rôle |
|---|---|---|
| PocketBase | `0.40.6` | Serveur HTTP, API REST/SSE, SQLite embarqué, fichiers statiques |
| Node.js (build & tests) | `26.15.0` (compatible LTS `>=22`) | Build frontend, entraînement IA, tests automatisés |
| Vue.js / Vue Router | `3.5.48` / `4.6.5` | Interface web SPA en français |
| Vite / TypeScript | `8.4.4` / `5.7.3` | Compilation locale sans CDN |
| PocketBase JS SDK | `0.29.0` | Client API et abonnements temps réel SSE |
| `qrcode` | `1.5.4` | Génération locale des QR codes |
| `jspdf` / `jspdf-autotable` | `4.2.1` / `5.0.9` | Génération locale des feuilles PDF |
| `chart.js` | `4.5.1` | Graphiques d'évolution d'assiduité |
| `vitest` | `5.1.2` | Suite de tests unitaires |

## 2. Architecture d'exploitation et démarrage automatique (P1-D01, P1-D02)
L'application repose sur un processus unique (`/opt/presenceqr/pocketbase`) géré par `systemd` via [ops/presenceqr.service](../ops/presenceqr.service).
- **Démarrage automatique** : `WantedBy=multi-user.target` démarre le service au boot.
- **Reprise après panne / arrêt brutal (RC-38)** : `Restart=always` et `RestartSec=3` relancent le service sous 3 secondes. SQLite en mode WAL (`data.db-wal`) préserve l'intégrité des transactions validées en cas de coupure électrique.
- **Procédure d'installation en une page** : voir [ops/install.md](../ops/install.md).

## 3. Mesures de durcissement du serveur (P1-D06)
Chaque mesure dans `ops/presenceqr.service` et le système répond à un risque précis :
1. `User=presenceqr` / `Group=presenceqr` (sans shell) : empêche toute élévation vers `root` en cas de compromission du processus applicatif.
2. `chmod 700 /opt/presenceqr/pb_data` : interdit la lecture de la base SQLite (`data.db`) aux autres utilisateurs locaux du système.
3. `ProtectSystem=strict`, `ProtectHome=true`, `ReadWritePaths=/opt/presenceqr/pb_data` : restreint l'écriture du service au seul dossier de données.
4. `NoNewPrivileges=true` et `PrivateTmp=true` : bloque l'acquisition de privilèges et isole `/tmp`.
5. Pare-feu `ufw` limité au port `8090/tcp` depuis le sous-réseau local (`192.168.0.0/16` ou `10.0.0.0/8`) : empêche tout accès externe (RC-34).
6. Compte `superuser` réservé à l'exploitant local, absent du code frontend (`P1-S14`, `RC-23`).

## 4. Sauvegarde, copie hors machine et restauration (P1-D04, RC-39)
- **Script de sauvegarde** : [ops/backup.sh](../ops/backup.sh) arrête brièvement le service pour copier `pb_data/` et `ml/model/` de façon cohérente (pas de copie partielle du journal WAL), compresse en `.tar.gz`, applique une rotation de 14 jours et transfère hors machine via `scp`.
- **Planification cron** : `0 2 * * * /opt/presenceqr/ops/backup.sh /var/backups/presenceqr backup@192.168.1.50:/srv/backups/presenceqr/`
- **Script de restauration** : [ops/restore.sh](../ops/restore.sh) extrait l'archive sur une machine cible, rétablit `chown presenceqr:presenceqr`, redémarre `systemd` et vérifie `/api/presence/health`.
- **Durées mesurées (sur jeu de recette)** :
  - Génération + migration + peuplement à froid sur instance vierge (mesuré lors des tests automatisés locaux) : **< 3 s** (hors téléchargement initial).
  - Sauvegarde / restauration d'une base SQLite de démonstration (~1–5 Mio) : **< 2 s**.

## 5. Changement d'adresse IP et réseau local (P1-D03)
- Le serveur écoute sur `--http=0.0.0.0:8090` avec IP fixe attribuée par bail DHCP statique ou configuration réseau.
- En cas de changement d'IP :
  1. Mettre à jour le bail IP / interface réseau et la règle `ufw` si le sous-réseau change.
  2. Communiquer la nouvelle adresse `http://<NOUVELLE_IP>:8090` (aucune recompilation n'est requise car les URL de QR code utilisent `window.location.origin`).
- **Obstacles réseau Wi-Fi à vérifier sur site** : l'isolation client (*AP Isolation* / *Client Isolation*) sur certains points d'accès Wi-Fi bloque les communications entre téléphones et un poste portable ; le serveur doit être raccordé en Ethernet ou placé sur un VLAN autorisant les flux vers `8090/tcp`.

## 6. Montée de version et surveillance (P1-D07, P1-D09)
- Procédure de mise à jour et rollback : voir [ops/upgrade.md](../ops/upgrade.md).
- **Surveillance minimale** : [ops/healthcheck.sh](../ops/healthcheck.sh) interroge `GET /api/presence/health` (`{"status":"ok","service":"PrésenceQR","serverTime":"..."}`) et rappelle l'emplacement des journaux (`journalctl -u presenceqr.service` et `/opt/presenceqr/pb_data/auxiliary.db`).
