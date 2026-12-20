<script setup lang="ts">
import { onMounted, ref } from "vue";
import { useRoute } from "vue-router";
import { apiFetch, pb } from "@/api/pb";
import { formatDateTimeFr, statusLabelFr } from "@/utils/logic";

const route = useRoute();
const sessionId = String(route.params.sessionId || "");
const token = typeof route.query.token === "string" ? route.query.token : "";
const code = typeof route.query.code === "string" ? route.query.code : "";

const sessionInfo = ref<{
  id: string;
  title: string;
  status: string;
  startTime: string;
  endTime: string;
  moduleCode?: string;
  moduleLabel?: string;
} | null>(null);
const loadingSession = ref(true);
const submitting = ref(false);
const error = ref("");
const confirmed = ref<{
  message: string;
  serverTime: string;
  status: string;
  method: string;
} | null>(null);

onMounted(async () => {
  loadingSession.value = true;
  try {
    const rec = await pb.collection("sessions").getOne(sessionId, { expand: "module" });
    sessionInfo.value = {
      id: rec.id,
      title: rec.title,
      status: rec.status,
      startTime: rec.startTime,
      endTime: rec.endTime,
      moduleCode: rec.expand?.module?.code,
      moduleLabel: rec.expand?.module?.label,
    };
  } catch (err: any) {
    error.value = "Séance introuvable ou inaccessible pour votre compte.";
  } finally {
    loadingSession.value = false;
  }
});

async function confirmPresence() {
  error.value = "";
  submitting.value = true;
  try {
    const res = await apiFetch<{
      message: string;
      serverTime: string;
      attendance: { checkedAt: string; status: string; method: string };
    }>("/api/presence/checkin", {
      method: "POST",
      body: JSON.stringify({
        sessionId,
        token: token || undefined,
        shortCode: code || undefined,
      }),
    });
    confirmed.value = {
      message: res.message,
      serverTime: res.attendance.checkedAt,
      status: res.attendance.status,
      method: res.attendance.method,
    };
  } catch (err: any) {
    error.value = err?.message || "Pointage refusé par le serveur.";
  } finally {
    submitting.value = false;
  }
}
</script>

<template>
  <div style="max-width: 500px; margin: 1rem auto;">
    <section class="card" aria-labelledby="point-heading">
      <h1 id="point-heading" class="card-title">Confirmation de présence</h1>

      <p v-if="loadingSession" class="muted">Chargement de la séance...</p>

      <template v-else-if="sessionInfo">
        <p>
          <strong>Module :</strong>
          {{ sessionInfo.moduleCode }} — {{ sessionInfo.moduleLabel }}
        </p>
        <p><strong>Séance :</strong> {{ sessionInfo.title }}</p>
        <p class="muted">
          Horaires : {{ formatDateTimeFr(sessionInfo.startTime) }} →
          {{ formatDateTimeFr(sessionInfo.endTime) }}
        </p>

        <div v-if="confirmed" class="alert alert-success" role="status">
          <p style="margin: 0 0 0.4rem;"><strong>{{ confirmed.message }}</strong></p>
          <p style="margin: 0;">
            Statut : <strong>{{ statusLabelFr(confirmed.status) }}</strong><br />
            Heure officielle du serveur : <strong>{{ formatDateTimeFr(confirmed.serverTime) }}</strong>
          </p>
        </div>

        <div v-else-if="error" class="alert alert-error" role="alert">
          {{ error }}
        </div>

        <div v-if="!confirmed" style="margin-top: 1rem;">
          <div v-if="!token && !code" class="alert alert-warning" role="alert">
            Aucun jeton QR ni code court détecté. Veuillez scanner le QR code projeté ou saisir le
            code court depuis votre espace étudiant.
          </div>

          <button
            v-else
            type="button"
            class="btn"
            style="width: 100%; padding: 0.9rem; font-size: 1.05rem;"
            :disabled="submitting"
            @click="confirmPresence"
          >
            {{ submitting ? "Enregistrement en cours..." : "Confirmer ma présence" }}
          </button>
        </div>

        <div style="margin-top: 1rem;">
          <router-link to="/student/history" class="btn btn-secondary btn-sm">
            Retour à mon historique
          </router-link>
        </div>
      </template>

      <template v-else>
        <div class="alert alert-error" role="alert">{{ error }}</div>
        <router-link to="/student/history" class="btn btn-secondary btn-sm">
          Retour à mon historique
        </router-link>
      </template>
    </section>
  </div>
</template>
