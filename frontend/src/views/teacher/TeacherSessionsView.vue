<script setup lang="ts">
import { onMounted, ref } from "vue";
import { apiFetch, pb } from "@/api/pb";
import { useAuth } from "@/stores/auth";
import { formatDateTimeFr, statusLabelFr } from "@/utils/logic";
import type { GroupRecord, ModuleRecord } from "@/types/models";

const auth = useAuth();
const loading = ref(true);
const error = ref("");
const success = ref("");

const assignedModules = ref<ModuleRecord[]>([]);
const groups = ref<GroupRecord[]>([]);
const sessions = ref<any[]>([]);
const pendingJustifsCount = ref(0);

// Create session form
const moduleId = ref("");
const groupId = ref("");
const title = ref("");
const startLocal = ref("");
const endLocal = ref("");
const graceMinutes = ref(10);
const lateThresholdMinutes = ref(15);
const isMakeup = ref(false);
const parentSessionId = ref("");
const targetStudentsText = ref("");
const creating = ref(false);

// Duplicate dialog
const dupWeeks = ref<Record<string, number>>({});

function initDefaultTimes() {
  const now = new Date();
  const start = new Date(now.getTime());
  start.setMinutes(0, 0, 0);
  const end = new Date(start.getTime() + 2 * 60 * 60 * 1000);
  const toLocalInput = (d: Date) => {
    const pad = (n: number) => String(n).padStart(2, "0");
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
  };
  startLocal.value = toLocalInput(start);
  endLocal.value = toLocalInput(end);
}

async function loadData() {
  loading.value = true;
  error.value = "";
  try {
    const uid = auth.user.value?.id || "";
    const [tmList, grpList, sessList, justifs] = await Promise.all([
      pb.collection("teacher_modules").getFullList({
        filter: `teacher = "${uid}"`,
        expand: "module",
      }),
      pb.collection("groups").getFullList({ filter: "active = true", sort: "code" }),
      pb.collection("sessions").getFullList({
        filter: `teacher = "${uid}"`,
        sort: "-startTime",
        expand: "module,group",
      }),
      pb.collection("absence_justifications").getFullList({
        filter: `status = "pending" && session.teacher = "${uid}"`,
      }),
    ]);

    assignedModules.value = tmList
      .map((tm: any) => tm.expand?.module)
      .filter((m: any) => m && m.active);
    groups.value = grpList as unknown as GroupRecord[];
    sessions.value = sessList;
    pendingJustifsCount.value = justifs.length;

    if (!moduleId.value && assignedModules.value.length > 0) {
      moduleId.value = assignedModules.value[0].id;
    }
    if (!groupId.value && groups.value.length > 0) {
      groupId.value = groups.value[0].id;
    }
  } catch (err: any) {
    error.value = err?.message || "Erreur lors du chargement des séances.";
  } finally {
    loading.value = false;
  }
}

async function createSession() {
  error.value = "";
  success.value = "";
  creating.value = true;
  try {
    const payload: any = {
      module: moduleId.value,
      group: groupId.value,
      teacher: auth.user.value?.id,
      title: title.value.trim(),
      startTime: new Date(startLocal.value).toISOString(),
      endTime: new Date(endLocal.value).toISOString(),
      graceMinutes: Number(graceMinutes.value),
      lateThresholdMinutes: Number(lateThresholdMinutes.value),
      status: "planned",
      isMakeup: isMakeup.value,
    };

    if (isMakeup.value && parentSessionId.value) {
      payload.parentSession = parentSessionId.value;
      const parentRoster = await apiFetch<any>(`/api/presence/sessions/${parentSessionId.value}/roster`);
      const emails = targetStudentsText.value
        .split(/[\s,;]+/)
        .map((s) => s.trim().toLowerCase())
        .filter(Boolean);
      const matchedIds = parentRoster.roster
        .filter((r: any) =>
          emails.length > 0 ? emails.includes(r.email.toLowerCase()) : !r.attendance
        )
        .map((r: any) => r.studentId);
      payload.targetStudents = matchedIds;
    }

    await pb.collection("sessions").create(payload);
    title.value = "";
    isMakeup.value = false;
    parentSessionId.value = "";
    targetStudentsText.value = "";
    success.value = "Séance créée avec succès.";
    await loadData();
  } catch (err: any) {
    error.value = err?.response?.message || err?.message || "Impossible de créer la séance.";
  } finally {
    creating.value = false;
  }
}

async function openSession(id: string) {
  error.value = "";
  try {
    await apiFetch(`/api/presence/sessions/${id}/open`, { method: "POST" });
    await loadData();
  } catch (err: any) {
    error.value = err?.message || "Impossible d'ouvrir la séance.";
  }
}

async function closeSession(id: string) {
  error.value = "";
  try {
    await apiFetch(`/api/presence/sessions/${id}/close`, { method: "POST" });
    await loadData();
  } catch (err: any) {
    error.value = err?.message || "Impossible de clôturer la séance.";
  }
}

async function duplicateSession(id: string) {
  error.value = "";
  success.value = "";
  const weeks = dupWeeks.value[id] || 1;
  try {
    const res = await apiFetch<{ createdCount: number }>(`/api/presence/sessions/${id}/duplicate`, {
      method: "POST",
      body: JSON.stringify({ weeks }),
    });
    success.value = `${res.createdCount} séance(s) récurrente(s) créée(s).`;
    await loadData();
  } catch (err: any) {
    error.value = err?.message || "Impossible de dupliquer la séance.";
  }
}

onMounted(() => {
  initDefaultTimes();
  loadData();
});
</script>

<template>
  <div>
    <h1>Espace enseignant — Mes séances</h1>

    <div v-if="pendingJustifsCount > 0" class="alert alert-info" role="status">
      <strong>{{ pendingJustifsCount }} justification(s) d'absence</strong> en attente de décision
      dans vos séances.
    </div>

    <div v-if="error" class="alert alert-error" role="alert">{{ error }}</div>
    <div v-if="success" class="alert alert-success" role="status">{{ success }}</div>

    <section class="card" aria-labelledby="new-session-heading">
      <h2 id="new-session-heading" class="card-title">Créer une séance</h2>

      <div v-if="assignedModules.length === 0" class="alert alert-warning">
        Aucun module ne vous est encore rattaché. Contactez l'administrateur.
      </div>

      <form v-else @submit.prevent="createSession">
        <div class="grid-2">
          <div class="form-group">
            <label for="sess-module">Module (rattaché à votre compte)</label>
            <select id="sess-module" v-model="moduleId" required>
              <option v-for="m in assignedModules" :key="m.id" :value="m.id">
                {{ m.code }} — {{ m.label }}
              </option>
            </select>
          </div>

          <div class="form-group">
            <label for="sess-group">Groupe</label>
            <select id="sess-group" v-model="groupId" required>
              <option v-for="g in groups" :key="g.id" :value="g.id">
                {{ g.code }} — {{ g.label }}
              </option>
            </select>
          </div>

          <div class="form-group">
            <label for="sess-title">Intitulé de la séance</label>
            <input
              id="sess-title"
              v-model="title"
              type="text"
              required
              placeholder="Ex : CM3 — Architecture REST"
            />
          </div>

          <div class="form-group">
            <label for="sess-start">Début</label>
            <input id="sess-start" v-model="startLocal" type="datetime-local" required />
          </div>

          <div class="form-group">
            <label for="sess-end">Fin</label>
            <input id="sess-end" v-model="endLocal" type="datetime-local" required />
          </div>

          <div class="grid-2">
            <div class="form-group">
              <label for="sess-late">Seuil retard (min)</label>
              <input
                id="sess-late"
                v-model.number="lateThresholdMinutes"
                type="number"
                min="0"
                max="180"
                required
              />
            </div>
            <div class="form-group">
              <label for="sess-grace">Délai de grâce (min)</label>
              <input
                id="sess-grace"
                v-model.number="graceMinutes"
                type="number"
                min="0"
                max="60"
                required
              />
            </div>
          </div>
        </div>

        <div class="form-group">
          <label style="display: flex; align-items: center; gap: 0.5rem; font-weight: 500;">
            <input v-model="isMakeup" type="checkbox" style="width: auto;" />
            Séance de rattrapage (P1-F28)
          </label>
        </div>

        <div v-if="isMakeup" class="grid-2">
          <div class="form-group">
            <label for="parent-sess">Séance d'origine</label>
            <select id="parent-sess" v-model="parentSessionId" required>
              <option value="">Choisir une séance clôturée</option>
              <option v-for="s in sessions" :key="s.id" :value="s.id">
                {{ s.title }} ({{ formatDateTimeFr(s.startTime) }})
              </option>
            </select>
          </div>
          <div class="form-group">
            <label for="target-emails">
              E-mails ciblés (laisser vide = tous les absents de la séance d'origine)
            </label>
            <input
              id="target-emails"
              v-model="targetStudentsText"
              type="text"
              placeholder="etu1@ensa.local, etu2@ensa.local"
            />
          </div>
        </div>

        <button type="submit" class="btn" :disabled="creating">
          {{ creating ? "Création..." : "Créer la séance" }}
        </button>
      </form>
    </section>

    <section class="card" aria-labelledby="sessions-list-heading">
      <h2 id="sessions-list-heading" class="card-title">Mes séances</h2>
      <p v-if="loading" class="muted">Chargement...</p>
      <div v-else-if="sessions.length === 0" class="muted">Aucune séance créée.</div>

      <div v-else class="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Module</th>
              <th>Groupe</th>
              <th>Séance</th>
              <th>Horaires</th>
              <th>État</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="s in sessions" :key="s.id">
              <td><strong>{{ s.expand?.module?.code }}</strong></td>
              <td>{{ s.expand?.group?.code }}</td>
              <td>
                {{ s.title }}
                <span v-if="s.isMakeup" class="badge badge-planned">Rattrapage</span>
              </td>
              <td>{{ formatDateTimeFr(s.startTime) }}</td>
              <td>
                <span class="badge" :class="'badge-' + s.status">
                  {{ statusLabelFr(s.status) }}
                </span>
              </td>
              <td>
                <div class="flex-row">
                  <router-link :to="`/teacher/sessions/${s.id}`" class="btn btn-sm">
                    Ouvrir / Suivi
                  </router-link>
                  <button
                    v-if="s.status === 'planned'"
                    type="button"
                    class="btn btn-secondary btn-sm"
                    @click="openSession(s.id)"
                  >
                    Démarrer
                  </button>
                  <button
                    v-if="s.status === 'open'"
                    type="button"
                    class="btn btn-danger btn-sm"
                    @click="closeSession(s.id)"
                  >
                    Clôturer
                  </button>
                  <div class="flex-row" style="gap: 0.25rem;">
                    <input
                      v-model.number="dupWeeks[s.id]"
                      type="number"
                      min="1"
                      max="12"
                      placeholder="1"
                      aria-label="Nombre de semaines à dupliquer"
                      style="width: 55px; padding: 0.25rem;"
                    />
                    <button
                      type="button"
                      class="btn btn-secondary btn-sm"
                      @click="duplicateSession(s.id)"
                    >
                      Dupliquer (sem.)
                    </button>
                  </div>
                </div>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>
  </div>
</template>
