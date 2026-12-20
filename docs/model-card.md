# Fiche du modèle IA — Alerte d'assiduité (P1-I09, RC-28)

## 1. Objectif et périmètre
- **Tâche** : estimer, avant une séance, le risque indicatif d'absence (`[0, 1]`) de chaque étudiant du groupe afin d'afficher une liste « à surveiller » réservée à l'enseignant propriétaire (`P1-I14`).
- **Rôle décisionnel** : **purement consultatif**. Le modèle ne bloque aucun pointage et ne déclenche aucune sanction automatique (`P1-I08`). Si le fichier `ml/model/attendance-risk-model.json` est absent, l'application reste 100 % utilisable et l'indique explicitement (`RC-27`).
- **Modèle retenu** : Régression logistique binaire entraînée par descente de gradient (`L2 = 0.05`, `epochs = 350`, `lr = 0.08`, graine `42`), poids sérialisés en JSON (**816 octets**, très inférieur à 1 Mio, `P1-I01`).

## 2. Données d'entraînement et descripteurs (P1-I02, P1-I11, P1-I12)
Aucune donnée réelle d'étudiant n'a été utilisée. Deux jeux synthétiques versionnés sont produits par [ml/generate-data.js](../ml/generate-data.js) :
- **Jeu principal** (`ml/datasets/synthetic_primary.json`, `n = 2000`, `seed = 42`) : 795 absents (39,8 %) / 1205 présents (60,2 %). Mélangé avec la graine `42` puis découpé en **1200 apprentissage (60 %) / 400 validation (20 %) / 400 test (20 %)**.
- **Jeu décalé** (`ml/datasets/synthetic_shifted.json`, `n = 1000`, `seed = 99`) : 378 absents (37,8 %) — hypothèses modifiées (pénalité sur l'après-midi, effet réduit des séries d'absences, bruit externe accru).

**Descripteurs justifiés (`P1-I12`)** :
1. `recentAttendanceRate` (taux de présence sur les 5 dernières séances) : reflète la dynamique récente d'engagement.
2. `consecutiveAbsences` (nombre d'absences consécutives immédiates) : signale un décrochage en cours.
3. `isEarlyMorning` (créneau 08h–10h) : capture la sensibilité horaire aux séances matinales.
4. `recentLateRate` (taux de retards récents) : indicateur faible de désengagement progressif.

## 3. Métriques, comparaisons et reproductibilité (P1-I04, P1-I05, P1-I06, P1-I10, P1-I13, P1-I20)
Mesures issues de [ml/evaluate.js](../ml/evaluate.js) et consignées dans [ml/model/evaluation-report.json](../ml/model/evaluation-report.json) :

| Modèle / Jeu | Exactitude | Équilibrée | Précision | Rappel | F1 | Matrice (`TP / FP / FN / TN`) |
|---|---|---|---|---|---|---|
| **Régression logistique (Test, `n=400`)** | 77,75 % | 75,68 % | **82,03 %** | 61,40 % | 0,7023 | `105 / 23 / 66 / 206` |
| **MLP 4-6-1 (Test, `n=400`)** | 78,25 % | 76,41 % | 81,34 % | 63,74 % | 0,7148 | `109 / 25 / 62 / 204` |
| **Baseline règle simple** (`taux < 0.65 \|\| conséc >= 2`) | 78,50 % | 77,22 % | 78,52 % | 68,42 % | 0,7313 | `117 / 32 / 54 / 197` |
| **Régression logistique sur jeu décalé (`n=1000`)** | 65,90 % | 60,91 % | 56,88 % | 40,48 % | 0,4730 | `153 / 116 / 225 / 506` |

- **Variabilité sur 5 graines (`[11, 22, 33, 44, 55]`)** : Précision `0,7860 ± 0,0377` | Rappel `0,5873 ± 0,0148` | F1 `0,6717 ± 0,0126` | Exactitude `0,7710 ± 0,0156`.
- **Reproductibilité** : écart `0` en relançant avec la graine `42`.
- **Choix d'architecture** : la régression logistique est retenue face au MLP (`4-6-1`) car l'écart F1 est minime (`0,7023` vs `0,7148`), elle offre une meilleure précision (`82,03 %`, moins de fausses alertes), pèse 816 octets et permet d'expliquer facilement le facteur dominant (`P1-I16`). Fait remarquable : sur ce jeu synthétique, la baseline à seuils simples obtient un F1 légèrement supérieur au seuil `0,5`, mais ne permet ni classement continu ni réglage fin du seuil par l'enseignant (`P1-I15`).

## 4. Analyse de 5 erreurs sur le jeu de test (`P1-I05`)
1. **ID 1307 (FN, prob `0,234`)** : taux `0,97`, 0 absence consécutive, matin -> imprévu ponctuel (transport/maladie) non prévisible par l'historique.
2. **ID 899 (FN, prob `0,401`)** : taux `0,63`, 1 absence, après-midi -> juste sous le seuil de `0,50` ; serait repéré avec le curseur réglé à `0,40`.
3. **ID 1601 (FN, prob `0,240`)** : taux `0,91`, 0 absence, matin -> aléa ponctuel impossible à anticiper.
4. **ID 1584 (FN, prob `0,378`)** : taux `0,84`, 1 absence, matin -> cas limite entre assidu et décrochage débutant.
5. **ID 888 (FN, prob `0,345`)** : taux `0,77`, 1 absence, retard `0,18` -> aléa ponctuel non capté par les 4 variables.

## 5. Limites connues et usages déconseillés
- **Limites** : entraîné uniquement sur données synthétiques (le modèle retrouve nos propres hypothèses, comme le montre la chute de F1 à `0,4730` sur le générateur décalé) ; ignore le contexte réel (examens, grèves, maladie, emploi du temps).
- **Usages déconseillés** : sanction disciplinaire automatique, notation d'assiduité prédictive, affichage du score à l'étudiant, décision administrative sans entretien humain.
