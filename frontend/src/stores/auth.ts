import { reactive, computed } from "vue";
import { pb } from "@/api/pb";
import type { AuthUser, UserRole } from "@/types/models";

const state = reactive<{
  user: AuthUser | null;
  ready: boolean;
}>({
  user: (pb.authStore.record as unknown as AuthUser) || null,
  ready: false,
});

pb.authStore.onChange((_token, record) => {
  state.user = (record as unknown as AuthUser) || null;
});

export function useAuth() {
  const isAuthenticated = computed(() => pb.authStore.isValid && !!state.user);
  const role = computed<UserRole | null>(() => state.user?.role || null);
  const mustChangePassword = computed(() => !!state.user?.mustChangePassword);

  async function init() {
    if (pb.authStore.isValid) {
      try {
        await pb.collection("users").authRefresh();
        state.user = pb.authStore.record as unknown as AuthUser;
      } catch {
        pb.authStore.clear();
        state.user = null;
      }
    }
    state.ready = true;
  }

  async function login(email: string, password: string) {
    const authData = await pb.collection("users").authWithPassword(email.trim().toLowerCase(), password);
    state.user = authData.record as unknown as AuthUser;
    return state.user;
  }

  function logout() {
    pb.authStore.clear();
    state.user = null;
  }

  function homePathForRole(r: UserRole | null): string {
    if (r === "admin") return "/admin/users";
    if (r === "teacher") return "/teacher/sessions";
    if (r === "student") return "/student/history";
    return "/login";
  }

  return {
    state,
    user: computed(() => state.user),
    isAuthenticated,
    role,
    mustChangePassword,
    init,
    login,
    logout,
    homePathForRole,
  };
}
