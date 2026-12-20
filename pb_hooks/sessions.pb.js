/// <reference path="../pb_data/types.d.ts" />

onRecordCreateRequest((e) => {
  const h = require(__hooks + "/lib/helpers.js");
  h.validateSessionRecord(e, true);
  return e.next();
}, "sessions");

onRecordUpdateRequest((e) => {
  const h = require(__hooks + "/lib/helpers.js");
  h.validateSessionRecord(e, false);
  return e.next();
}, "sessions");

// Open session (owner teacher only)
routerAdd("POST", "/api/presence/sessions/{id}/open", (e) => {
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
    throw new ForbiddenError("Seul l'enseignant propriétaire peut ouvrir cette séance.", null);
  }
  if (h.isSessionExpiredByGrace(session, Date.now())) {
    session.set("status", "closed");
    session.set("closedAt", h.nowIso());
    $app.save(session);
    throw new BadRequestError("Impossible d'ouvrir : l'horaire et le délai de grâce sont dépassés.", null);
  }

  session.set("status", "open");
  if (!session.getString("openedAt")) {
    session.set("openedAt", h.nowIso());
  }
  $app.save(session);

  const qr = h.createRotatedTokenForSession(session.id);
  return e.json(200, { sessionId: session.id, status: "open", qr });
}, $apis.requireAuth());

// Close session (owner teacher only)
routerAdd("POST", "/api/presence/sessions/{id}/close", (e) => {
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
    throw new ForbiddenError("Seul l'enseignant propriétaire peut clôturer cette séance.", null);
  }

  session.set("status", "closed");
  session.set("closedAt", h.nowIso());
  $app.save(session);

  // Invalidate active tokens
  const tokens = $app.findRecordsByFilter("qr_tokens", "session = {:sid}", "", 20, 0, { sid: session.id });
  for (let i = 0; i < tokens.length; i++) {
    $app.delete(tokens[i]);
  }

  return e.json(200, { sessionId: session.id, status: "closed", closedAt: session.getString("closedAt") });
}, $apis.requireAuth());

// Duplicate session across N weeks (Bonus P1-F21)
routerAdd("POST", "/api/presence/sessions/{id}/duplicate", (e) => {
  const h = require(__hooks + "/lib/helpers.js");
  const teacher = h.requireActiveUser(e, ["teacher"]);
  const sessionId = e.request.pathValue("id");
  const body = h.parseJsonBody(e);
  const weeks = Math.min(12, Math.max(1, parseInt(body.weeks || "1", 10)));

  let src = null;
  try {
    src = $app.findRecordById("sessions", sessionId);
  } catch (_) {
    throw new NotFoundError("Séance introuvable.", null);
  }
  if (src.getString("teacher") !== teacher.id) {
    throw new ForbiddenError("Seul l'enseignant propriétaire peut dupliquer cette séance.", null);
  }

  const startMs = h.parseDateMs(src.getString("startTime"));
  const endMs = h.parseDateMs(src.getString("endTime"));
  const col = $app.findCollectionByNameOrId("sessions");
  const createdIds = [];

  for (let w = 1; w <= weeks; w++) {
    const offsetMs = w * 7 * 24 * 60 * 60 * 1000;
    const copy = new Record(col);
    copy.set("module", src.getString("module"));
    copy.set("group", src.getString("group"));
    copy.set("teacher", teacher.id);
    copy.set("title", src.getString("title") + " (S+" + w + ")");
    copy.set("startTime", new Date(startMs + offsetMs).toISOString());
    copy.set("endTime", new Date(endMs + offsetMs).toISOString());
    copy.set("graceMinutes", src.getInt("graceMinutes"));
    copy.set("lateThresholdMinutes", src.getInt("lateThresholdMinutes"));
    copy.set("status", "planned");
    copy.set("isMakeup", false);
    $app.save(copy);
    createdIds.push(copy.id);
  }

  return e.json(201, { createdCount: createdIds.length, sessionIds: createdIds });
}, $apis.requireAuth());

// Get / rotate ephemeral QR token + shortCode (owner teacher ONLY, P1-F08, P1-F09, P1-S08)
routerAdd("GET", "/api/presence/sessions/{id}/qr-token", (e) => {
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
    throw new ForbiddenError("Accès réservé à l'enseignant propriétaire de la séance.", null);
  }

  const nowMs = Date.now();
  if (h.isSessionExpiredByGrace(session, nowMs)) {
    if (session.getString("status") !== "closed") {
      session.set("status", "closed");
      session.set("closedAt", h.nowIso());
      $app.save(session);
    }
    throw new BadRequestError("Séance clôturée automatiquement : délai de grâce dépassé.", null);
  }
  if (session.getString("status") !== "open") {
    throw new BadRequestError("La séance doit être ouverte pour générer un QR code.", null);
  }

  const qr = h.createRotatedTokenForSession(session.id);
  return e.json(200, {
    sessionId: session.id,
    token: qr.token,
    shortCode: qr.shortCode,
    rotatedAt: qr.rotatedAt,
    expiresAt: qr.expiresAt,
    nextRotationAt: qr.nextRotationAt,
    rotationSeconds: qr.rotationSeconds,
  });
}, $apis.requireAuth());

// Teacher session roster + live counts + anomaly detection (P1-F13, P1-F16, P1-F23, P1-F30)
routerAdd("GET", "/api/presence/sessions/{id}/roster", (e) => {
  const h = require(__hooks + "/lib/helpers.js");
  const actor = h.requireActiveUser(e, ["teacher", "admin"]);
  const sessionId = e.request.pathValue("id");

  let session = null;
  try {
    session = $app.findRecordById("sessions", sessionId);
  } catch (_) {
    throw new NotFoundError("Séance introuvable.", null);
  }
  if (actor.getString("role") === "teacher" && session.getString("teacher") !== actor.id) {
    throw new ForbiddenError("Accès réservé à l'enseignant propriétaire de la séance.", null);
  }

  // Auto-close check on read if grace period elapsed
  const nowMs = Date.now();
  if (session.getString("status") === "open" && h.isSessionExpiredByGrace(session, nowMs)) {
    session.set("status", "closed");
    session.set("closedAt", h.nowIso());
    $app.save(session);
  }

  const modRec = $app.findRecordById("modules", session.getString("module"));
  const grpRec = $app.findRecordById("groups", session.getString("group"));

  let students = $app.findRecordsByFilter(
    "users",
    'role = "student" && active = true && group = {:gid}',
    "name",
    500,
    0,
    { gid: grpRec.id }
  );

  // If makeup session with targetStudents, filter roster (P1-F28)
  const targetIds = session.getStringSlice("targetStudents");
  if (session.getBool("isMakeup") && targetIds && targetIds.length > 0) {
    students = students.filter((s) => targetIds.indexOf(s.id) !== -1);
  }

  const attendances = $app.findRecordsByFilter(
    "attendance",
    "session = {:sid}",
    "checkedAt",
    500,
    0,
    { sid: session.id }
  );

  const justifs = $app.findRecordsByFilter(
    "absence_justifications",
    "session = {:sid}",
    "",
    500,
    0,
    { sid: session.id }
  );

  const attMap = {};
  for (let i = 0; i < attendances.length; i++) {
    const a = attendances[i];
    attMap[a.getString("student")] = {
      id: a.id,
      checkedAt: a.getString("checkedAt"),
      method: a.getString("method"),
      status: a.getString("status"),
      markedBy: a.getString("markedBy"),
      clientIp: a.getString("clientIp"),
      userAgentHash: a.getString("userAgentHash"),
    };
  }

  const justifMap = {};
  for (let i = 0; i < justifs.length; i++) {
    const j = justifs[i];
    justifMap[j.getString("student")] = {
      id: j.id,
      reason: j.getString("reason"),
      status: j.getString("status"),
      teacherComment: j.getString("teacherComment"),
      decidedAt: j.getString("decidedAt"),
      created: j.getString("created"),
    };
  }

  let presentCount = 0;
  let lateCount = 0;
  const roster = students.map((s) => {
    const att = attMap[s.id] || null;
    if (att) {
      if (att.status === "late") lateCount++;
      else presentCount++;
    }
    return {
      studentId: s.id,
      name: s.getString("name"),
      email: s.getString("email"),
      attendance: att ? {
        id: att.id,
        checkedAt: att.checkedAt,
        method: att.method,
        status: att.status,
        markedBy: att.markedBy,
      } : null,
      justification: justifMap[s.id] || null,
    };
  });

  // Bonus P1-F30: Anomaly detection (multiple non-manual check-ins from same IP or device within 120s)
  const studentNameMap = {};
  for (let i = 0; i < students.length; i++) {
    studentNameMap[students[i].id] = students[i].getString("name");
  }
  const byIp = {};
  for (let i = 0; i < attendances.length; i++) {
    const a = attendances[i];
    if (a.getString("method") === "manual") continue;
    const ip = a.getString("clientIp");
    if (!ip) continue;
    if (!byIp[ip]) byIp[ip] = [];
    byIp[ip].push({
      studentId: a.getString("student"),
      studentName: studentNameMap[a.getString("student")] || a.getString("student"),
      checkedAt: a.getString("checkedAt"),
      checkedMs: h.parseDateMs(a.getString("checkedAt")),
      userAgentHash: a.getString("userAgentHash"),
    });
  }

  const anomalies = [];
  const ipKeys = Object.keys(byIp);
  for (let k = 0; k < ipKeys.length; k++) {
    const ip = ipKeys[k];
    const list = byIp[ip];
    if (list.length < 2) continue;
    list.sort((x, y) => x.checkedMs - y.checkedMs);
    for (let i = 0; i < list.length - 1; i++) {
      const deltaSec = Math.round((list[i + 1].checkedMs - list[i].checkedMs) / 1000);
      if (deltaSec <= 120) {
        const sameDevice = list[i].userAgentHash && list[i].userAgentHash === list[i + 1].userAgentHash;
        anomalies.push({
          type: sameDevice ? "same_device_and_ip" : "same_ip_rapid",
          clientIp: ip,
          deltaSeconds: deltaSec,
          students: [list[i].studentName, list[i + 1].studentName],
          message: sameDevice
            ? "Deux pointages en " + deltaSec + "s depuis le même appareil/navigateur (" + ip + ")."
            : "Deux pointages en " + deltaSec + "s depuis la même adresse IP (" + ip + ").",
        });
      }
    }
  }

  return e.json(200, {
    session: {
      id: session.id,
      title: session.getString("title"),
      status: session.getString("status"),
      startTime: session.getString("startTime"),
      endTime: session.getString("endTime"),
      graceMinutes: session.getInt("graceMinutes"),
      lateThresholdMinutes: session.getInt("lateThresholdMinutes"),
      isMakeup: session.getBool("isMakeup"),
      parentSession: session.getString("parentSession"),
      module: { id: modRec.id, code: modRec.getString("code"), label: modRec.getString("label") },
      group: { id: grpRec.id, code: grpRec.getString("code"), label: grpRec.getString("label") },
    },
    counts: {
      totalStudents: students.length,
      presentCount: presentCount,
      lateCount: lateCount,
      checkedInCount: presentCount + lateCount,
      absentCount: Math.max(0, students.length - (presentCount + lateCount)),
    },
    roster,
    anomalies,
  });
}, $apis.requireAuth());

// Teacher/Admin module summary & analytics (P1-F17, P1-F26, P1-F32, P1-F35)
routerAdd("GET", "/api/presence/modules/{id}/summary", (e) => {
  const h = require(__hooks + "/lib/helpers.js");
  const actor = h.requireActiveUser(e, ["teacher", "admin"]);
  const moduleId = e.request.pathValue("id");

  let modRec = null;
  try {
    modRec = $app.findRecordById("modules", moduleId);
  } catch (_) {
    throw new NotFoundError("Module introuvable.", null);
  }
  if (actor.getString("role") === "teacher" && !h.isTeacherAssignedToModule(actor.id, moduleId)) {
    throw new ForbiddenError("Vous n'êtes pas rattaché à ce module.", null);
  }

  const filter = actor.getString("role") === "teacher"
    ? "module = {:mid} && teacher = {:tid}"
    : "module = {:mid}";
  const params = actor.getString("role") === "teacher"
    ? { mid: moduleId, tid: actor.id }
    : { mid: moduleId };

  const allSessions = $app.findRecordsByFilter("sessions", filter, "startTime", 500, 0, params);
  // Denominator includes open & closed non-makeup sessions (explicit rule documented in 12.2)
  const countedSessions = allSessions.filter(
    (s) => s.getString("status") !== "planned" && !s.getBool("isMakeup")
  );

  const sessionStats = [];
  const studentTotals = {};
  const groupCache = {};

  for (let i = 0; i < countedSessions.length; i++) {
    const s = countedSessions[i];
    const gid = s.getString("group");
    if (!groupCache[gid]) {
      const grp = $app.findRecordById("groups", gid);
      const grpStudents = $app.findRecordsByFilter(
        "users",
        'role = "student" && active = true && group = {:gid}',
        "name",
        500,
        0,
        { gid: gid }
      );
      groupCache[gid] = { code: grp.getString("code"), label: grp.getString("label"), students: grpStudents };
    }
    const grpInfo = groupCache[gid];
    const atts = $app.findRecordsByFilter("attendance", "session = {:sid}", "", 500, 0, { sid: s.id });
    const presentSet = {};
    for (let j = 0; j < atts.length; j++) {
      presentSet[atts[j].getString("student")] = atts[j].getString("status");
    }

    for (let k = 0; k < grpInfo.students.length; k++) {
      const st = grpInfo.students[k];
      if (!studentTotals[st.id]) {
        studentTotals[st.id] = {
          studentId: st.id,
          name: st.getString("name"),
          email: st.getString("email"),
          groupCode: grpInfo.code,
          totalSessions: 0,
          presentCount: 0,
          lateCount: 0,
          attendedCount: 0,
          rate: 0,
        };
      }
      studentTotals[st.id].totalSessions++;
      const stStatus = presentSet[st.id];
      if (stStatus) {
        studentTotals[st.id].attendedCount++;
        if (stStatus === "late") studentTotals[st.id].lateCount++;
        else studentTotals[st.id].presentCount++;
      }
    }

    const total = grpInfo.students.length;
    const attended = Object.keys(presentSet).length;
    const rate = total > 0 ? Math.round((attended / total) * 1000) / 10 : 0;
    sessionStats.push({
      sessionId: s.id,
      title: s.getString("title"),
      startTime: s.getString("startTime"),
      status: s.getString("status"),
      groupCode: grpInfo.code,
      totalStudents: total,
      attendedCount: attended,
      ratePercent: rate,
    });
  }

  const studentList = Object.keys(studentTotals).map((id) => {
    const item = studentTotals[id];
    item.rate = item.totalSessions > 0 ? Math.round((item.attendedCount / item.totalSessions) * 1000) / 10 : 0;
    return item;
  });
  studentList.sort((a, b) => a.rate - b.rate || a.name.localeCompare(b.name));

  return e.json(200, {
    module: {
      id: modRec.id,
      code: modRec.getString("code"),
      label: modRec.getString("label"),
      semester: modRec.getString("semester"),
    },
    denominatorRule: "Séances ouvertes ou clôturées (hors séances planifiées et hors rattrapages).",
    sessionsCount: countedSessions.length,
    sessionStats,
    students: studentList,
  });
}, $apis.requireAuth());

// Resolve short code to session (rate-limited, authenticated active student, P1-F22, P1-S16, RC-21, RC-22)
routerAdd("POST", "/api/presence/resolve-code", (e) => {
  const h = require(__hooks + "/lib/helpers.js");
  const student = h.requireActiveUser(e, ["student"]);
  const ip = h.getClientIp(e);

  const rl = h.checkRateLimit("resolve:" + ip + ":" + student.id, 6, 60);
  if (!rl.allowed) {
    throw new TooManyRequestsError(
      "Trop de tentatives de code court. Réessayez dans " + rl.retryAfterSec + " secondes.",
      { retryAfterSec: rl.retryAfterSec }
    );
  }

  const body = h.parseJsonBody(e);
  const code = String(body.shortCode || "").trim().toUpperCase();
  if (!code || code.length < 4 || code.length > 10) {
    throw new BadRequestError("Code de séance invalide ou expiré.", null);
  }

  const nowMs = Date.now();
  const matches = $app.findRecordsByFilter(
    "qr_tokens",
    "shortCode = {:code}",
    "-rotatedAt",
    5,
    0,
    { code: code }
  );

  let validSession = null;
  for (let i = 0; i < matches.length; i++) {
    const m = matches[i];
    const expMs = h.parseDateMs(m.getString("expiresAt"));
    if (isNaN(expMs) || nowMs > expMs) continue;
    try {
      const s = $app.findRecordById("sessions", m.getString("session"));
      if (s.getString("status") === "open" && !h.isSessionExpiredByGrace(s, nowMs)) {
        validSession = s;
        break;
      }
    } catch (_) {}
  }

  if (!validSession) {
    // Deliberately generic error to avoid session enumeration
    throw new BadRequestError("Code de séance invalide ou expiré.", null);
  }

  if (validSession.getString("group") !== student.getString("group")) {
    throw new ForbiddenError("Vous n'appartenez pas au groupe de cette séance.", null);
  }

  if (validSession.getBool("isMakeup")) {
    const targets = validSession.getStringSlice("targetStudents");
    if (targets.indexOf(student.id) === -1) {
      throw new ForbiddenError("Cette séance de rattrapage est réservée à des étudiants désignés.", null);
    }
  }

  return e.json(200, {
    sessionId: validSession.id,
    shortCode: code,
    title: validSession.getString("title"),
  });
}, $apis.requireAuth());
