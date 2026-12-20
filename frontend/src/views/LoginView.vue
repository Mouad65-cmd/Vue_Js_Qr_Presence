<script setup lang="ts">
import { ref } from "vue";
import { useRoute, useRouter } from "vue-router";
import { useAuth } from "@/stores/auth";

const auth = useAuth();
const route = useRoute();
const router = useRouter();

const email = ref("");
const password = ref("");
const error = ref("");
const loading = ref(false);

async function submitLogin() {
  error.value = "";
  loading.value = true;
  try {
    const user = await auth.login(email.value, password.value);
    const redirect = typeof route.query.redirect === "string" ? route.query.redirect : "";

    if (user.mustChangePassword) {
      await router.push({
        path: "/change-password",
        query: redirect ? { redirect, first: "1" } : { first: "1" },
      });
      return;
    }

    if (redirect && redirect.startsWith("/")) {
      await router.push(redirect);
    } else {
      await router.push(auth.homePathForRole(user.role));
    }
  } catch (err: any) {
    const msg = err?.response?.message || err?.message || "";
    if (msg.toLowerCase().includes("désactivé")) {
      error.value = "Compte désactivé ou retiré de la liste autorisée.";
    } else if (err?.status === 429) {
      error.value = "Trop de tentatives de connexion. Veuillez patienter avant de réessayer.";
    } else {
      error.value =
        "Connexion refusée : identifiants invalides ou personne non inscrite par l'administration.";
    }
  } finally {
    loading.value = false;
  }
}
</script>

<template>
  <div style="max-width: 440px; margin: 2rem auto;">
    <section class="card" aria-labelledby="login-heading">
      <h1 id="login-heading" class="card-title">Connexion à PrésenceQR</h1>
      <p class="muted">
        Seules les personnes inscrites par l'administration peuvent se connecter. Aucune création de
        compte libre n'est possible.
      </p>

      <div v-if="error" class="alert alert-error" role="alert">
        {{ error }}
      </div>

      <form @submit.prevent="submitLogin">
        <div class="form-group">
          <label for="login-email">Adresse e-mail de l'établissement</label>
          <input
            id="login-email"
            v-model="email"
            type="email"
            required
            autocomplete="username"
            placeholder="prenom.nom@ensa.local"
          />
        </div>

        <div class="form-group">
          <label for="login-password">Mot de passe</label>
          <input
            id="login-password"
            v-model="password"
            type="password"
            required
            autocomplete="current-password"
          />
        </div>

        <button type="submit" class="btn" style="width: 100%;" :disabled="loading">
          {{ loading ? "Connexion en cours..." : "Se connecter" }}
        </button>
      </form>
    </section>
  </div>
</template>
