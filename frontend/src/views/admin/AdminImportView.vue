<script setup lang="ts">
import { ref } from "vue";
import { apiFetch } from "@/api/pb";

const csvText = ref(
  "nom,email,groupe,role\nSalma Idrissi,salma.idrissi@ensa.local,GI2-G1,student\nYoussef Amrani,youssef.amrani@ensa.local,GI2-G1,student"
);
const deactivateMissing = ref(false);
const loading = ref(false);
const error = ref("");
const report = ref<{
  createdCount: number;
  updatedCount: number;
  deactivatedCount: number;
  rejectedCount: number;
  rejected: { line: number; raw: string; reason: string }[];
  credentials: { name: string; email: string; role: string; groupe: string; initialPassword: string }[];
} | null>(null);

function handleFileUpload(ev: Event) {
  const input = ev.target as HTMLInputElement;
  const file = input.files?.[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = () => {
    csvText.value = String(reader.result || "");
  };
  reader.readAsText(file, "UTF-8");
}

async function runImport() {
  error.value = "";
  report.value = null;
  loading.value = true;
  try {
    report.value = await apiFetch("/api/presence/admin/import-csv", {
      method: "POST",
      body: JSON.stringify({
        csvText: csvText.value,
        deactivateMissing: deactivateMissing.value,
      }),
    });
  } catch (err: any) {
    error.value = err?.message || "Erreur lors de l'import CSV.";
  } finally {
    loading.value = false;
  }
}
</script>

<template>
  <div>
    <h1>Administration — Import CSV de la liste autorisée</h1>

    <section class="card" aria-labelledby="csv-heading">
      <h2 id="csv-heading" class="card-title">Importer un fichier CSV</h2>
      <p class="muted">
        Format attendu : <code>nom,email,groupe,role</code> (séparateur <code>,</code> ou
        <code>;</code>). Le rôle par défaut si laissé vide est <code>student</code>.
      </p>

      <div v-if="error" class="alert alert-error" role="alert">{{ error }}</div>

      <form @submit.prevent="runImport">
        <div class="form-group">
          <label for="csv-file">Charger un fichier CSV depuis votre poste</label>
          <input id="csv-file" type="file" accept=".csv,text/csv" @change="handleFileUpload" />
        </div>

        <div class="form-group">
          <label for="csv-textarea">Contenu CSV</label>
          <textarea id="csv-textarea" v-model="csvText" rows="7" required></textarea>
        </div>

        <div class="form-group">
          <label style="display: flex; align-items: center; gap: 0.5rem; font-weight: 500;">
            <input v-model="deactivateMissing" type="checkbox" style="width: auto;" />
            Désactiver les étudiants absents de cette liste (retrait de la liste autorisée)
          </label>
        </div>

        <button type="submit" class="btn" :disabled="loading">
          {{ loading ? "Import en cours..." : "Lancer l'import CSV" }}
        </button>
      </form>
    </section>

    <template v-if="report">
      <section class="card">
        <h2 class="card-title">Rapport d'import</h2>
        <p>
          <strong>Créés :</strong> {{ report.createdCount }} |
          <strong>Mis à jour :</strong> {{ report.updatedCount }} |
          <strong>Désactivés :</strong> {{ report.deactivatedCount }} |
          <strong>Rejetés :</strong> {{ report.rejectedCount }}
        </p>

        <div v-if="report.rejected.length > 0" style="margin-top: 1rem;">
          <h3>Lignes rejetées</h3>
          <div class="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Ligne</th>
                  <th>Contenu brut</th>
                  <th>Motif du rejet</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="r in report.rejected" :key="r.line">
                  <td>{{ r.line }}</td>
                  <td><code>{{ r.raw }}</code></td>
                  <td style="color: var(--danger);">{{ r.reason }}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>

        <div v-if="report.credentials.length > 0" style="margin-top: 1rem;">
          <h3>Mots de passe initiaux à remettre aux intéressés</h3>
          <p class="muted">
            Ces mots de passe ne sont affichés qu'une seule fois lors de la création et ne sont
            jamais conservés en clair sur le serveur.
          </p>
          <div class="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Nom</th>
                  <th>E-mail</th>
                  <th>Rôle</th>
                  <th>Groupe</th>
                  <th>Mot de passe initial</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="c in report.credentials" :key="c.email">
                  <td>{{ c.name }}</td>
                  <td>{{ c.email }}</td>
                  <td>{{ c.role }}</td>
                  <td>{{ c.groupe || "—" }}</td>
                  <td><code>{{ c.initialPassword }}</code></td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      </section>
    </template>
  </div>
</template>
