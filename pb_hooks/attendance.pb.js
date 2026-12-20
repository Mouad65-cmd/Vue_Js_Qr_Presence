/// <reference path="../pb_data/types.d.ts" />

// Student check-in endpoint (P1-F10..F12, P1-F22, P1-F27, P1-F28, P1-S02..S04, P1-S08)
routerAdd("POST", "/api/presence/checkin", (e) => {
  const h = require(__hooks + "/lib/helpers.js");
  const student = h.requireActiveUser(e, ["student"]);
  const ip = h.getClientIp(e);

  const rl = h.checkRateLimit("checkin:" + ip + ":" + student.id, 20, 60);
  if (!rl.allowed) {
    throw new TooManyRequestsError(
      "Trop de requêtes de pointage. Réessayez dans " + rl.retryAfterSec + " secondes.",
      null
    );
  }

  const body = h.parseJsonBody(e);
  const sessionId = String(body.sessionId || "").trim();
  const rawToken = String(body.token || "").trim();
  const shortCode = String(body.shortCode || "").trim().toUpperCase();

  if (!sessionId) {
    throw new BadRequestError("Identifiant de séance manquant.", null);
  }
  if (!rawToken && !shortCode) {
    throw new BadRequestError("Jeton QR ou code court requis pour pointer.", null);
  }

  let session = null;
  try {
    session = $app.findRecordById("sessions", sessionId);
  } catch (_) {
    throw new NotFoundError("Séance introuvable.", null);
  }

  const nowMs = Date.now();
  const serverNow = new Date(nowMs).toISOString();

  // P1-F27: Server-side grace period auto-closure check
  if (session.getString("status") === "open" && h.isSessionExpiredByGrace(session, nowMs)) {
    session.set("status", "closed");
    session.set("closedAt", serverNow);
    $app.save(session);
    throw new BadRequestError("Séance clôturée automatiquement : le délai de grâce est dépassé.", null);
  }

  if (session.getString("status") !== "open") {
    throw new BadRequestError("Cette séance n'est pas ouverte au pointage.", null);
  }

  // Group membership check (P1-S02)
  if (session.getString("group") !== student.getString("group")) {
    throw new ForbiddenError("Vous n'appartenez pas au groupe de cette séance.", null);
  }

  // Makeup session eligibility check (P1-F28)
  if (session.getBool("isMakeup")) {
    const targets = session.getStringSlice("targetStudents");
    if (targets.indexOf(student.id) === -1) {
      throw new ForbiddenError("Cette séance de rattrapage est réservée aux étudiants désignés.", null);
    }
  }

  // Verify ephemeral QR token or short code server-side (P1-S08)
  const tokens = $app.findRecordsByFilter(
    "qr_tokens",
    "session = {:sid}",
    "-rotatedAt",
    10,
    0,
    { sid: session.id }
  );

  let matchedMethod = "";
  const candidateHash = rawToken ? $security.sha256(rawToken) : "";

  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    const expMs = h.parseDateMs(t.getString("expiresAt"));
    if (isNaN(expMs) || nowMs > expMs) continue;

    if (rawToken && $security.equal(t.getString("tokenHash"), candidateHash)) {
      matchedMethod = "qr";
      break;
    }
    if (shortCode && t.getString("shortCode") === shortCode) {
      matchedMethod = "code";
      break;
    }
  }

  if (!matchedMethod) {
    throw new BadRequestError("QR code ou code court invalide ou expiré.", null);
  }

  // Check duplicate attendance
  let existing = null;
  try {
    existing = $app.findFirstRecordByFilter(
      "attendance",
      "session = {:sid} && student = {:uid}",
      { sid: session.id, uid: student.id }
    );
  } catch (_) {
    existing = null;
  }
  if (existing) {
    return e.json(409, {
      message: "Votre présence a déjà été enregistrée pour cette séance.",
      attendance: {
        id: existing.id,
        checkedAt: existing.getString("checkedAt"),
        status: existing.getString("status"),
        method: existing.getString("method"),
      },
    });
  }

  // Compute server-authoritative time and status (P1-F12, P1-F14, P1-S03)
  const status = h.computeAttendanceStatus(session, nowMs);
  const info = e.requestInfo();
  const ua = info && info.headers ? String(info.headers["user-agent"] || "") : "";
  const uaHash = ua ? $security.sha256(ua).slice(0, 16) : "";

  const col = $app.findCollectionByNameOrId("attendance");
  const att = new Record(col);
  att.set("session", session.id);
  att.set("student", student.id);
  att.set("checkedAt", serverNow);
  att.set("method", matchedMethod);
  att.set("status", status);
  att.set("markedBy", student.id);
  att.set("clientIp", ip);
  att.set("userAgentHash", uaHash);

  try {
    $app.save(att);
  } catch (err) {
    // Handle race condition hitting unique SQLite index gracefully
    return e.json(409, {
      message: "Votre présence a déjà été enregistrée pour cette séance.",
    });
  }

  return e.json(201, {
    message: status === "late"
      ? "Présence enregistrée (en retard)."
      : "Présence enregistrée.",
    serverTime: serverNow,
    attendance: {
      id: att.id,
      session: session.id,
      student: student.id,
      checkedAt: serverNow,
      method: matchedMethod,
      status: status,
    },
  });
}, $apis.requireAuth());

// Teacher manual add/remove attendance (P1-F15, P1-F25, RC-31)
routerAdd("POST", "/api/presence/sessions/{id}/manual-attendance", (e) => {
  const h = require(__hooks + "/lib/helpers.js");
  const teacher = h.requireActiveUser(e, ["teacher"]);
  const sessionId = e.request.pathValue("id");

  let session = null;
  try {
    session = $app.findRecordById("sessions", sessionId);
  } catch (_) {
    throw new NotFoundError("Séance introuvable.", null);
  }
  if (session.getString("teacher") !== teacher.id) {
    throw new ForbiddenError("Seul l'enseignant propriétaire peut modifier cette feuille.", null);
  }

  const body = h.parseJsonBody(e);
  const studentId = String(body.studentId || "").trim();
  const action = String(body.action || "").trim();
  const reqStatus = body.status === "late" ? "late" : "present";

  if (!studentId || (action !== "add" && action !== "remove")) {
    throw new BadRequestError("Paramètres invalides (studentId et action add/remove requis).", null);
  }

  let student = null;
  try {
    student = $app.findRecordById("users", studentId);
  } catch (_) {
    throw new NotFoundError("Étudiant introuvable.", null);
  }
  if (student.getString("role") !== "student" || student.getString("group") !== session.getString("group")) {
    throw new BadRequestError("Cet étudiant n'appartient pas au groupe de la séance.", null);
  }

  let existing = null;
  try {
    existing = $app.findFirstRecordByFilter(
      "attendance",
      "session = {:sid} && student = {:uid}",
      { sid: session.id, uid: student.id }
    );
  } catch (_) {
    existing = null;
  }

  if (action === "add") {
    if (existing) {
      throw new BadRequestError("Cet étudiant est déjà marqué présent sur cette séance.", null);
    }
    const serverNow = h.nowIso();
    const col = $app.findCollectionByNameOrId("attendance");
    const att = new Record(col);
    att.set("session", session.id);
    att.set("student", student.id);
    att.set("checkedAt", serverNow);
    att.set("method", "manual");
    att.set("status", reqStatus);
    att.set("markedBy", teacher.id);
    $app.save(att);

    h.writeAudit(teacher, "manual_attendance_add", "attendance", att.id, null, {
      sessionId: session.id,
      studentId: student.id,
      studentName: student.getString("name"),
      status: reqStatus,
      checkedAt: serverNow,
    });

    return e.json(201, {
      ok: true,
      attendance: {
        id: att.id,
        checkedAt: serverNow,
        method: "manual",
        status: reqStatus,
      },
    });
  } else {
    if (!existing) {
      throw new NotFoundError("Aucune présence trouvée pour cet étudiant sur cette séance.", null);
    }
    const before = {
      sessionId: session.id,
      studentId: student.id,
      studentName: student.getString("name"),
      status: existing.getString("status"),
      method: existing.getString("method"),
      checkedAt: existing.getString("checkedAt"),
    };
    const deletedId = existing.id;
    $app.delete(existing);

    h.writeAudit(teacher, "manual_attendance_remove", "attendance", deletedId, before, null);

    return e.json(200, { ok: true, removedId: deletedId });
  }
}, $apis.requireAuth());

// Student submit absence justification (P1-F24, RC-30)
routerAdd("POST", "/api/presence/justifications", (e) => {
  const h = require(__hooks + "/lib/helpers.js");
  const student = h.requireActiveUser(e, ["student"]);
  const body = h.parseJsonBody(e);

  const sessionId = String(body.sessionId || "").trim();
  const reason = String(body.reason || "").trim();
  if (!sessionId || reason.length < 3 || reason.length > 2000) {
    throw new BadRequestError("Séance et motif (3 à 2000 caractères) requis.", null);
  }

  let session = null;
  try {
    session = $app.findRecordById("sessions", sessionId);
  } catch (_) {
    throw new NotFoundError("Séance introuvable.", null);
  }
  if (session.getString("group") !== student.getString("group")) {
    throw new ForbiddenError("Vous n'appartenez pas au groupe de cette séance.", null);
  }

  // Must be closed or past endTime
  const nowMs = Date.now();
  const endMs = h.parseDateMs(session.getString("endTime"));
  if (session.getString("status") !== "closed" && (isNaN(endMs) || nowMs <= endMs)) {
    throw new BadRequestError("Une justification ne peut être déposée qu'après clôture ou fin de séance.", null);
  }

  // Ensure student was actually absent
  let existingAtt = null;
  try {
    existingAtt = $app.findFirstRecordByFilter(
      "attendance",
      "session = {:sid} && student = {:uid}",
      { sid: session.id, uid: student.id }
    );
  } catch (_) {}
  if (existingAtt) {
    throw new BadRequestError("Vous êtes déjà enregistré présent sur cette séance.", null);
  }

  let existingJustif = null;
  try {
    existingJustif = $app.findFirstRecordByFilter(
      "absence_justifications",
      "session = {:sid} && student = {:uid}",
      { sid: session.id, uid: student.id }
    );
  } catch (_) {}
  if (existingJustif) {
    throw new BadRequestError("Une justification a déjà été déposée pour cette séance.", null);
  }

  const col = $app.findCollectionByNameOrId("absence_justifications");
  const j = new Record(col);
  j.set("session", session.id);
  j.set("student", student.id);
  j.set("reason", reason);
  j.set("status", "pending");
  $app.save(j);

  return e.json(201, {
    id: j.id,
    session: session.id,
    reason: reason,
    status: "pending",
  });
}, $apis.requireAuth());

// Teacher decide on absence justification (P1-F24, P1-F25, RC-30)
routerAdd("POST", "/api/presence/justifications/{id}/decide", (e) => {
  const h = require(__hooks + "/lib/helpers.js");
  const teacher = h.requireActiveUser(e, ["teacher"]);
  const justifId = e.request.pathValue("id");
  const body = h.parseJsonBody(e);

  const decision = String(body.status || "").trim();
  const comment = String(body.teacherComment || "").trim();
  if (decision !== "accepted" && decision !== "rejected") {
    throw new BadRequestError("Décision invalide (accepted ou rejected attendu).", null);
  }

  let justif = null;
  try {
    justif = $app.findRecordById("absence_justifications", justifId);
  } catch (_) {
    throw new NotFoundError("Justification introuvable.", null);
  }

  const session = $app.findRecordById("sessions", justif.getString("session"));
  if (session.getString("teacher") !== teacher.id) {
    throw new ForbiddenError("Seul l'enseignant propriétaire de la séance peut statuer.", null);
  }

  const before = {
    status: justif.getString("status"),
    teacherComment: justif.getString("teacherComment"),
  };
  const decidedAt = h.nowIso();
  justif.set("status", decision);
  justif.set("teacherComment", comment);
  justif.set("decidedBy", teacher.id);
  justif.set("decidedAt", decidedAt);
  $app.save(justif);

  h.writeAudit(teacher, "justification_decide", "absence_justifications", justif.id, before, {
    status: decision,
    teacherComment: comment,
    decidedAt: decidedAt,
  });

  return e.json(200, {
    id: justif.id,
    status: decision,
    teacherComment: comment,
    decidedAt: decidedAt,
  });
}, $apis.requireAuth());

// Student dashboard & personal history (P1-F05, P1-F18, P1-F31, P1-S07)
routerAdd("GET", "/api/presence/student/dashboard", (e) => {
  const h = require(__hooks + "/lib/helpers.js");
  const student = h.requireActiveUser(e, ["student"]);
  const groupId = student.getString("group");

  let groupInfo = null;
  if (groupId) {
    try {
      const grp = $app.findRecordById("groups", groupId);
      groupInfo = { id: grp.id, code: grp.getString("code"), label: grp.getString("label") };
    } catch (_) {}
  }

  const sessions = groupId
    ? $app.findRecordsByFilter("sessions", "group = {:gid}", "-startTime", 200, 0, { gid: groupId })
    : [];

  const atts = $app.findRecordsByFilter("attendance", "student = {:uid}", "", 500, 0, { uid: student.id });
  const justifs = $app.findRecordsByFilter(
    "absence_justifications",
    "student = {:uid}",
    "",
    500,
    0,
    { uid: student.id }
  );

  const attBySession = {};
  for (let i = 0; i < atts.length; i++) {
    const a = atts[i];
    attBySession[a.getString("session")] = {
      id: a.id,
      checkedAt: a.getString("checkedAt"),
      method: a.getString("method"),
      status: a.getString("status"),
    };
  }

  const justifBySession = {};
  for (let i = 0; i < justifs.length; i++) {
    const j = justifs[i];
    justifBySession[j.getString("session")] = {
      id: j.id,
      reason: j.getString("reason"),
      status: j.getString("status"),
      teacherComment: j.getString("teacherComment"),
      decidedAt: j.getString("decidedAt"),
    };
  }

  const modCache = {};
  const nowMs = Date.now();
  const openSessions = [];
  const history = [];

  for (let i = 0; i < sessions.length; i++) {
    const s = sessions[i];
    // Filter makeup sessions that do not target this student
    if (s.getBool("isMakeup")) {
      const targets = s.getStringSlice("targetStudents");
      if (targets.indexOf(student.id) === -1) continue;
    }

    const mid = s.getString("module");
    if (!modCache[mid]) {
      try {
        const m = $app.findRecordById("modules", mid);
        modCache[mid] = { id: m.id, code: m.getString("code"), label: m.getString("label") };
      } catch (_) {
        modCache[mid] = { id: mid, code: "?", label: "Module" };
      }
    }

    let status = s.getString("status");
    if (status === "open" && h.isSessionExpiredByGrace(s, nowMs)) {
      status = "closed";
    }

    const att = attBySession[s.id] || null;
    const justif = justifBySession[s.id] || null;

    const item = {
      sessionId: s.id,
      title: s.getString("title"),
      module: modCache[mid],
      startTime: s.getString("startTime"),
      endTime: s.getString("endTime"),
      sessionStatus: status,
      isMakeup: s.getBool("isMakeup"),
      parentSession: s.getString("parentSession"),
      attendance: att,
      justification: justif,
    };

    if (status === "open") {
      openSessions.push(item);
    }
    if (status !== "planned") {
      history.push(item);
    }
  }

  return e.json(200, {
    profile: {
      id: student.id,
      name: student.getString("name"),
      email: student.getString("email"),
      role: student.getString("role"),
      mustChangePassword: student.getBool("mustChangePassword"),
      group: groupInfo,
    },
    openSessions,
    history,
  });
}, $apis.requireAuth());
