/**
 * Script de peuplement pour la recette et la démonstration locale (P1-L4).
 * Crée 1 administrateur, 1 enseignant, 2 étudiants, 2 groupes, 2 modules et 1 séance d'exemple.
 * Aucun mot de passe réel n'est utilisé : comptes fictifs de recette uniquement.
 */
import { execFileSync, spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import PocketBase from "pocketbase";

const ROOT = path.resolve(".");
const PB_BIN = process.platform === "win32"
  ? path.join(ROOT, "pb_bin", "pocketbase.exe")
  : path.join(ROOT, "pb_bin", "pocketbase");
const DATA_DIR = path.join(ROOT, "pb_data");

if (!fs.existsSync(PB_BIN)) {
  throw new Error("PocketBase absent. Lancez d'abord: npm run setup:pb");
}

fs.mkdirSync(DATA_DIR, { recursive: true });

execFileSync(
  PB_BIN,
  ["migrate", "up", `--dir=${DATA_DIR}`, `--migrationsDir=${path.join(ROOT, "pb_migrations")}`, `--hooksDir=${path.join(ROOT, "pb_hooks")}`],
  { stdio: "inherit" }
);

const opsEmail = process.env.PB_OPS_EMAIL || "exploitant@local.invalid";
const opsPass = process.env.PB_OPS_PASS || "ExploitantTest!2026";

execFileSync(PB_BIN, ["superuser", "upsert", opsEmail, opsPass, `--dir=${DATA_DIR}`], { stdio: "inherit" });

const port = 18095;
const baseUrl = `http://127.0.0.1:${port}`;
const child = spawn(
  PB_BIN,
  [
    "serve",
    `--dir=${DATA_DIR}`,
    `--migrationsDir=${path.join(ROOT, "pb_migrations")}`,
    `--hooksDir=${path.join(ROOT, "pb_hooks")}`,
    `--http=127.0.0.1:${port}`,
  ],
  { stdio: "pipe" }
);

async function waitReady() {
  for (let i = 0; i < 30; i++) {
    try {
      const r = await fetch(`${baseUrl}/api/presence/health`);
      if (r.ok) return;
    } catch {}
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error("PocketBase non joignable pour le seed");
}

try {
  await waitReady();
  const pb = new PocketBase(baseUrl);
  await pb.collection("_superusers").authWithPassword(opsEmail, opsPass);

  const ensureGroup = async (code, label) => {
    try {
      return await pb.collection("groups").getFirstListItem(`code="${code}"`);
    } catch {
      return await pb.collection("groups").create({ code, label, active: true });
    }
  };
  const ensureModule = async (code, label, semester) => {
    try {
      return await pb.collection("modules").getFirstListItem(`code="${code}"`);
    } catch {
      return await pb.collection("modules").create({ code, label, semester, active: true });
    }
  };
  const ensureUser = async (name, email, password, role, groupId = "") => {
    try {
      return await pb.collection("users").getFirstListItem(`email="${email}"`);
    } catch {
      return await pb.collection("users").create({
        name,
        email,
        password,
        passwordConfirm: password,
        emailVisibility: true,
        verified: true,
        role,
        group: groupId,
        active: true,
        mustChangePassword: false,
        removedFromList: false,
      });
    }
  };

  const g1 = await ensureGroup("GI2-G1", "Génie Informatique 2 — Groupe 1");
  await ensureGroup("GI2-G2", "Génie Informatique 2 — Groupe 2");
  const m1 = await ensureModule("INF-JS-VUE", "Développement backend JS & Vue.js", "S5");
  await ensureModule("INF-SEC", "Sécurité des applications", "S5");

  await ensureUser("Admin Recette", "admin.test@ensa.local", "RecetteAdmin2026!", "admin");
  const prof = await ensureUser("Prof. Karim Benali", "prof.test@ensa.local", "RecetteProf2026!", "teacher");
  await ensureUser("Salma Idrissi", "etu1.test@ensa.local", "RecetteEtu1!2026", "student", g1.id);
  await ensureUser("Youssef El Amrani", "etu2.test@ensa.local", "RecetteEtu2!2026", "student", g1.id);

  try {
    await pb.collection("teacher_modules").getFirstListItem(`teacher="${prof.id}" && module="${m1.id}"`);
  } catch {
    await pb.collection("teacher_modules").create({ teacher: prof.id, module: m1.id });
  }

  console.log("Seed de recette terminé avec succès dans pb_data/.");
} finally {
  child.kill("SIGKILL");
}
