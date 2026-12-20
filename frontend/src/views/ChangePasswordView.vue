<script setup lang="ts">
import { computed, ref } from "vue";
import { useRoute, useRouter } from "vue-router";
import { apiFetch, pb } from "@/api/pb";
import { useAuth } from "@/stores/auth";

const auth = useAuth();
const route = useRoute();
const router = useRouter();

const oldPassword = ref("");
const newPassword = ref("");
const confirmPassword = ref("");
const error = ref("");
const success = ref("");
const loading = ref(false);

const isFirstAccess = computed(() => route.query.first === "1" || auth.mustChangePassword.value);

async function submitChange() {
  error.value = "";
  success.value = "";

  if (newPassword.value.length < 8) {
    error.value = "Le nouveau mot de passe doit contenir au moins 8 caractères.";
    return;
  }
  if (newPassword.value !== confirmPassword.value) {
    error.value = "La confirmation ne correspond pas au nouveau mot de passe.";
    return;
  }

  loading.value = true;
  try {
    await apiFetch("/api/presence/auth/change-password", {
      method: "POST",
      body: JSON.stringify({
        oldPassword: oldPassword.value,
        newPassword: newPassword.value,
      }),
    });
    // Refresh token/record so mustChangePassword is false
    await pb.collection("users").authRefresh();
    success.value = "Mot de passe modifié avec succès.";
    const redirect = typeof route.query.redirect === "string" ? route.query.redirect : "";
    setTimeout(() => {
      if (redirect && redirect.startsWith("/")) {
        router.push(redirect);
      } else {
        router.push(auth.homePathForRole(auth.role.value));
      }
    }, 400);
  } catch (err: any) {
    error.value = err?.message || "Impossible de modifier le mot de passe.";
  } finally {
    loading.value = false;
  }
}
</script>

<template>
  <div style="max-width: 480px; margin: 1.5rem auto;">
    <section class="card" aria-labelledby="pwd-heading">
      <h1 id="pwd-heading" class="card-title">Changer votre mot de passe</h1>

      <div v-if="isFirstAccess" class="alert alert-info" role="status">
        Premier accès ou réinitialisation : vous devez définir un mot de passe personnel (minimum 8
        caractères) avant d'accéder à l'application.
      </div>

      <div v-if="error" class="alert alert-error" role="alert">{{ error }}</div>
      <div v-if="success" class="alert alert-success" role="status">{{ success }}</div>

      <form @submit.prevent="submitChange">
        <div class="form-group">
          <label for="old-pwd">Mot de passe actuel (ou initial)</label>
          <input
            id="old-pwd"
            v-model="oldPassword"
            type="password"
            required
            autocomplete="current-password"
          />
        </div>

        <div class="form-group">
          <label for="new-pwd">Nouveau mot de passe (min. 8 caractères)</label>
          <input
            id="new-pwd"
            v-model="newPassword"
            type="password"
            required
            minlength="8"
            autocomplete="new-password"
          />
        </div>

        <div class="form-group">
          <label for="confirm-pwd">Confirmer le nouveau mot de passe</label>
          <input
            id="confirm-pwd"
            v-model="confirmPassword"
            type="password"
            required
            minlength="8"
            autocomplete="new-password"
          />
        </div>

        <button type="submit" class="btn" :disabled="loading">
          {{ loading ? "Enregistrement..." : "Valider le nouveau mot de passe" }}
        </button>
      </form>
    </section>
  </div>
</template>
