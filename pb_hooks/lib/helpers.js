// Shared helpers for PocketBase JSVM hooks (PrésenceQR)

const SHORT_CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

function nowIso() {
  return new Date().toISOString();
}

function parseDateMs(val) {
  if (!val) return NaN;
  const s = String(val).trim();
  // PocketBase stores dates like "2026-12-20 17:55:00.000Z"
  const normalized = s.includes(" ") && !s.includes("T") ? s.replace(" ", "T") : s;
  return Date.parse(normalized);
}

function requireActiveUser(e, allowedRoles) {
  if (e.hasSuperuserAuth && e.hasSuperuserAuth()) {
    return null;
  }
  if (!e.auth) {
    throw new UnauthorizedError("Authentification requise.", null);
  }
  if (!e.auth.getBool("active")) {
    throw new ForbiddenError("Compte désactivé ou retiré de la liste autorisée.", null);
  }
  if (allowedRoles && allowedRoles.length > 0) {
    const role = e.auth.getString("role");
    if (allowedRoles.indexOf(role) === -1) {
      throw new ForbiddenError("Accès refusé pour votre rôle.", null);
    }
  }
  return e.auth;
}

function writeAudit(actorRecord, action, targetCollection, targetId, beforeObj, afterObj) {
  const col = $app.findCollectionByNameOrId("audit_events");
  const rec = new Record(col);
  if (actorRecord) {
    rec.set("actor", actorRecord.id);
    rec.set("actorEmail", actorRecord.getString("email"));
  } else {
    rec.set("actorEmail", "system");
  }
  rec.set("action", action);
  rec.set("targetCollection", targetCollection);
  rec.set("targetId", String(targetId || ""));
  rec.set("beforeJson", beforeObj || null);
  rec.set("afterJson", afterObj || null);
  rec.set("occurredAt", nowIso());
  $app.save(rec);
}

function checkRateLimit(bucketKey, maxRequests, windowSeconds) {
  const nowMs = Date.now();
  const windowMs = windowSeconds * 1000;
  let rec = null;
  try {
    rec = $app.findFirstRecordByFilter("rate_buckets", "bucketKey = {:key}", { key: bucketKey });
  } catch (_) {
    rec = null;
  }

  if (!rec) {
    const col = $app.findCollectionByNameOrId("rate_buckets");
    const created = new Record(col);
    created.set("bucketKey", bucketKey);
    created.set("count", 1);
    created.set("windowStart", new Date(nowMs).toISOString());
    $app.save(created);
    return { allowed: true, remaining: maxRequests - 1 };
  }

  const startMs = parseDateMs(rec.getString("windowStart"));
  if (isNaN(startMs) || nowMs - startMs >= windowMs) {
    rec.set("count", 1);
    rec.set("windowStart", new Date(nowMs).toISOString());
    $app.save(rec);
    return { allowed: true, remaining: maxRequests - 1 };
  }

  const currentCount = rec.getInt("count");
  if (currentCount >= maxRequests) {
    const retryAfterSec = Math.max(1, Math.ceil((windowMs - (nowMs - startMs)) / 1000));
    return { allowed: false, remaining: 0, retryAfterSec: retryAfterSec };
  }

  rec.set("count", currentCount + 1);
  $app.save(rec);
  return { allowed: true, remaining: maxRequests - (currentCount + 1) };
}

function generateShortCode(length) {
  const len = length || 6;
  return $security.randomStringWithAlphabet(len, SHORT_CODE_ALPHABET);
}

function isTeacherAssignedToModule(teacherId, moduleId) {
  try {
    const rec = $app.findFirstRecordByFilter(
      "teacher_modules",
      "teacher = {:t} && module = {:m}",
      { t: teacherId, m: moduleId }
    );
    return !!rec;
  } catch (_) {
    return false;
  }
}

function isSessionExpiredByGrace(sessionRecord, nowMs) {
  const endMs = parseDateMs(sessionRecord.getString("endTime"));
  const graceMin = sessionRecord.getInt("graceMinutes");
  if (isNaN(endMs)) return false;
  return nowMs > endMs + graceMin * 60 * 1000;
}

function computeAttendanceStatus(sessionRecord, checkedAtMs) {
  const startMs = parseDateMs(sessionRecord.getString("startTime"));
  const lateMin = sessionRecord.getInt("lateThresholdMinutes");
  if (isNaN(startMs)) return "present";
  return checkedAtMs > startMs + lateMin * 60 * 1000 ? "late" : "present";
}

function parseJsonBody(e) {
  const info = e.requestInfo();
  return info && info.body ? info.body : {};
}

function getClientIp(e) {
  try {
    return e.remoteIP ? e.remoteIP() : e.realIP();
  } catch (_) {
    return e.realIP ? e.realIP() : "";
  }
}

function validateSessionRecord(e, isCreate) {
  if (e.hasSuperuserAuth && e.hasSuperuserAuth()) {
    return;
  }
  const teacher = requireActiveUser(e, ["teacher"]);
  const rec = e.record;

  if (isCreate) {
    rec.set("teacher", teacher.id);
    if (!rec.getString("status")) {
      rec.set("status", "planned");
    }
  } else {
    const orig = rec.original();
    if (orig.getString("teacher") !== teacher.id) {
      throw new ForbiddenError("Seul l'enseignant propriétaire peut modifier cette séance.", null);
    }
    rec.set("teacher", teacher.id);
  }

  const moduleId = rec.getString("module");
  const groupId = rec.getString("group");
  if (!isTeacherAssignedToModule(teacher.id, moduleId)) {
    throw new ForbiddenError("Vous n'êtes pas rattaché à ce module.", null);
  }

  let modRec = null;
  let grpRec = null;
  try {
    modRec = $app.findRecordById("modules", moduleId);
    grpRec = $app.findRecordById("groups", groupId);
  } catch (_) {
    throw new BadRequestError("Module ou groupe inexistant.", null);
  }
  if (!modRec.getBool("active") || !grpRec.getBool("active")) {
    throw new BadRequestError("Module ou groupe inactif.", null);
  }

  const startMs = parseDateMs(rec.getString("startTime"));
  const endMs = parseDateMs(rec.getString("endTime"));
  if (isNaN(startMs) || isNaN(endMs) || endMs <= startMs) {
    throw new BadRequestError("Les horaires de séance sont invalides (fin doit être après début).", null);
  }

  const grace = rec.getInt("graceMinutes");
  const late = rec.getInt("lateThresholdMinutes");
  if (grace < 0 || grace > 60) {
    throw new BadRequestError("Le délai de grâce doit être compris entre 0 et 60 minutes.", null);
  }
  if (late < 0 || late > 180) {
    throw new BadRequestError("Le seuil de retard doit être compris entre 0 et 180 minutes.", null);
  }
}

function createRotatedTokenForSession(sessionId) {
  const nowMs = Date.now();
  const rawToken = $security.randomString(32);
  const tokenHash = $security.sha256(rawToken);
  const shortCode = generateShortCode(6);

  const rotatedAt = new Date(nowMs).toISOString();
  const expiresAt = new Date(nowMs + 45 * 1000).toISOString();

  const existing = $app.findRecordsByFilter(
    "qr_tokens",
    "session = {:sid}",
    "-rotatedAt",
    20,
    0,
    { sid: sessionId }
  );
  for (let i = 1; i < existing.length; i++) {
    $app.delete(existing[i]);
  }

  const col = $app.findCollectionByNameOrId("qr_tokens");
  const tok = new Record(col);
  tok.set("session", sessionId);
  tok.set("tokenHash", tokenHash);
  tok.set("shortCode", shortCode);
  tok.set("rotatedAt", rotatedAt);
  tok.set("expiresAt", expiresAt);
  $app.save(tok);

  return {
    token: rawToken,
    shortCode: shortCode,
    rotatedAt: rotatedAt,
    expiresAt: expiresAt,
    nextRotationAt: new Date(nowMs + 30 * 1000).toISOString(),
    rotationSeconds: 30,
  };
}

module.exports = {
  nowIso,
  parseDateMs,
  requireActiveUser,
  writeAudit,
  checkRateLimit,
  generateShortCode,
  isTeacherAssignedToModule,
  isSessionExpiredByGrace,
  computeAttendanceStatus,
  parseJsonBody,
  getClientIp,
  validateSessionRecord,
  createRotatedTokenForSession,
};
