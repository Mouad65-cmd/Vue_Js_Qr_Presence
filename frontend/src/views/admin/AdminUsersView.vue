<script setup lang="ts">
import { onMounted, ref } from "vue";
import { apiFetch, pb } from "@/api/pb";
import type { GroupRecord } from "@/types/models";

const users = ref<any[]>([]);
const groups = ref<GroupRecord[]>([]);
const loading = ref(true);
const error = ref("");
const infoMsg = ref("");

// Create user form
const name = ref("");
const email = ref("");
const role = ref<"student" | "teacher" | "admin">("student");
const groupId = ref("");

async function loadAll() {
  loading.value = true;
  error.value = "";
  try {
    const [uRes, gList] = await Promise.all([
      apiFetch<{ items: any[] }>("/api/presence/admin/users"),
      pb.collection("groups").getFullList({ sort: "code" }),
    ]);
    users.value = uRes.items;
    groups.value = gList as unknown as GroupRecord[];
    if (!groupId.value && groups.value.length > 0) {
      groupId.value = groups.value[0].id;
    }
  } catch (err: any) {
    error.value = err?.message || "Impossible de charger les utilisateurs.";
  } finally {
    loading.value = false;
  }
}

async function createUser() {
  error.value = "";
  infoMsg.value = "";
  try {
    const res = await apiFetch<{ user: any; initialPassword: string }>(
      "/api/presence/admin/users",
      {
        method: "POST",
        body: JSON.stringify({
          name: name.value,
          email: email.value,
          role: role.value,
          group: role.value === "student" ? groupId.value : "",
        }),
      }
    );
    infoMsg.value = `Compte créé pour ${res.user.email}. Mot de passe initial à remettre : ${res.initialPassword}`;
    name.value = "";
    email.value = "";
    await loadAll();
  } catch (err: any) {
    error.value = err?.message || "Impossible de créer l'utilisateur.";
  }
}

async function updateUser(u: any, patch: Record<string, any>) {
  error.value = "";
  infoMsg.value = "";
  try {
    await apiFetch(`/api/presence/admin/users/${u.id}`, {
      method: "PATCH",
      body: JSON.stringify(patch),
    });
    infoMsg.value = `Utilisateur ${u.email} mis à jour (journalisé).`;
    await loadAll();
  } catch (err: any) {
    error.value = err?.message || "Erreur lors de la mise à jour.";
  }
}

async function resetPassword(u: any) {
  error.value = "";
  infoMsg.value = "";
  try {
    const res = await apiFetch<{ temporaryPassword: string }>(
      `/api/presence/admin/users/${u.id}/reset-password`,
      { method: "POST", body: JSON.stringify({}) }
    );
    infoMsg.value = `Nouveau mot de passe temporaire pour ${u.email} : ${res.temporaryPassword} (changement requis au prochain accès).`;
    await loadAll();
  } catch (err: any) {
    error.value = err?.message || "Impossible de réinitialiser le mot de passe.";
  }
}

async function gdprErase(u: any) {
  error.value = "";
  infoMsg.value = "";
  try {
    const res = await apiFetch<{ justificationsDeleted: number; attendanceAnonymized: number }>(
      `/api/presence/admin/users/${u.id}/gdpr-erase`,
      { method: "POST" }
    );
    infoMsg.value = `Compte anonymisé (${res.justificationsDeleted} justification(s) supprimée(s), ${res.attendanceAnonymized} présence(s) anonymisée(s)).`;
    await loadAll();
  } catch (err: any) {
    error.value = err?.message || "Impossible d'effacer le compte.";
  }
}

onMounted(loadAll);
</script>

<template>
  <div>
    <h1>Administration — Utilisateurs et rôles</h1>

    <div v-if="error" class="alert alert-error" role="alert">{{ error }}</div>
    <div v-if="infoMsg" class="alert alert-success" role="status">{{ infoMsg }}</div>

    <section class="card" aria-labelledby="create-user-heading">
      <h2 id="create-user-heading" class="card-title">Créer un utilisateur autorisé</h2>
      <form @submit.prevent="createUser">
        <div class="grid-2">
          <div class="form-group">
            <label for="u-name">Nom complet</label>
            <input id="u-name" v-model="name" type="text" required />
          </div>
          <div class="form-group">
            <label for="u-email">Adresse e-mail</label>
            <input id="u-email" v-model="email" type="email" required />
          </div>
          <div class="form-group">
            <label for="u-role">Rôle</label>
            <select id="u-role" v-model="role">
              <option value="student">Étudiant (défaut)</option>
              <option value="teacher">Enseignant</option>
              <option value="admin">Administrateur</option>
            </select>
          </div>
          <div v-if="role === 'student'" class="form-group">
            <label for="u-group">Groupe</label>
            <select id="u-group" v-model="groupId" required>
              <option v-for="g in groups" :key="g.id" :value="g.id">
                {{ g.code }} — {{ g.label }}
              </option>
            </select>
          </div>
        </div>
        <button type="submit" class="btn">Créer le compte</button>
      </form>
    </section>

    <section class="card" aria-labelledby="users-list-heading">
      <h2 id="users-list-heading" class="card-title">Liste des comptes ({{ users.length }})</h2>
      <p v-if="loading" class="muted">Chargement...</p>
      <div v-else class="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Nom</th>
              <th>E-mail</th>
              <th>Rôle</th>
              <th>Groupe</th>
              <th>État</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="u in users" :key="u.id">
              <td><strong>{{ u.name }}</strong></td>
              <td>{{ u.email }}</td>
              <td>
                <select
                  :value="u.role"
                  aria-label="Changer le rôle"
                  @change="updateUser(u, { role: ($event.target as HTMLSelectElement).value })"
                >
                  <option value="student">student</option>
                  <option value="teacher">teacher</option>
                  <option value="admin">admin</option>
                </select>
              </td>
              <td>
                <select
                  :value="u.group"
                  aria-label="Changer le groupe"
                  @change="updateUser(u, { group: ($event.target as HTMLSelectElement).value })"
                >
                  <option value="">—</option>
                  <option v-for="g in groups" :key="g.id" :value="g.id">{{ g.code }}</option>
                </select>
              </td>
              <td>
                <span class="badge" :class="u.active ? 'badge-present' : 'badge-absent'">
                  {{ u.active ? "Actif" : "Désactivé" }}
                </span>
              </td>
              <td>
                <div class="flex-row">
                  <button
                    type="button"
                    class="btn btn-secondary btn-sm"
                    @click="updateUser(u, { active: !u.active })"
                  >
                    {{ u.active ? "Retirer / Désactiver" : "Réactiver" }}
                  </button>
                  <button
                    type="button"
                    class="btn btn-secondary btn-sm"
                    @click="resetPassword(u)"
                  >
                    Réinit. MDP
                  </button>
                  <button
                    type="button"
                    class="btn btn-danger btn-sm"
                    @click="gdprErase(u)"
                  >
                    Anonymiser
                  </button>
                </div>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>
  </div>
</template>
