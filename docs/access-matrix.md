# Matrice de couverture des contrôles d'accès (P1-S13, P1-L3)

Chaque contrôle est appliqué côté serveur dans [pb_migrations/1700000001_init_schema.js](../pb_migrations/1700000001_init_schema.js) et [pb_hooks/](../pb_hooks/) et vérifié contre une instance PocketBase jetable par [tests/access/run-access-tests.mjs](../tests/access/run-access-tests.mjs).

| Donnée / Ressource | Lister (`list`) | Lire (`view`) | Créer (`create`) | Modifier (`update`) | Supprimer (`delete`) | Temps réel (`SSE`) | Test automatisé |
|---|---|---|---|---|---|---|---|
| `users` | Soi-même ou `admin` actif | Soi-même actif ou `admin` actif | `null` (bloqué ; admin via `/api/presence/admin/users` ou import CSV) | `admin` actif uniquement ; blocage auto-changement rôle/groupe | `null` (désactivation / anonymisation via route admin auditée) | Hérite `list/view` | `run-access-tests.mjs` (#1, #2, #4, #5, #22, #23) |
| `groups` | Utilisateur authentifié et `active = true` | Utilisateur authentifié et `active = true` | `admin` actif uniquement | `admin` actif uniquement | `null` (désactivation `active = false`) | Hérite `list/view` | `run-access-tests.mjs` (#1, #23) |
| `modules` | Utilisateur authentifié et `active = true` | Utilisateur authentifié et `active = true` | `admin` actif uniquement | `admin` actif uniquement | `null` | Hérite `list/view` | `run-access-tests.mjs` (#1) |
| `teacher_modules` | `admin` ou `teacher` propriétaire | `admin` ou `teacher` propriétaire | `admin` actif uniquement | `admin` actif uniquement | `admin` actif uniquement | Hérite `list/view` | `run-access-tests.mjs` (#6) |
| `sessions` | `admin`, `teacher` propriétaire, ou `student` du groupe | `admin`, `teacher` propriétaire, ou `student` du groupe | `teacher` actif + hook vérifie rattachement `teacher_modules` | `teacher` propriétaire uniquement + validation hook | `null` | Hérite `list/view` | `run-access-tests.mjs` (#1, #6, #7, #18, #19) |
| `qr_tokens` | `null` (refusé à tous) | `null` (refusé à tous) | `null` (serveur seul via hook) | `null` | `null` | Bloqué par `onRealtimeSubscribeRequest` | `run-access-tests.mjs` (#1, #8, #10) |
| `attendance` | Étudiant : ses propres lignes ; Enseignant : séances dont il est propriétaire ; Admin | Idem `list` (et `clientIp`/`userAgentHash` masqués aux étudiants via `onRecordEnrich`) | `null` (obligatoirement via `POST /api/presence/checkin` ou route manuelle enseignant) | `null` (immuable pour étudiants) | `null` (retrait manuel enseignant audité uniquement) | Filtré par `viewRule` + testé : étudiant ne reçoit jamais un autre étudiant | `run-access-tests.mjs` (#10, #11, #12, #13, #14, #15, #18, #21) |
| `absence_justifications` | Étudiant : ses lignes ; Enseignant : séances propres ; Admin | Idem `list` | `null` (via `POST /api/presence/justifications`, vérifie groupe et absence) | `null` (décision via `POST .../decide` propriétaire + audit) | `null` | Hérite `list/view` | `run-access-tests.mjs` (#20) |
| `audit_events` | `admin` actif uniquement | `admin` actif uniquement | `null` (écriture interne hooks uniquement) | `null` (immuable même pour admin) | `null` (immuable même pour admin) | Bloqué aux non-admins par `onRealtimeSubscribeRequest` | `run-access-tests.mjs` (#1, #10, #21) |
| `rate_buckets` | `null` | `null` | `null` | `null` | `null` | Bloqué par `onRealtimeSubscribeRequest` | `run-access-tests.mjs` (#17) |
| `/api/presence/sessions/{id}/qr-token` | — | Enseignant propriétaire uniquement | — | — | — | — | `run-access-tests.mjs` (#8) |
| `/api/presence/sessions/{id}/risk` (IA) | — | Enseignant propriétaire ou admin uniquement | — | — | — | — | `run-access-tests.mjs` (#9) |
| `/api/presence/checkin` | — | — | Étudiant actif du groupe, séance ouverte dans grâce, jeton/code valide, unicité `(session, student)` | — | — | — | `run-access-tests.mjs` (#11, #12, #15, #16, #18, #19) |
| `/api/presence/resolve-code` | — | — | Étudiant actif, limité à 6 req/60s par IP+utilisateur | — | — | — | `run-access-tests.mjs` (#17) |

**Cas non testés automatiquement et justification :**
- Le rendu visuel de la caméra native du téléphone et les avertissements de navigateur sur mobile réel (`P1-B06`, `RC-07`, `RC-41`) sont testés manuellement sur les téléphones de l'équipe car ils dépendent du matériel/OS physique.
- L'arrêt brutal physique et la restauration inter-machines Linux (`RC-38`, `RC-39`) relèvent des essais d'exploitation sur machine cible (les scripts sont fournis dans `ops/`).
