import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { openDb } from "../src/db.js";
import { createService } from "../src/service.js";
import { createApp } from "../src/app.js";
import { createBot } from "../src/bot.js";
import { seedDemo } from "../src/seed.js";
import { atDay, DAY, HOUR, MIN } from "../src/tz.js";
import { makeInitData } from "./auth.test.js";

// Soxta soat va soxta Telegram — testlar tashqi tarmoqqa chiqmaydi
let clock = Date.UTC(2026, 11, 8, 4, 0); // 2026-12-08 09:00 Toshkent
const sent = [];
const notifier = { send: async (user, text, meta) => { sent.push({ to: user.id, text, kind: meta.kind }); return true; } };
const db = openDb(":memory:");
const svc = createService(db, notifier, () => clock);
const seed = seedDemo(db, svc);
const BOT = "123456:TEST-token";
const app = createApp({ svc, sessionSecret: "test-secret-0123456789", botToken: BOT, allowDevLogin: true });
let server, base;
const tokens = {};

async function call(method, path, body, who) {
  const res = await fetch(base + path, {
    method, headers: { "content-type": "application/json", ...(who ? { authorization: `Bearer ${tokens[who]}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, body: await res.json() };
}

before(async () => {
  server = app.listen(0);
  await new Promise(r => server.once("listening", r));
  base = `http://127.0.0.1:${server.address().port}`;
  for (const [k, id] of Object.entries(seed.users)) tokens[k] = (await call("POST", "/api/auth/dev", { user_id: id })).body.token;
  // Telegram'ga ulangan xodimlar (Dilnoza keyinroq testda o'zi ulanadi)
  for (const k of ["admin", "aziz", "malika", "sardor"]) db.prepare("UPDATE users SET telegram_id = ? WHERE id = ?").run(1000 + seed.users[k], seed.users[k]);
  sent.length = 0;
});
after(() => server.close());

test("token bo'lmasa 401", async () => {
  assert.equal((await call("GET", "/api/tasks")).status, 401);
});

test("Telegram orqali kirish: username bo'yicha bog'lash", async () => {
  db.prepare("UPDATE users SET telegram_username = 'dilnoza_r' WHERE id = ?").run(seed.users.dilnoza);
  const r = await call("POST", "/api/auth/telegram", { initData: makeInitData({ id: 5001, username: "dilnoza_r" }, BOT) });
  assert.equal(r.status, 200);
  assert.equal(r.body.user.full_name, "Dilnoza Rahimova");
  assert.equal(r.body.user.telegram_linked, true);
  const bad = await call("POST", "/api/auth/telegram", { initData: makeInitData({ id: 9999, username: "begona" }, BOT) });
  assert.equal(bad.status, 403);
});

test("tez yozuvdan vazifa yaratish va mas'ulga bildirishnoma", async () => {
  const r = await call("POST", "/api/tasks", { text: "ertaga 10:00 imtihon savollarini tayyorlash @Dilnoza !dolzarb #imtihon ~1s" }, "aziz");
  assert.equal(r.status, 201);
  assert.equal(r.body.title, "Imtihon savollarini tayyorlash");
  assert.equal(r.body.assignee_id, seed.users.dilnoza);
  assert.equal(r.body.priority, "high");
  assert.equal(r.body.due_at, atDay(1, 10, 0, clock));
  assert.equal(r.body.estimate_min, 60);
  assert.deepEqual(r.body.tags, ["imtihon"]);
  await new Promise(r => setImmediate(r));
  assert.ok(sent.some(s => s.to === seed.users.dilnoza && s.kind === "task_assigned"));
});

test("noto'g'ri ma'lumot — 400", async () => {
  assert.equal((await call("POST", "/api/tasks", { title: "" }, "aziz")).status, 400);
  assert.equal((await call("POST", "/api/tasks", { title: "x", priority: "juda" }, "aziz")).status, 400);
  assert.equal((await call("POST", "/api/tasks", { title: "x", start_at: clock + HOUR, end_at: clock }, "aziz")).status, 400);
});

test("yorliqlar va hisoblagichlar", async () => {
  const mine = await call("GET", "/api/tasks?tab=mine", null, "sardor");
  assert.ok(mine.body.every(t => t.assignee_id === seed.users.sardor));
  const counts = (await call("GET", "/api/tasks/counts", null, "sardor")).body;
  assert.equal(counts.mine, mine.body.length);
  assert.equal(counts.today, 1); // davomat 10:00
});

test("ko'rish huquqi: boshqa bo'lim xodimi begona vazifani ko'rmaydi", async () => {
  const t = (await call("POST", "/api/tasks", { title: "Maxfiy o'quv reja", assignee_id: seed.users.dilnoza }, "aziz")).body;
  assert.equal((await call("GET", `/api/tasks/${t.id}`, null, "sardor")).status, 404);
  assert.equal((await call("GET", `/api/tasks/${t.id}`, null, "dilnoza")).status, 200);
  // Dilnoza mas'ul — holatni o'zgartira oladi, lekin mas'ulni o'zgartira olmaydi
  assert.equal((await call("PATCH", `/api/tasks/${t.id}`, { assignee_id: seed.users.sardor }, "dilnoza")).status, 403);
  assert.equal((await call("DELETE", `/api/tasks/${t.id}`, null, "dilnoza")).status, 403);
  assert.equal((await call("DELETE", `/api/tasks/${t.id}`, null, "aziz")).status, 200);
});

test("Jarayonda limiti: bir xodimda 3 tadan ko'p emas", async () => {
  const ids = [];
  for (let i = 0; i < 4; i++) ids.push((await call("POST", "/api/tasks", { title: `Limit ${i}`, assignee_id: seed.users.sardor }, "admin")).body.id);
  for (let i = 0; i < 3; i++) assert.equal((await call("POST", `/api/tasks/${ids[i]}/move`, { status: "doing" }, "sardor")).status, 200);
  const r = await call("POST", `/api/tasks/${ids[3]}/move`, { status: "doing" }, "sardor");
  assert.equal(r.status, 409);
  assert.match(r.body.error, /limit: 3/);
  for (const id of ids) await call("POST", `/api/tasks/${id}/move`, { status: "done" }, "sardor");
});

test("checklist to'lsa — avtomatik Tekshiruvda, bergan xodimga xabar", async () => {
  sent.length = 0;
  let t = (await call("POST", "/api/tasks", { title: "Xona tayyorlash", assignee_id: seed.users.sardor, checklist: ["Stullar", "Proyektor"] }, "admin")).body;
  for (const c of t.checklist) t = (await call("PATCH", `/api/tasks/${t.id}/checklist/${c.id}`, { done: true }, "sardor")).body;
  assert.equal(t.status, "review");
  assert.ok(t.activity.some(a => a.action === "auto"));
  await new Promise(r => setImmediate(r));
  assert.ok(sent.some(s => s.to === seed.users.admin && s.kind === "task_review"));
});

test("bajarilganda bergan xodimga xabar; takrorlanuvchi vazifa keyingisini yaratadi", async () => {
  sent.length = 0;
  const t = (await call("POST", "/api/tasks", { title: "Haftalik yig'ilish bayonnomasi", assignee_id: seed.users.malika, due_at: atDay(0, 16, 0, clock), repeat_rule: "weekly", tags: ["yig'ilish"] }, "admin")).body;
  const done = (await call("POST", `/api/tasks/${t.id}/move`, { status: "done" }, "malika")).body;
  assert.equal(done.status, "done");
  const next = (await call("GET", `/api/tasks/${done.next_task_id}`, null, "malika")).body;
  assert.equal(next.due_at, t.due_at + 7 * DAY);
  assert.equal(next.status, "new");
  assert.deepEqual(next.tags, ["yig'ilish"]);
  await new Promise(r => setImmediate(r));
  assert.ok(sent.some(s => s.to === seed.users.admin && s.kind === "task_done"));
});

test("Davomiylik: boshlanish–tugash, taxminiy vaqt o'zi hisoblanadi", async () => {
  const t = (await call("POST", "/api/tasks", { title: "Ota-onalar majlisi", start_at: atDay(1, 13, 0, clock), end_at: atDay(1, 14, 30, clock) }, "aziz")).body;
  assert.equal(t.due_at, atDay(1, 14, 30, clock));
  assert.equal(t.estimate_min, 90);
  assert.equal(t.due_label, "Ertaga, 13:00–14:30");
  const moved = (await call("POST", `/api/tasks/${t.id}/postpone`, null, "aziz")).body;
  assert.equal(moved.start_at, atDay(1, 13, 0, clock) + (atDay(1, 14, 30, clock) - t.due_at));
});

test("eslatma, muddat o'tishi va ertalabki hisobot", async () => {
  sent.length = 0;
  const t = (await call("POST", "/api/tasks", { title: "Shartnomalarni yig'ish", assignee_id: seed.users.sardor, priority: "low", due_at: clock + 30 * MIN, reminder: "1h" }, "admin")).body;
  assert.equal(svc.runReminders() >= 1, true);
  assert.equal(svc.runReminders(), 0); // ikkinchi marta yuborilmaydi
  clock += HOUR; // muddat o'tdi
  assert.ok(svc.runOverdue() >= 1);
  const after = (await call("GET", `/api/tasks/${t.id}`, null, "admin")).body;
  assert.equal(after.priority, "high");
  assert.equal(after.is_late, true);
  assert.equal(svc.runOverdue(), 0);
  // muddat yangilansa, qayta eslatish mumkin bo'ladi
  const upd = (await call("PATCH", `/api/tasks/${t.id}`, { due_at: clock + 2 * DAY }, "admin")).body;
  assert.equal(upd.escalated, false);
  await new Promise(r => setImmediate(r));
  assert.ok(sent.some(s => s.kind === "reminder" && s.to === seed.users.sardor));
  assert.ok(sent.some(s => s.kind === "overdue" && s.to === seed.users.admin));
  db.prepare("UPDATE users SET telegram_id = 7001 WHERE id = ?").run(seed.users.sardor);
  assert.ok(svc.dailyDigest() >= 1);
});

test("hisobot faqat rahbar/admin uchun", async () => {
  assert.equal((await call("GET", "/api/reports/summary", null, "sardor")).status, 403);
  const r = await call("GET", "/api/reports/summary", null, "admin");
  assert.equal(r.status, 200);
  assert.ok(r.body.find(x => x.full_name === "Sardor Tursunov").done >= 4);
});

test("admin xodim qo'shadi va taklif kodi bilan bot orqali ulanadi", async () => {
  const r = await call("POST", "/api/users", { full_name: "Bobur Aliyev", role: "staff", department_id: 1 }, "admin");
  assert.equal(r.status, 201);
  assert.ok(r.body.invite_code);
  assert.equal((await call("POST", "/api/users", { full_name: "X Y" }, "sardor")).status, 403);

  const calls = [];
  const tg = async (method, body) => { calls.push({ method, body }); return true; };
  const bot = createBot({ svc, tg, webAppUrl: "https://example.test/app" });
  const msg = (text, id = 8001) => ({ update_id: 1, message: { chat: { id, type: "private" }, from: { id, username: "bobur_a" }, text } });

  await bot.handleUpdate(msg("/start " + r.body.invite_code));
  assert.match(calls.at(-1).body.text, /Xush kelibsiz, Bobur/);

  await bot.handleUpdate(msg("ertaga 11:00 kutubxonani tartiblash !orta"));
  const created = calls.at(-1).body;
  assert.match(created.text, /Kutubxonani tartiblash/);
  assert.match(created.text, /Ertaga, 11:00/);
  const taskId = Number(created.reply_markup.inline_keyboard[0][0].callback_data.split(":")[1]);

  await bot.handleUpdate({ update_id: 2, callback_query: { id: "cb1", from: { id: 8001 }, data: `t:${taskId}:done`, message: { chat: { id: 8001 }, message_id: 5, text: "..." } } });
  assert.equal(calls.find(c => c.method === "answerCallbackQuery").body.text, "✅ Bajarildi");
  assert.equal(svc.getTask(svc.userByTelegram(8001), taskId).status, "done");

  await bot.handleUpdate(msg("/mening"));
  assert.match(calls.at(-1).body.text, /Faol vazifalaringiz|vazifa yo'q/);

  await bot.handleUpdate(msg("salom", 8999)); // ulanmagan foydalanuvchi
  assert.match(calls.at(-1).body.text, /Avval tizimga ulaning/);
});
