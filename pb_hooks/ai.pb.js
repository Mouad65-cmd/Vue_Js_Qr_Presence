/// <reference path="../pb_data/types.d.ts" />

// Local AI inference endpoint for teacher-only absence risk alert (P1-I07, P1-I08, P1-I12, P1-I14, P1-I16, RC-26, RC-27)
routerAdd("GET", "/api/presence/sessions/{id}/risk", (e) => {
  const h = require(__hooks + "/lib/helpers.js");

  function sigmoid(z) {
    if (z > 30) return 1;
    if (z < -30) return 0;
    return 1 / (1 + Math.exp(-z));
  }

  function predictLogistic(model, features) {
    const mean = model.scaler.mean;
    const std = model.scaler.std;
    const weights = model.weights;
    let z = model.bias;
    const contributions = [];

    for (let i = 0; i < features.length; i++) {
      const scaled = std[i] > 0 ? (features[i] - mean[i]) / std[i] : 0;
      const contrib = weights[i] * scaled;
      z += contrib;
      contributions.push({ name: model.featureLabels[i] || model.featureNames[i], contrib: contrib, raw: features[i] });
    }

    const prob = sigmoid(z);
    contributions.sort((a, b) => b.contrib - a.contrib);
    const top = contributions[0];
    let explanation = "Risque modéré selon l'historique récent.";
    if (prob >= 0.5 && top) {
      explanation = "Facteur principal de hausse du risque : " + top.name + ".";
    } else if (contributions.length > 0) {
      const lowest = contributions[contributions.length - 1];
      explanation = "Facteur protecteur principal : " + lowest.name + ".";
    }

    return { probability: Math.round(prob * 1000) / 1000, explanation };
  }

  // Strictly teacher owner or admin — students ALWAYS rejected (P1-I14, RC-26)
  const actor = h.requireActiveUser(e, ["teacher", "admin"]);
  const sessionId = e.request.pathValue("id");

  let session = null;
  try {
    session = $app.findRecordById("sessions", sessionId);
  } catch (_) {
    throw new NotFoundError("Séance introuvable.", null);
  }
  if (actor.getString("role") === "teacher" && session.getString("teacher") !== actor.id) {
    throw new ForbiddenError("La liste à surveiller est réservée à l'enseignant propriétaire.", null);
  }

  // Load model artifact from local server filesystem (RC-27 graceful fallback if missing)
  let model = null;
  try {
    const modelPath = __hooks + "/../ml/model/attendance-risk-model.json";
    const rawBytes = $os.readFile(modelPath);
    const rawText = toString(rawBytes);
    model = JSON.parse(rawText);
    if (!model || !model.weights || !model.scaler) {
      throw new Error("Invalid model format");
    }
  } catch (err) {
    return e.json(200, {
      available: false,
      reason: "Le modèle IA est absent ou indisponible sur le serveur. Le reste de l'application fonctionne normalement.",
      predictions: [],
    });
  }

  const groupId = session.getString("group");
  const moduleId = session.getString("module");
  const startMs = h.parseDateMs(session.getString("startTime"));
  const startDate = new Date(isNaN(startMs) ? Date.now() : startMs);
  const hourUtc = startDate.getUTCHours();
  let timeSlot = 1;
  if (hourUtc < 10) timeSlot = 0;
  else if (hourUtc >= 14) timeSlot = 2;

  const students = $app.findRecordsByFilter(
    "users",
    'role = "student" && active = true && group = {:gid}',
    "name",
    500,
    0,
    { gid: groupId }
  );

  const pastSessions = $app.findRecordsByFilter(
    "sessions",
    'group = {:gid} && module = {:mid} && status != "planned" && id != {:sid}',
    "-startTime",
    20,
    0,
    { gid: groupId, mid: moduleId, sid: session.id }
  );

  const pastAttBySession = {};
  for (let i = 0; i < pastSessions.length; i++) {
    const ps = pastSessions[i];
    const atts = $app.findRecordsByFilter("attendance", "session = {:sid}", "", 500, 0, { sid: ps.id });
    const map = {};
    for (let j = 0; j < atts.length; j++) {
      map[atts[j].getString("student")] = atts[j].getString("status");
    }
    pastAttBySession[ps.id] = map;
  }

  const predictions = students.map((st) => {
    const windowN = Math.min(5, pastSessions.length);
    let attendedRecent = 0;
    let lateRecent = 0;
    let consecutiveAbsences = 0;
    let streakOpen = true;

    for (let i = 0; i < pastSessions.length; i++) {
      const ps = pastSessions[i];
      const stStatus = pastAttBySession[ps.id][st.id] || null;
      if (i < windowN) {
        if (stStatus) {
          attendedRecent++;
          if (stStatus === "late") lateRecent++;
        }
      }
      if (streakOpen) {
        if (!stStatus) consecutiveAbsences++;
        else streakOpen = false;
      }
    }

    const recentAttendanceRate = windowN > 0 ? attendedRecent / windowN : 0.85;
    const recentLateRate = windowN > 0 ? lateRecent / windowN : 0.0;
    const isEarlyMorning = timeSlot === 0 ? 1 : 0;

    const features = [recentAttendanceRate, consecutiveAbsences, isEarlyMorning, recentLateRate];
    const res = predictLogistic(model, features);

    return {
      studentId: st.id,
      studentName: st.getString("name"),
      riskScore: res.probability,
      confidence: Math.round(Math.abs(res.probability - 0.5) * 200) / 100,
      features: {
        recentAttendanceRate: Math.round(recentAttendanceRate * 100) / 100,
        consecutiveAbsences: consecutiveAbsences,
        timeSlot: timeSlot,
        recentLateRate: Math.round(recentLateRate * 100) / 100,
        historySessionsCount: pastSessions.length,
      },
      explanation: res.explanation,
    };
  });

  predictions.sort((a, b) => b.riskScore - a.riskScore);

  return e.json(200, {
    available: true,
    notice: "Suggestion indicative produite par un modèle entraîné sur données synthétiques. Elle ne déclenche aucune sanction automatique et peut être erronée.",
    modelVersion: model.version || "1.0.0",
    architecture: model.architecture || "logistic_regression",
    predictions,
  });
}, $apis.requireAuth());
