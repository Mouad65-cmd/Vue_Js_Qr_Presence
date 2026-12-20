# Liste de contrôle d'accessibilité — PrésenceQR (P1-Q06, RC-46)

| Critère | Vérification effectuée | Statut | Détails / Écarts connus |
|---|---|---|---|
| Parcours principal utilisable au clavier seul | Navigation Tab / Shift+Tab / Enter testée sur `/login`, `/student/history` (code court) et `/student/point/:id` (bouton Confirmer). Lien d'évitement `.skip-link` présent dans `App.vue`. | Conforme | Le curseur de seuil IA (enseignant) utilise un `<input type="range">` natif navigable aux flèches. |
| Indicateur de focus visible | Règle CSS `:focus-visible { outline: 3px solid #2563eb; outline-offset: 2px; }` globale dans `styles.css`. | Conforme | — |
| Chaque champ de formulaire possède un `<label for="...">` explicite | Vérifié sur `LoginView`, `ChangePasswordView`, `StudentHistoryView`, `TeacherSessionsView`, `AdminUsersView`, `AdminImportView`, `AdminGroupsView`, `AdminModulesView`. | Conforme | Les contrôles en tableau ont `aria-label`. |
| Contrastes de texte suffisants (>= 4,5:1) | Texte principal `#111827` sur `#ffffff` (17,7:1) ; bouton primaire `#ffffff` sur `#184480` (9,6:1) ; texte secondaire `#4b5563` sur `#ffffff` (7,5:1). | Conforme | — |
| Responsive mobile sans défilement horizontal (RC-18) | `overflow-x: hidden` global, `.table-wrap { overflow-x: auto }` pour les tableaux d'administration/enseignant, grilles `auto-fit minmax(280px, 1fr)`. | Conforme | Sur écran 320px, les grands tableaux défilent dans leur conteneur `.table-wrap` sans décaler la page. |
| Langue du document et attributs ARIA | `<html lang="fr">`, attributs `role="alert"` et `role="status"` sur les bandeaux d'erreur et de confirmation. | Conforme | Le graphique `Chart.js` sur le tableau de bord n'a pas d'équivalent textuel intégré dans le `<canvas>`, mais toutes ses valeurs sont reprises dans le tableau juste en dessous. |
