<script setup lang="ts">
import { onMounted, ref } from "vue";
import { apiFetch, pb } from "@/api/pb";
import type { ModuleRecord } from "@/types/models";

const modules = ref<ModuleRecord[]>([]);
const teachers = ref<any[]>([]);
const attachments = ref<any[]>([]);

const code = ref("");
const label = ref("");
const semester = ref("S5");

const attachTeacherId = ref("");
const attachModuleId = ref("");

const error = ref("");
const success = ref("");

async function loadData() {
  try {
    const [mList, uRes, tmList] = await Promise.all([
      pb.collection("modules").getFullList({ sort: "code" }),
      apiFetch<{ items: any[] }>("/api/presence/admin/users"),
      pb.collection("teacher_modules").getFullList({ expand: "teacher,module" }),
    ]);
    modules.value = mList as unknown as ModuleRecord[];
    teachers.value = uRes.items.filter((u) => u.role === "teacher" && u.active);
    attachments.value = tmList;

    if (!attachTeacherId.value && teachers.value.length > 0) {
      attachTeacherId.value = teachers.value[0].id;
    }
    if (!attachModuleId.value && modules.value.length > 0) {
      attachModuleId.value = modules.value[0].id;
    }
  } catch (err: any) {
    error.value = err?.message || "Erreur lors du chargement des modules.";
  }
}

async function createModule() {
  error.value = "";
  success.value = "";
  try {
    await pb.collection("modules").create({
      code: code.value.trim().toUpperCase(),
      label: label.value.trim(),
      semester: semester.value.trim(),
      active: true,
    });
    code.value = "";
    label.value = "";
    success.value = "Module créé.";
    await loadData();
  } catch (err: any) {
    error.value = err?.response?.message || err?.message || "Impossible de créer le module.";
  }
}

async function attachTeacher() {
  error.value = "";
  success.value = "";
  try {
    await pb.collection("teacher_modules").create({
      teacher: attachTeacherId.value,
      module: attachModuleId.value,
    });
    success.value = "Rattachement enseignant-module enregistré.";
    await loadData();
  } catch (err: any) {
    error.value = err?.response?.message || err?.message || "Rattachement impossible (déjà existant ?).";
  }
}

async function detachTeacher(id: string) {
  try {
    await pb.collection("teacher_modules").delete(id);
    await loadData();
  } catch (err: any) {
    error.value = err?.message || "Suppression impossible.";
  }
}

onMounted(loadData);
</script>

<template>
  <div>
    <h1>Administration — Modules et rattachements</h1>
    <div v-if="error" class="alert alert-error" role="alert">{{ error }}</div>
    <div v-if="success" class="alert alert-success" role="status">{{ success }}</div>

    <div class="grid-2">
      <section class="card">
        <h2 class="card-title">Créer un module</h2>
        <form @submit.prevent="createModule">
          <div class="form-group">
            <label for="mod-code">Code module (ex : INF-JS)</label>
            <input id="mod-code" v-model="code" type="text" required />
          </div>
          <div class="form-group">
            <label for="mod-label">Intitulé</label>
            <input id="mod-label" v-model="label" type="text" required />
          </div>
          <div class="form-group">
            <label for="mod-sem">Semestre</label>
            <input id="mod-sem" v-model="semester" type="text" />
          </div>
          <button type="submit" class="btn">Créer le module</button>
        </form>
      </section>

      <section class="card">
        <h2 class="card-title">Rattacher un enseignant à un module</h2>
        <form @submit.prevent="attachTeacher">
          <div class="form-group">
            <label for="att-teacher">Enseignant</label>
            <select id="att-teacher" v-model="attachTeacherId" required>
              <option v-for="t in teachers" :key="t.id" :value="t.id">
                {{ t.name }} ({{ t.email }})
              </option>
            </select>
          </div>
          <div class="form-group">
            <label for="att-module">Module</label>
            <select id="att-module" v-model="attachModuleId" required>
              <option v-for="m in modules" :key="m.id" :value="m.id">
                {{ m.code }} — {{ m.label }}
              </option>
            </select>
          </div>
          <button type="submit" class="btn">Rattacher</button>
        </form>
      </section>
    </div>

    <section class="card">
      <h2 class="card-title">Rattachements actifs</h2>
      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Enseignant</th>
              <th>Module</th>
              <th>Action</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="tm in attachments" :key="tm.id">
              <td>{{ tm.expand?.teacher?.name }} ({{ tm.expand?.teacher?.email }})</td>
              <td>{{ tm.expand?.module?.code }} — {{ tm.expand?.module?.label }}</td>
              <td>
                <button
                  type="button"
                  class="btn btn-danger btn-sm"
                  @click="detachTeacher(tm.id)"
                >
                  Retirer
                </button>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>
  </div>
</template>
