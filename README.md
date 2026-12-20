# PrésenceQR — Gestion des présences par QR code sur réseau local

Application web locale (sans Internet, sans nom de domaine et sans certificat) permettant à un enseignant d'ouvrir une séance, projeter un QR code rotatif et suivre les présences en temps réel, avec module d'alerte d'assiduité entraîné localement.

## Architecture et versions figées
- **Backend / Base / Temps réel :** PocketBase `v0.40.6` (SQLite WAL + hooks JS + règles d'accès versionnées).
- **Frontend :** Vue 3 (`3.5.48`), TypeScript (`5.7.3`), Vue Router (`4.6.5`), Vite (`8.4.4`), `pocketbase` (`0.29.0`), `qrcode` (`1.5.4`), `jspdf` (`4.2.1`), `chart.js` (`4.5.1`).
- **Tests :** Vitest (`5.1.2`) + suite d'intégration HTTP/SSE contre instance PocketBase jetable.
- **Module IA :** Régression logistique entraînée localement sur données synthétiques (`ml/model/attendance-risk-model.json`, 816 octets).

## Installation et lancement depuis un clone neuf (P1-Q01, RC-43)

```bash
# 1. Installer les dépendances npm
npm ci

# 2. Télécharger le binaire figé PocketBase v0.40.6 dans pb_bin/
npm run setup:pb

# 3. Compiler le frontend Vue.js dans pb_public/ (aucune ressource externe)
npm run build

# 4. Exécuter tous les tests (logique + contrôles d'accès sur instance jetable)
npm run test:all
```

### Lancer le serveur localement (démonstration / recette)
```bash
# Peupler les comptes de recette fictifs dans pb_data/
npm run seed

# Démarrer le service accessible sur le réseau local (remplacer ou laisser 0.0.0.0:8090)
./pb_bin/pocketbase serve --http=0.0.0.0:8090 --dir=pb_data --migrationsDir=pb_migrations --hooksDir=pb_hooks --publicDir=pb_public
```
Ouvrir `http://<IP_DU_SERVEUR>:8090` depuis un navigateur ou un téléphone sur le même Wi-Fi.

## Comptes de test pour la recette (P1-L4)
*Comptes fictifs de recette uniquement — aucun mot de passe réel ni secret de production dans le dépôt.*

| Rôle | Identifiant e-mail | Mot de passe de test | Groupe / Rattachement |
|---|---|---|---|
| **Administrateur** | `admin.test@ensa.local` | `RecetteAdmin2026!` | Administration complète |
| **Enseignant** | `prof.test@ensa.local` | `RecetteProf2026!` | Module `INF-JS-VUE` |
| **Étudiant 1** | `etu1.test@ensa.local` | `RecetteEtu1!2026` | `GI2-G1` |
| **Étudiant 2** | `etu2.test@ensa.local` | `RecetteEtu2!2026` | `GI2-G1` |

## Commandes utiles
- `npm run test:unit` : 9 tests unitaires de logique métier (Vitest).
- `npm run test:access` : 23 tests automatisés de contrôle d'accès, sécurité et SSE contre une instance PocketBase jetable vierge.
- `npm run test:load` : test de charge (rafales de 40 et 120 étudiants simultanés + SSE).
- `npm run ml:generate && npm run ml:train && npm run ml:evaluate` : regénération des jeux synthétiques, entraînement et évaluation complète du modèle IA.

## Documentation et livrables
- [docs/justification.md](docs/justification.md) — Dossier de justification technique (`A1`–`A11`, `P1-B01`–`B06`, bonus `C`).
- [docs/operations.md](docs/operations.md) & [ops/install.md](ops/install.md) — Dossier d'exploitation et procédure de déploiement sur machine vierge.
- [docs/access-matrix.md](docs/access-matrix.md) — Matrice complète données × opérations × règles × tests (`P1-S13`).
- [docs/threat-matrix.md](docs/threat-matrix.md) — Matrice des menaces (`A10`).
- [docs/model-card.md](docs/model-card.md) — Fiche du modèle IA (`P1-I09`).
- [docs/backlog.md](docs/backlog.md) & [docs/accessibility-checklist.md](docs/accessibility-checklist.md) — Backlog et contrôle d'accessibilité.
