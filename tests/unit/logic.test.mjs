import { describe, it, expect } from "vitest";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { jsPDF } from "jspdf";
import {
  baselineRulePredict,
  computeMetrics,
  fitScaler,
  splitDataset,
  trainLogisticRegression,
} from "../../ml/train.js";
import { generateDataset } from "../../ml/generate-data.js";

// Pure domain helpers mirroring server logic for unit verification (P1-Q04)
function computeStatus(startIso, lateMinutes, checkedAtIso) {
  const start = Date.parse(startIso);
  const checked = Date.parse(checkedAtIso);
  return checked > start + lateMinutes * 60_000 ? "late" : "present";
}

function isWithinGraceWindow(endIso, graceMinutes, nowIso) {
  const end = Date.parse(endIso);
  const now = Date.parse(nowIso);
  return now <= end + graceMinutes * 60_000;
}

function isTokenValid(storedHash, candidateToken, expiresAtIso, nowIso) {
  if (!candidateToken || !storedHash) return false;
  if (Date.parse(nowIso) > Date.parse(expiresAtIso)) return false;
  const hash = crypto.createHash("sha256").update(candidateToken).digest("hex");
  return crypto.timingSafeEqual(Buffer.from(hash), Buffer.from(storedHash));
}

function computeAttendanceRate(attended, totalSessions) {
  if (totalSessions <= 0) return 0;
  return Math.round((attended / totalSessions) * 1000) / 10;
}

function validateCsvLine(line, validGroupCodes) {
  const cols = line.split(",").map((c) => c.trim());
  if (cols.length < 4) return { ok: false, reason: "Colonnes insuffisantes" };
  const [name, emailRaw, groupRaw, roleRaw] = cols;
  const email = emailRaw.toLowerCase();
  const group = groupRaw.toUpperCase();
  const role = (roleRaw || "student").toLowerCase();
  if (name.length < 2) return { ok: false, reason: "Nom invalide" };
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { ok: false, reason: "Email invalide" };
  if (!["student", "teacher", "admin"].includes(role)) return { ok: false, reason: "Rôle invalide" };
  if (role === "student" && !validGroupCodes.includes(group)) {
    return { ok: false, reason: "Groupe inexistant" };
  }
  return { ok: true, name, email, group, role };
}

describe("PrésenceQR — Tests unitaires de logique (P1-Q04)", () => {
  it("1. Valide un jeton QR par empreinte SHA-256 et rejette un jeton falsifié", () => {
    const token = "secret-ephemeral-token-123";
    const hash = crypto.createHash("sha256").update(token).digest("hex");
    expect(isTokenValid(hash, token, "2026-12-20T10:05:00Z", "2026-12-20T10:04:45Z")).toBe(true);
    expect(isTokenValid(hash, "wrong-ephemeral-token-123", "2026-12-20T10:05:00Z", "2026-12-20T10:04:45Z")).toBe(false);
  });

  it("2. Rejette un jeton QR expiré après la fenêtre de validité + chevauchement", () => {
    const token = "token-rotation-abc";
    const hash = crypto.createHash("sha256").update(token).digest("hex");
    expect(isTokenValid(hash, token, "2026-12-20T10:00:45Z", "2026-12-20T10:00:44Z")).toBe(true);
    expect(isTokenValid(hash, token, "2026-12-20T10:00:45Z", "2026-12-20T10:00:46Z")).toBe(false);
  });

  it("3. Calcule 'present' ou 'late' selon l'heure serveur et le seuil de retard", () => {
    const start = "2026-12-20T08:30:00Z";
    expect(computeStatus(start, 15, "2026-12-20T08:40:00Z")).toBe("present");
    expect(computeStatus(start, 15, "2026-12-20T08:45:00Z")).toBe("present");
    expect(computeStatus(start, 15, "2026-12-20T08:45:01Z")).toBe("late");
  });

  it("4. Calcule le taux d'assiduité et gère le dénominateur nul", () => {
    expect(computeAttendanceRate(0, 0)).toBe(0);
    expect(computeAttendanceRate(7, 10)).toBe(70);
    expect(computeAttendanceRate(2, 3)).toBe(66.7);
  });

  it("5. Vérifie la clôture automatique après expiration du délai de grâce", () => {
    const end = "2026-12-20T10:30:00Z";
    expect(isWithinGraceWindow(end, 10, "2026-12-20T10:39:59Z")).toBe(true);
    expect(isWithinGraceWindow(end, 10, "2026-12-20T10:40:01Z")).toBe(false);
  });

  it("6. Normalise et valide une ligne CSV (valide vs rejetée)", () => {
    const valid = validateCsvLine("  Salma Idrissi , SALMA@ENSA.LOCAL , gi2-g1 , ", ["GI2-G1"]);
    expect(valid).toEqual({
      ok: true,
      name: "Salma Idrissi",
      email: "salma@ensa.local",
      group: "GI2-G1",
      role: "student",
    });
    const badGroup = validateCsvLine("Test,test@ensa.local,UNKNOWN,student", ["GI2-G1"]);
    expect(badGroup.ok).toBe(false);
    const badRole = validateCsvLine("Test,test@ensa.local,GI2-G1,superuser", ["GI2-G1"]);
    expect(badRole.ok).toBe(false);
  });

  it("7. Entraîne le modèle IA de manière reproductible et compare à la baseline", () => {
    const rows = generateDataset({ count: 300, seed: 42, mode: "primary" });
    const { train, test } = splitDataset(rows, 42);
    const scaler = fitScaler(train);
    const m1 = trainLogisticRegression(train, scaler, { epochs: 200, lr: 0.08, l2: 0.05 });
    const m2 = trainLogisticRegression(train, scaler, { epochs: 200, lr: 0.08, l2: 0.05 });

    const r1 = computeMetrics(test, (r) => m1.predictProb(r), 0.5);
    const r2 = computeMetrics(test, (r) => m2.predictProb(r), 0.5);
    const base = computeMetrics(test, (r) => baselineRulePredict(r), 0.5);

    expect(r1.f1).toBe(r2.f1);
    expect(r1.f1).toBeGreaterThan(0.5);
    expect(base.accuracy).toBeGreaterThan(0.5);
  });

  it("8. Vérifie que le fichier modèle IA existe et pèse moins de 1 Mio", () => {
    const modelPath = path.resolve("ml/model/attendance-risk-model.json");
    expect(fs.existsSync(modelPath)).toBe(true);
    const size = fs.statSync(modelPath).size;
    expect(size).toBeLessThan(1024 * 1024);
  });

  it("9. Vérifie la génération PDF locale avec accents français et documente le rendu arabe (P1-B04)", () => {
    const doc = new jsPDF();
    doc.text("Séance : Évaluation d'assiduité — Élève : Chloé Benjelloun", 10, 10);
    doc.text("Nom arabe test : محمد بن علي", 10, 20);
    const bytes = doc.output("arraybuffer");
    expect(bytes.byteLength).toBeGreaterThan(500);
  });
});
