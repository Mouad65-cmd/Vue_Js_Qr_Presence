/**
 * Test de charge au moment du pointage (P1-D08, A3, RC-35).
 * Simule 40 puis 120 étudiants pointant en rafale dans une fenêtre < 1 minute
 * avec une connexion temps réel SSE enseignant ouverte.
 */
import { spawn, execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import net from "node:net";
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
  throw new Error("PocketBase load instance did not become healthy");
}

async function runLoadScenario(baseUrl, label, tokens, sessionId, qrToken) {
  const t0 = performance.now();
  const latencies = [];
  let okCount = 0;
  let errCount = 0;

  // Concurrent burst simulating classroom arrival within seconds
  await Promise.all(
    tokens.map(async (tok) => {
      const s = performance.now();
      try {
        const res = await fetch(`${baseUrl}/api/presence/checkin`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${tok}`,
          },
          body: JSON.stringify({ sessionId, token: qrToken }),
        });
        const dt = performance.now() - s;
        latencies.push(dt);
        if (res.status === 201) okCount++;
        else errCount++;
      } catch {
        errCount++;
      }
    })
  );

  const totalMs = Math.round(performance.now() - t0);
  latencies.sort((a, b) => a - b);
  const avg = Math.round(latencies.reduce((a, b) => a + b, 0) / (latencies.length || 1));
  const p95 = Math.round(latencies[Math.floor(latencies.length * 0.95)] || 0);
  const max = Math.round(latencies[latencies.length - 1] || 0);

  return { label, count: tokens.length, okCount, errCount, totalMs, avgMs: avg, p95Ms: p95, maxMs: max };
}

async function main() {
  const port = await getFreePort();
  const baseUrl = `http://127.0.0.1:${port}`;
  const tmpDir = fs.mkdtempSync(path.join(ROOT, "tmp_load_pb_"));
  let child = null;

  try {
    execFileSync(PB_BIN, ["migrate", "up", `--dir=${tmpDir}`, `--migrationsDir=${path.join(ROOT, "pb_migrations")}`, `--hooksDir=${path.join(ROOT, "pb_hooks")}`], { stdio: "pipe" });
    execFileSync(PB_BIN, ["superuser", "upsert", "ops@test.local", "OpsSuperPass123!", `--dir=${tmpDir}`], { stdio: "pipe" });

    child = spawn(
      PB_BIN,
      ["serve", `--dir=${tmpDir}`, `--migrationsDir=${path.join(ROOT, "pb_migrations")}`, `--hooksDir=${path.join(ROOT, "pb_hooks")}`, `--http=127.0.0.1:${port}`],
      { stdio: "pipe" }
    );
    await waitForHealth(baseUrl);

    const pbOps = new PocketBase(baseUrl);
    await pbOps.collection("_superusers").authWithPassword("ops@test.local", "OpsSuperPass123!");

    const grp40 = await pbOps.collection("groups").create({ code: "G40", label: "Groupe 40", active: true });
    const grp120 = await pbOps.collection("groups").create({ code: "G120", label: "Groupe 120", active: true });
    const mod = await pbOps.collection("modules").create({ code: "MOD-LOAD", label: "Load", active: true });
    const teacher = await pbOps.collection("users").create({
      name: "Prof Charge",
      email: "prof.load@ensa.local",
      password: "Password123!",
      passwordConfirm: "Password123!",
      role: "teacher",
      active: true,
    });
    await pbOps.collection("teacher_modules").create({ teacher: teacher.id, module: mod.id });

    const login = async (email) => {
      const r = await fetch(`${baseUrl}/api/collections/users/auth-with-password`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ identity: email, password: "Password123!" }),
      });
      const j = await r.json();
      return j.token;
    };

    const seedStudents = async (count, groupId, prefix) => {
      const toks = [];
      for (let i = 0; i < count; i++) {
        const email = `${prefix}_${i}@ensa.local`;
        await pbOps.collection("users").create({
          name: `Student ${prefix} ${i}`,
          email,
          password: "Password123!",
          passwordConfirm: "Password123!",
          role: "student",
          group: groupId,
          active: true,
        });
        toks.push(await login(email));
      }
      return toks;
    };

    const tokens40 = await seedStudents(40, grp40.id, "s40");
    const tokens120 = await seedStudents(120, grp120.id, "s120");
    const teacherToken = await login("prof.load@ensa.local");

    // Open teacher SSE stream using raw fetch SSE
    const sseController = new AbortController();
    let sseReceived = 0;
    const sseRes = await fetch(`${baseUrl}/api/realtime`, {
      headers: { Authorization: `Bearer ${teacherToken}` },
      signal: sseController.signal,
    });
    const sseReader = sseRes.body.getReader();
    const sseDecoder = new TextDecoder();
    let sseBuf = "";
    await new Promise((resolve) => {
      (async () => {
        try {
          while (true) {
            const { value, done } = await sseReader.read();
            if (done) break;
            sseBuf += sseDecoder.decode(value, { stream: true });
            const frames = sseBuf.split("\n\n");
            sseBuf = frames.pop() || "";
            for (const f of frames) {
              let evName = "message";
              let dataStr = "";
              for (const line of f.split("\n")) {
                if (line.startsWith("event:")) evName = line.slice(6).trim();
                else if (line.startsWith("data:")) dataStr += line.slice(5).trim();
              }
              if (!dataStr) continue;
              const parsed = JSON.parse(dataStr);
              if (evName === "PB_CONNECT" && parsed.clientId) {
                await fetch(`${baseUrl}/api/realtime`, {
                  method: "POST",
                  headers: { "Content-Type": "application/json", Authorization: `Bearer ${teacherToken}` },
                  body: JSON.stringify({ clientId: parsed.clientId, subscriptions: ["attendance"] }),
                });
                resolve();
              } else {
                sseReceived++;
              }
            }
          }
        } catch {}
      })();
    });

    const createAndOpen = async (groupId, title) => {
      const now = Date.now();
      const sRes = await fetch(`${baseUrl}/api/collections/sessions/records`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${teacherToken}` },
        body: JSON.stringify({
          module: mod.id,
          group: groupId,
          teacher: teacher.id,
          title,
          startTime: new Date(now - 60_000).toISOString(),
          endTime: new Date(now + 3600_000).toISOString(),
          graceMinutes: 10,
          lateThresholdMinutes: 15,
          status: "planned",
        }),
      });
      const sess = await sRes.json();
      const oRes = await fetch(`${baseUrl}/api/presence/sessions/${sess.id}/open`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${teacherToken}` },
      });
      const openData = await oRes.json();
      return { sessionId: sess.id, qrToken: openData.qr.token };
    };

    const s40 = await createAndOpen(grp40.id, "Burst 40");
    const res40 = await runLoadScenario(baseUrl, "Groupe 40 (rafale simultanée)", tokens40, s40.sessionId, s40.qrToken);

    const s120 = await createAndOpen(grp120.id, "Burst 120");
    const res120 = await runLoadScenario(baseUrl, "Groupe 120 (rafale simultanée)", tokens120, s120.sessionId, s120.qrToken);

    await new Promise((r) => setTimeout(r, 500));
    sseController.abort();

    console.log("=== LOAD TEST RESULTS (P1-D08 / A3) ===");
    console.log(JSON.stringify({ res40, res120, sseEventsReceivedByTeacher: sseReceived }, null, 2));
  } finally {
    if (child) child.kill("SIGKILL");
    await new Promise((r) => setTimeout(r, 400));
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

main().catch((err) => {
  console.error("LOAD TEST FAILED:", err);
  process.exit(1);
});
