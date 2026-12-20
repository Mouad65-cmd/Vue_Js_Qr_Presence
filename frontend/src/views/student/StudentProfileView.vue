<script setup lang="ts">
import { onMounted, ref } from "vue";
import { apiFetch } from "@/api/pb";

const profile = ref<{
  name: string;
  email: string;
  role: string;
  group: { id: string; code: string; label: string } | null;
} | null>(null);
const error = ref("");

onMounted(async () => {
  try {
    const res = await apiFetch<{ profile: any }>("/api/presence/student/dashboard");
    profile.value = res.profile;
  } catch (err: any) {
    error.value = err?.message || "Impossible de charger le profil.";
  }
});
</script>

<template>
  <div style="max-width: 560px; margin: 1rem auto;">
    <section class="card" aria-labelledby="profile-heading">
      <h1 id="profile-heading" class="card-title">Mon profil étudiant</h1>
      <div v-if="error" class="alert alert-error" role="alert">{{ error }}</div>
      <div v-else-if="profile">
        <p><strong>Nom :</strong> {{ profile.name }}</p>
        <p><strong>Adresse e-mail :</strong> {{ profile.email }}</p>
        <p><strong>Rôle :</strong> Étudiant (fixé par l'administration)</p>
        <p>
          <strong>Groupe :</strong>
          {{ profile.group ? `${profile.group.code} — ${profile.group.label}` : "Non affecté" }}
        </p>
        <p class="muted">
          Votre nom, votre groupe et votre rôle sont gérés par l'administration et ne peuvent pas
          être modifiés ici.
        </p>
        <router-link to="/change-password" class="btn">Changer mon mot de passe</router-link>
      </div>
      <p v-else class="muted">Chargement...</p>
    </section>
  </div>
</template>
