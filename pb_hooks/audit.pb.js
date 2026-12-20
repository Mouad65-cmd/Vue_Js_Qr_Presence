/// <reference path="../pb_data/types.d.ts" />

onRecordCreateRequest((e) => {
  if (e.hasSuperuserAuth && e.hasSuperuserAuth()) {
    return e.next();
  }
  const h = require(__hooks + "/lib/helpers.js");
  h.requireActiveUser(e, ["admin"]);
  return e.next();
}, "users");

onRecordUpdateRequest((e) => {
  if (e.hasSuperuserAuth && e.hasSuperuserAuth()) {
    return e.next();
  }
  const h = require(__hooks + "/lib/helpers.js");
  const actor = h.requireActiveUser(e, ["admin"]);
  const orig = e.record.original();
  const before = {
    role: orig.getString("role"),
    group: orig.getString("group"),
    active: orig.getBool("active"),
  };
  e.next();
  const after = {
    role: e.record.getString("role"),
    group: e.record.getString("group"),
    active: e.record.getBool("active"),
  };
  if (before.role !== after.role || before.group !== after.group || before.active !== after.active) {
    h.writeAudit(actor, "user_update", "users", e.record.id, before, after);
  }
}, "users");

onRecordAuthWithPasswordRequest((e) => {
  if (e.record && !e.record.getBool("active")) {
    throw new ForbiddenError("Compte désactivé ou retiré de la liste autorisée.", null);
  }
  return e.next();
}, "users");

onRecordEnrich((e) => {
  const info = e.requestInfo;
  if (info && info.auth && info.auth.getString("role") === "student") {
    e.record.hide("clientIp", "userAgentHash");
  }
  return e.next();
}, "attendance");

onRealtimeSubscribeRequest((e) => {
  if (e.auth && !e.auth.getBool("active")) {
    throw new ForbiddenError("Compte désactivé : abonnement temps réel refusé.", null);
  }
  const role = e.auth ? e.auth.getString("role") : "";
  const subs = e.subscriptions || [];
  for (let i = 0; i < subs.length; i++) {
    const topic = String(subs[i] || "");
    if (topic.indexOf("qr_tokens") === 0 || topic.indexOf("rate_buckets") === 0) {
      throw new ForbiddenError("Abonnement interdit à cette collection.", null);
    }
    if (topic.indexOf("audit_events") === 0 && role !== "admin") {
      throw new ForbiddenError("Journal d'audit réservé à l'administrateur.", null);
    }
  }
  return e.next();
});

// Self-service password change (P1-F36, P1-F38, P1-S17, RC-03)
routerAdd("POST", "/api/presence/auth/change-password", (e) => {
  const h = require(__hooks + "/lib/helpers.js");
  const user = h.requireActiveUser(e);
  if (!user) {
    throw new ForbiddenError("Opération réservée aux utilisateurs de l'application.", null);
  }
  const body = h.parseJsonBody(e);
  const oldPassword = String(body.oldPassword || "");
  const newPassword = String(body.newPassword || "");

  if (!oldPassword || !user.validatePassword(oldPassword)) {
    throw new BadRequestError("Mot de passe actuel incorrect.", null);
  }
  if (newPassword.length < 8) {
    throw new BadRequestError("Le nouveau mot de passe doit contenir au moins 8 caractères.", null);
  }
  if (newPassword === oldPassword) {
    throw new BadRequestError("Le nouveau mot de passe doit être différent de l'ancien.", null);
  }

  user.setPassword(newPassword);
  user.set("mustChangePassword", false);
  $app.save(user);

  h.writeAudit(user, "user_password_self_change", "users", user.id, null, {
    mustChangePassword: false,
  });

  return e.json(200, { ok: true, message: "Mot de passe mis à jour avec succès." });
}, $apis.requireAuth());

// Admin: list users safely
routerAdd("GET", "/api/presence/admin/users", (e) => {
  const h = require(__hooks + "/lib/helpers.js");
  h.requireActiveUser(e, ["admin"]);
  const records = $app.findRecordsByFilter("users", "id != ''", "name", 500, 0);
  const items = records.map((u) => ({
    id: u.id,
    name: u.getString("name"),
    email: u.getString("email"),
    role: u.getString("role"),
    group: u.getString("group"),
    active: u.getBool("active"),
    mustChangePassword: u.getBool("mustChangePassword"),
    removedFromList: u.getBool("removedFromList"),
    created: u.getString("created"),
  }));
  return e.json(200, { items });
}, $apis.requireAuth());

// Admin: create user or update role/group/active (P1-F20, P1-S06, P1-S11)
routerAdd("POST", "/api/presence/admin/users", (e) => {
  const h = require(__hooks + "/lib/helpers.js");
  const admin = h.requireActiveUser(e, ["admin"]);
  const body = h.parseJsonBody(e);

  const name = String(body.name || "").trim();
  const email = String(body.email || "").trim().toLowerCase();
  const role = String(body.role || "student").trim();
  const groupId = body.group ? String(body.group).trim() : "";

  if (!name || name.length < 2) {
    throw new BadRequestError("Nom requis (minimum 2 caractères).", null);
  }
  if (!email || email.indexOf("@") === -1) {
    throw new BadRequestError("Adresse e-mail invalide.", null);
  }
  if (["student", "teacher", "admin"].indexOf(role) === -1) {
    throw new BadRequestError("Rôle invalide.", null);
  }
  if (role === "student") {
    if (!groupId) {
      throw new BadRequestError("Un groupe est requis pour un étudiant.", null);
    }
    try {
      $app.findRecordById("groups", groupId);
    } catch (_) {
      throw new BadRequestError("Groupe introuvable.", null);
    }
  }

  let existing = null;
  try {
    existing = $app.findAuthRecordByEmail("users", email);
  } catch (_) {
    existing = null;
  }
  if (existing) {
    throw new BadRequestError("Un compte existe déjà avec cette adresse e-mail.", null);
  }

  const initialPassword = body.password && String(body.password).length >= 8
    ? String(body.password)
    : $security.randomStringWithAlphabet(10, "abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789");

  const col = $app.findCollectionByNameOrId("users");
  const user = new Record(col);
  user.set("name", name);
  user.set("email", email);
  user.set("emailVisibility", true);
  user.set("verified", true);
  user.set("role", role);
  user.set("group", role === "student" ? groupId : "");
  user.set("active", true);
  user.set("mustChangePassword", true);
  user.set("removedFromList", false);
  user.setPassword(initialPassword);
  $app.save(user);

  h.writeAudit(admin, "user_create", "users", user.id, null, {
    email,
    role,
    group: role === "student" ? groupId : "",
    active: true,
  });

  return e.json(201, {
    user: {
      id: user.id,
      name: user.getString("name"),
      email: user.getString("email"),
      role: user.getString("role"),
      group: user.getString("group"),
      active: user.getBool("active"),
    },
    initialPassword,
  });
}, $apis.requireAuth());

// Admin: reset user password without email (P1-F37, RC-36)
routerAdd("POST", "/api/presence/admin/users/{id}/reset-password", (e) => {
  const h = require(__hooks + "/lib/helpers.js");
  const admin = h.requireActiveUser(e, ["admin"]);
  const userId = e.request.pathValue("id");

  let target = null;
  try {
    target = $app.findRecordById("users", userId);
  } catch (_) {
    throw new NotFoundError("Utilisateur introuvable.", null);
  }

  const body = h.parseJsonBody(e);
  const newPassword = body.newPassword && String(body.newPassword).length >= 8
    ? String(body.newPassword)
    : $security.randomStringWithAlphabet(10, "abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789");

  target.setPassword(newPassword);
  target.set("mustChangePassword", true);
  $app.save(target);

  h.writeAudit(admin, "user_password_reset", "users", target.id, null, {
    email: target.getString("email"),
    mustChangePassword: true,
  });

  return e.json(200, {
    userId: target.id,
    email: target.getString("email"),
    temporaryPassword: newPassword,
  });
}, $apis.requireAuth());

// Admin: update user role, group, or active status (audited)
routerAdd("PATCH", "/api/presence/admin/users/{id}", (e) => {
  const h = require(__hooks + "/lib/helpers.js");
  const admin = h.requireActiveUser(e, ["admin"]);
  const userId = e.request.pathValue("id");

  let target = null;
  try {
    target = $app.findRecordById("users", userId);
  } catch (_) {
    throw new NotFoundError("Utilisateur introuvable.", null);
  }

  const body = h.parseJsonBody(e);
  const before = {
    name: target.getString("name"),
    role: target.getString("role"),
    group: target.getString("group"),
    active: target.getBool("active"),
    removedFromList: target.getBool("removedFromList"),
  };

  if (body.name !== undefined) {
    const nm = String(body.name).trim();
    if (nm.length < 2) throw new BadRequestError("Nom invalide.", null);
    target.set("name", nm);
  }
  if (body.role !== undefined) {
    if (["student", "teacher", "admin"].indexOf(body.role) === -1) {
      throw new BadRequestError("Rôle invalide.", null);
    }
    target.set("role", body.role);
  }
  if (body.group !== undefined) {
    if (body.group) {
      try {
        $app.findRecordById("groups", String(body.group));
      } catch (_) {
        throw new BadRequestError("Groupe introuvable.", null);
      }
      target.set("group", String(body.group));
    } else {
      target.set("group", "");
    }
  }
  if (body.active !== undefined) {
    const activeVal = !!body.active;
    target.set("active", activeVal);
    target.set("removedFromList", !activeVal);
  }

  $app.save(target);

  const after = {
    name: target.getString("name"),
    role: target.getString("role"),
    group: target.getString("group"),
    active: target.getBool("active"),
    removedFromList: target.getBool("removedFromList"),
  };
  h.writeAudit(admin, "user_admin_update", "users", target.id, before, after);

  return e.json(200, {
    id: target.id,
    name: after.name,
    email: target.getString("email"),
    role: after.role,
    group: after.group,
    active: after.active,
  });
}, $apis.requireAuth());

// Admin: GDPR/A8 erasure / anonymization of departed student
routerAdd("POST", "/api/presence/admin/users/{id}/gdpr-erase", (e) => {
  const h = require(__hooks + "/lib/helpers.js");
  const admin = h.requireActiveUser(e, ["admin"]);
  const userId = e.request.pathValue("id");

  let target = null;
  try {
    target = $app.findRecordById("users", userId);
  } catch (_) {
    throw new NotFoundError("Utilisateur introuvable.", null);
  }
  if (target.id === admin.id) {
    throw new BadRequestError("Impossible d'effacer votre propre compte administrateur.", null);
  }

  const before = {
    name: target.getString("name"),
    email: target.getString("email"),
    active: target.getBool("active"),
  };

  // Delete personal absence justification texts
  const justifs = $app.findRecordsByFilter(
    "absence_justifications",
    "student = {:sid}",
    "",
    500,
    0,
    { sid: target.id }
  );
  for (let i = 0; i < justifs.length; i++) {
    $app.delete(justifs[i]);
  }

  // Strip IP/UA from attendance records while preserving anonymized statistical count
  const atts = $app.findRecordsByFilter(
    "attendance",
    "student = {:sid}",
    "",
    1000,
    0,
    { sid: target.id }
  );
  for (let i = 0; i < atts.length; i++) {
    atts[i].set("clientIp", "");
    atts[i].set("userAgentHash", "");
    $app.save(atts[i]);
  }

  const shortTag = target.id.slice(0, 6);
  target.set("name", "Ancien étudiant #" + shortTag);
  target.set("email", "erased_" + target.id + "@erased.local");
  target.set("active", false);
  target.set("removedFromList", true);
  target.setPassword($security.randomString(24));
  $app.save(target);

  h.writeAudit(admin, "gdpr_erase", "users", target.id, before, {
    name: target.getString("name"),
    email: target.getString("email"),
    active: false,
    justificationsDeleted: justifs.length,
    attendanceAnonymized: atts.length,
  });

  return e.json(200, {
    ok: true,
    justificationsDeleted: justifs.length,
    attendanceAnonymized: atts.length,
  });
}, $apis.requireAuth());
