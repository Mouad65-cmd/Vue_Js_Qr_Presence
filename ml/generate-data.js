/**
 * Générateur de données synthétiques pour le module d'alerte d'assiduité (P1-I02, P1-I11, P1-I13).
 *
 * Hypothèses du générateur principal (primary) :
 * - Base : un étudiant assidu (taux récent élevé, 0 absence consécutive) a un risque faible (~8%).
 * - Le risque d'absence augmente fortement quand `recentAttendanceRate` baisse.
 * - Chaque absence consécutive récente (`consecutiveAbsences`) accroît la probabilité d'une nouvelle absence.
 * - Le créneau tôt le matin (08h-10h, `isEarlyMorning = 1`) ajoute un malus modéré (+0.55 logit).
 * - Un taux élevé de retards récents (`recentLateRate`) indique un désengagement léger (+0.70 logit).
 * - Un bruit aléatoire réaliste (facteurs imprévus : maladie, transport, famille) est simulé via tirage de Bernoulli.
 *
 * Hypothèses du second générateur (shifted / P1-I13) :
 * - Population différente (nouveau semestre / autre filière) : le créneau de l'après-midi a autant de poids que le matin,
 *   l'effet des absences consécutives est plus faible, et le bruit aléatoire imprévu est plus élevé (évènements externes).
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATASETS_DIR = path.join(__dirname, "datasets");

export function createRng(seed) {
  let s = seed >>> 0;
  return function next() {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function sigmoid(z) {
  return 1 / (1 + Math.exp(-z));
}

export function generateDataset(options) {
  const {
    count = 2000,
    seed = 42,
    mode = "primary",
  } = options || {};

  const rng = createRng(seed);
  const rows = [];

  for (let i = 0; i < count; i++) {
    // Generate realistic student history profiles
    const u = rng();
    let recentAttendanceRate;
    let consecutiveAbsences;
    let recentLateRate;

    if (u < 0.62) {
      // Assidu
      recentAttendanceRate = Math.round((0.75 + rng() * 0.25) * 100) / 100;
      consecutiveAbsences = rng() < 0.85 ? 0 : 1;
      recentLateRate = Math.round((rng() * 0.2) * 100) / 100;
    } else if (u < 0.86) {
      // Irrégulier
      recentAttendanceRate = Math.round((0.40 + rng() * 0.40) * 100) / 100;
      consecutiveAbsences = Math.floor(rng() * 3);
      recentLateRate = Math.round((0.1 + rng() * 0.4) * 100) / 100;
    } else {
      // Décrochage / difficulté
      recentAttendanceRate = Math.round((0.0 + rng() * 0.45) * 100) / 100;
      consecutiveAbsences = 1 + Math.floor(rng() * 4);
      recentLateRate = Math.round((0.15 + rng() * 0.5) * 100) / 100;
    }

    const timeSlotRoll = rng();
    const timeSlot = timeSlotRoll < 0.35 ? 0 : timeSlotRoll < 0.72 ? 1 : 2;
    const isEarlyMorning = timeSlot === 0 ? 1 : 0;

    let logit;
    if (mode === "primary") {
      // Primary hypotheses
      logit =
        -1.35 +
        3.2 * (0.75 - recentAttendanceRate) +
        0.65 * consecutiveAbsences +
        0.55 * isEarlyMorning +
        0.70 * recentLateRate +
        (rng() - 0.5) * 0.5;
    } else {
      // Shifted hypotheses (P1-I13): weaker morning/streak signal, stronger random external shocks, afternoon penalty
      const isAfternoon = timeSlot === 2 ? 1 : 0;
      logit =
        -0.95 +
        1.8 * (0.70 - recentAttendanceRate) +
        0.25 * consecutiveAbsences -
        0.15 * isEarlyMorning +
        0.85 * isAfternoon +
        0.35 * recentLateRate +
        (rng() - 0.5) * 1.6;
    }

    const probAbsence = sigmoid(logit);
    const absentNextSession = rng() < probAbsence ? 1 : 0;

    rows.push({
      id: i + 1,
      recentAttendanceRate,
      consecutiveAbsences,
      isEarlyMorning,
      recentLateRate,
      timeSlot,
      absentNextSession,
    });
  }

  return rows;
}

function summarize(rows) {
  const positives = rows.filter((r) => r.absentNextSession === 1).length;
  return {
    total: rows.length,
    absentCount: positives,
    presentCount: rows.length - positives,
    absentRatio: Math.round((positives / rows.length) * 1000) / 1000,
  };
}

function toCsv(rows) {
  const header = "id,recentAttendanceRate,consecutiveAbsences,isEarlyMorning,recentLateRate,timeSlot,absentNextSession";
  const body = rows.map((r) =>
    [r.id, r.recentAttendanceRate, r.consecutiveAbsences, r.isEarlyMorning, r.recentLateRate, r.timeSlot, r.absentNextSession].join(",")
  );
  return [header, ...body].join("\n") + "\n";
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  fs.mkdirSync(DATASETS_DIR, { recursive: true });

  const primary = generateDataset({ count: 2000, seed: 42, mode: "primary" });
  const shifted = generateDataset({ count: 1000, seed: 99, mode: "shifted" });

  fs.writeFileSync(path.join(DATASETS_DIR, "synthetic_primary.json"), JSON.stringify({
    meta: {
      generator: "ml/generate-data.js",
      mode: "primary",
      seed: 42,
      summary: summarize(primary),
    },
    rows: primary,
  }, null, 2));
  fs.writeFileSync(path.join(DATASETS_DIR, "synthetic_primary.csv"), toCsv(primary));

  fs.writeFileSync(path.join(DATASETS_DIR, "synthetic_shifted.json"), JSON.stringify({
    meta: {
      generator: "ml/generate-data.js",
      mode: "shifted",
      seed: 99,
      summary: summarize(shifted),
    },
    rows: shifted,
  }, null, 2));
  fs.writeFileSync(path.join(DATASETS_DIR, "synthetic_shifted.csv"), toCsv(shifted));

  console.log("Primary dataset:", summarize(primary));
  console.log("Shifted dataset:", summarize(shifted));
}
