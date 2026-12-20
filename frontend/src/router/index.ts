import { createRouter, createWebHistory } from "vue-router";
import { useAuth } from "@/stores/auth";
import type { UserRole } from "@/types/models";

const LoginView = () => import("@/views/LoginView.vue");
const ChangePasswordView = () => import("@/views/ChangePasswordView.vue");
const StudentHistoryView = () => import("@/views/student/StudentHistoryView.vue");
const StudentPointView = () => import("@/views/student/StudentPointView.vue");
const StudentProfileView = () => import("@/views/student/StudentProfileView.vue");
const TeacherSessionsView = () => import("@/views/teacher/TeacherSessionsView.vue");
const TeacherSessionDetailView = () => import("@/views/teacher/TeacherSessionDetailView.vue");
const TeacherDashboardView = () => import("@/views/teacher/TeacherDashboardView.vue");
const TeacherModuleReportView = () => import("@/views/teacher/TeacherModuleReportView.vue");
const AdminUsersView = () => import("@/views/admin/AdminUsersView.vue");
const AdminImportView = () => import("@/views/admin/AdminImportView.vue");
const AdminGroupsView = () => import("@/views/admin/AdminGroupsView.vue");
const AdminModulesView = () => import("@/views/admin/AdminModulesView.vue");
const AdminAuditView = () => import("@/views/admin/AdminAuditView.vue");

declare module "vue-router" {
  interface RouteMeta {
    public?: boolean;
    roles?: UserRole[];
  }
}

export const router = createRouter({
  history: createWebHistory(),
  routes: [
    { path: "/", redirect: "/login" },
    { path: "/login", name: "login", component: LoginView, meta: { public: true } },
    {
      path: "/change-password",
      name: "change-password",
      component: ChangePasswordView,
      meta: { roles: ["student", "teacher", "admin"] },
    },
    {
      path: "/student/history",
      name: "student-history",
      component: StudentHistoryView,
      meta: { roles: ["student"] },
    },
    {
      path: "/student/profile",
      name: "student-profile",
      component: StudentProfileView,
      meta: { roles: ["student"] },
    },
    {
      path: "/student/point/:sessionId",
      name: "student-point",
      component: StudentPointView,
      meta: { roles: ["student"] },
    },
    {
      path: "/teacher/dashboard",
      name: "teacher-dashboard",
      component: TeacherDashboardView,
      meta: { roles: ["teacher"] },
    },
    {
      path: "/teacher/sessions",
      name: "teacher-sessions",
      component: TeacherSessionsView,
      meta: { roles: ["teacher"] },
    },
    {
      path: "/teacher/sessions/:sessionId",
      name: "teacher-session-detail",
      component: TeacherSessionDetailView,
      meta: { roles: ["teacher"] },
    },
    {
      path: "/teacher/modules/:moduleId/report",
      name: "teacher-module-report",
      component: TeacherModuleReportView,
      meta: { roles: ["teacher"] },
    },
    {
      path: "/admin/users",
      name: "admin-users",
      component: AdminUsersView,
      meta: { roles: ["admin"] },
    },
    {
      path: "/admin/import",
      name: "admin-import",
      component: AdminImportView,
      meta: { roles: ["admin"] },
    },
    {
      path: "/admin/groups",
      name: "admin-groups",
      component: AdminGroupsView,
      meta: { roles: ["admin"] },
    },
    {
      path: "/admin/modules",
      name: "admin-modules",
      component: AdminModulesView,
      meta: { roles: ["admin"] },
    },
    {
      path: "/admin/audit",
      name: "admin-audit",
      component: AdminAuditView,
      meta: { roles: ["admin"] },
    },
    { path: "/:pathMatch(.*)*", redirect: "/login" },
  ],
});

router.beforeEach(async (to) => {
  const auth = useAuth();
  if (!auth.state.ready) {
    await auth.init();
  }

  if (to.meta.public) {
    if (to.path === "/login" && auth.isAuthenticated.value) {
      const redirect = typeof to.query.redirect === "string" ? to.query.redirect : "";
      if (redirect && redirect.startsWith("/")) {
        return redirect;
      }
      return auth.homePathForRole(auth.role.value);
    }
    return true;
  }

  if (!auth.isAuthenticated.value) {
    return { path: "/login", query: { redirect: to.fullPath } };
  }

  // P1-F38: Enforce first-access password change while preserving redirect target
  if (auth.mustChangePassword.value && to.path !== "/change-password") {
    return {
      path: "/change-password",
      query: { redirect: to.fullPath, first: "1" },
    };
  }

  if (to.meta.roles && auth.role.value && !to.meta.roles.includes(auth.role.value)) {
    return {
      path: auth.homePathForRole(auth.role.value),
      query: { denied: "1" },
    };
  }

  return true;
});
