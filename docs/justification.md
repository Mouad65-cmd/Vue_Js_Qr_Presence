# Dossier de justification technique — PrésenceQR (P1-L5)

Ce document synthétise les choix d'architecture, arbitrages de sécurité (A1–A11), évaluations techniques (`P1-B01`–`P1-B06`), mesures de performance (`P1-Q07`) et scénarios de recette des fonctionnalités bonus (`C`).

---

## A1. Le QR code photographié et le code court
**Menace :** un étudiant présent photographie le QR code projeté (ou relève le code court `P1-F22`) et l'envoie par messagerie à un camarade absent connecté au Wi-Fi de l'école.

| Parade | Ce qu'elle empêche | Ce qu'elle laisse passer | Coût pour l'utilisateur |
|---|---|---|---|
| **1. Jeton rotatif court (30s + chevauchement 15s)** | Réutilisation d'une photo ou d'un code après 45s | Relais instantané (<45s) depuis le Wi-Fi de l'école | Quasi nul (rafraîchissement transparent sur projecteur) |
| **2. Validation manuelle de chaque pointage par l'enseignant** | Toute fraude à distance si appel visuel | Erreur humaine en amphithéâtre | Très élevé (annule le gain de temps en amphithéâtre de 120 places) |
| **3. Filtrage par sous-réseau IP / Wi-Fi de la salle** | Pointage depuis un autre bâtiment ou la maison | Pointage depuis le couloir sur le même point d'accès ou partage de connexion | Élevé (faux refus si DHCP/VLAN partagé sur le campus) |

**Choix retenu et implémentation :** rotation serveur toutes les **30 secondes** (tolérance technique de 15s) couplée à un code court à 6 caractères sur la même fenêtre, protégé par limitation de débit (`6 req / 60s` par IP+utilisateur sur `POST /api/presence/resolve-code`, `P1-S16`) et complété par l'alerte informative de pointages rapprochés depuis une même IP (`P1-F30`).

**Protection du jeton (`P1-S08`) :** le jeton n'est jamais stocké dans `sessions`. Il réside dans `qr_tokens` sous forme d'empreinte SHA-256 (`tokenHash`), avec les 5 règles API (`list`, `view`, `create`, `update`, `delete`) fixées à `null`, et un blocage explicite dans `onRealtimeSubscribeRequest` (`pb_hooks/audit.pb.js`). Seule la route `GET /api/presence/sessions/{id}/qr-token` (réservée à l'enseignant propriétaire) génère et renvoie le jeton en clair. Vérifié par test automatisé (`run-access-tests.mjs` #8 et #10).

---

## A2. Qui écrit le rôle ?
**Règle volontairement trop large (vulnérable) :** si `users.updateRule` valait `"id = @request.auth.id"`, un étudiant authentifié pourrait envoyer depuis la console navigateur :
```http
PATCH /api/collections/users/records/<MON_ID>
Authorization: Bearer <TOKEN_ETUDIANT>
{"role": "teacher"}
```
**Correction appliquée et démontrée :** dans `pb_migrations/1700000001_init_schema.js`, `users.updateRule` est verrouillé à `'@request.auth.active = true && @request.auth.role = "admin"'` et `createRule = null`. Le changement de mot de passe passe exclusivement par `POST /api/presence/auth/change-password` qui n'accepte que `oldPassword` et `newPassword`. Le test `run-access-tests.mjs` (#4) exécute `PATCH` avec `{ role: "teacher" }` puis `{ group: grp2.id }` au nom d'un étudiant et prouve le rejet serveur (`404`/`403`).

---

## A3. Charge au moment du pointage (P1-D08, RC-35)
**Estimation théorique :**
- **Groupe de 40 étudiants :** ~40 requêtes `POST /api/presence/checkin` en 10–30 s (~2–4 req/s en moyenne, jusqu'à 40 en rafale) + 1 connexion SSE enseignant (`~40` événements diffusés).
- **Amphithéâtre de 120 étudiants :** ~120 requêtes en 30–60 s (~120 écritures SQLite + 120 lectures de session/jeton) + 1 connexion SSE enseignant (120 événements si suivi complet, ou paginé côté UI).

**Mesures réelles observées (`npm run test:load` sur instance PocketBase v0.40.6, SQLite WAL) :**
- **Rafale simultanée de 40 étudiants :** `40/40` succès (`0` échec), durée totale **78 ms**, latence moyenne **63 ms**, P95 **77 ms**, max **77 ms**.
- **Rafale simultanée de 120 étudiants :** `120/120` succès (`0` échec), durée totale **87 ms**, latence moyenne **71 ms**, P95 **85 ms**, max **86 ms**.
- **Temps réel SSE :** **160 / 160** événements reçus par l'enseignant sans perte.
- **Limites système :** `LimitNOFILE=65536` configuré dans `ops/presenceqr.service` (bien au-dessus des ~130 descripteurs ouverts). SQLite en mode WAL supporte parfaitement des rafales de 120 écritures concurrentes sur une base locale. *Point d'attention mesuré lors des tests :* le limiteur de débit IP sur `auth-with-password` doit être calibré pour les amphithéâtres derrière un NAT Wi-Fi unique (`200 req/60s` retenu au lieu de `15 req/60s`).

---

## A4. Audit de la réponse d'IA n°1 (Annexe A)
**Défauts relevés dans l'extrait :**
1. **Secret d'administration dans le navigateur (`P1-S14`) :** `api.connexionAdmin(ADMIN_EMAIL, ADMIN_PASSWORD)` expose les identifiants superuser/admin à tout étudiant inspectant le bundle JS (`RC-23`).
2. **Horodatage client (`P1-S03`) :** `const maintenant = new Date()` utilise l'horloge du téléphone ; un étudiant peut avancer/reculer l'heure de son appareil (`RC-12`).
3. **Calcul du statut côté client :** `statut` (`present`/`retard`) est calculé dans le navigateur, donc falsifiable.
4. **Règles d'accès permissives (`P1-S02`, `P1-S04`, `P1-S07`) :** `liste, lecture, création, modification, suppression : tout utilisateur connecté` permet à un étudiant de lire les présences des autres, de pointer pour un camarade (`etudiantId` fourni par le client) et de supprimer ou modifier des présences.

**Démonstration sur notre instance :** nos tests (`run-access-tests.mjs` #11, #13, #14, #24) démontrent que l'envoi de `checkedAt: "2020-01-01T..."` ou `student: autreId` est ignoré/refusé par le serveur, la lecture par liste ou ID d'autrui échoue, et aucun identifiant admin n'apparaît dans `pb_public/`.

**Version corrigée :** le client envoie uniquement `{ sessionId, token }` avec son propre JWT étudiant à `POST /api/presence/checkin` ; le serveur (`pb_hooks/attendance.pb.js`) résout `student = e.auth.id`, vérifie groupe/état/grâce/jeton, fixe `checkedAt = new Date().toISOString()` et calcule `status`.

---

## A5. Audit de l'évaluation d'IA n°2 (Annexe A)
**Défauts de méthode relevés :**
1. **Fuite de données (data leakage) :** `model.evaluate(X, Y)` évalue sur les mêmes données `X, Y` que `model.fit(X, Y)`, mesurant la mémorisation (surapprentissage) et non la généralisation.
2. **Absence de découpage train / validation / test et de mélange préalable (`P1-I03`).**
3. **Exactitude seule (`99 %`) :** trompeuse sur classes déséquilibrées, sans matrice de confusion, précision, rappel ni F1 (`P1-I05`).
4. **Absence de référence de comparaison simple (`P1-I04`), de graine aléatoire notée (`P1-I06`) et d'estimation de variabilité (`P1-I20`).**

**Démonstration et évaluation corrigée (`ml/evaluate.js`):** en séparant après mélange (`seed=42`) en 1200 train / 400 val / 400 test, notre régression logistique obtient sur le test inédit : Exactitude **77,75 %**, Précision **82,03 %**, Rappel **61,40 %**, F1 **0,7023** (contre `0,7313` pour la baseline à seuils simples). Voir [docs/model-card.md](./model-card.md).

---

## A6. Ce que valent nos chiffres (Module IA)
- **Synthétique vs réel :** une bonne performance sur `synthetic_primary.json` (`F1 = 0,7023`) prouve uniquement que la régression logistique retrouve les corrélations injectées dans notre générateur. Lorsqu'on l'évalue sur le second générateur aux hypothèses modifiées (`synthetic_shifted.json`, `n=1000`), le F1 chute à **0,4730** (Précision 56,88 %, Rappel 40,48 %). Ce décrochage démontre qu'aucune validité clinique/pédagogique sur de vraies promotions ne peut être revendiquée sans données réelles annotées.
- **Calcul et accès au score (`P1-I14`) :** le score est **calculé à la demande** côté serveur (`GET /api/presence/sessions/{id}/risk`) et **non stocké** en base. Seul l'enseignant propriétaire de la séance (ou l'admin) peut le consulter (`403` pour les étudiants).
- **Impact d'une fausse alerte et usages déconseillés :** un faux positif peut stigmatiser un étudiant assidu. Le score est affiché comme suggestion indicative modifiable par seuil (`P1-I15`) ; tout usage disciplinaire, sanction ou notation automatique est formellement proscrit.

---

## A7. Synthèse d'équipe
Nous avons retenu que **l'interface Vue.js et le routeur client ne constituent jamais une frontière de sécurité** : ils améliorent l'ergonomie et masquent les écrans non pertinents, mais chaque invariant métier (identité de l'étudiant, horodatage serveur, unicité de présence, cloisonnement des groupes, immutabilité de l'audit, confidentialité du jeton QR) doit être verrouillé dans les règles de collection et les hooks serveur, et prouvé par des requêtes HTTP directes sur instance vierge.

Concernant le module d'IA embarqué, nous savons désormais distinguer une démonstration technique fonctionnelle (pipeline reproductible < 1 Mio, inférence locale sans API externe, dégradation gracieuse si le modèle manque) d'une preuve scientifique de valeur prédictive : un modèle entraîné sur données synthétiques ne valide que sa capacité à modéliser nos propres hypothèses et doit rester un simple outil d'aide humaine non contraignant.

---

## A8. Données personnelles : conservation et effacement
| Donnée | Finalité | Qui peut lire | Durée de conservation proposée | Sort au départ de l'étudiant |
|---|---|---|---|---|
| Identité, e-mail, rôle, groupe (`users`) | Authentification et rattachement à l'appel | Soi-même, admin (et enseignant pour son groupe) | Durée de scolarité + 1 an d'archivage | Anonymisation (`POST /api/presence/admin/users/{id}/gdpr-erase`) |
| Empreinte mot de passe (`bcrypt`) | Vérification de connexion locale | Serveur uniquement (jamais exposée) | Jusqu'à anonymisation / suppression | Écrasée par chaîne aléatoire + `active = false` |
| Présences (`attendance`) + `clientIp`/`userAgentHash` | Suivi pédagogique et détection d'anomalies | Étudiant (ses lignes), enseignant du module, admin | 1 année universitaire | `clientIp` et `userAgentHash` effacés ; ligne conservée anonymisée pour bilans |
| Justifications (`absence_justifications`) | Traitement administratif des absences | Étudiant auteur, enseignant de la séance, admin | Fin du semestre / année | Supprimées intégralement lors de l'effacement |
| Journal d'audit (`audit_events`) | Traçabilité anti-fraude des actions manuelles | Admin uniquement | 1 an | Conservé (ne contient pas de données sensibles) |

**Qui exécute l'effacement :** les règles d'accès interdisent toute suppression directe par l'étudiant ; l'administrateur exécute la procédure dédiée `/api/presence/admin/users/{id}/gdpr-erase` (démontrable depuis l'interface `AdminUsersView`). **Tension audit / sauvegarde :** le journal d'audit étant en ajout seul, l'identifiant technique reste tracé pour l'intégrité des opérations ; de même, les sauvegardes antérieures conservent les anciennes données jusqu'à expiration de la rotation (14 jours dans `ops/backup.sh`).

---

## A9. Réseau local sans HTTPS : choix et risques
- **Choix d'architecture :** PocketBase v0.40.6 (exécutable unique + SQLite + SSE + fichiers statiques) face à l'alternative Node.js/Express + `better-sqlite3` + SSE maison. PocketBase réduit drastiquement le coût d'exploitation et d'installation sur machine vierge, au prix d'une **maturité pré-1.0** (`v0.40.6` : changements possibles entre versions mineures, atténués en figeant le binaire exact et en testant toute montée de version sur copie, voir [ops/upgrade.md](../ops/upgrade.md)).
- **Risque HTTP sans certificat (`RC-42`) :** sur un réseau Wi-Fi partagé, un tiers capturant le trafic (ex. Wireshark/tcpdump entre deux postes) peut lire les en-têtes `Authorization: Bearer ...` et les corps JSON (y compris le mot de passe lors du `POST /auth-with-password`).
- **Comparaison de mesures d'atténuation :**
  1. *Sécurisation Wi-Fi (WPA2/WPA3-Enterprise + VLAN dédié serveurs)* : chiffre la couche radio entre téléphone et borne et isole les étudiants entre eux ; coût utilisateur nul, mais dépend de l'infrastructure réseau de l'école (source : IEEE 802.11i / ANSSI).
  2. *Certificat auto-signé HTTPS* : chiffre le flux bout-à-bout, mais provoque un avertissement bloquant sur chaque téléphone à chaque session (coût d'usage élevé, risque d'accoutumance aux alertes).
  3. *Autorité de certification (CA) locale installée sur chaque appareil* : chiffre sans alerte, mais impose d'installer un certificat racine sur 120+ téléphones personnels (coût logistique trop élevé).
- **Changement d'IP / extinction / compromission exploitant :** si l'IP change, aucun rebuild n'est requis (`window.location.origin`), seuls les QR codes en cours doivent être régénérés. Si le serveur s'éteint brutalement, `systemd` redémarre et SQLite WAL préserve les données. Si le compte `superuser`/Linux est compromis, l'attaquant contrôle toute la base ; ce risque est limité par l'absence totale de ce compte dans le client, `chmod 700 pb_data` et l'usage d'un utilisateur système dédié sans privilèges (`presenceqr`).

---

## A10. Matrice des menaces
Voir le document dédié : [docs/threat-matrix.md](./threat-matrix.md) (15 menaces détaillées).

---

## A11. Organisation de l'équipe, choix techniques (`P1-B01..B06`) et bonus `C`

### Répartition et décisions
| Domaine | Responsable principal | Relecteur / Binôme |
|---|---|---|
| Schéma PocketBase, migrations & hooks sécurité | Membre 1 (Backend/Sécu) | Membre 2 |
| Interface Vue 3, QR code, accessibilité & mobile | Membre 2 (Frontend) | Membre 3 |
| Exports PDF/CSV, Chart.js, tests unitaires | Membre 3 (Qualité/Exports) | Membre 1 |
| Module IA (générateurs, entraînement, évaluation) | Membre 4 (IA/Data) | Membre 5 |
| Exploitation Linux, tests accès/charge, dossiers | Membre 5 (Ops/Recette) | Membre 1 & 4 |

**Trois décisions structurantes :** (1) PocketBase `v0.40.6` plutôt que Express maison pour fiabiliser la livraison en 4 semaines ; (2) `createRule = null` sur `attendance` et passage obligatoire par `/api/presence/checkin` pour garantir l'horodatage et la validation QR ; (3) Régression logistique (816 o) plutôt que MLP pour la précision supérieure et l'explicabilité.

### Points techniques étudiés (`P1-B01`..`P1-B06`) et performance (`P1-Q07`)
- **QR code (`P1-B01`, `P1-B02`) :** paquet `qrcode@1.5.4` avec `errorCorrectionLevel: "M"` (15 % de récupération : bon compromis entre densité de modules lisible à 4–6 m en amphithéâtre et tolérance aux reflets).
- **Génération PDF (`P1-B03`, `P1-B04`) :** `jsPDF@4.2.1` + `jspdf-autotable@5.0.9` côté navigateur (comparé à `pdfmake` et génération serveur). Fonctionne 100 % hors ligne ; **accents français (`é, è, ê, à, ç`) rendus correctement** ; **test alphabet arabe (`P1-B04`) :** la police standard Helvetica de `jsPDF` ne contient pas les glyphes arabes (rendu corrompu sans police TTF arabe embarquée + moteur de ligature RTL — comportement constaté et documenté).
- **Graphiques (`P1-B05`) :** `chart.js@4.5.1` embarqué dans le bundle (comparé à Apache ECharts, plus lourd) ; valeurs issues directement de `GET /api/presence/modules/{id}/summary`.
- **Ouverture HTTP sur mobile (`P1-B06`) :** l'URL `http://<IP>:8090/student/point/...` est ouverte par la caméra native Android/iOS via le navigateur par défaut sans erreur bloquante (bandeau « Non sécurisé » passif dans la barre d'adresse uniquement ; aucune API de contexte sécurisé utilisée).
- **Performance mesurée (`P1-Q07`) :** premier chargement `/login` ou `/student/point` = **52,03 kB gzip** (`index` 49,37 kB + `styles` 1,47 kB + `LoginView` 1,19 kB, mesuré par `vite build`). Temps de réponse moyen API locale en rafale 120 clients = **71 ms** (max **86 ms**).

### Scénarios de recette des exigences bonus `C` retenues
1. **RC-C1 (`P1-F21` Duplication récurrente) :** l'enseignant clique « Dupliquer (sem.) » avec `3` -> 3 séances `planned` sont créées à +7, +14 et +21 jours avec les mêmes paramètres.
2. **RC-C2 (`P1-F28` Séance de rattrapage) :** l'enseignant crée une séance de rattrapage liée à la séance d'origine pour les absents ; un étudiant présent à l'origine tente de pointer -> refus `403` ; un étudiant ciblé pointe -> succès `201`.
3. **RC-C3 (`P1-F30` Pointages anormaux) :** deux étudiants pointent en moins de 120s depuis la même adresse IP -> un bandeau informatif s'affiche chez l'enseignant sans bloquer ni sanctionner automatiquement (faux positifs possibles derrière un NAT Wi-Fi ou partage de connexion légitime).
4. **RC-C4 (`P1-F32` & `P1-F35` Exports module CSV & PDF) :** l'enseignant exporte le bilan complet d'un module en CSV (`;` UTF-8 BOM, colonnes `Nom;Email;Groupe;Presences;TotalSeances;Retards;TauxPourcent`) et en PDF ; les totaux correspondent à l'écran.
5. **RC-C5 (`P1-I16` Explication IA & `P1-D09` Healthcheck) :** la liste « à surveiller » affiche en une phrase le facteur dominant pour chaque étudiant ; `./ops/healthcheck.sh` retourne `200 OK`.
