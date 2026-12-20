# Backlog du projet PrésenceQR (P1-Q03)

Backlog priorisé, relié aux identifiants d'exigences du cahier des charges, avec suivi d'avancement sur les quatre semaines.

| ID | Tâche | Exigence(s) | Priorité | Statut S1 | Statut S2 | Statut S3 | Statut S4 (Final) |
|---|---|---|---|---|---|---|---|
| BL-01 | Initialisation dépôt, stack Vue 3 + Vite + PocketBase v0.40.6 et spike technique | P1-Q01, P1-D07 | M | Fait | Fait | Fait | Fait |
| BL-02 | Modèle de données versionné (`pb_migrations`) + règles d'accès strictes par défaut | P1-S01, P1-S10 | M | Fait | Fait | Fait | Fait |
| BL-03 | Comptes locaux, interdiction d'inscription libre, changement mot de passe | P1-F01..F04, P1-F36, P1-S15 | M | Fait | Fait | Fait | Fait |
| BL-04 | Import CSV avec rapport des rejets et désactivation immédiate | P1-F34, RC-05, RC-06 | M | En cours | Fait | Fait | Fait |
| BL-05 | Référentiel groupes, modules, rattachements enseignants et administration rôles | P1-F23, P1-F20, P1-F37, P1-S11 | M / S | En cours | Fait | Fait | Fait |
| BL-06 | Création, ouverture, clôture et clôture automatique par délai de grâce | P1-F06, P1-F07, P1-F27 | M / S | — | Fait | Fait | Fait |
| BL-07 | QR code projetable, rotation 30s, code court et limitation de débit | P1-F08, P1-F09, P1-F22, P1-S08, P1-S16 | M / S | — | Fait | Fait | Fait |
| BL-08 | Pointage étudiant (<3 écrans), retour après connexion, heure serveur, anti-doublon | P1-F10..F12, P1-S02..S04 | M | — | Fait | Fait | Fait |
| BL-09 | Suivi temps réel SSE enseignant, seuil de retard, ajout/retrait manuel audité | P1-F13..F16, P1-F25, P1-S07, P1-S12 | M / S | — | — | Fait | Fait |
| BL-10 | Historique étudiant et justifications d'absence texte + décision enseignant | P1-F18, P1-F24 | S | — | — | Fait | Fait |
| BL-11 | Export PDF feuille de présence et tableau de bord Chart.js + bilan module | P1-F19, P1-F17, P1-F26, P1-B03..B05 | M / S | — | — | Fait | Fait |
| BL-12 | Module IA synthétique (générateur x2, entraînement, évaluation 5 graines, UI seuil) | P1-I01..I16, P1-I20 | M / S / C | Générateur | Modèle v1 | Éval finale | Fait |
| BL-13 | Bonus C retenus : duplication (F21), rattrapage (F28), anomalies (F30), notifs (F31), CSV (F32), PDF module (F35), CI (Q08), healthcheck (D09) | P1-F21/28/30/31/32/35, P1-D09, P1-Q08 | C | — | — | Fait | Fait |
| BL-14 | Suite de tests automatisés (unitaires Vitest + accès instance jetable + charge) | P1-Q04, P1-S09, P1-S13, P1-D08 | M / S | Partiel | Partiel | Complet | Validé |
| BL-15 | Exploitation Linux (`systemd`, sauvegarde/restauration, durcissement) et dossiers finaux | P1-D01..D06, P1-L5, P1-L9, P1-Q06 | M / S | — | Essai LAN | Complet | Gelé & Vérifié |
