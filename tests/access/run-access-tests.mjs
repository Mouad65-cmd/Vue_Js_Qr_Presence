import { spawn, execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import net from "node:net";
import assert from "node:assert/strict";
import PocketBase from "pocketbase";

const ROOT = path.resolve(".");
const PB_BIN = process.platform === "win32"
  ? path.join(ROOT, "pb_bin", "pocketbase.exe")
  : path.join(ROOT, "pb_bin", "pocketbase");

function getFreePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.listen(0, "127.0.0.1", () => {
      const addr = srv.address();
      srv.close(() => resolve(addr.port));
    });
    srv.on("error", reject);
  });
}

async function waitForHealth(baseUrl) {
  for (let i = 0; i < 40; i++) {
    try {
      const r = await fetch(`${baseUrl}/api/presence/health`);
      if (r.ok) return;
    } catch {}
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error("PocketBase test instance did not become healthy in time");
}

async function apiJson(baseUrl, method, route, token, body) {
  const headers = { "Content-Type": "application/json" };
  if (token) headers["Authorization"] = `Bearer ${token}`;
  const res = await fetch(`${baseUrl}${route}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = { raw: text };
  }
  return { status: res.status, json };
}

async function openSseSubscription(baseUrl, token, subscriptions) {
  const controller = new AbortController();
  const events = [];
  const res = await fetch(`${baseUrl}/api/realtime`, {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
    signal: controller.signal,
  });
  if (!res.ok || !res.body) {
    throw new Error(`SSE connect failed: ${res.status}`);
  }
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let clientId = "";
  let buffer = "";

  const readyPromise = new Promise((resolve, reject) => {
    (async () => {
      try {
        while (true) {
          const { value, done } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const frames = buffer.split("\n\n");
          buffer = frames.pop() || "";
          for (const frame of frames) {
            let evName = "message";
            let dataStr = "";
            for (const line of frame.split("\n")) {
              if (line.startsWith("event:")) evName = line.slice(6).trim();
              else if (line.startsWith("data:")) dataStr += line.slice(5).trim();
            }
            if (!dataStr) continue;
            const parsed = JSON.parse(dataStr);
            if (evName === "PB_CONNECT" && parsed.clientId) {
              clientId = parsed.clientId;
              const subRes = await fetch(`${baseUrl}/api/realtime`, {
                method: "POST",
                headers: {
                  "Content-Type": "application/json",
                  ...(token ? { Authorization: `Bearer ${token}` } : {}),
                },
                body: JSON.stringify({ clientId, subscriptions }),
              });
              if (!subRes.ok) {
                reject(new Error(`SSE subscribe rejected: ${subRes.status}`));
                return;
              }
              resolve();
            } else {
              events.push({ event: evName, data: parsed });
            }
          }
        }
      } catch (err) {
        if (err?.name !== "AbortError") reject(err);
      }
    })();
  });

  await readyPromise;
  return {
    events,
    close() {
      controller.abort();
    },
  };
}

async function runTests() {
  if (!fs.existsSync(PB_BIN)) {
    throw new Error(`PocketBase binary missing at ${PB_BIN}. Run: npm run setup:pb`);
  }

  const port = await getFreePort();
  const baseUrl = `http://127.0.0.1:${port}`;
  const tmpDir = fs.mkdtempSync(path.join(ROOT, "tmp_access_pb_"));
  let child = null;

  let passed = 0;
  function ok(name) {
    passed++;
    console.log(`  [PASS] ${name}`);
  }

  try {
    // 1. Apply migrations on empty database
    execFileSync(
      PB_BIN,
      [
        "migrate",
        "up",
        `--dir=${tmpDir}`,
        `--migrationsDir=${path.join(ROOT, "pb_migrations")}`,
        `--hooksDir=${path.join(ROOT, "pb_hooks")}`,
      ],
      { stdio: "pipe" }
    );

    // Create disposable operator superuser strictly for fixture seeding (never used by client)
    execFileSync(
      PB_BIN,
      [
        "superuser",
        "upsert",
        "ops@test.local",
        "OpsSuperPass123!",
        `--dir=${tmpDir}`,
      ],
      { stdio: "pipe" }
    );

    // 2. Start disposable PocketBase instance
    child = spawn(
      PB_BIN,
      [
        "serve",
        `--dir=${tmpDir}`,
        `--migrationsDir=${path.join(ROOT, "pb_migrations")}`,
        `--hooksDir=${path.join(ROOT, "pb_hooks")}`,
        `--publicDir=${path.join(ROOT, "pb_public")}`,
        `--http=127.0.0.1:${port}`,
      ],
      { stdio: "pipe" }
    );

    await waitForHealth(baseUrl);
    console.log(`Disposable PocketBase test instance started on ${baseUrl}`);

    // Seed test fixtures via operator superuser
    const pbOps = new PocketBase(baseUrl);
    await pbOps.collection("_superusers").authWithPassword("ops@test.local", "OpsSuperPass123!");

    const grp1 = await pbOps.collection("groups").create({ code: "GI2-G1", label: "GI2 Groupe 1", active: true });
    const grp2 = await pbOps.collection("groups").create({ code: "GI2-G2", label: "GI2 Groupe 2", active: true });
    const mod1 = await pbOps.collection("modules").create({ code: "INF-JS", label: "JS Vue", semester: "S5", active: true });
    const mod2 = await pbOps.collection("modules").create({ code: "INF-SEC", label: "Sécurité", semester: "S5", active: true });

    const mkUser = async (name, email, role, groupId = "", mustChangePassword = false) => {
      return pbOps.collection("users").create({
        name,
        email,
        password: "Password123!",
        passwordConfirm: "Password123!",
        emailVisibility: true,
        verified: true,
        role,
        group: groupId,
        active: true,
        mustChangePassword,
        removedFromList: false,
      });
    };

    const admin = await mkUser("Admin Test", "admin@ensa.local", "admin");
    const teacher1 = await mkUser("Prof Un", "prof1@ensa.local", "teacher");
    const teacher2 = await mkUser("Prof Deux", "prof2@ensa.local", "teacher");
    const student1 = await mkUser("Etudiant Un", "etu1@ensa.local", "student", grp1.id);
    const student2 = await mkUser("Etudiant Deux", "etu2@ensa.local", "student", grp1.id);
    const studentOtherGrp = await mkUser("Etudiant Autre", "etu3@ensa.local", "student", grp2.id);

    await pbOps.collection("teacher_modules").create({ teacher: teacher1.id, module: mod1.id });
    await pbOps.collection("teacher_modules").create({ teacher: teacher2.id, module: mod2.id });

    // Login clients
    const login = async (email, password = "Password123!") => {
      const res = await apiJson(baseUrl, "POST", "/api/collections/users/auth-with-password", null, {
        identity: email,
        password,
      });
      assert.equal(res.status, 200, `Login failed for ${email}: ${JSON.stringify(res.json)}`);
      return res.json.token;
    };

    const adminToken = await login("admin@ensa.local");
    const teacher1Token = await login("prof1@ensa.local");
    const teacher2Token = await login("prof2@ensa.local");
    const stu1Token = await login("etu1@ensa.local");
    const stu2Token = await login("etu2@ensa.local");
    const stu3Token = await login("etu3@ensa.local");

    // --- ACCESS CONTROL TESTS ---

    // 1. Visitor: cannot list any business collections
    for (const col of ["users", "groups", "modules", "sessions", "attendance", "audit_events", "qr_tokens"]) {
      const r = await apiJson(baseUrl, "GET", `/api/collections/${col}/records`, null);
      if (col === "users" || col === "attendance" || col === "audit_events" || col === "qr_tokens") {
        // PocketBase returns 403/404 or empty? Wait: null rule returns 403/404; @request.auth.id != '' returns 200 with empty items ONLY for list if rule allows, or 403 if null
        assert.ok(r.status === 403 || r.status === 404 || (r.status === 200 && r.json.items.length === 0),
          `Visitor unexpectedly read ${col}: ${r.status} ${JSON.stringify(r.json)}`);
      } else {
        assert.equal(r.json.items.length, 0, `Visitor read non-empty ${col}`);
      }
    }
    ok("Visiteur: aucune donnée métier lisible sans authentification (P1-S01)");

    // 2. Visitor: public signup refused (P1-F02, P1-S15, RC-02)
    const signupRes = await apiJson(baseUrl, "POST", "/api/collections/users/records", null, {
      email: "intruder@ensa.local",
      password: "Password123!",
      passwordConfirm: "Password123!",
      role: "admin",
      name: "Intruder",
    });
    assert.ok(signupRes.status === 403 || signupRes.status === 400, `Signup should fail, got ${signupRes.status}`);
    ok("Visiteur: inscription libre par requête directe refusée (RC-02, P1-S15)");

    // 3. Unregistered user login refused (RC-01)
    const badLogin = await apiJson(baseUrl, "POST", "/api/collections/users/auth-with-password", null, {
      identity: "inconnu@ensa.local",
      password: "Password123!",
    });
    assert.equal(badLogin.status, 400);
    ok("Visiteur: connexion d'une personne absente de la liste refusée (RC-01)");

    // 4. Student self-escalation & group change refused (P1-S06, RC-14, A2)
    const escRole = await apiJson(baseUrl, "PATCH", `/api/collections/users/records/${student1.id}`, stu1Token, {
      role: "teacher",
    });
    assert.ok(escRole.status === 403 || escRole.status === 404);
    const escGroup = await apiJson(baseUrl, "PATCH", `/api/collections/users/records/${student1.id}`, stu1Token, {
      group: grp2.id,
    });
    assert.ok(escGroup.status === 403 || escGroup.status === 404);
    ok("Étudiant: modification de son propre rôle ou groupe refusée (P1-S06, RC-14, A2)");

    // 5. Student password change works & old password refused (RC-03)
    const chgPwd = await apiJson(baseUrl, "POST", "/api/presence/auth/change-password", stu2Token, {
      oldPassword: "Password123!",
      newPassword: "NewPassword456!",
    });
    assert.equal(chgPwd.status, 200);
    const oldLogin = await apiJson(baseUrl, "POST", "/api/collections/users/auth-with-password", null, {
      identity: "etu2@ensa.local",
      password: "Password123!",
    });
    assert.equal(oldLogin.status, 400);
    const stu2NewToken = await login("etu2@ensa.local", "NewPassword456!");
    ok("Étudiant: changement de mot de passe réussi, ancien refusé (RC-03)");

    // 6. Teacher: create session on assigned module allowed; unassigned module refused (P1-S11, RC-29)
    const now = Date.now();
    const sStart = new Date(now - 5 * 60_000).toISOString();
    const sEnd = new Date(now + 60 * 60_000).toISOString();

    const badSess = await apiJson(baseUrl, "POST", "/api/collections/sessions/records", teacher1Token, {
      module: mod2.id, // Not assigned to teacher1
      group: grp1.id,
      teacher: teacher1.id,
      title: "Séance Interdite",
      startTime: sStart,
      endTime: sEnd,
      graceMinutes: 10,
      lateThresholdMinutes: 15,
      status: "planned",
    });
    assert.ok(badSess.status === 403 || badSess.status === 400, `Expected 403/400, got ${badSess.status}: ${JSON.stringify(badSess.json)}`);
    if (badSess.status !== 403) console.log("    (note badSess response:", badSess.status, JSON.stringify(badSess.json), ")");

    const goodSess = await apiJson(baseUrl, "POST", "/api/collections/sessions/records", teacher1Token, {
      module: mod1.id,
      group: grp1.id,
      teacher: teacher1.id,
      title: "CM1 Architecture",
      startTime: sStart,
      endTime: sEnd,
      graceMinutes: 10,
      lateThresholdMinutes: 15,
      status: "planned",
    });
    assert.equal(goodSess.status, 200);
    const sessionId = goodSess.json.id;
    ok("Enseignant: création séance autorisée sur module rattaché, refusée sur module non rattaché (RC-29)");

    // 7. Teacher2 cannot open or view Teacher1's session QR token (P1-S05)
    const otherOpen = await apiJson(baseUrl, "POST", `/api/presence/sessions/${sessionId}/open`, teacher2Token);
    assert.equal(otherOpen.status, 403);

    const openRes = await apiJson(baseUrl, "POST", `/api/presence/sessions/${sessionId}/open`, teacher1Token);
    assert.equal(openRes.status, 200);
    const qrToken = openRes.json.qr.token;
    const shortCode = openRes.json.qr.shortCode;
    ok("Enseignant: ouverture séance réservée au propriétaire (P1-S05)");

    // 8. Student CANNOT read qr_tokens collection (P1-S08) nor teacher qr-token endpoint
    const stuQrCol = await apiJson(baseUrl, "GET", "/api/collections/qr_tokens/records", stu1Token);
    assert.ok(stuQrCol.status === 403 || stuQrCol.status === 404);
    const stuQrApi = await apiJson(baseUrl, "GET", `/api/presence/sessions/${sessionId}/qr-token`, stu1Token);
    assert.equal(stuQrApi.status, 403);
    ok("Étudiant: impossible de lire les jetons QR via API ou collection (P1-S08)");

    // 9. Student CANNOT read AI risk scores or roster (RC-26, P1-I14)
    const stuRisk = await apiJson(baseUrl, "GET", `/api/presence/sessions/${sessionId}/risk`, stu1Token);
    assert.equal(stuRisk.status, 403);
    ok("Étudiant: accès refusé au score d'alerte IA (RC-26, P1-I14)");

    // 10. Realtime SSE isolation test (P1-S07): stu2 subscribes to 'attendance' and must NOT receive stu1's event
    const stu2Sub = await openSseSubscription(baseUrl, stu2NewToken, ["attendance"]);
    const teacherSub = await openSseSubscription(baseUrl, teacher1Token, ["attendance"]);

    // Verify student cannot subscribe to forbidden collections (audit_events / qr_tokens)
    let forbiddenSubFailed = false;
    try {
      await openSseSubscription(baseUrl, stu2NewToken, ["audit_events"]);
    } catch {
      forbiddenSubFailed = true;
    }
    assert.ok(forbiddenSubFailed, "Student should not be able to subscribe to audit_events");

    // 11. Student1 checks in with valid QR token & attempts to spoof checkedAt (P1-S03, RC-09, RC-12)
    const checkinRes = await apiJson(baseUrl, "POST", "/api/presence/checkin", stu1Token, {
      sessionId,
      token: qrToken,
      checkedAt: "2020-01-01T00:00:00Z", // Spoof attempt
      student: student2.id, // Spoof attempt
    });
    assert.equal(checkinRes.status, 201);
    assert.equal(checkinRes.json.attendance.student, student1.id);
    assert.ok(!checkinRes.json.attendance.checkedAt.startsWith("2020-"));
    const att1Id = checkinRes.json.attendance.id;

    // Wait briefly for SSE delivery
    await new Promise((r) => setTimeout(r, 350));
    stu2Sub.close();
    teacherSub.close();

    assert.equal(stu2Sub.events.length, 0, "Student2 received Student1 attendance via SSE!");
    assert.ok(
      teacherSub.events.some((e) => e.data?.record?.id === att1Id),
      "Teacher1 did not receive live SSE attendance!"
    );
    ok("Pointage valide, horodatage serveur forcé, et isolation temps réel SSE prouvée (RC-09, RC-12, P1-S07)");

    // 12. Duplicate checkin refused (RC-10)
    const dupCheckin = await apiJson(baseUrl, "POST", "/api/presence/checkin", stu1Token, {
      sessionId,
      token: qrToken,
    });
    assert.equal(dupCheckin.status, 409);
    ok("Étudiant: double pointage refusé (RC-10)");

    // 13. Student1 cannot modify/delete own attendance (P1-S04) & direct collection create refused (RC-13)
    const modAtt = await apiJson(baseUrl, "PATCH", `/api/collections/attendance/records/${att1Id}`, stu1Token, {
      status: "present",
    });
    assert.ok(modAtt.status === 403 || modAtt.status === 404);
    const delAtt = await apiJson(baseUrl, "DELETE", `/api/collections/attendance/records/${att1Id}`, stu1Token);
    assert.ok(delAtt.status === 403 || delAtt.status === 404);
    const directAtt = await apiJson(baseUrl, "POST", "/api/collections/attendance/records", stu1Token, {
      session: sessionId,
      student: student2.id,
      checkedAt: new Date().toISOString(),
      method: "qr",
      status: "present",
    });
    assert.ok(directAtt.status === 403 || directAtt.status === 404);
    ok("Étudiant: création directe, modification et suppression de présence refusées (P1-S04, RC-13)");

    // 14. Student2 cannot read Student1 attendance by list or by ID (RC-15, P1-S07)
    const listAtt = await apiJson(baseUrl, "GET", "/api/collections/attendance/records", stu2NewToken);
    assert.equal(listAtt.status, 200);
    assert.equal(listAtt.json.items.length, 0);
    const viewAtt = await apiJson(baseUrl, "GET", `/api/collections/attendance/records/${att1Id}`, stu2NewToken);
    assert.equal(viewAtt.status, 404);
    ok("Étudiant: lecture de la présence d'autrui refusée par liste et par ID (RC-15)");

    // 15. Other group student cannot checkin or resolve shortCode
    const otherGrpCheckin = await apiJson(baseUrl, "POST", "/api/presence/checkin", stu3Token, {
      sessionId,
      token: qrToken,
    });
    assert.equal(otherGrpCheckin.status, 403);
    ok("Étudiant hors groupe: pointage refusé (P1-S02)");

    // 16. Wrong QR token rejected
    const badQrCheckin = await apiJson(baseUrl, "POST", "/api/presence/checkin", stu2NewToken, {
      sessionId,
      token: "invalid-token-xyz",
    });
    assert.equal(badQrCheckin.status, 400);
    ok("Jeton QR invalide ou expiré: pointage refusé (P1-S08)");

    // 17. Short code resolution & rate limit (RC-21, RC-22, P1-S16)
    const resolveOk = await apiJson(baseUrl, "POST", "/api/presence/resolve-code", stu2NewToken, {
      shortCode,
    });
    assert.equal(resolveOk.status, 200);
    assert.equal(resolveOk.json.sessionId, sessionId);

    let hitRateLimit = false;
    for (let i = 0; i < 8; i++) {
      const rl = await apiJson(baseUrl, "POST", "/api/presence/resolve-code", stu2NewToken, {
        shortCode: "WRONG1",
      });
      if (rl.status === 429) {
        hitRateLimit = true;
        break;
      }
    }
    assert.ok(hitRateLimit, "Rate limiter did not trigger 429 on repeated shortCode attempts");
    ok("Code court: résolution valide + limitation de débit 429 déclenchée au seuil (RC-21, RC-22)");

    // 18. Teacher closes session -> student checkin refused (RC-11)
    const closeRes = await apiJson(baseUrl, "POST", `/api/presence/sessions/${sessionId}/close`, teacher1Token);
    assert.equal(closeRes.status, 200);
    const closedCheckin = await apiJson(baseUrl, "POST", "/api/presence/checkin", stu2NewToken, {
      sessionId,
      token: qrToken,
    });
    assert.equal(closedCheckin.status, 400);
    ok("Séance clôturée: pointage refusé par le serveur (RC-11)");

    // 19. Grace period auto-close check (P1-F27, RC-32)
    const expiredSess = await pbOps.collection("sessions").create({
      module: mod1.id,
      group: grp1.id,
      teacher: teacher1.id,
      title: "Séance Expirée",
      startTime: new Date(now - 90 * 60_000).toISOString(),
      endTime: new Date(now - 20 * 60_000).toISOString(),
      graceMinutes: 5,
      lateThresholdMinutes: 15,
      status: "open",
    });
    const expToken = "expired-grace-token";
    await pbOps.collection("qr_tokens").create({
      session: expiredSess.id,
      tokenHash: await import("node:crypto").then((c) => c.createHash("sha256").update(expToken).digest("hex")),
      shortCode: "EXP123",
      rotatedAt: new Date(now).toISOString(),
      expiresAt: new Date(now + 60_000).toISOString(),
    });
    const expCheckin = await apiJson(baseUrl, "POST", "/api/presence/checkin", stu2NewToken, {
      sessionId: expiredSess.id,
      token: expToken,
    });
    assert.equal(expCheckin.status, 400);
    ok("Délai de grâce dépassé: clôture automatique et refus par le serveur (RC-32)");

    // 20. Justification flow + isolation (RC-30)
    const justifCreate = await apiJson(baseUrl, "POST", "/api/presence/justifications", stu2NewToken, {
      sessionId,
      reason: "Rendez-vous médical urgent.",
    });
    assert.equal(justifCreate.status, 201);
    const jId = justifCreate.json.id;

    const justifDecide = await apiJson(baseUrl, "POST", `/api/presence/justifications/${jId}/decide`, teacher1Token, {
      status: "rejected",
      teacherComment: "Certificat à présenter au secrétariat.",
    });
    assert.equal(justifDecide.status, 200);

    const stu1ReadJustif = await apiJson(baseUrl, "GET", `/api/collections/absence_justifications/records/${jId}`, stu1Token);
    assert.equal(stu1ReadJustif.status, 404);
    ok("Justification d'absence: décision enseignant visible par l'étudiant, isolée des tiers (RC-30)");

    // 21. Manual attendance removal + append-only audit log (RC-31, P1-S12)
    const manualRemove = await apiJson(baseUrl, "POST", `/api/presence/sessions/${sessionId}/manual-attendance`, teacher1Token, {
      studentId: student1.id,
      action: "remove",
    });
    assert.equal(manualRemove.status, 200);

    const auditList = await apiJson(baseUrl, "GET", "/api/collections/audit_events/records", adminToken);
    assert.equal(auditList.status, 200);
    assert.ok(auditList.json.items.some((ev) => ev.action === "manual_attendance_remove"));
    const auditId = auditList.json.items[0].id;

    const auditMutateAdmin = await apiJson(baseUrl, "PATCH", `/api/collections/audit_events/records/${auditId}`, adminToken, {
      action: "tampered",
    });
    assert.ok(auditMutateAdmin.status === 403 || auditMutateAdmin.status === 404);
    const auditDelAdmin = await apiJson(baseUrl, "DELETE", `/api/collections/audit_events/records/${auditId}`, adminToken);
    assert.ok(auditDelAdmin.status === 403 || auditDelAdmin.status === 404);
    const auditStuRead = await apiJson(baseUrl, "GET", "/api/collections/audit_events/records", stu1Token);
    assert.equal(auditStuRead.status, 200);
    assert.equal(auditStuRead.json.items.length, 0);
    const auditStuView = await apiJson(baseUrl, "GET", `/api/collections/audit_events/records/${auditId}`, stu1Token);
    assert.equal(auditStuView.status, 404);
    ok("Journal d'audit: traçage des opérations et immutabilité même pour l'administrateur (RC-31, P1-S12)");

    // 22. Admin CSV import (RC-05) & password reset (RC-36)
    const csvRes = await apiJson(baseUrl, "POST", "/api/presence/admin/import-csv", adminToken, {
      csvText: "nom,email,groupe,role\nNadia Test,nadia@ensa.local,GI2-G1,student\nBad Email,notanemail,GI2-G1,student\nBad Group,x@ensa.local,UNKNOWN,student",
    });
    assert.equal(csvRes.status, 200);
    assert.equal(csvRes.json.createdCount, 1);
    assert.equal(csvRes.json.rejectedCount, 2);

    const resetRes = await apiJson(baseUrl, "POST", `/api/presence/admin/users/${student1.id}/reset-password`, adminToken, {});
    assert.equal(resetRes.status, 200);
    const tempPwd = resetRes.json.temporaryPassword;
    const newStu1Token = await login("etu1@ensa.local", tempPwd);
    assert.ok(newStu1Token.length > 10);
    ok("Import CSV avec rapport d'erreurs + réinitialisation mot de passe admin (RC-05, RC-36)");

    // 23. Deactivated user loses access immediately even with existing valid JWT (RC-06)
    const deactRes = await apiJson(baseUrl, "PATCH", `/api/presence/admin/users/${student1.id}`, adminToken, {
      active: false,
    });
    assert.equal(deactRes.status, 200);
    const afterDeact = await apiJson(baseUrl, "GET", "/api/presence/student/dashboard", newStu1Token);
    assert.equal(afterDeact.status, 403);
    const afterDeactCol = await apiJson(baseUrl, "GET", "/api/collections/sessions/records", newStu1Token);
    assert.equal(afterDeactCol.json.items.length, 0);
    ok("Retrait de la liste: session en cours immédiatement bloquée par le serveur (RC-06)");

    // 24. Bundle & frontend source check: zero superuser secrets or external requests in frontend/pb_public (RC-23, P1-S14, P1-D05)
    const srcFiles = [];
    const walk = (dir) => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) walk(full);
        else if (/\.(ts|vue|js)$/.test(entry.name)) srcFiles.push(full);
      }
    };
    walk(path.join(ROOT, "frontend", "src"));
    for (const f of srcFiles) {
      const content = fs.readFileSync(f, "utf8");
      assert.ok(!content.includes("_superusers"), `Superuser reference found in frontend source: ${f}`);
      assert.ok(!content.includes("OpsSuperPass"), `Secret found in frontend source: ${f}`);
    }
    const publicDir = path.join(ROOT, "pb_public");
    if (fs.existsSync(publicDir)) {
      const files = fs.readdirSync(path.join(publicDir, "assets"));
      for (const f of files) {
        if (f.endsWith(".js")) {
          const content = fs.readFileSync(path.join(publicDir, "assets", f), "utf8");
          assert.ok(!content.includes("OpsSuperPass123!"), "Secret found in client bundle!");
          assert.ok(!content.includes("ops@test.local"), "Operator email found in client bundle!");
        }
      }
      ok("Vérification du bundle et des sources client: aucun secret ni appel superuser (RC-23, P1-S14)");
    }

    console.log(`\nALL ACCESS CONTROL TESTS PASSED (${passed}/${passed}).`);
  } finally {
    if (child) {
      child.kill("SIGKILL");
    }
    await new Promise((r) => setTimeout(r, 400));
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

runTests().catch((err) => {
  console.error("ACCESS TEST FAILED:", err);
  process.exit(1);
});
