<script setup lang="ts">
import { onMounted, ref } from "vue";
import { pb } from "@/api/pb";
import type { GroupRecord } from "@/types/models";

const groups = ref<GroupRecord[]>([]);
const code = ref("");
const label = ref("");
const error = ref("");
const success = ref("");

async function loadGroups() {
  try {
    groups.value = (await pb.collection("groups").getFullList({
      sort: "code",
    })) as unknown as GroupRecord[];
  } catch (err: any) {
    error.value = err?.message || "Erreur lors du chargement des groupes.";
  }
}

async function createGroup() {
  error.value = "";
  success.value = "";
  try {
    await pb.collection("groups").create({
      code: code.value.trim().toUpperCase(),
      label: label.value.trim(),
      active: true,
    });
    code.value = "";
    label.value = "";
    success.value = "Groupe créé.";
    await loadGroups();
  } catch (err: any) {
    error.value = err?.response?.message || err?.message || "Impossible de créer le groupe.";
  }
}

async function toggleActive(g: GroupRecord) {
  try {
    await pb.collection("groups").update(g.id, { active: !g.active });
    await loadGroups();
  } catch (err: any) {
    error.value = err?.message || "Erreur lors de la modification.";
  }
}

onMounted(loadGroups);
</script>

<template>
  <div>
    <h1>Administration — Groupes</h1>
    <div v-if="error" class="alert alert-error" role="alert">{{ error }}</div>
    <div v-if="success" class="alert alert-success" role="status">{{ success }}</div>

    <section class="card">
      <h2 class="card-title">Créer un groupe</h2>
      <form @submit.prevent="createGroup">
        <div class="grid-2">
          <div class="form-group">
            <label for="grp-code">Code du groupe (ex : GI2-G1)</label>
            <input id="grp-code" v-model="code" type="text" required />
          </div>
          <div class="form-group">
            <label for="grp-label">Intitulé</label>
            <input id="grp-label" v-model="label" type="text" required />
          </div>
        </div>
        <button type="submit" class="btn">Créer le groupe</button>
      </form>
    </section>

    <section class="card">
      <h2 class="card-title">Groupes existants</h2>
      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Code</th>
              <th>Intitulé</th>
              <th>État</th>
              <th>Action</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="g in groups" :key="g.id">
              <td><strong>{{ g.code }}</strong></td>
              <td>{{ g.label }}</td>
              <td>
                <span class="badge" :class="g.active ? 'badge-present' : 'badge-absent'">
                  {{ g.active ? "Actif" : "Inactif" }}
                </span>
              </td>
              <td>
                <button
                  type="button"
                  class="btn btn-secondary btn-sm"
                  @click="toggleActive(g)"
                >
                  {{ g.active ? "Désactiver" : "Activer" }}
                </button>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>
  </div>
</template>
