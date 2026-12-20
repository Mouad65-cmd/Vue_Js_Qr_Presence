<script setup lang="ts">
import { onMounted, ref } from "vue";
import { useRoute } from "vue-router";
import { apiFetch } from "@/api/pb";
import { downloadCsv } from "@/utils/logic";
import { exportModuleReportPdf } from "@/utils/pdfExport";

const route = useRoute();
const moduleId = String(route.params.moduleId || "");
const summary = ref<any>(null);
const loading = ref(true);
const error = ref("");

onMounted(async () => {
  try {
    summary.value = await apiFetch(`/api/presence/modules/${moduleId}/summary`);
  } catch (err: any) {
    error.value = err?.message || "Impossible de charger le bilan du module.";
  } finally {
    loading.value = false;
  }
});

function exportCsv() {
  if (!summary.value) return;
  const headers = ["Nom", "Email", "Groupe", "Presences", "TotalSeances", "Retards", "TauxPourcent"];
  const rows = summary.value.students.map((s: any) => [
    s.name,
    s.email,
    s.groupCode,
    s.attendedCount,
    s.totalSessions,
    s.lateCount,
    s.rate,
  ]);
  downloadCsv(`bilan_${summary.value.module.code}.csv`, headers, rows);
}
</script>

<template>
  <div>
    <div style="margin-bottom: 1rem;">
      <router-link to="/teacher/dashboard" class="btn btn-secondary btn-sm">
        ← Retour au tableau de bord
      </router-link>
    </div>

    <div v-if="error" class="alert alert-error" role="alert">{{ error }}</div>
    <p v-if="loading" class="muted">Chargement...</p>

    <section v-else-if="summary" class="card">
      <div class="flex-row" style="justify-content: space-between; margin-bottom: 0.75rem;">
        <div>
          <h1 class="card-title" style="margin: 0;">
            Bilan — {{ summary.module.code }} : {{ summary.module.label }}
          </h1>
          <p class="muted" style="margin: 0.25rem 0 0;">
            {{ summary.sessionsCount }} séance(s) comptabilisée(s). {{ summary.denominatorRule }}
          </p>
        </div>
        <div class="flex-row">
          <button type="button" class="btn btn-secondary btn-sm" @click="exportCsv">
            Export CSV
          </button>
          <button
            type="button"
            class="btn btn-sm"
            @click="exportModuleReportPdf(summary)"
          >
            Export PDF
          </button>
        </div>
      </div>

      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Étudiant</th>
              <th>E-mail</th>
              <th>Groupe</th>
              <th>Présences</th>
              <th>Retards</th>
              <th>Taux d'assiduité</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="st in summary.students" :key="st.studentId">
              <td><strong>{{ st.name }}</strong></td>
              <td>{{ st.email }}</td>
              <td>{{ st.groupCode }}</td>
              <td>{{ st.attendedCount }} / {{ st.totalSessions }}</td>
              <td>{{ st.lateCount }}</td>
              <td>
                <span class="badge" :class="st.rate < 75 ? 'badge-absent' : 'badge-present'">
                  {{ st.rate }} %
                </span>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>
  </div>
</template>
