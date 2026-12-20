<script setup lang="ts">
import { computed, nextTick, onMounted, ref, watch } from "vue";
import { Chart, BarController, BarElement, CategoryScale, LinearScale, Tooltip, Legend } from "chart.js";
import { apiFetch, pb } from "@/api/pb";
import { useAuth } from "@/stores/auth";
import type { ModuleRecord } from "@/types/models";
import { downloadCsv, formatDateTimeFr } from "@/utils/logic";
import { exportModuleReportPdf } from "@/utils/pdfExport";

Chart.register(BarController, BarElement, CategoryScale, LinearScale, Tooltip, Legend);

const auth = useAuth();
const modules = ref<ModuleRecord[]>([]);
const selectedModuleId = ref("");
const summary = ref<any>(null);
const threshold = ref(75);
const loading = ref(true);
const error = ref("");
const canvasRef = ref<HTMLCanvasElement | null>(null);
let chartInstance: Chart | null = null;

const lowAttendanceStudents = computed(() => {
  if (!summary.value) return [];
  return summary.value.students.filter((s: any) => s.rate < threshold.value);
});

async function loadModules() {
  loading.value = true;
  try {
    const uid = auth.user.value?.id || "";
    const list = await pb.collection("teacher_modules").getFullList({
      filter: `teacher = "${uid}"`,
      expand: "module",
    });
    modules.value = list.map((r: any) => r.expand?.module).filter((m: any) => m && m.active);
    if (modules.value.length > 0) {
      selectedModuleId.value = modules.value[0].id;
      await loadSummary();
    }
  } catch (err: any) {
    error.value = err?.message || "Impossible de charger vos modules.";
  } finally {
    loading.value = false;
  }
}

async function loadSummary() {
  if (!selectedModuleId.value) return;
  error.value = "";
  try {
    summary.value = await apiFetch(`/api/presence/modules/${selectedModuleId.value}/summary`);
    await nextTick();
    renderChart();
  } catch (err: any) {
    error.value = err?.message || "Erreur lors du calcul du bilan.";
  }
}

function renderChart() {
  if (!canvasRef.value || !summary.value) return;
  if (chartInstance) {
    chartInstance.destroy();
    chartInstance = null;
  }
  const labels = summary.value.sessionStats.map((s: any) => `${s.title} (${s.groupCode})`);
  const values = summary.value.sessionStats.map((s: any) => s.ratePercent);

  chartInstance = new Chart(canvasRef.value, {
    type: "bar",
    data: {
      labels,
      datasets: [
        {
          label: "Taux de présence (%)",
          data: values,
          backgroundColor: "#184480",
          borderRadius: 4,
        },
      ],
    },
    options: {
      responsive: true,
      scales: {
        y: { min: 0, max: 100 },
      },
    },
  });
}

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
  downloadCsv(`presences_${summary.value.module.code}.csv`, headers, rows);
}

watch(selectedModuleId, () => {
  loadSummary();
});

onMounted(loadModules);
</script>

<template>
  <div>
    <h1>Tableau de bord — Assiduité par module</h1>

    <div v-if="error" class="alert alert-error" role="alert">{{ error }}</div>

    <section class="card">
      <div class="grid-2">
        <div class="form-group">
          <label for="dash-module">Module</label>
          <select id="dash-module" v-model="selectedModuleId">
            <option v-for="m in modules" :key="m.id" :value="m.id">
              {{ m.code }} — {{ m.label }}
            </option>
          </select>
        </div>
        <div class="form-group">
          <label for="dash-threshold">Seuil d'alerte d'assiduité (%)</label>
          <input id="dash-threshold" v-model.number="threshold" type="number" min="0" max="100" />
        </div>
      </div>

      <div v-if="summary" class="flex-row">
        <router-link :to="`/teacher/modules/${summary.module.id}/report`" class="btn btn-sm">
          Bilan détaillé du module
        </router-link>
        <button type="button" class="btn btn-secondary btn-sm" @click="exportCsv">
          Exporter CSV (P1-F32)
        </button>
        <button
          type="button"
          class="btn btn-secondary btn-sm"
          @click="exportModuleReportPdf(summary)"
        >
          Exporter PDF du bilan (P1-F35)
        </button>
      </div>
    </section>

    <template v-if="summary">
      <section class="card" aria-labelledby="chart-heading">
        <h2 id="chart-heading" class="card-title">
          Évolution du taux de présence séance après séance
        </h2>
        <p class="muted">{{ summary.denominatorRule }}</p>
        <div v-if="summary.sessionStats.length === 0" class="muted">
          Aucune séance ouverte ou clôturée pour ce module.
        </div>
        <canvas v-else ref="canvasRef" height="110"></canvas>
      </section>

      <section class="card" aria-labelledby="low-att-heading">
        <h2 id="low-att-heading" class="card-title">
          Étudiants sous le seuil de {{ threshold }} % ({{ lowAttendanceStudents.length }})
        </h2>
        <div v-if="lowAttendanceStudents.length === 0" class="muted">
          Aucun étudiant sous ce seuil.
        </div>
        <div v-else class="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Étudiant</th>
                <th>Groupe</th>
                <th>Présences</th>
                <th>Retards</th>
                <th>Taux</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="st in lowAttendanceStudents" :key="st.studentId">
                <td><strong>{{ st.name }}</strong></td>
                <td>{{ st.groupCode }}</td>
                <td>{{ st.attendedCount }} / {{ st.totalSessions }}</td>
                <td>{{ st.lateCount }}</td>
                <td><span class="badge badge-absent">{{ st.rate }} %</span></td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      <section class="card" aria-labelledby="sess-stats-heading">
        <h2 id="sess-stats-heading" class="card-title">Séances comptabilisées</h2>
        <div class="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Séance</th>
                <th>Groupe</th>
                <th>Date</th>
                <th>Présents</th>
                <th>Taux</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="s in summary.sessionStats" :key="s.sessionId">
                <td>{{ s.title }}</td>
                <td>{{ s.groupCode }}</td>
                <td>{{ formatDateTimeFr(s.startTime) }}</td>
                <td>{{ s.attendedCount }} / {{ s.totalStudents }}</td>
                <td>{{ s.ratePercent }} %</td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>
    </template>
  </div>
</template>
