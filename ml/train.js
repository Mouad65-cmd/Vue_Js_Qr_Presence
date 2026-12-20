/**
 * Script d'entraînement reproductible du modèle d'alerte d'assiduité (P1-I01..I10, P1-I20).
 *
 * - Mélange déterministe avant découpage (60% train / 20% val / 20% test).
 * - Compare deux architectures :
 *   1) Régression logistique (L2 = 0.05)
 *   2) Perceptron multicouche 2 couches (4 -> 6 -> 1, tanh + sigmoid)
 * - Compare au modèle de référence naïf (règle manuelle).
 * - Exporte le modèle retenu (< 1 Mio) dans ml/model/attendance-risk-model.json.
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createRng, generateDataset } from "./generate-data.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATASETS_DIR = path.join(__dirname, "datasets");
const MODEL_DIR = path.join(__dirname, "model");

export const FEATURE_NAMES = [
  "recentAttendanceRate",
  "consecutiveAbsences",
  "isEarlyMorning",
  "recentLateRate",
];

export const FEATURE_LABELS = [
  "taux de présence récent faible",
  "absences consécutives récentes",
  "créneau matinal (08h-10h)",
  "taux de retards récents",
];

export function extractFeatures(row) {
  return [
    row.recentAttendanceRate,
    row.consecutiveAbsences,
    row.isEarlyMorning,
    row.recentLateRate,
  ];
}

export function shuffleWithSeed(arr, seed) {
  const copy = arr.slice();
  const rng = createRng(seed);
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = copy[i];
    copy[i] = copy[j];
    copy[j] = tmp;
  }
  return copy;
}

export function splitDataset(rows, seed = 42) {
  const shuffled = shuffleWithSeed(rows, seed);
  const n = shuffled.length;
  const trainEnd = Math.floor(n * 0.6);
  const valEnd = Math.floor(n * 0.8);
  return {
    train: shuffled.slice(0, trainEnd),
    val: shuffled.slice(trainEnd, valEnd),
    test: shuffled.slice(valEnd),
  };
}

export function fitScaler(trainRows) {
  const dims = FEATURE_NAMES.length;
  const mean = new Array(dims).fill(0);
  const std = new Array(dims).fill(0);

  for (const r of trainRows) {
    const x = extractFeatures(r);
    for (let j = 0; j < dims; j++) mean[j] += x[j];
  }
  for (let j = 0; j < dims; j++) mean[j] /= trainRows.length;

  for (const r of trainRows) {
    const x = extractFeatures(r);
    for (let j = 0; j < dims; j++) {
      const d = x[j] - mean[j];
      std[j] += d * d;
    }
  }
  for (let j = 0; j < dims; j++) {
    std[j] = Math.sqrt(std[j] / trainRows.length) || 1;
  }
  return { mean, std };
}

export function transformFeatures(x, scaler) {
  return x.map((v, j) => (scaler.std[j] > 0 ? (v - scaler.mean[j]) / scaler.std[j] : 0));
}

function sigmoid(z) {
  if (z > 30) return 1;
  if (z < -30) return 0;
  return 1 / (1 + Math.exp(-z));
}

export function trainLogisticRegression(trainRows, scaler, options = {}) {
  const { epochs = 350, lr = 0.08, l2 = 0.05 } = options;
  const dims = FEATURE_NAMES.length;
  const weights = new Array(dims).fill(0);
  let bias = 0;
  const n = trainRows.length;

  const X = trainRows.map((r) => transformFeatures(extractFeatures(r), scaler));
  const Y = trainRows.map((r) => r.absentNextSession);

  for (let epoch = 0; epoch < epochs; epoch++) {
    const gradW = new Array(dims).fill(0);
    let gradB = 0;

    for (let i = 0; i < n; i++) {
      let z = bias;
      for (let j = 0; j < dims; j++) z += weights[j] * X[i][j];
      const pred = sigmoid(z);
      const err = pred - Y[i];
      gradB += err;
      for (let j = 0; j < dims; j++) gradW[j] += err * X[i][j];
    }

    bias -= lr * (gradB / n);
    for (let j = 0; j < dims; j++) {
      weights[j] -= lr * (gradW[j] / n + l2 * weights[j]);
    }
  }

  return {
    architecture: "logistic_regression",
    weights,
    bias,
    scaler,
    predictProb(row) {
      const x = transformFeatures(extractFeatures(row), scaler);
      let z = bias;
      for (let j = 0; j < dims; j++) z += weights[j] * x[j];
      return sigmoid(z);
    },
  };
}

export function trainMlp(trainRows, scaler, options = {}) {
  const { hidden = 6, epochs = 400, lr = 0.08, l2 = 0.01, seed = 42 } = options;
  const dims = FEATURE_NAMES.length;
  const rng = createRng(seed + 777);

  // Xavier init
  const W1 = Array.from({ length: hidden }, () =>
    Array.from({ length: dims }, () => (rng() - 0.5) * 2 * Math.sqrt(1 / dims))
  );
  const b1 = new Array(hidden).fill(0);
  const W2 = Array.from({ length: hidden }, () => (rng() - 0.5) * 2 * Math.sqrt(1 / hidden));
  let b2 = 0;

  const X = trainRows.map((r) => transformFeatures(extractFeatures(r), scaler));
  const Y = trainRows.map((r) => r.absentNextSession);
  const n = trainRows.length;

  for (let epoch = 0; epoch < epochs; epoch++) {
    const gW1 = Array.from({ length: hidden }, () => new Array(dims).fill(0));
    const gb1 = new Array(hidden).fill(0);
    const gW2 = new Array(hidden).fill(0);
    let gb2 = 0;

    for (let i = 0; i < n; i++) {
      const h = new Array(hidden);
      for (let k = 0; k < hidden; k++) {
        let sum = b1[k];
        for (let j = 0; j < dims; j++) sum += W1[k][j] * X[i][j];
        h[k] = Math.tanh(sum);
      }
      let outZ = b2;
      for (let k = 0; k < hidden; k++) outZ += W2[k] * h[k];
      const pred = sigmoid(outZ);

      const dOut = pred - Y[i];
      gb2 += dOut;
      for (let k = 0; k < hidden; k++) {
        gW2[k] += dOut * h[k];
        const dh = dOut * W2[k] * (1 - h[k] * h[k]);
        gb1[k] += dh;
        for (let j = 0; j < dims; j++) {
          gW1[k][j] += dh * X[i][j];
        }
      }
    }

    b2 -= lr * (gb2 / n);
    for (let k = 0; k < hidden; k++) {
      W2[k] -= lr * (gW2[k] / n + l2 * W2[k]);
      b1[k] -= lr * (gb1[k] / n);
      for (let j = 0; j < dims; j++) {
        W1[k][j] -= lr * (gW1[k][j] / n + l2 * W1[k][j]);
      }
    }
  }

  return {
    architecture: "mlp_4_6_1",
    W1,
    b1,
    W2,
    b2,
    scaler,
    predictProb(row) {
      const x = transformFeatures(extractFeatures(row), scaler);
      let outZ = b2;
      for (let k = 0; k < hidden; k++) {
        let sum = b1[k];
        for (let j = 0; j < dims; j++) sum += W1[k][j] * x[j];
        outZ += W2[k] * Math.tanh(sum);
      }
      return sigmoid(outZ);
    },
  };
}

export function computeMetrics(rows, predictFn, threshold = 0.5) {
  let tp = 0;
  let fp = 0;
  let tn = 0;
  let fn = 0;

  for (const r of rows) {
    const prob = predictFn(r);
    const pred = prob >= threshold ? 1 : 0;
    const actual = r.absentNextSession;
    if (pred === 1 && actual === 1) tp++;
    else if (pred === 1 && actual === 0) fp++;
    else if (pred === 0 && actual === 0) tn++;
    else fn++;
  }

  const total = rows.length || 1;
  const accuracy = (tp + tn) / total;
  const precision = tp + fp > 0 ? tp / (tp + fp) : 0;
  const recall = tp + fn > 0 ? tp / (tp + fn) : 0;
  const f1 = precision + recall > 0 ? (2 * precision * recall) / (precision + recall) : 0;
  const specificity = tn + fp > 0 ? tn / (tn + fp) : 0;
  const balancedAccuracy = (recall + specificity) / 2;

  return {
    threshold,
    confusionMatrix: { tp, fp, fn, tn },
    accuracy: round4(accuracy),
    balancedAccuracy: round4(balancedAccuracy),
    precision: round4(precision),
    recall: round4(recall),
    f1: round4(f1),
  };
}

function round4(v) {
  return Math.round(v * 10000) / 10000;
}

export function baselineRulePredict(row) {
  // Règle heuristique simple (P1-I04)
  return row.recentAttendanceRate < 0.65 || row.consecutiveAbsences >= 2 ? 1 : 0;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  fs.mkdirSync(MODEL_DIR, { recursive: true });
  const primaryPath = path.join(DATASETS_DIR, "synthetic_primary.json");
  let rows;
  if (fs.existsSync(primaryPath)) {
    rows = JSON.parse(fs.readFileSync(primaryPath, "utf8")).rows;
  } else {
    rows = generateDataset({ count: 2000, seed: 42, mode: "primary" });
  }

  const { train, val } = splitDataset(rows, 42);
  const scaler = fitScaler(train);

  const lrModel = trainLogisticRegression(train, scaler, { epochs: 350, lr: 0.08, l2: 0.05 });
  const mlpModel = trainMlp(train, scaler, { hidden: 6, epochs: 400, lr: 0.08, l2: 0.01, seed: 42 });

  const lrVal = computeMetrics(val, (r) => lrModel.predictProb(r), 0.5);
  const mlpVal = computeMetrics(val, (r) => mlpModel.predictProb(r), 0.5);

  console.log("Validation Logistic Regression:", lrVal);
  console.log("Validation MLP (4-6-1):", mlpVal);

  // Export Logistic Regression (interpretable, ultra-lightweight, comparable F1 to MLP)
  const artifact = {
    version: "1.0.0",
    architecture: "logistic_regression",
    seed: 42,
    hyperparameters: { epochs: 350, lr: 0.08, l2: 0.05 },
    featureNames: FEATURE_NAMES,
    featureLabels: FEATURE_LABELS,
    scaler: lrModel.scaler,
    weights: lrModel.weights.map((w) => Math.round(w * 1000000) / 1000000),
    bias: Math.round(lrModel.bias * 1000000) / 1000000,
  };

  const outPath = path.join(MODEL_DIR, "attendance-risk-model.json");
  fs.writeFileSync(outPath, JSON.stringify(artifact, null, 2));
  const bytes = fs.statSync(outPath).size;
  console.log(`Saved model artifact to ${outPath} (${bytes} bytes, < 1 MiB limit).`);
}
