# Procédure de montée de version et retour arrière (P1-D07)

1. **Sauvegarde préalable obligatoire** :
   `sudo ./ops/backup.sh /var/backups/presenceqr`
2. **Test sur une copie hors production** :
   Restaurer l'archive sur un répertoire ou une machine de test (`./ops/restore.sh ...`), appliquer les nouvelles migrations (`./pocketbase migrate up ...`), lancer `npm run test:all` et vérifier un parcours complet.
3. **Déploiement en production** :
   - Copier les nouveaux fichiers (`pb_hooks/`, `pb_migrations/`, `pb_public/`, ou binaire `pocketbase` figé).
   - Arrêter le service (`sudo systemctl stop presenceqr.service`), exécuter `./pocketbase migrate up`, puis redémarrer (`sudo systemctl start presenceqr.service`).
   - Vérifier `./ops/healthcheck.sh`.
4. **Procédure de retour arrière (rollback)** :
   - Arrêter le service (`sudo systemctl stop presenceqr.service`).
   - Restaurer l'ancien binaire/code et exécuter `sudo ./ops/restore.sh /var/backups/presenceqr/<archive_pre_maj>.tar.gz`.
   - Vérifier `/api/presence/health` et les connexions utilisateurs.
