<script setup lang="ts">
import { computed } from "vue";
import { useRoute, useRouter } from "vue-router";
import { useAuth } from "@/stores/auth";

const auth = useAuth();
const router = useRouter();
const route = useRoute();

const deniedNotice = computed(() => route.query.denied === "1");

function handleLogout() {
  auth.logout();
  router.push("/login");
}
</script>

<template>
  <a class="skip-link" href="#main-content">Aller au contenu principal</a>

  <header class="app-header">
    <div class="header-inner">
      <router-link class="brand" :to="auth.homePathForRole(auth.role.value)">
        PrésenceQR
      </router-link>

      <nav v-if="auth.isAuthenticated.value" class="nav-links" aria-label="Navigation principale">
        <template v-if="auth.role.value === 'student'">
          <router-link to="/student/history">Mes présences</router-link>
          <router-link to="/student/profile">Mon profil</router-link>
        </template>

        <template v-else-if="auth.role.value === 'teacher'">
          <router-link to="/teacher/sessions">Mes séances</router-link>
          <router-link to="/teacher/dashboard">Tableau de bord</router-link>
          <router-link to="/change-password">Mot de passe</router-link>
        </template>

        <template v-else-if="auth.role.value === 'admin'">
          <router-link to="/admin/users">Utilisateurs</router-link>
          <router-link to="/admin/import">Import CSV</router-link>
          <router-link to="/admin/groups">Groupes</router-link>
          <router-link to="/admin/modules">Modules</router-link>
          <router-link to="/admin/audit">Journal d'audit</router-link>
        </template>

        <button type="button" class="btn btn-secondary btn-sm" @click="handleLogout">
          Déconnexion ({{ auth.user.value?.name }})
        </button>
      </nav>
    </div>
  </header>

  <main id="main-content" class="container">
    <div v-if="deniedNotice" class="alert alert-warning" role="alert">
      Accès refusé : vous avez été redirigé vers votre espace autorisé.
    </div>
    <router-view />
  </main>
</template>
