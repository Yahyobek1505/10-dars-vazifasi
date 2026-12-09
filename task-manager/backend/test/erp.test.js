// ITLINE platformasi (ERP) bilan integratsiya: xodimlar ro'yxati, parolsiz kirish, birlashtirish.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { createHmac, randomUUID } from "node:crypto";
import { openDb } from "../src/db.js";
import { createService } from "../src/service.js";
import { createApp } from "../src/app.js";
import { verifyErpToken } from "../src/erp.js";

const SECRET = "erp-sso-secret-for-tests-0123456789";
const KEY = "erp-integration-key-for-tests";
const ERP_URL = "https://erp.example";
let clock = Date.UTC(2026, 11, 9, 5, 0);

export function makeErpToken(claims, secret = SECRET, alg = "HS256") {
  const enc = o => Buffer.from(JSON.stringify(o)).toString("base64url");
  const sec = Math.floor(clock / 1000);
  const h = enc({ alg, typ: "JWT" });
  const p = enc({ iss: "itline-erp", aud: "itline-tasks", iat: sec, exp: sec + 60, jti: randomUUID().replace(/-/g, ""), ...claims });
  return `${h}.${p}.${createHmac("sha256", secret).update(`${h}.${p}`).digest("base64url")}`;
}

// Soxta ERP: ro'yxatni shu o'zgaruvchidan beradi
let roster = { users: [] };
const erpCalls = [];
const fakeFetch = async (url, opts) => {
  erpCalls.push({ url, auth: opts?.headers?.authorization });
  if (opts?.headers?.authorization !== `Bearer ${KEY}`) return new Response("{}", { status: 401 });
  return new Response(JSON.stringify(roster), { status: 200, headers: { "content-type": "application/json" } });
};

let db, svc, server, base;
const call = async (method, path, body, token) => {
  const res = await fetch(base + path, { method, headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
  return { status: res.status, body: await res.json().catch(() => null) };
};

before(async () => {
  db = await openDb({ url: null });
  svc = createService(db, null, () => clock);
  await svc.bootstrap({ adminName: "Direktor" });
  const app = createApp({
    svc, sessionSecret: "test-secret-0123456789", allowDevLogin: true, cronSecret: "cron",
    erp: { enabled: true, url: ERP_URL, key: KEY, ssoSecret: SECRET }, fetchImpl: fakeFetch,
  });
  server = app.listen(0); await new Promise(r => server.once("listening", r));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(async () => { server.close(); await db.close(); });

test("kalit tekshiruvi: imzo, muddat, auditoriya va algoritm", () => {
  const ok = makeErpToken({ sub: "7", name: "Ali", role: "teacher" });
  assert.equal(verifyErpToken(ok, SECRET, clock).sub, "7");
  assert.equal(verifyErpToken(ok, "boshqa-sir", clock), null);
  assert.equal(verifyErpToken(ok, SECRET, clock + 120_000), null, "eskirgan");
  assert.equal(verifyErpToken(makeErpToken({ sub: "7", aud: "itline-exam" }), SECRET, clock), null, "boshqa tizim uchun");
  assert.equal(verifyErpToken(makeErpToken({ sub: "7" }, SECRET, "none"), SECRET, clock), null, "alg=none emas");
  const [h, p] = ok.split(".");
  assert.equal(verifyErpToken(`${h}.${p}.`, SECRET, clock), null);
  assert.equal(verifyErpToken(makeErpToken({ sub: "abc" }), SECRET, clock), null);
});

test("ro'yxat: yangi xodimlar qo'shiladi, ism bo'yicha bog'lanadi, nofaollar o'chadi", async () => {
  // Vazifalar tizimida oldindan qo'shilgan xodim (Telegram'i ulangan)
  await db.run("INSERT INTO users (full_name, role, telegram_id, created_at) VALUES ('Karimova Nodira', 'staff', 777, ?)", [clock]);
  roster = { users: [
    { id: 1, full_name: "Abdullayev Botir", role: "super_admin", position: "Direktor", active: true },
    { id: 7, full_name: "Karimova Nodira", role: "teacher", position: "Matematika o'qituvchisi", department: "teachers", active: true },
    { id: 8, full_name: "Saidova Lola", role: "academic_head", active: true },
    { id: 9, full_name: "Qodirov Anvar", role: "admin", active: true },
    { id: 10, full_name: "Ishdan ketgan", role: "teacher", active: false },
  ] };
  const r = await svc.syncErpRoster(roster);
  assert.deepEqual(r, { created: 3, updated: 1, linked: 1, deactivated: 0 });
  const by = async erpId => db.get("SELECT u.*, d.name AS dep FROM users u LEFT JOIN departments d ON d.id = u.department_id WHERE erp_id = ?", [erpId]);
  assert.equal((await by(1)).role, "admin");
  assert.equal((await by(8)).role, "manager");
  assert.equal((await by(8)).dep, "O'quv bo'limi");
  assert.equal((await by(9)).dep, "Administratsiya");
  const nodira = await by(7);
  assert.equal(nodira.telegram_id, 777, "mavjud xodim bog'landi, yangisi yaratilmadi");
  assert.equal(nodira.position, "Matematika o'qituvchisi");
  assert.equal(await by(10), undefined, "nofaol xodim qo'shilmaydi");

  // Ikkinchi marta: o'zgarish yo'q; keyin biri ro'yxatdan chiqariladi
  assert.deepEqual(await svc.syncErpRoster(roster), { created: 0, updated: 0, linked: 0, deactivated: 0 });
  roster = { users: roster.users.filter(u => u.id !== 9) };
  assert.equal((await svc.syncErpRoster(roster)).deactivated, 1);
  assert.equal((await by(9)).active, 0);
});

test("parolsiz kirish: kalit bir marta ishlaydi; yangi xodim darhol ro'yxatdan olinadi", async () => {
  const t = makeErpToken({ sub: "7", name: "Karimova Nodira", role: "teacher" });
  const r = await call("POST", "/api/auth/erp", { token: t });
  assert.equal(r.status, 200);
  assert.equal(r.body.user.full_name, "Karimova Nodira");
  assert.equal(r.body.user.erp_linked, true);
  assert.equal((await call("GET", "/api/me", null, r.body.token)).body.erp.url, ERP_URL);
  assert.equal((await call("POST", "/api/auth/erp", { token: t })).status, 401, "ikkinchi marta ishlamaydi");
  assert.equal((await call("POST", "/api/auth/erp", { token: makeErpToken({ sub: "7" }, "notogri") })).status, 401);

  // ERP'ga hozirgina qo'shilgan xodim
  roster.users.push({ id: 11, full_name: "Yangi O'qituvchi", role: "teacher", active: true });
  erpCalls.length = 0;
  const n = await call("POST", "/api/auth/erp", { token: makeErpToken({ sub: "11" }) });
  assert.equal(n.status, 200);
  assert.equal(n.body.user.full_name, "Yangi O'qituvchi");
  assert.equal(erpCalls[0].url, `${ERP_URL}/api/integrations/tasks/roster/`);
  // Nofaol / umuman yo'q xodim
  assert.equal((await call("POST", "/api/auth/erp", { token: makeErpToken({ sub: "9" }) })).status, 403);
  assert.equal((await call("POST", "/api/auth/erp", { token: makeErpToken({ sub: "999" }) })).status, 403);
});

test("admin: holat, qo'lda sinxronlash va mavjud xodimni platforma yozuvi bilan birlashtirish", async () => {
  const admin = await db.get("SELECT id FROM users WHERE full_name = 'Direktor'");
  const tok = (await call("POST", "/api/auth/dev", { user_id: admin.id })).body.token;
  const nodira = (await call("POST", "/api/auth/erp", { token: makeErpToken({ sub: "7" }) })).body.token;
  assert.equal((await call("GET", "/api/integrations/erp/status", null, nodira)).status, 403);
  const st = (await call("GET", "/api/integrations/erp/status", null, tok)).body;
  assert.equal(st.enabled, true);
  assert.ok(st.last_sync.at);
  assert.equal((await call("POST", "/api/integrations/erp/sync", null, tok)).status, 200);

  // Direktor vazifalar tizimida "Direktor" nomi bilan, platformada "Abdullayev Botir" — birlashtiramiz
  const botir = await db.get("SELECT id FROM users WHERE erp_id = 1");
  const botirTok = (await call("POST", "/api/auth/erp", { token: makeErpToken({ sub: "1" }) })).body.token;
  const task = (await call("POST", "/api/tasks", { title: "Platformadan berilgan vazifa", assignee_id: botir.id }, botirTok)).body;
  const r = await call("POST", `/api/users/${admin.id}/link-erp`, { from_user_id: botir.id }, tok);
  assert.equal(r.status, 200);
  assert.equal(r.body.erp_linked, true);
  const t = (await call("GET", `/api/tasks/${task.id}`, null, tok)).body;
  assert.equal(t.assignee_id, admin.id);
  assert.equal(t.creator_id, admin.id);
  // Endi platformadan kirganda — Direktor akkaunti
  assert.equal((await call("POST", "/api/auth/erp", { token: makeErpToken({ sub: "1" }) })).body.user.id, admin.id);
  // Keyingi sinxronlash eski yozuvni qayta yaratmaydi
  assert.equal((await svc.syncErpRoster(roster)).created, 0);
  assert.equal((await call("POST", `/api/users/${admin.id}/link-erp`, { from_user_id: botir.id }, tok)).status, 400);
});

test("integratsiya o'chiq bo'lsa — 503", async () => {
  const app = createApp({ svc, sessionSecret: "test-secret-0123456789" });
  const srv = app.listen(0); await new Promise(r => srv.once("listening", r));
  try {
    const res = await fetch(`http://127.0.0.1:${srv.address().port}/api/auth/erp`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ token: "x" }) });
    assert.equal(res.status, 503);
  } finally { srv.close(); }
});
