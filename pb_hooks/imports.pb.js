/// <reference path="../pb_data/types.d.ts" />

// CSV import of authorized users (P1-F34, RC-05, RC-06)
routerAdd("POST", "/api/presence/admin/import-csv", (e) => {
  const h = require(__hooks + "/lib/helpers.js");
  const admin = h.requireActiveUser(e, ["admin"]);
  const body = h.parseJsonBody(e);

  let csvText = String(body.csvText || "");
  const deactivateMissing = !!body.deactivateMissing;
  if (!csvText.trim()) {
    throw new BadRequestError("Le contenu CSV est vide.", null);
  }

  // Strip UTF-8 BOM if present
  if (csvText.charCodeAt(0) === 0xfeff) {
    csvText = csvText.slice(1);
  }

  const lines = csvText.split(/\r?\n/).filter((l) => l.trim().length > 0);
  if (lines.length < 2) {
    throw new BadRequestError("Le fichier CSV doit contenir un en-tête et au moins une ligne.", null);
  }

  const headerLine = lines[0].trim();
  const delimiter = headerLine.indexOf(";") !== -1 ? ";" : ",";
  const headers = headerLine.split(delimiter).map((c) => c.trim().toLowerCase());

  const idxNom = headers.indexOf("nom");
  const idxEmail = headers.indexOf("email");
  const idxGroupe = headers.indexOf("groupe");
  const idxRole = headers.indexOf("role");

  if (idxNom === -1 || idxEmail === -1 || idxGroupe === -1 || idxRole === -1) {
    throw new BadRequestError(
      "En-tête CSV invalide. Colonnes requises : nom,email,groupe,role.",
      null
    );
  }

  // Cache groups by code (uppercase)
  const allGroups = $app.findRecordsByFilter("groups", "id != ''", "", 500, 0);
  const groupByCode = {};
  for (let i = 0; i < allGroups.length; i++) {
    groupByCode[allGroups[i].getString("code").trim().toUpperCase()] = allGroups[i];
  }

  const seenEmails = {};
  const importedEmails = {};
  const rejected = [];
  const credentials = [];
  let createdCount = 0;
  let updatedCount = 0;

  const usersCol = $app.findCollectionByNameOrId("users");

  for (let lineIdx = 1; lineIdx < lines.length; lineIdx++) {
    const lineNum = lineIdx + 1;
    const raw = lines[lineIdx];
    const cols = raw.split(delimiter).map((c) => c.trim());

    if (cols.length < 4) {
      rejected.push({ line: lineNum, raw, reason: "Nombre de colonnes insuffisant (4 attendues)." });
      continue;
    }

    const name = cols[idxNom] || "";
    const email = (cols[idxEmail] || "").toLowerCase();
    const groupCode = (cols[idxGroupe] || "").toUpperCase();
    const rawRole = (cols[idxRole] || "").toLowerCase();
    const role = rawRole === "" ? "student" : rawRole;

    if (name.length < 2) {
      rejected.push({ line: lineNum, raw, reason: "Nom manquant ou trop court (min 2 caractères)." });
      continue;
    }

    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(email)) {
      rejected.push({ line: lineNum, raw, reason: "Adresse e-mail invalide : " + email });
      continue;
    }

    if (seenEmails[email]) {
      rejected.push({ line: lineNum, raw, reason: "Doublon dans le fichier CSV : " + email });
      continue;
    }
    seenEmails[email] = true;

    const roleMap = {
      student: "student",
      etudiant: "student",
      "étudiant": "student",
      teacher: "teacher",
      enseignant: "teacher",
      admin: "admin",
      administrateur: "admin",
    };
    const normalizedRole = roleMap[role];
    if (!normalizedRole) {
      rejected.push({ line: lineNum, raw, reason: "Rôle non autorisé : " + rawRole });
      continue;
    }

    let groupId = "";
    if (normalizedRole === "student") {
      if (!groupCode) {
        rejected.push({ line: lineNum, raw, reason: "Code groupe obligatoire pour un étudiant." });
        continue;
      }
      const grp = groupByCode[groupCode];
      if (!grp || !grp.getBool("active")) {
        rejected.push({ line: lineNum, raw, reason: "Groupe inexistant ou inactif : " + groupCode });
        continue;
      }
      groupId = grp.id;
    } else if (groupCode && groupByCode[groupCode]) {
      groupId = groupByCode[groupCode].id;
    }

    importedEmails[email] = true;

    let existing = null;
    try {
      existing = $app.findAuthRecordByEmail("users", email);
    } catch (_) {
      existing = null;
    }

    if (existing) {
      existing.set("name", name);
      existing.set("role", normalizedRole);
      existing.set("group", groupId);
      existing.set("active", true);
      existing.set("removedFromList", false);
      $app.save(existing);
      updatedCount++;
    } else {
      const initialPassword = $security.randomStringWithAlphabet(
        10,
        "abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789"
      );
      const user = new Record(usersCol);
      user.set("name", name);
      user.set("email", email);
      user.set("emailVisibility", true);
      user.set("verified", true);
      user.set("role", normalizedRole);
      user.set("group", groupId);
      user.set("active", true);
      user.set("mustChangePassword", true);
      user.set("removedFromList", false);
      user.setPassword(initialPassword);
      $app.save(user);

      createdCount++;
      credentials.push({
        name,
        email,
        role: normalizedRole,
        groupe: groupCode,
        initialPassword,
      });
    }
  }

  let deactivatedCount = 0;
  if (deactivateMissing) {
    const allStudents = $app.findRecordsByFilter(
      "users",
      'role = "student" && active = true',
      "",
      2000,
      0
    );
    for (let i = 0; i < allStudents.length; i++) {
      const st = allStudents[i];
      const em = st.getString("email").toLowerCase();
      if (!importedEmails[em]) {
        st.set("active", false);
        st.set("removedFromList", true);
        $app.save(st);
        deactivatedCount++;
      }
    }
  }

  h.writeAudit(admin, "csv_import", "users", "batch", null, {
    createdCount,
    updatedCount,
    deactivatedCount,
    rejectedCount: rejected.length,
  });

  return e.json(200, {
    createdCount,
    updatedCount,
    deactivatedCount,
    rejectedCount: rejected.length,
    rejected,
    credentials,
  });
}, $apis.requireAuth());
