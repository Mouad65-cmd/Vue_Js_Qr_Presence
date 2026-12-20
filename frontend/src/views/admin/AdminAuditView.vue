<script setup lang="ts">
import { onMounted, ref } from "vue";
import { pb } from "@/api/pb";
import { formatDateTimeFr } from "@/utils/logic";

const events = ref<any[]>([]);
const loading = ref(true);
const error = ref("");

async function loadAudit() {
  loading.value = true;
  error.value = "";
  try {
    events.value = await pb.collection("audit_events").getFullList({
      sort: "-occurredAt",
    });
  } catch (err: any) {
    error.value = err?.message || "Impossible de lire le journal d'audit.";
  } finally {
    loading.value = false;
  }
}

onMounted(loadAudit);
</script>

<template>
  <div>
    <h1>Administration — Journal d'audit (ajout seul)</h1>
    <p class="muted">
      Ce journal est en ajout seul depuis l'application : aucune entrée ne peut être modifiée ou
      supprimée via l'API ou l'interface (P1-F25, P1-S12).
    </p>

    <div v-if="error" class="alert alert-error" role="alert">{{ error }}</div>

    <section class="card">
      <p v-if="loading" class="muted">Chargement...</p>
      <div v-else-if="events.length === 0" class="muted">Aucune entrée d'audit enregistrée.</div>
      <div v-else class="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Heure serveur</th>
              <th>Auteur</th>
              <th>Action</th>
              <th>Cible</th>
              <th>Avant</th>
              <th>Après</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="ev in events" :key="ev.id">
              <td>{{ formatDateTimeFr(ev.occurredAt) }}</td>
              <td>{{ ev.actorEmail }}</td>
              <td><code>{{ ev.action }}</code></td>
              <td>{{ ev.targetCollection }} / {{ ev.targetId }}</td>
              <td>
                <code v-if="ev.beforeJson" style="font-size: 0.78rem;">
                  {{ JSON.stringify(ev.beforeJson) }}
                </code>
                <span v-else class="muted">—</span>
              </td>
              <td>
                <code v-if="ev.afterJson" style="font-size: 0.78rem;">
                  {{ JSON.stringify(ev.afterJson) }}
                </code>
                <span v-else class="muted">—</span>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>
  </div>
</template>
