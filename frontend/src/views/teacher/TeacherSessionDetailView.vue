<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from "vue";
import { useRoute } from "vue-router";
import QRCode from "qrcode";
import { apiFetch, pb } from "@/api/pb";
import type { AiRiskResponse, SessionRosterResponse } from "@/types/models";
import { formatDateTimeFr, formatTimeFr, statusLabelFr } from "@/utils/logic";
import { exportSessionAttendancePdf } from "@/utils/pdfExport";

const route = useRoute();
const sessionId = String(route.params.sessionId || "");

const data = ref<SessionRosterResponse | null>(null);
const loading = ref(true);
const error = ref("");
const actionMsg = ref("");

// QR Code & short code rotation
const qrDataUrl = ref("");
const qrUrl = ref("");
const shortCode = ref("");
const secondsRemaining = ref(30);
const projectorMode = ref(false);

// Justifications review comment
const commentMap = ref<Record<string, string>>({});

// AI risk list (P1-I08, P1-I14, P1-I15, P1-I16, RC-27)
const aiRisk = ref<AiRiskResponse | null>(null);
const riskThreshold = ref(0.5);

const flaggedPredictions = computed(() => {
  if (!aiRisk.value || !aiRisk.value.available) return [];
  return aiRisk.value.predictions.filter((p) => p.riskScore >= riskThreshold.value);
});

async function loadRoster() {
  try {
    const res = await apiFetch<SessionRosterResponse>(`/api/presence/sessions/${sessionId}/roster`);
    data.value = res;
    if (res.session.status === "open" && !qrDataUrl.value) {
      await refreshQrToken();
    }
  } catch (err: any) {
    error.value = err?.message || "Impossible de charger la séance.";
  } finally {
    loading.value = false;
  }
}

async function loadAiRisk() {
  try {
    aiRisk.value = await apiFetch<AiRiskResponse>(`/api/presence/sessions/${sessionId}/risk`);
  } catch {
    aiRisk.value = {
      available: false,
      reason: "Service d'alerte IA indisponible.",
      predictions: [],
    };
  }
}

async function refreshQrToken() {
  if (!data.value || data.value.session.status !== "open") return;
  try {
    const qr = await apiFetch<{
      token: string;
      shortCode: string;
      rotationSeconds: number;
    }>(`/api/presence/sessions/${sessionId}/qr-token`);
    const url = `${window.location.origin}/student/point/${sessionId}?token=${encodeURIComponent(qr.token)}`;
    qrUrl.value = url;
    shortCode.value = qr.shortCode;
    secondsRemaining.value = qr.rotationSeconds || 30;
    qrDataUrl.value = await QRCode.toDataURL(url, {
      errorCorrectionLevel: "M",
      width: 340,
      margin: 2,
    });
  } catch (err: any) {
    error.value = err?.message || "Erreur lors de la rotation du QR code.";
    await loadRoster();
  }
}

async function openSession() {
  error.value = "";
  try {
    await apiFetch(`/api/presence/sessions/${sessionId}/open`, { method: "POST" });
    await loadRoster();
    await refreshQrToken();
  } catch (err: any) {
    error.value = err?.message || "Impossible d'ouvrir la séance.";
  }
}

async function closeSession() {
  error.value = "";
  try {
    await apiFetch(`/api/presence/sessions/${sessionId}/close`, { method: "POST" });
    qrDataUrl.value = "";
    shortCode.value = "";
    await loadRoster();
  } catch (err: any) {
    error.value = err?.message || "Impossible de clôturer la séance.";
  }
}

async function manualAttendance(studentId: string, action: "add" | "remove", status = "present") {
  error.value = "";
  actionMsg.value = "";
  try {
    await apiFetch(`/api/presence/sessions/${sessionId}/manual-attendance`, {
      method: "POST",
      body: JSON.stringify({ studentId, action, status }),
    });
    actionMsg.value =
      action === "add"
        ? "Présence ajoutée manuellement (journalisée)."
        : "Présence retirée manuellement (journalisée).";
    await loadRoster();
  } catch (err: any) {
    error.value = err?.message || "Opération manuelle refusée.";
  }
}

async function decideJustification(justifId: string, status: "accepted" | "rejected") {
  error.value = "";
  actionMsg.value = "";
  try {
    await apiFetch(`/api/presence/justifications/${justifId}/decide`, {
      method: "POST",
      body: JSON.stringify({
        status,
        teacherComment: commentMap.value[justifId] || "",
      }),
    });
    actionMsg.value = `Justification ${status === "accepted" ? "acceptée" : "refusée"} (journalisée).`;
    await loadRoster();
  } catch (err: any) {
    error.value = err?.message || "Impossible de statuer sur la justification.";
  }
}

let countdownTimer: number | null = null;

onMounted(async () => {
  await loadRoster();
  await loadAiRisk();

  // Live SSE updates on attendance changes (P1-F13)
  try {
    pb.collection("attendance").subscribe("*", (e) => {
      if (e.record?.session === sessionId) {
        loadRoster();
      }
    });
    pb.collection("absence_justifications").subscribe("*", (e) => {
      if (e.record?.session === sessionId) {
        loadRoster();
      }
    });
  } catch {}

  countdownTimer = window.setInterval(() => {
    if (data.value?.session.status === "open") {
      if (secondsRemaining.value <= 1) {
        refreshQrToken();
      } else {
        secondsRemaining.value--;
      }
    }
  }, 1000);
});

onUnmounted(() => {
  try {
    pb.collection("attendance").unsubscribe("*");
    pb.collection("absence_justifications").unsubscribe("*");
  } catch {}
  if (countdownTimer) clearInterval(countdownTimer);
});
</script>

<template>
  <div>
    <div class="flex-row" style="justify-content: space-between; margin-bottom: 1rem;">
      <div>
        <router-link to="/teacher/sessions" class="btn btn-secondary btn-sm">
          ← Retour aux séances
        </router-link>
      </div>
      <div v-if="data" class="flex-row">
        <button
          v-if="data.session.status === 'planned'"
          type="button"
          class="btn"
          @click="openSession"
        >
          Ouvrir la séance et afficher le QR
        </button>
        <button
          v-if="data.session.status === 'open'"
          type="button"
          class="btn btn-secondary"
          @click="projectorMode = !projectorMode"
        >
          {{ projectorMode ? "Quitter mode projecteur" : "Mode projecteur" }}
        </button>
        <button
          v-if="data.session.status === 'open'"
          type="button"
          class="btn btn-danger"
          @click="closeSession"
        >
          Clôturer la séance
        </button>
        <button
          type="button"
          class="btn btn-secondary"
          @click="exportSessionAttendancePdf(data)"
        >
          Exporter PDF
        </button>
      </div>
    </div>

    <div v-if="error" class="alert alert-error" role="alert">{{ error }}</div>
    <div v-if="actionMsg" class="alert alert-success" role="status">{{ actionMsg }}</div>
    <p v-if="loading" class="muted">Chargement...</p>

    <template v-else-if="data">
      <section class="card">
        <h1 class="card-title">
          {{ data.session.module.code }} — {{ data.session.title }}
          <span class="badge" :class="'badge-' + data.session.status">
            {{ statusLabelFr(data.session.status) }}
          </span>
        </h1>
        <p class="muted" style="margin: 0;">
          Groupe : <strong>{{ data.session.group.code }}</strong> ({{ data.counts.totalStudents }}
          étudiants) | Horaires : {{ formatDateTimeFr(data.session.startTime) }} →
          {{ formatDateTimeFr(data.session.endTime) }} | Retard après
          {{ data.session.lateThresholdMinutes }} min | Grâce : {{ data.session.graceMinutes }} min
        </p>
        <p style="font-size: 1.25rem; font-weight: 700; margin: 0.75rem 0 0;">
          Présents en direct : {{ data.counts.checkedInCount }} / {{ data.counts.totalStudents }}
          <span class="muted" style="font-weight: 400; font-size: 0.95rem;">
            ({{ data.counts.presentCount }} à l'heure, {{ data.counts.lateCount }} en retard,
            {{ data.counts.absentCount }} absent(s))
          </span>
        </p>
      </section>

      <!-- QR Code Projection Box (P1-F08, P1-F09, P1-F22, P1-B01, P1-B02) -->
      <section
        v-if="data.session.status === 'open'"
        class="qr-projector-box"
        :style="projectorMode ? 'padding: 2.5rem; margin-bottom: 1.5rem;' : 'margin-bottom: 1rem;'"
        aria-labelledby="qr-title"
      >
        <h2 id="qr-title" style="margin: 0 0 0.5rem;">
          Scannez ce QR code pour pointer votre présence
        </h2>
        <img
          v-if="qrDataUrl"
          :src="qrDataUrl"
          alt="QR code de pointage de la séance"
          :style="projectorMode ? 'width: 360px; height: 360px;' : 'width: 260px; height: 260px;'"
        />
        <div class="short-code-display" aria-label="Code court de secours">
          {{ shortCode || "------" }}
        </div>
        <p class="muted" style="margin-top: 0.5rem;">
          Renouvellement automatique dans <strong>{{ secondsRemaining }} s</strong> (niveau de
          correction M).
        </p>
        <p class="muted" style="font-size: 0.8rem; word-break: break-all;">
          {{ qrUrl }}
        </p>
      </section>

      <!-- Anomaly alerts (Bonus P1-F30) -->
      <section
        v-if="data.anomalies.length > 0"
        class="alert alert-warning"
        role="status"
        aria-label="Pointages inhabituels détectés"
      >
        <strong>Pointages inhabituels détectés (à titre informatif, sans sanction automatique) :</strong>
        <ul style="margin: 0.4rem 0 0 1.2rem;">
          <li v-for="(an, idx) in data.anomalies" :key="idx">
            {{ an.message }} Étudiants : {{ an.students.join(" & ") }}
          </li>
        </ul>
      </section>

      <!-- Roster & live attendance (P1-F13, P1-F14, P1-F15, P1-F24) -->
      <section class="card" aria-labelledby="roster-heading">
        <h2 id="roster-heading" class="card-title">Feuille de présence en direct</h2>
        <div class="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Étudiant</th>
                <th>Statut</th>
                <th>Heure serveur</th>
                <th>Méthode</th>
                <th>Action manuelle</th>
                <th>Justification</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="row in data.roster" :key="row.studentId">
                <td>
                  <strong>{{ row.name }}</strong>
                  <div class="muted" style="font-size: 0.82rem;">{{ row.email }}</div>
                </td>
                <td>
                  <span
                    v-if="row.attendance"
                    class="badge"
                    :class="row.attendance.status === 'late' ? 'badge-late' : 'badge-present'"
                  >
                    {{ statusLabelFr(row.attendance.status) }}
                  </span>
                  <span v-else class="badge badge-absent">Absent</span>
                </td>
                <td>{{ row.attendance ? formatTimeFr(row.attendance.checkedAt) : "—" }}</td>
                <td>{{ row.attendance ? row.attendance.method.toUpperCase() : "—" }}</td>
                <td>
                  <div v-if="!row.attendance" class="flex-row">
                    <button
                      type="button"
                      class="btn btn-secondary btn-sm"
                      @click="manualAttendance(row.studentId, 'add', 'present')"
                    >
                      + Présent
                    </button>
                    <button
                      type="button"
                      class="btn btn-secondary btn-sm"
                      @click="manualAttendance(row.studentId, 'add', 'late')"
                    >
                      + Retard
                    </button>
                  </div>
                  <button
                    v-else
                    type="button"
                    class="btn btn-danger btn-sm"
                    @click="manualAttendance(row.studentId, 'remove')"
                  >
                    Retirer
                  </button>
                </td>
                <td>
                  <div v-if="row.justification">
                    <span class="badge" :class="'badge-' + row.justification.status">
                      {{ statusLabelFr(row.justification.status) }}
                    </span>
                    <div style="font-size: 0.85rem; margin: 0.25rem 0;">
                      {{ row.justification.reason }}
                    </div>
                    <div v-if="row.justification.status === 'pending'" class="flex-row">
                      <input
                        v-model="commentMap[row.justification.id]"
                        type="text"
                        placeholder="Commentaire..."
                        aria-label="Commentaire de décision"
                        style="width: 150px; padding: 0.25rem 0.4rem;"
                      />
                      <button
                        type="button"
                        class="btn btn-sm"
                        @click="decideJustification(row.justification.id, 'accepted')"
                      >
                        Accepter
                      </button>
                      <button
                        type="button"
                        class="btn btn-danger btn-sm"
                        @click="decideJustification(row.justification.id, 'rejected')"
                      >
                        Refuser
                      </button>
                    </div>
                    <div v-else-if="row.justification.teacherComment" class="muted" style="font-size: 0.82rem;">
                      Décision : {{ row.justification.teacherComment }}
                    </div>
                  </div>
                  <span v-else class="muted">—</span>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      <!-- AI Watchlist (P1-I07, P1-I08, P1-I14, P1-I15, P1-I16, RC-27) -->
      <section class="card" aria-labelledby="ai-heading">
        <h2 id="ai-heading" class="card-title">Module IA — Liste « à surveiller »</h2>

        <div v-if="!aiRisk || !aiRisk.available" class="alert alert-warning" role="status">
          {{ aiRisk?.reason || "Module d'alerte indisponible." }}
        </div>

        <template v-else>
          <p class="muted">{{ aiRisk.notice }}</p>

          <div class="form-group" style="max-width: 420px;">
            <label for="risk-slider">
              Seuil d'alerte : <strong>{{ Math.round(riskThreshold * 100) }} %</strong>
              ({{ flaggedPredictions.length }} étudiant(s) signalé(s) sur {{ aiRisk.predictions.length }})
            </label>
            <input
              id="risk-slider"
              v-model.number="riskThreshold"
              type="range"
              min="0.25"
              max="0.85"
              step="0.05"
              style="width: 100%;"
            />
            <div class="muted" style="font-size: 0.82rem;">
              Un seuil bas détecte plus d'absences mais produit davantage de fausses alertes ; un
              seuil élevé privilégie la précision.
            </div>
          </div>

          <div v-if="flaggedPredictions.length === 0" class="muted">
            Aucun étudiant ne dépasse ce seuil de risque.
          </div>

          <div v-else class="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Étudiant</th>
                  <th>Score de risque</th>
                  <th>Taux récent</th>
                  <th>Abs. consécutives</th>
                  <th>Facteur explicatif (P1-I16)</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="p in flaggedPredictions" :key="p.studentId">
                  <td><strong>{{ p.studentName }}</strong></td>
                  <td>
                    <span class="badge" :class="p.riskScore >= 0.65 ? 'badge-absent' : 'badge-late'">
                      {{ Math.round(p.riskScore * 100) }} %
                    </span>
                  </td>
                  <td>{{ Math.round(p.features.recentAttendanceRate * 100) }} %</td>
                  <td>{{ p.features.consecutiveAbsences }}</td>
                  <td>{{ p.explanation }}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </template>
      </section>
    </template>
  </div>
</template>
