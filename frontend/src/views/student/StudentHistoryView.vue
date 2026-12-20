<script setup lang="ts">
import { onMounted, onUnmounted, ref } from "vue";
import { useRouter } from "vue-router";
import { apiFetch, pb } from "@/api/pb";
import { formatDateTimeFr, statusLabelFr } from "@/utils/logic";

interface StudentHistoryItem {
  sessionId: string;
  title: string;
  module: { id: string; code: string; label: string };
  startTime: string;
  endTime: string;
  sessionStatus: string;
  isMakeup: boolean;
  attendance: { id: string; checkedAt: string; method: string; status: string } | null;
  justification: {
    id: string;
    reason: string;
    status: string;
    teacherComment: string;
    decidedAt: string;
  } | null;
}

const router = useRouter();
const loading = ref(true);
const error = ref("");
const openSessions = ref<StudentHistoryItem[]>([]);
const history = ref<StudentHistoryItem[]>([]);

// Short code entry (P1-F22)
const shortCode = ref("");
const codeError = ref("");
const resolvingCode = ref(false);

// Absence justification form (P1-F24)
const activeJustifSessionId = ref<string | null>(null);
const justifReason = ref("");
const justifError = ref("");
const justifSuccess = ref("");
const submittingJustif = ref(false);

async function loadDashboard() {
  loading.value = true;
  error.value = "";
  try {
    const res = await apiFetch<{
      openSessions: StudentHistoryItem[];
      history: StudentHistoryItem[];
    }>("/api/presence/student/dashboard");
    openSessions.value = res.openSessions;
    history.value = res.history;
  } catch (err: any) {
    error.value = err?.message || "Erreur lors du chargement de votre historique.";
  } finally {
    loading.value = false;
  }
}

async function submitShortCode() {
  codeError.value = "";
  const code = shortCode.value.trim().toUpperCase();
  if (!code) {
    codeError.value = "Veuillez saisir le code court affiché par l'enseignant.";
    return;
  }
  resolvingCode.value = true;
  try {
    const res = await apiFetch<{ sessionId: string; shortCode: string }>(
      "/api/presence/resolve-code",
      {
        method: "POST",
        body: JSON.stringify({ shortCode: code }),
      }
    );
    await router.push({
      path: `/student/point/${res.sessionId}`,
      query: { code: res.shortCode },
    });
  } catch (err: any) {
    codeError.value = err?.message || "Code invalide ou expiré.";
  } finally {
    resolvingCode.value = false;
  }
}

function openJustifForm(sessionId: string) {
  activeJustifSessionId.value = sessionId;
  justifReason.value = "";
  justifError.value = "";
  justifSuccess.value = "";
}

async function submitJustification(sessionId: string) {
  justifError.value = "";
  justifSuccess.value = "";
  if (justifReason.value.trim().length < 3) {
    justifError.value = "Veuillez saisir un motif d'au moins 3 caractères.";
    return;
  }
  submittingJustif.value = true;
  try {
    await apiFetch("/api/presence/justifications", {
      method: "POST",
      body: JSON.stringify({ sessionId, reason: justifReason.value.trim() }),
    });
    justifSuccess.value = "Justification transmise à l'enseignant.";
    activeJustifSessionId.value = null;
    await loadDashboard();
  } catch (err: any) {
    justifError.value = err?.message || "Impossible d'envoyer la justification.";
  } finally {
    submittingJustif.value = false;
  }
}

let pollTimer: number | null = null;
onMounted(async () => {
  await loadDashboard();
  // In-app notification refresh for open sessions & processed justifications (P1-F31)
  try {
    pb.collection("sessions").subscribe("*", () => {
      loadDashboard();
    });
    pb.collection("absence_justifications").subscribe("*", () => {
      loadDashboard();
    });
  } catch {
    // fallback polling if SSE blocked
  }
  pollTimer = window.setInterval(loadDashboard, 20000);
});

onUnmounted(() => {
  try {
    pb.collection("sessions").unsubscribe("*");
    pb.collection("absence_justifications").unsubscribe("*");
  } catch {}
  if (pollTimer) clearInterval(pollTimer);
});
</script>

<template>
  <div>
    <h1>Espace étudiant — Pointage et historique</h1>

    <!-- In-app live notification for open sessions (P1-F31) -->
    <div v-if="openSessions.length > 0" class="alert alert-info" role="status">
      <strong>Séance ouverte pour votre groupe :</strong>
      <span v-for="(s, idx) in openSessions" :key="s.sessionId">
        {{ idx > 0 ? " | " : " " }}
        {{ s.module.code }} — {{ s.title }}
        <span v-if="s.attendance" class="badge badge-present">Déjà pointé</span>
        <span v-else>(scannez le QR code projeté ou saisissez le code court)</span>
      </span>
    </div>

    <div class="grid-2">
      <!-- Short code manual entry (P1-F22) -->
      <section class="card" aria-labelledby="short-code-heading">
        <h2 id="short-code-heading" class="card-title">Pointer avec le code court</h2>
        <p class="muted">
          Si votre téléphone ne lit pas le QR code projeté, saisissez le code court affiché au
          tableau.
        </p>

        <div v-if="codeError" class="alert alert-error" role="alert">{{ codeError }}</div>

        <form @submit.prevent="submitShortCode">
          <div class="form-group">
            <label for="short-code-input">Code de séance (6 caractères)</label>
            <input
              id="short-code-input"
              v-model="shortCode"
              type="text"
              maxlength="10"
              placeholder="Ex : A7K9M2"
              style="text-transform: uppercase; letter-spacing: 0.15rem; font-weight: 700;"
            />
          </div>
          <button type="submit" class="btn" :disabled="resolvingCode">
            {{ resolvingCode ? "Vérification..." : "Accéder au pointage" }}
          </button>
        </form>
      </section>

      <section class="card" aria-labelledby="qr-help-heading">
        <h2 id="qr-help-heading" class="card-title">Pointer par QR code</h2>
        <p class="muted">
          Ouvrez l'appareil photo natif de votre téléphone et visez le QR code projeté par
          l'enseignant. L'adresse s'ouvrira directement sur l'écran de confirmation.
        </p>
      </section>
    </div>

    <section class="card" aria-labelledby="history-heading">
      <h2 id="history-heading" class="card-title">Mon historique de présences</h2>

      <div v-if="error" class="alert alert-error" role="alert">{{ error }}</div>
      <div v-if="justifSuccess" class="alert alert-success" role="status">{{ justifSuccess }}</div>
      <p v-if="loading" class="muted">Chargement...</p>

      <div v-else-if="history.length === 0" class="muted">
        Aucune séance passée ou en cours pour votre groupe.
      </div>

      <div v-else class="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Module</th>
              <th>Séance</th>
              <th>Date / Horaires</th>
              <th>Statut</th>
              <th>Heure serveur</th>
              <th>Justification</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="item in history" :key="item.sessionId">
              <td><strong>{{ item.module.code }}</strong></td>
              <td>
                {{ item.title }}
                <span v-if="item.isMakeup" class="badge badge-planned">Rattrapage</span>
              </td>
              <td>{{ formatDateTimeFr(item.startTime) }}</td>
              <td>
                <span
                  v-if="item.attendance"
                  class="badge"
                  :class="item.attendance.status === 'late' ? 'badge-late' : 'badge-present'"
                >
                  {{ statusLabelFr(item.attendance.status) }}
                </span>
                <span v-else class="badge badge-absent">Absent</span>
              </td>
              <td>{{ item.attendance ? formatDateTimeFr(item.attendance.checkedAt) : "—" }}</td>
              <td>
                <template v-if="item.attendance">
                  —
                </template>
                <template v-else-if="item.justification">
                  <span
                    class="badge"
                    :class="'badge-' + item.justification.status"
                  >
                    {{ statusLabelFr(item.justification.status) }}
                  </span>
                  <div class="muted" style="font-size: 0.85rem;">
                    Motif : {{ item.justification.reason }}
                  </div>
                  <div
                    v-if="item.justification.teacherComment"
                    style="font-size: 0.85rem; margin-top: 0.2rem;"
                  >
                    <strong>Commentaire enseignant :</strong> {{ item.justification.teacherComment }}
                  </div>
                </template>
                <template v-else-if="item.sessionStatus === 'closed'">
                  <button
                    type="button"
                    class="btn btn-secondary btn-sm"
                    @click="openJustifForm(item.sessionId)"
                  >
                    Justifier
                  </button>
                </template>
                <template v-else>
                  <span class="muted">Séance ouverte</span>
                </template>
              </td>
            </tr>
          </tbody>
        </table>
      </div>

      <div
        v-if="activeJustifSessionId"
        class="card"
        style="margin-top: 1rem; border-color: var(--primary);"
      >
        <h3 class="card-title">Déposer une justification d'absence</h3>
        <div v-if="justifError" class="alert alert-error" role="alert">{{ justifError }}</div>
        <form @submit.prevent="submitJustification(activeJustifSessionId!)">
          <div class="form-group">
            <label for="justif-reason">Motif de l'absence (texte uniquement)</label>
            <textarea
              id="justif-reason"
              v-model="justifReason"
              rows="3"
              required
              placeholder="Expliquez brièvement votre absence..."
            ></textarea>
          </div>
          <div class="flex-row">
            <button type="submit" class="btn" :disabled="submittingJustif">
              {{ submittingJustif ? "Envoi..." : "Envoyer la justification" }}
            </button>
            <button
              type="button"
              class="btn btn-secondary"
              @click="activeJustifSessionId = null"
            >
              Annuler
            </button>
          </div>
        </form>
      </div>
    </section>
  </div>
</template>
