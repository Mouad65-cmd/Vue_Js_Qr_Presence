/**
 * Script complet d'évaluation du module IA (P1-I03..I06, P1-I10, P1-I13, P1-I15, P1-I20).
 *
 * Produit ml/model/evaluation-report.json avec :
 * - Evaluation unique sur le jeu de test (jamais utilisé pendant l'entraînement)
 * - Comparaison avec la baseline simple sur le même jeu de test
 * - Comparaison chiffrée de deux architectures (Régression Logistique vs MLP 4-6-1)
 * - Balayage de seuils (0.3 à 0.7) pour P1-I15
 * - Analyse de 5 erreurs du modèle sur le jeu de test
 * - Évaluation sur le second générateur (hypothèses différentes, P1-I13)
 * - Répétition sur 5 graines différentes (moyenne et écart-type, P1-I20)
 * - Mesure de reproductibilité (même graine relancée)
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { generateDataset } from "./generate-data.js";
import {
  baselineRulePredict,
  computeMetrics,
  fitScaler,
  splitDataset,
  trainLogisticRegression,
  trainMlp,
} from "./train.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATASETS_DIR = path.join(__dirname, "datasets");
const MODEL_DIR = path.join(__dirname, "model");

function meanStd(values) {
  const mean = values.reduce((a, b) => a + b, 0) / values.length;
  const variance = values.reduce((a, b) => a + (b - mean) ** 2, 0) / values.length;
  return {
    mean: Math.round(mean * 10000) / 10000,
    std: Math.round(Math.sqrt(variance) * 10000) / 10000,
  };
}

function runEvaluation() {
  const primaryRows = JSON.parse(
    fs.readFileSync(path.join(DATASETS_DIR, "synthetic_primary.json"), "utf8")
  ).rows;
  const shiftedRows = JSON.parse(
    fs.readFileSync(path.join(DATASETS_DIR, "synthetic_shifted.json"), "utf8")
  ).rows;

  const { train, val, test } = splitDataset(primaryRows, 42);
  const scaler = fitScaler(train);

  const lr1 = trainLogisticRegression(train, scaler, { epochs: 350, lr: 0.08, l2: 0.05 });
  const lr2 = trainLogisticRegression(train, scaler, { epochs: 350, lr: 0.08, l2: 0.05 });
  const mlp = trainMlp(train, scaler, { hidden: 6, epochs: 400, lr: 0.08, l2: 0.01, seed: 42 });

  const lrTest = computeMetrics(test, (r) => lr1.predictProb(r), 0.5);
  const lr2Test = computeMetrics(test, (r) => lr2.predictProb(r), 0.5);
  const mlpTest = computeMetrics(test, (r) => mlp.predictProb(r), 0.5);
  const baselineTest = computeMetrics(test, (r) => baselineRulePredict(r), 0.5);
  const shiftedTest = computeMetrics(shiftedRows, (r) => lr1.predictProb(r), 0.5);

  const thresholdSweep = [0.3, 0.4, 0.5, 0.6, 0.7].map((t) =>
    computeMetrics(test, (r) => lr1.predictProb(r), t)
  );

  // Extract 5 concrete errors from test set
  const errors = [];
  for (const r of test) {
    const prob = Math.round(lr1.predictProb(r) * 1000) / 1000;
    const pred = prob >= 0.5 ? 1 : 0;
    if (pred !== r.absentNextSession) {
      errors.push({
        id: r.id,
        actual: r.absentNextSession,
        predicted: pred,
        predictedProb: prob,
        errorType: pred === 1 ? "Faux positif (alerte inutile)" : "Faux négatif (absence manquée)",
        features: {
          recentAttendanceRate: r.recentAttendanceRate,
          consecutiveAbsences: r.consecutiveAbsences,
          isEarlyMorning: r.isEarlyMorning,
          recentLateRate: r.recentLateRate,
        },
        interpretation:
          pred === 1
            ? "Historique fragile mais l'étudiant a finalement assisté à la séance (facteur aléatoire positif)."
            : "Historique rassurant mais l'étudiant a été absent (imprévu ponctuel non capté par les descripteurs).",
      });
      if (errors.length >= 5) break;
    }
  }

  // 5-seed variability check (P1-I20)
  const seeds = [11, 22, 33, 44, 55];
  const seedRuns = seeds.map((s) => {
    const sp = splitDataset(primaryRows, s);
    const sc = fitScaler(sp.train);
    const m = trainLogisticRegression(sp.train, sc, { epochs: 350, lr: 0.08, l2: 0.05 });
    const res = computeMetrics(sp.test, (r) => m.predictProb(r), 0.5);
    return { seed: s, ...res };
  });

  const variability = {
    seeds,
    runs: seedRuns,
    precision: meanStd(seedRuns.map((r) => r.precision)),
    recall: meanStd(seedRuns.map((r) => r.recall)),
    f1: meanStd(seedRuns.map((r) => r.f1)),
    accuracy: meanStd(seedRuns.map((r) => r.accuracy)),
  };

  const report = {
    generatedAt: new Date().toISOString(),
    splitSizes: { train: train.length, val: val.length, test: test.length },
    reproducibilityDelta: {
      f1Diff: Math.abs(lrTest.f1 - lr2Test.f1),
      accuracyDiff: Math.abs(lrTest.accuracy - lr2Test.accuracy),
    },
    testEvaluation: {
      logisticRegression: lrTest,
      mlp4_6_1: mlpTest,
      baselineRule: baselineTest,
    },
    thresholdSweep,
    shiftedGeneratorEvaluation: shiftedTest,
    fiveAnalyzedErrors: errors,
    variabilityFiveSeeds: variability,
  };

  fs.mkdirSync(MODEL_DIR, { recursive: true });
  const outPath = path.join(MODEL_DIR, "evaluation-report.json");
  fs.writeFileSync(outPath, JSON.stringify(report, null, 2));

  console.log("=== Test Evaluation (Primary, n=" + test.length + ") ===");
  console.log("Logistic Regression:", lrTest);
  console.log("MLP (4-6-1):", mlpTest);
  console.log("Baseline Rule:", baselineTest);
  console.log("=== Shifted Generator (n=" + shiftedRows.length + ") ===");
  console.log("Logistic Regression on Shifted:", shiftedTest);
  console.log("=== 5-Seed Variability (F1) ===", variability.f1);
  console.log("Saved full report to:", outPath);
}

runEvaluation();
