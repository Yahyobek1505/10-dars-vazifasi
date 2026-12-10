// API, bot, webhook va cron testlari.
// Standart: SQLite (xotirada). Postgres'da sinash: TEST_DATABASE_URL=postgres://... npm test
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { openDb } from "../src/db.js";
import { createService } from "../src/service.js";
import { createApp, webhookSecretFor } from "../src/app.js";
import { createBot } from "../src/bot.js";
import { seedDemo } from "../src/seed.js";
import { atDay, DAY, HOUR, MIN } from "../src/tz.js";
import { makeInitData } from "./auth.test.js";

const PG_URL = process.env.TEST_DATABASE_URL || null;
const BOT = "123456:TEST-token";
const CRON = "cron-secret-for-tests";

// Soxta soat va soxta Telegram — testlar tashqi tarmoqqa chiqmaydi
let clock = Date.UTC(2026, 11, 8, 4, 0); // 2026-12-08 09:00 Toshkent
const sent = [];
const tgCalls = [];
const fakeTg = async (method, body) => {
  tgCalls.push({ method, body });
  if (method === "getMe") return { username: "itline_test_bot" };
  return true;
};
fakeTg.download = async fileId => Buffer.from(`tg-file:${fileId}`);
const notifier = { send: async (user, text, meta) => { sent.push({ to: user.id, text, kind: meta.kind }); return true; } };

let db, svc, seed, server, base, base_;
const tokens = {};

async function call(method, path, body, who, headers = {}) {
  const res = await fetch(base + path, {
    method, headers: { "content-type": "application/json", ...(who ? { authorization: `Bearer ${tokens[who]}` } : {}), ...headers },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let parsed; try { parsed = JSON.parse(text); } catch { parsed = text; }
  return { status: res.status, body: parsed };
}

before(async () => {
  db = await openDb({ url: PG_URL });
  if (PG_URL) await db.run("TRUNCATE attachments, board_columns, time_entries, notifications, activity_log, comments, checklist_items, task_tags, tasks, boards, users, departments, branches, meta RESTART IDENTITY CASCADE");
  svc = createService(db, notifier, () => clock);
  seed = await seedDemo(db, svc);
  const bot = createBot({ svc, tg: fakeTg, webAppUrl: "https://example.test/app" });
  const app = createApp({ svc, bot, tg: fakeTg, sessionSecret: "test-secret-0123456789", botToken: BOT, cronSecret: CRON, allowDevLogin: true, publicUrl: "https://itline.example", webAppUrl: "https://itline.example/app.html" });
  server = app.listen(0);
  await new Promise(r => server.once("listening", r));
  base = `http://127.0.0.1:${server.address().port}`;
  base_ = base;
  for (const [k, id] of Object.entries(seed.users)) tokens[k] = (await call("POST", "/api/auth/dev", { user_id: id })).body.token;
  // Telegram'ga ulangan xodimlar (Dilnoza keyinroq testda o'zi ulanadi)
  for (const k of ["admin", "aziz", "malika", "sardor"]) await db.run("UPDATE users SET telegram_id = ? WHERE id = ?", [1000 + seed.users[k], seed.users[k]]);
  sent.length = 0;
});
after(async () => { server.close(); await db.close(); });

test("token bo'lmasa 401", async () => {
  assert.equal((await call("GET", "/api/tasks")).status, 401);
});

test("Telegram orqali kirish: username bo'yicha bog'lash", async () => {
  await db.run("UPDATE users SET telegram_username = 'Dilnoza_R' WHERE id = ?", [seed.users.dilnoza]);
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
  assert.ok(sent.some(s => s.to === seed.users.dilnoza && s.kind === "task_assigned"));
});

test("noto'g'ri ma'lumot — 400", async () => {
  assert.equal((await call("POST", "/api/tasks", { title: "" }, "aziz")).status, 400);
  assert.equal((await call("POST", "/api/tasks", { title: "x", priority: "juda" }, "aziz")).status, 400);
  assert.equal((await call("POST", "/api/tasks", { title: "x", start_at: clock + HOUR, end_at: clock }, "aziz")).status, 400);
  assert.equal((await call("GET", "/api/tasks/abc", null, "aziz")).status, 400);
});

test("yorliqlar, qidiruv va hisoblagichlar", async () => {
  const mine = await call("GET", "/api/tasks?tab=mine", null, "sardor");
  assert.ok(mine.body.length > 0 && mine.body.every(t => t.assignee_id === seed.users.sardor));
  const counts = (await call("GET", "/api/tasks/counts", null, "sardor")).body;
  assert.equal(counts.mine, mine.body.length);
  assert.equal(counts.today, 1); // davomat 10:00
  const found = (await call("GET", "/api/tasks?tab=all&q=DAVOMAT", null, "admin")).body; // katta-kichik harf farqsiz
  assert.equal(found.length, 1);
  const byPrio = (await call("GET", "/api/tasks?sort=priority", null, "admin")).body;
  assert.equal(byPrio[0].priority, "high");
});

test("ko'rish huquqi: boshqa bo'lim xodimi begona vazifani ko'rmaydi", async () => {
  const t = (await call("POST", "/api/tasks", { title: "Maxfiy o'quv reja", assignee_id: seed.users.dilnoza }, "aziz")).body;
  assert.equal((await call("GET", `/api/tasks/${t.id}`, null, "sardor")).status, 404);
  assert.equal((await call("GET", `/api/tasks/${t.id}`, null, "dilnoza")).status, 200);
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
  assert.ok(sent.some(s => s.to === seed.users.admin && s.kind === "task_review"));
});

test("bajarilganda bergan xodimga xabar; takrorlanuvchi vazifa keyingisini yaratadi", async () => {
  sent.length = 0;
  const t = (await call("POST", "/api/tasks", { title: "Haftalik yig'ilish bayonnomasi", assignee_id: seed.users.malika, due_at: atDay(0, 16, 0, clock), repeat_rule: "weekly", tags: ["yig'ilish"], checklist: ["Qatnashchilar"] }, "admin")).body;
  const done = (await call("POST", `/api/tasks/${t.id}/move`, { status: "done" }, "malika")).body;
  assert.equal(done.status, "done");
  const next = (await call("GET", `/api/tasks/${done.next_task_id}`, null, "malika")).body;
  assert.equal(next.due_at, t.due_at + 7 * DAY);
  assert.equal(next.status, "new");
  assert.deepEqual(next.tags, ["yig'ilish"]);
  assert.equal(next.checklist.length, 1);
  assert.ok(sent.some(s => s.to === seed.users.admin && s.kind === "task_done"));

  // "Bekor qilish": qayta ochilsa keyingi nusxa o'chadi, qayta bajarilsa yana bittagina yaratiladi
  await call("POST", `/api/tasks/${t.id}/move`, { status: "new" }, "malika");
  assert.equal((await call("GET", `/api/tasks/${done.next_task_id}`, null, "malika")).status, 404);
  const again = (await call("POST", `/api/tasks/${t.id}/move`, { status: "done" }, "malika")).body;
  const copies = (await call("GET", "/api/tasks?tab=all&q=" + encodeURIComponent("bayonnomasi"), null, "malika")).body;
  assert.equal(copies.filter(x => x.status === "new").length, 1);
  assert.equal(copies.find(x => x.status === "new").id, again.next_task_id);
});

test("Davomiylik: boshlanish–tugash, taxminiy vaqt o'zi hisoblanadi", async () => {
  const t = (await call("POST", "/api/tasks", { title: "Ota-onalar majlisi", start_at: atDay(1, 13, 0, clock), end_at: atDay(1, 14, 30, clock) }, "aziz")).body;
  assert.equal(t.due_at, atDay(1, 14, 30, clock));
  assert.equal(t.estimate_min, 90);
  assert.equal(t.due_label, "Ertaga, 13:00–14:30");
  const moved = (await call("POST", `/api/tasks/${t.id}/postpone`, null, "aziz")).body;
  assert.equal(moved.end_at - moved.start_at, 90 * MIN);
});

test("izoh va bildirishnomalar ro'yxati", async () => {
  const t = (await call("POST", "/api/tasks", { title: "Kutubxona uchun kitoblar", assignee_id: seed.users.sardor }, "admin")).body;
  const c = await call("POST", `/api/tasks/${t.id}/comments`, { text: "Ro'yxatni ilova qildim" }, "sardor");
  assert.equal(c.status, 201);
  assert.equal(c.body.comments[0].user_name, "Sardor Tursunov");
  const notes = (await call("GET", "/api/notifications", null, "admin")).body;
  assert.ok(notes.some(n => n.kind === "comment" && !n.read));
  assert.equal((await call("POST", "/api/notifications/read", {}, "admin")).body.unread, 0);
});

test("eslatma, muddat o'tishi va ertalabki hisobot (cron)", async () => {
  sent.length = 0;
  const t = (await call("POST", "/api/tasks", { title: "Shartnomalarni yig'ish", assignee_id: seed.users.sardor, priority: "low", due_at: clock + 30 * MIN, reminder: "1h" }, "admin")).body;
  assert.ok((await svc.runReminders()) >= 1);
  assert.equal(await svc.runReminders(), 0); // ikkinchi marta yuborilmaydi
  clock += HOUR; // muddat o'tdi
  assert.equal((await call("GET", "/api/cron/tick")).status, 401);
  const tick = await call("GET", `/api/cron/tick?key=${CRON}`);
  assert.equal(tick.status, 200);
  assert.ok(tick.body.overdue >= 1);
  assert.ok(tick.body.digest >= 1); // soat 10:00 — kunlik hisobot
  const again = await call("POST", "/api/cron/tick", null, null, { authorization: `Bearer ${CRON}` });
  assert.equal(again.body.overdue, 0);
  assert.equal(again.body.digest, 0); // bir kunda bir marta
  const after = (await call("GET", `/api/tasks/${t.id}`, null, "admin")).body;
  assert.equal(after.priority, "high");
  assert.equal(after.is_late, true);
  const upd = (await call("PATCH", `/api/tasks/${t.id}`, { due_at: clock + 2 * DAY }, "admin")).body;
  assert.equal(upd.escalated, false);
  assert.ok(sent.some(s => s.kind === "reminder" && s.to === seed.users.sardor));
  assert.ok(sent.some(s => s.kind === "overdue" && s.to === seed.users.admin));
  assert.ok(sent.some(s => s.kind === "digest"));
});

test("hisobot faqat rahbar/admin uchun", async () => {
  assert.equal((await call("GET", "/api/reports/summary", null, "sardor")).status, 403);
  const r = await call("GET", "/api/reports/summary", null, "admin");
  assert.equal(r.status, 200);
  assert.ok(r.body.find(x => x.full_name === "Sardor Tursunov").done >= 4);
});

test("sozlash sahifasi: kalitsiz yopiq, kalit bilan webhook o'rnatiladi", async () => {
  assert.equal((await call("GET", "/api/setup")).status, 401);
  tgCalls.length = 0;
  const r = await call("GET", `/api/setup?key=${CRON}`);
  assert.equal(r.status, 200);
  assert.match(r.body, /Baza avval sozlangan/);
  const hook = tgCalls.find(c => c.method === "setWebhook");
  assert.equal(hook.body.url, "https://itline.example/api/telegram/webhook");
  assert.equal(hook.body.secret_token, webhookSecretFor(BOT));
  const menu = tgCalls.find(c => c.method === "setChatMenuButton");
  assert.equal(menu.body.menu_button.web_app.url, "https://itline.example/app.html");
});

test("Mini App: /me bot nomini beradi, matn tahlili hech narsa saqlamaydi", async () => {
  const me = await call("GET", "/api/me", null, "admin");
  assert.equal(me.body.bot_username, "itline_test_bot");
  const before = (await call("GET", "/api/tasks?tab=all", null, "admin")).body.length;
  const p = await call("POST", "/api/tasks/parse", { text: "ertaga 15:00 hisobot @Aziz !dolzarb #moliya ~2s" }, "admin");
  assert.equal(p.status, 200);
  assert.equal(p.body.title, "Hisobot");
  assert.equal(p.body.priority, "high");
  assert.equal(p.body.assignee_id, seed.users.aziz);
  assert.match(p.body.assignee_name, /Aziz/);
  assert.equal(p.body.due_at, atDay(1, 15, 0, clock));
  assert.equal(p.body.due_label, "Ertaga, 15:00");
  assert.deepEqual(p.body.tags, ["moliya"]);
  assert.equal(p.body.estimate_min, 120);
  assert.equal((await call("GET", "/api/tasks?tab=all", null, "admin")).body.length, before);
  assert.equal((await call("POST", "/api/tasks/parse", { text: "x" })).status, 401);
});

test("Mini App: tugma bilan tanlangan maydon matndagidan ustun turadi", async () => {
  const r = await call("POST", "/api/tasks", { text: "ertaga 10:00 jadval @Aziz !quyi", priority: "high", assignee_id: seed.users.malika }, "admin");
  assert.equal(r.status, 201);
  assert.equal(r.body.title, "Jadval");
  assert.equal(r.body.priority, "high");
  assert.equal(r.body.assignee_id, seed.users.malika);
  assert.equal(r.body.due_at, atDay(1, 10, 0, clock));
});

test("bo'sh bazada bootstrap: Direktor va taklif kodi", async () => {
  const fresh = await openDb({ url: null });
  const s2 = createService(fresh, null, () => clock);
  const boot = await s2.bootstrap();
  assert.ok(boot.invite_code);
  assert.equal((await s2.listBoards()).length, 3);
  assert.equal(await s2.bootstrap(), null); // ikkinchi marta hech narsa qilmaydi
  await fresh.close();
});

test("admin xodim qo'shadi; xodim webhook orqali botga ulanadi va vazifa bilan ishlaydi", async () => {
  const r = await call("POST", "/api/users", { full_name: "Bobur Aliyev", role: "staff", department_id: seed.departments.edu }, "admin");
  assert.equal(r.status, 201);
  assert.ok(r.body.invite_code);
  assert.equal((await call("POST", "/api/users", { full_name: "X Y" }, "sardor")).status, 403);

  const hook = (update, secret = webhookSecretFor(BOT)) =>
    call("POST", "/api/telegram/webhook", update, null, { "x-telegram-bot-api-secret-token": secret });
  const msg = (text, id = 8001) => ({ update_id: 1, message: { chat: { id, type: "private" }, from: { id, username: "bobur_a" }, text } });
  const lastSend = () => tgCalls.filter(c => c.method === "sendMessage").at(-1).body;

  assert.equal((await hook(msg("/start x"), "notogri")).status, 401);
  tgCalls.length = 0;
  assert.equal((await hook(msg("/start " + r.body.invite_code))).status, 200);
  assert.match(lastSend().text, /Xush kelibsiz, Bobur/);

  await hook(msg("ertaga 11:00 kutubxonani tartiblash !orta"));
  const created = lastSend();
  assert.match(created.text, /Kutubxonani tartiblash/);
  assert.match(created.text, /Ertaga, 11:00/);
  const taskId = Number(created.reply_markup.inline_keyboard[0][0].callback_data.split(":")[1]);

  await hook({ update_id: 2, callback_query: { id: "cb1", from: { id: 8001 }, data: `t:${taskId}:done`, message: { chat: { id: 8001 }, message_id: 5, text: "..." } } });
  assert.equal(tgCalls.find(c => c.method === "answerCallbackQuery").body.text, "✅ Bajarildi");
  assert.equal((await svc.getTask(await svc.userByTelegram(8001), taskId)).status, "done");

  await hook(msg("/mening"));
  assert.match(lastSend().text, /Faol vazifalaringiz|vazifa yo'q/);

  await hook(msg("salom", 8999)); // ulanmagan foydalanuvchi
  assert.match(lastSend().text, /qo.shilmagansiz/);
});

test("kompyuterdan kirish: bot orqali tasdiqlash, kod bir marta ishlaydi va eskiradi", async () => {
  const hook = update => call("POST", "/api/telegram/webhook", update, null, { "x-telegram-bot-api-secret-token": webhookSecretFor(BOT) });
  const tgId = 1000 + seed.users.aziz;
  const start = await call("POST", "/api/auth/bot");
  assert.equal(start.status, 200);
  const { code, url } = start.body;
  assert.equal(url, `https://t.me/itline_test_bot?start=login_${code}`);
  assert.equal((await call("GET", `/api/auth/bot/${code}`)).status, 202);

  tgCalls.length = 0;
  await hook({ update_id: 10, message: { chat: { id: tgId, type: "private" }, from: { id: tgId }, text: `/start login_${code}` } });
  const ask = tgCalls.find(c => c.method === "sendMessage").body;
  assert.match(ask.text, /Kompyuterda/);
  assert.equal(ask.reply_markup.inline_keyboard[0][0].callback_data, `l:${code}:ok`);
  // Begona (ulanmagan) odam tasdiqlay olmaydi
  await hook({ update_id: 11, callback_query: { id: "x", from: { id: 999999 }, data: `l:${code}:ok` } });
  assert.equal((await call("GET", `/api/auth/bot/${code}`)).status, 202);

  await hook({ update_id: 12, callback_query: { id: "c", from: { id: tgId }, data: `l:${code}:ok`, message: { chat: { id: tgId }, message_id: 1, text: "?" } } });
  const ok = await call("GET", `/api/auth/bot/${code}`);
  assert.equal(ok.status, 200);
  assert.equal(ok.body.user.id, seed.users.aziz);
  assert.equal((await call("GET", "/api/me", null, null, { authorization: `Bearer ${ok.body.token}` })).body.user.id, seed.users.aziz);
  assert.equal((await call("GET", `/api/auth/bot/${code}`)).status, 410); // ikkinchi marta ishlamaydi

  // Rad etish va eskirish
  const c2 = (await call("POST", "/api/auth/bot")).body.code;
  await hook({ update_id: 13, callback_query: { id: "d", from: { id: tgId }, data: `l:${c2}:no` } });
  assert.equal((await call("GET", `/api/auth/bot/${c2}`)).status, 410);
  const c3 = (await call("POST", "/api/auth/bot")).body.code;
  clock += 6 * MIN;
  await hook({ update_id: 14, callback_query: { id: "e", from: { id: tgId }, data: `l:${c3}:ok` } });
  assert.equal((await call("GET", `/api/auth/bot/${c3}`)).status, 410);
  assert.equal((await call("GET", "/api/auth/bot/notogri-kod")).status, 410);
});

test("avtomatik tekshiruv: so'rov kelganda eslatma yuboriladi, daqiqasiga bir martadan ko'p emas", async () => {
  const db2 = await openDb({ url: null });
  let t2 = clock;
  const got = [];
  const svc2 = createService(db2, { send: async (u, text, m) => { got.push(m.kind); return true; } }, () => t2);
  const s2 = await seedDemo(db2, svc2);
  await db2.run("UPDATE users SET telegram_id = id + 5000", []);
  const app2 = createApp({ svc: svc2, sessionSecret: "test-secret-0123456789", allowDevLogin: true, autoTick: true, cronSecret: CRON });
  const srv = app2.listen(0); await new Promise(r => srv.once("listening", r));
  const b2 = `http://127.0.0.1:${srv.address().port}`;
  const get = (path, tok) => fetch(b2 + path, { headers: tok ? { authorization: `Bearer ${tok}` } : {} });
  const settle = () => new Promise(r => setTimeout(r, 150));
  try {
    const tok = (await (await fetch(b2 + "/api/auth/dev", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ user_id: s2.users.admin }) })).json()).token;
    await settle(); got.length = 0;
    await svc2.createTask(await svc2.getUser(s2.users.admin), { title: "Eslatma sinovi", assignee_id: s2.users.aziz, due_at: t2 + 10 * MIN, reminder: "15m" });
    got.length = 0;
    t2 += 30_000; await get("/api/health"); await settle();
    assert.equal(got.filter(k => k === "reminder").length, 0, "1 daqiqa o'tmagan — tekshiruv yo'q");
    t2 += 40_000; await get("/api/me", tok); await settle();
    assert.equal(got.filter(k => k === "reminder").length, 1, "1 daqiqadan keyin — eslatma ketdi");
    t2 += 61_000; await Promise.all([get("/api/health"), get("/api/health"), get("/api/health")]); await settle();
    assert.equal(got.filter(k => k === "reminder").length, 1, "takroran yuborilmaydi");
    assert.equal(Number((await db2.get("SELECT value FROM meta WHERE key = 'last_tick'", [])).value), Math.trunc(t2));
  } finally { srv.close(); await db2.close(); }
});

test("taymer: boshlash, almashtirish, to'xtatish, qo'lda qo'shish va ruxsatlar", async () => {
  const a = (await call("POST", "/api/tasks", { title: "Taymer sinovi A", assignee_id: seed.users.dilnoza }, "aziz")).body;
  const b = (await call("POST", "/api/tasks", { title: "Taymer sinovi B" }, "dilnoza")).body;
  assert.equal(a.spent_min, 0);

  let r = await call("POST", `/api/tasks/${a.id}/timer`, null, "dilnoza");
  assert.equal(r.status, 200);
  assert.equal(r.body.status, "doing", "Yangi vazifa Jarayonda'ga o'tadi");
  assert.equal(r.body.my_timer, clock);
  assert.equal(r.body.timer_running, true);
  assert.equal((await call("GET", "/api/timer", null, "dilnoza")).body.task_id, a.id);
  assert.equal((await call("POST", `/api/tasks/${a.id}/timer`, null, "dilnoza")).body.time_entries.length, 1, "qayta bosish yangi yozuv ochmaydi");

  // Boshqa bo'lim xodimi begona vazifaga vaqt yoza olmaydi
  assert.equal((await call("POST", `/api/tasks/${a.id}/timer`, null, "sardor")).status, 404);

  clock += 25 * MIN;
  r = await call("POST", `/api/tasks/${b.id}/timer`, null, "dilnoza");
  assert.equal(r.body.stopped_task_id, a.id, "ikkinchi taymer birinchisini to'xtatadi");
  const aNow = (await call("GET", `/api/tasks/${a.id}`, null, "dilnoza")).body;
  assert.equal(aNow.spent_min, 25);
  assert.equal(aNow.my_timer, null);
  assert.ok(aNow.activity.some(x => x.action === "time" && x.details.includes("25 daq")));

  clock += 10 * MIN;
  r = await call("POST", "/api/timer/stop", null, "dilnoza");
  assert.deepEqual(r.body.stopped, { task_id: b.id, title: "Taymer sinovi B", minutes: 10 });
  assert.equal((await call("GET", "/api/timer", null, "dilnoza")).body, null);
  assert.equal((await call("POST", "/api/timer/stop", null, "dilnoza")).body.stopped, null);

  // Qo'lda qo'shish
  assert.equal((await call("POST", `/api/tasks/${a.id}/time`, { minutes: 0 }, "dilnoza")).status, 400);
  r = await call("POST", `/api/tasks/${a.id}/time`, { minutes: 15 }, "dilnoza");
  assert.equal(r.status, 201);
  assert.equal(r.body.spent_min, 40);
  const list = (await call("GET", "/api/tasks?tab=mine", null, "dilnoza")).body;
  assert.equal(list.find(t => t.id === a.id).spent_min, 40);

  // O'chirish: begona yozuvni oddiy xodim o'chira olmaydi, bo'lim rahbari o'chira oladi
  const manual = r.body.time_entries.find(e => e.manual);
  await call("POST", `/api/tasks/${a.id}/time`, { minutes: 5 }, "aziz");
  const azizEntry = (await call("GET", `/api/tasks/${a.id}`, null, "dilnoza")).body.time_entries.find(e => e.user_id === seed.users.aziz);
  assert.equal((await call("DELETE", `/api/tasks/${a.id}/time/${azizEntry.id}`, null, "dilnoza")).status, 403);
  assert.equal((await call("DELETE", `/api/tasks/${a.id}/time/${manual.id}`, null, "aziz")).body.spent_min, 30);

  // Bajarildi — yoqiq taymer to'xtaydi; yakunlangan vazifaga taymer yoqilmaydi
  await call("POST", `/api/tasks/${b.id}/timer`, null, "dilnoza");
  clock += 5 * MIN;
  r = await call("POST", `/api/tasks/${b.id}/move`, { status: "done" }, "dilnoza");
  assert.equal(r.body.timer_running, false);
  assert.equal(r.body.spent_min, 15);
  assert.equal((await call("POST", `/api/tasks/${b.id}/timer`, null, "dilnoza")).status, 400);

  // Hisobot: sarflangan vaqt
  const rep = (await call("GET", `/api/reports/summary?from=${clock - DAY}`, null, "admin")).body;
  assert.equal(rep.find(x => x.user_id === seed.users.dilnoza).spent_min, 40); // 25 + 10 + 5
  assert.equal(rep.find(x => x.user_id === seed.users.aziz).spent_min, 5);
});

test("taymer: unutilgan taymer 12 soatda yopiladi; bot tugmalari", async () => {
  const hook = update => call("POST", "/api/telegram/webhook", update, null, { "x-telegram-bot-api-secret-token": webhookSecretFor(BOT) });
  const t = (await call("POST", "/api/tasks", { title: "Bot taymer sinovi" }, "dilnoza")).body;
  const tgId = 5001; // Dilnoza avvalgi testda ulangan
  tgCalls.length = 0;
  await hook({ update_id: 900, callback_query: { id: "t1", from: { id: tgId }, data: `t:${t.id}:timer`, message: { message_id: 1, chat: { id: tgId }, text: "x" } } });
  assert.equal((await call("GET", "/api/timer", null, "dilnoza")).body.task_id, t.id);
  assert.ok(tgCalls.some(c => c.method === "sendMessage" && c.body.reply_markup?.inline_keyboard?.[0]?.[0]?.callback_data === "tm:stop"));

  tgCalls.length = 0;
  await hook({ update_id: 901, message: { message_id: 2, chat: { id: tgId, type: "private" }, from: { id: tgId }, text: "/taymer" } });
  assert.ok(tgCalls.find(c => c.method === "sendMessage").body.text.includes("Bot taymer sinovi"));

  // 13 soat unutildi → tick 12 soat bilan yopadi va xabar beradi
  const started = clock;
  clock += 13 * HOUR;
  sent.length = 0;
  const res = await svc.tick({ digestHour: 99 });
  assert.equal(res.timers, 1);
  assert.equal((await call("GET", "/api/timer", null, "dilnoza")).body, null);
  const e = (await call("GET", `/api/tasks/${t.id}`, null, "dilnoza")).body.time_entries[0];
  assert.equal(e.ended_at, started + 12 * HOUR);
  assert.ok(sent.some(s => s.kind === "timer_stale" && s.to === seed.users.dilnoza));
  assert.equal((await svc.tick({ digestHour: 99 })).timers, 0);

  // tm:stop — taymer yo'q bo'lsa ham xato bermaydi
  await call("POST", `/api/tasks/${t.id}/timer`, null, "dilnoza");
  tgCalls.length = 0;
  await hook({ update_id: 902, callback_query: { id: "t2", from: { id: tgId }, data: "tm:stop", message: { message_id: 3, chat: { id: tgId }, text: "x" } } });
  assert.equal((await call("GET", "/api/timer", null, "dilnoza")).body, null);
  assert.ok(tgCalls.find(c => c.method === "answerCallbackQuery").body.text.startsWith("⏹"));
});

test("fayl biriktirish: yuklash, yuklab olish, ruxsatlar va cheklovlar", async () => {
  const upload = (taskId, who, data, { name = "hisobot.pdf", type = "application/pdf", ct = "application/octet-stream" } = {}) =>
    fetch(`${base}/api/tasks/${taskId}/files`, {
      method: "POST", body: data,
      headers: { "content-type": ct, authorization: `Bearer ${tokens[who]}`, "x-file-name": encodeURIComponent(name), "x-file-type": type },
    }).then(async r => ({ status: r.status, body: await r.json() }));
  const download = (taskId, fileId, who, q = "") =>
    fetch(`${base}/api/tasks/${taskId}/files/${fileId}${q}`, { headers: { authorization: `Bearer ${tokens[who]}` } });

  const t = (await call("POST", "/api/tasks", { title: "Fayl sinovi", assignee_id: seed.users.dilnoza }, "aziz")).body;
  const bytes = Buffer.from([0x25, 0x50, 0x44, 0x46, 0x00, 0xff, 0x10, 0x80]); // ikkilik ma'lumot buzilmasin
  sent.length = 0;
  let r = await upload(t.id, "dilnoza", bytes, { name: "Oylik hisobot (dekabr).pdf" });
  assert.equal(r.status, 201);
  assert.equal(r.body.attachments.length, 1);
  const f = r.body.attachments[0];
  assert.deepEqual([f.name, f.mime, f.size, f.user_name, f.can_delete], ["Oylik hisobot (dekabr).pdf", "application/pdf", 8, "Dilnoza Rahimova", true]);
  assert.ok(sent.some(s => s.to === seed.users.aziz && s.kind === "file"), "vazifani bergan xodimga xabar");
  assert.equal((await call("GET", "/api/tasks?tab=all", null, "aziz")).body.find(x => x.id === t.id).file_count, 1);

  let d = await download(t.id, f.id, "aziz");
  assert.equal(d.status, 200);
  assert.deepEqual(Buffer.from(await d.arrayBuffer()), bytes);
  assert.equal(d.headers.get("content-type"), "application/pdf");
  assert.match(d.headers.get("content-disposition"), /^attachment; .*filename\*=UTF-8''Oylik%20hisobot/);
  assert.match((await download(t.id, f.id, "aziz", "?inline=1")).headers.get("content-disposition"), /^inline/);

  // Xavfli tur (HTML) brauzerda ochilmaydi — faqat yuklab olinadi; nomdagi yo'l belgilari tozalanadi
  r = await upload(t.id, "aziz", Buffer.from("<script>alert(1)</script>"), { name: "../../x.html", type: "text/html" });
  const html = r.body.attachments.at(-1);
  assert.equal(html.name, ".. .. x.html");
  d = await download(t.id, html.id, "dilnoza", "?inline=1");
  assert.equal(d.headers.get("content-type"), "application/octet-stream");
  assert.match(d.headers.get("content-disposition"), /^attachment/);
  assert.equal(d.headers.get("x-content-type-options"), "nosniff");

  // Imzolangan havola (Mini App uchun): tokensiz ishlaydi, imzo buzilsa yoki muddat o'tsa — yo'q
  const link = (await call("POST", `/api/tasks/${t.id}/files/${f.id}/link`, null, "dilnoza")).body.url;
  assert.match(link, /^https:\/\/itline\.example\/api\/files\/\d+\/\d+\/[\w-]{32}$/);
  const path = new URL(link).pathname;
  d = await fetch(base + path);
  assert.equal(d.status, 200);
  assert.deepEqual(Buffer.from(await d.arrayBuffer()), bytes);
  assert.equal((await fetch(base + path.replace(/.$/, c => (c === "A" ? "B" : "A")))).status, 403);
  assert.equal((await fetch(base + path.replace(/\/files\/\d+/, `/files/${html.id}`))).status, 403, "imzo boshqa faylga yaramaydi");
  assert.equal((await call("POST", `/api/tasks/${t.id}/files/${f.id}/link`, null, "malika")).status, 404);
  clock += 11 * MIN;
  assert.equal((await fetch(base + path)).status, 410);
  clock -= 11 * MIN;

  // Begona bo'lim xodimi ko'ra olmaydi va yuklay olmaydi
  assert.equal((await download(t.id, f.id, "malika")).status, 404);
  assert.equal((await upload(t.id, "malika", bytes)).status, 404);
  // Boshqa vazifa ID'si bilan fayl olinmaydi
  assert.equal((await download(seed.boards.edu, f.id, "admin")).status, 404);

  // Bo'sh, juda katta va JSON sifatida yuborilgan fayl
  assert.equal((await upload(t.id, "dilnoza", Buffer.alloc(0))).status, 400);
  r = await upload(t.id, "dilnoza", Buffer.alloc(4 * 1024 * 1024 + 1));
  assert.equal(r.status, 413);
  assert.match(r.body.error, /4 MB/);
  assert.equal((await upload(t.id, "dilnoza", JSON.stringify({ a: 1 }), { ct: "application/json" })).status, 400);

  // O'chirish: yuklagan xodim yoki vazifani bergan xodim; mas'ul boshqa birovning faylini o'chira olmaydi
  assert.equal((await call("DELETE", `/api/tasks/${t.id}/files/${html.id}`, null, "dilnoza")).status, 403);
  assert.equal((await call("DELETE", `/api/tasks/${t.id}/files/${html.id}`, null, "aziz")).status, 200);
  r = await call("DELETE", `/api/tasks/${t.id}/files/${f.id}`, null, "aziz");
  assert.equal(r.status, 200);
  assert.equal(r.body.attachments.length, 0);
  assert.ok(r.body.activity.some(a => a.action === "file" && a.details.includes("o'chirildi")));
  assert.equal((await download(t.id, f.id, "aziz")).status, 404);
});

test("bot: vazifa xabariga javob — fayl biriktiriladi, matn izoh bo'ladi", async () => {
  const t = (await call("POST", "/api/tasks", { title: "Bot fayl sinovi" }, "dilnoza")).body;
  const tgId = 5001; // Dilnoza
  const hook = update => call("POST", "/api/telegram/webhook", update, null, { "x-telegram-bot-api-secret-token": webhookSecretFor(BOT) });
  const taskMsg = { message_id: 10, chat: { id: tgId }, text: "«Bot fayl sinovi»", reply_markup: { inline_keyboard: [[{ text: "📂 Ochish", web_app: { url: `https://x.test/app.html#task=${t.id}` } }]] } };
  const lastSend = () => tgCalls.filter(c => c.method === "sendMessage").at(-1).body.text;
  const base = { chat: { id: tgId, type: "private" }, from: { id: tgId }, date: 1796800000 };

  await hook({ update_id: 950, message: { ...base, message_id: 11, reply_to_message: taskMsg, caption: "Mana rasm", photo: [{ file_id: "small", file_size: 10 }, { file_id: "big", file_size: 100 }] } });
  assert.match(lastSend(), /biriktirildi: rasm_\d{8}_\d{4}\.jpg/);
  let full = (await call("GET", `/api/tasks/${t.id}`, null, "dilnoza")).body;
  assert.equal(full.attachments.length, 1);
  assert.equal(full.attachments[0].mime, "image/jpeg");
  assert.equal(full.comments.at(-1).text, "Mana rasm");
  const d = await fetch(`${base_}/api/tasks/${t.id}/files/${full.attachments[0].id}`, { headers: { authorization: `Bearer ${tokens.dilnoza}` } });
  assert.equal(await d.text(), "tg-file:big", "eng katta o'lchamdagi rasm olinadi");

  await hook({ update_id: 951, message: { ...base, message_id: 12, reply_to_message: taskMsg, document: { file_id: "doc1", file_name: "reja.xlsx", mime_type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", file_size: 50 } } });
  await hook({ update_id: 952, message: { ...base, message_id: 13, reply_to_message: taskMsg, text: "Bajarishni boshladim" } });
  assert.match(lastSend(), /izoh qo'shildi/);
  full = (await call("GET", `/api/tasks/${t.id}`, null, "dilnoza")).body;
  assert.deepEqual(full.attachments.map(a => a.name), [full.attachments[0].name, "reja.xlsx"]);
  assert.equal(full.comments.at(-1).text, "Bajarishni boshladim");

  // Javobsiz fayl — yo'riqnoma; juda katta fayl — rad
  await hook({ update_id: 953, message: { ...base, message_id: 14, document: { file_id: "d2", file_name: "a.pdf", file_size: 5 } } });
  assert.match(lastSend(), /javob \(Reply\)/);
  await hook({ update_id: 954, message: { ...base, message_id: 15, reply_to_message: taskMsg, document: { file_id: "d3", file_name: "katta.zip", file_size: 30 * 1024 * 1024 } } });
  assert.match(lastSend(), /4 MB/);
  assert.equal((await call("GET", `/api/tasks/${t.id}`, null, "dilnoza")).body.attachments.length, 2);
});

test("doska ustunlari: standartlar, qo'shish, ko'chirish, tartib va o'chirish", async () => {
  const boards = (await call("GET", "/api/boards", null, "dilnoza")).body;
  const edu = boards.find(b => b.id === seed.boards.edu);
  assert.deepEqual(edu.columns.map(c => c.kind), ["new", "doing", "review", "done"]);
  assert.equal((await call("GET", "/api/boards", null, "admin")).body.find(b => b.id === seed.boards.edu).columns.length, 4, "standartlar takrorlanmaydi");

  // Ruxsat: xodim va boshqa bo'lim rahbari — yo'q; shu bo'lim rahbari — ha
  assert.equal((await call("POST", `/api/boards/${edu.id}/columns`, { name: "Kutilmoqda", kind: "doing" }, "dilnoza")).status, 403);
  assert.equal((await call("POST", `/api/boards/${edu.id}/columns`, { name: "Kutilmoqda", kind: "doing" }, "malika")).status, 403);
  assert.equal((await call("POST", `/api/boards/${edu.id}/columns`, { name: "X", kind: "cancelled" }, "aziz")).status, 400);
  const r = await call("POST", `/api/boards/${edu.id}/columns`, { name: "Kutilmoqda", kind: "doing", color: "#f59e0b" }, "aziz");
  assert.equal(r.status, 201);
  assert.deepEqual(r.body.columns.map(c => c.name), ["Yangi", "Jarayonda", "Kutilmoqda", "Tekshiruvda", "Bajarildi"]);
  const wait = r.body.columns.find(c => c.name === "Kutilmoqda");
  const doneCol = r.body.columns.find(c => c.kind === "done");

  // Ustunga ko'chirish holatni ham o'zgartiradi
  const t = (await call("POST", "/api/tasks", { title: "Ustun sinovi", assignee_id: seed.users.dilnoza, board_id: edu.id }, "aziz")).body;
  let m = await call("POST", `/api/tasks/${t.id}/move`, { column_id: wait.id }, "dilnoza");
  assert.equal(m.status, 200);
  assert.equal(m.body.status, "doing");
  assert.equal(m.body.column_id, wait.id);
  // Begona doskaning ustuni — 404
  const mktCol = boards.find(b => b.id === seed.boards.mkt).columns[0];
  assert.equal((await call("POST", `/api/tasks/${t.id}/move`, { column_id: mktCol.id }, "dilnoza")).status, 404);
  // Holat bo'yicha ko'chirish ustunni tozalaydi
  m = await call("POST", `/api/tasks/${t.id}/move`, { status: "review" }, "dilnoza");
  assert.equal(m.body.column_id, null);
  m = await call("POST", `/api/tasks/${t.id}/move`, { column_id: wait.id }, "dilnoza");
  assert.equal(m.body.status, "doing");

  // Nomini o'zgartirish; yagona turdagi ustunning turini o'zgartirish yoki o'chirish mumkin emas
  assert.equal((await call("PATCH", `/api/boards/${edu.id}/columns/${wait.id}`, { name: "Kutish" }, "aziz")).body.columns.find(c => c.id === wait.id).name, "Kutish");
  assert.equal((await call("DELETE", `/api/boards/${edu.id}/columns/${doneCol.id}`, null, "aziz")).status, 400);
  assert.equal((await call("PATCH", `/api/boards/${edu.id}/columns/${doneCol.id}`, { kind: "doing" }, "aziz")).status, 400);
  assert.equal((await call("PATCH", `/api/boards/${edu.id}/columns/${wait.id}`, { kind: "review" }, "aziz")).status, 400, "ichida vazifa bor");

  // Tartib
  const ids = r.body.columns.map(c => c.id);
  assert.equal((await call("PUT", `/api/boards/${edu.id}/columns/order`, { ids: ids.slice(1) }, "aziz")).status, 400);
  const re = await call("PUT", `/api/boards/${edu.id}/columns/order`, { ids: [...ids].reverse() }, "admin");
  assert.equal(re.status, 200);
  assert.deepEqual(re.body.columns.map(c => c.id), [...ids].reverse());

  // O'chirish: vazifa shu turdagi birinchi ustunga tushadi (column_id = NULL), holati saqlanadi
  const del = await call("DELETE", `/api/boards/${edu.id}/columns/${wait.id}`, null, "aziz");
  assert.equal(del.status, 200);
  assert.equal(del.body.columns.length, 4);
  const after = (await call("GET", `/api/tasks/${t.id}`, null, "dilnoza")).body;
  assert.equal(after.status, "doing");
  assert.equal(after.column_id, null);

  // Yangi doska standart ustunlar bilan yaratiladi
  const nb = await call("POST", "/api/boards", { name: "Yangi doska" }, "aziz");
  assert.equal(nb.status, 201);
  assert.equal(nb.body.columns.length, 4);
  await call("POST", `/api/tasks/${t.id}/move`, { status: "done" }, "dilnoza");
});

test("kompyuterdan kirish: yangi xodim botga birinchi marta kirish havolasi orqali ulanadi", async () => {
  const hook = update => call("POST", "/api/telegram/webhook", update, null, { "x-telegram-bot-api-secret-token": webhookSecretFor(BOT) });
  const nu = (await call("POST", "/api/users", { full_name: "Yangi Xodim", telegram_username: "https://t.me/Yangi_Xodim" }, "admin")).body;
  assert.equal(nu.telegram_username, "Yangi_Xodim");
  const tgId = 777001;
  const { code } = (await call("POST", "/api/auth/bot")).body;
  tgCalls.length = 0;
  await hook({ update_id: 40, message: { chat: { id: tgId, type: "private" }, from: { id: tgId, username: "yangi_xodim" }, text: `/start login_${code}` } });
  assert.match(tgCalls.find(c => c.method === "sendMessage").body.text, /Kompyuterda/);
  await hook({ update_id: 41, callback_query: { id: "n", from: { id: tgId }, data: `l:${code}:ok` } });
  const ok = await call("GET", `/api/auth/bot/${code}`);
  assert.equal(ok.status, 200);
  assert.equal(ok.body.user.id, nu.id);

  // Tizimda yo'q akkaunt: bot tushuntiradi, sahifa kutib qolmay xabar oladi
  const c2 = (await call("POST", "/api/auth/bot")).body.code;
  tgCalls.length = 0;
  await hook({ update_id: 42, message: { chat: { id: 777002, type: "private" }, from: { id: 777002, username: "begona" }, text: `/start login_${c2}` } });
  assert.match(tgCalls.find(c => c.method === "sendMessage" && c.body.chat_id === 777002).body.text, /qo'shilmagansiz \(@begona\)/);
  const r = await call("GET", `/api/auth/bot/${c2}`);
  assert.equal(r.status, 403);
  assert.match(r.body.error, /qo'shilmagan/);
  assert.equal((await call("GET", `/api/auth/bot/${c2}`)).status, 410);
});

test("notanish odam botga kirsa — adminga so'rov, admin bir tugma bilan qo'shadi", async () => {
  const hook = update => call("POST", "/api/telegram/webhook", update, null, { "x-telegram-bot-api-secret-token": webhookSecretFor(BOT) });
  const adminTg = 1000 + seed.users.admin;
  const target = (await call("POST", "/api/users", { full_name: "Gulnora Saidova", position: "Kassir" }, "admin")).body; // username kiritilmagan
  const tgId = 888001;
  tgCalls.length = 0;
  await hook({ update_id: 50, message: { chat: { id: tgId, type: "private" }, from: { id: tgId, first_name: "Gulnora", last_name: "S", username: "gulnora_s" }, text: "/start" } });
  const toPerson = tgCalls.find(c => c.method === "sendMessage" && c.body.chat_id === tgId).body;
  assert.match(toPerson.text, /qo'shilmagansiz \(@gulnora_s\)/);
  assert.match(toPerson.text, /administratorga yuborildi/);
  const toAdmin = tgCalls.find(c => c.method === "sendMessage" && c.body.chat_id === adminTg).body;
  assert.match(toAdmin.text, /Gulnora S/);
  const btn = toAdmin.reply_markup.inline_keyboard.flat().find(b => b.text.includes("Gulnora Saidova"));
  assert.equal(btn.callback_data, `j:${tgId}:${target.id}`);

  // Takror /start adminlarni qayta bezovta qilmaydi
  tgCalls.length = 0;
  await hook({ update_id: 51, message: { chat: { id: tgId, type: "private" }, from: { id: tgId, username: "gulnora_s" }, text: "salom" } });
  assert.equal(tgCalls.filter(c => c.method === "sendMessage" && c.body.chat_id === adminTg).length, 0);

  // Admin bo'lmagan odam tasdiqlay olmaydi
  tgCalls.length = 0;
  await hook({ update_id: 52, callback_query: { id: "j0", from: { id: 1000 + seed.users.sardor }, data: btn.callback_data } });
  assert.match(tgCalls.find(c => c.method === "answerCallbackQuery").body.text, /Faqat admin/);

  // Admin tasdiqlaydi → xodimga bog'lanadi, odamga xabar boradi
  tgCalls.length = 0;
  await hook({ update_id: 53, callback_query: { id: "j1", from: { id: adminTg }, data: btn.callback_data, message: { chat: { id: adminTg }, message_id: 9, text: "?" } } });
  const linked = await svc.userByTelegram(tgId);
  assert.equal(linked.id, target.id);
  assert.equal(linked.telegram_username, "gulnora_s");
  assert.match(tgCalls.find(c => c.method === "sendMessage" && c.body.chat_id === tgId).body.text, /qo'shildingiz, Gulnora/);
  // Ikkinchi marta bosilsa — allaqachon ko'rib chiqilgan
  tgCalls.length = 0;
  await hook({ update_id: 54, callback_query: { id: "j2", from: { id: adminTg }, data: btn.callback_data } });
  assert.match(tgCalls.find(c => c.method === "answerCallbackQuery").body.text, /ko'rib chiqilgan/);

  // Yangi xodim sifatida qo'shish va rad etish
  await hook({ update_id: 55, message: { chat: { id: 888002, type: "private" }, from: { id: 888002, first_name: "Jasur" }, text: "/start" } });
  await hook({ update_id: 56, callback_query: { id: "j3", from: { id: adminTg }, data: "j:888002:new" } });
  const nu = await svc.userByTelegram(888002);
  assert.equal(nu.full_name, "Jasur");
  assert.equal(nu.role, "staff");
  await hook({ update_id: 57, message: { chat: { id: 888003, type: "private" }, from: { id: 888003, first_name: "Begona" }, text: "/start" } });
  await hook({ update_id: 58, callback_query: { id: "j4", from: { id: adminTg }, data: "j:888003:no" } });
  assert.equal(await svc.userByTelegram(888003), undefined);
  tgCalls.length = 0;
  await hook({ update_id: 59, message: { chat: { id: 888003, type: "private" }, from: { id: 888003, first_name: "Begona" }, text: "/start" } });
  assert.match(tgCalls.find(c => c.method === "sendMessage").body.text, /rad etgan/);
});

test("sayt: kutayotgan so'rovlar ro'yxati, tasdiqlash va rad etish", async () => {
  const hook = update => call("POST", "/api/telegram/webhook", update, null, { "x-telegram-bot-api-secret-token": webhookSecretFor(BOT) });
  await hook({ update_id: 70, message: { chat: { id: 889001, type: "private" }, from: { id: 889001, first_name: "Kamola", username: "kamola_x" }, text: "/start" } });
  await hook({ update_id: 71, message: { chat: { id: 889002, type: "private" }, from: { id: 889002, first_name: "Spam" }, text: "/start" } });
  assert.equal((await call("GET", "/api/joins", null, "aziz")).status, 403);
  const list = (await call("GET", "/api/joins", null, "admin")).body;
  assert.ok(list.some(j => j.tg_id === 889001 && j.username === "kamola_x" && j.name === "Kamola"));
  assert.ok((await call("GET", "/api/me", null, "admin")).body.joins >= 2);

  tgCalls.length = 0;
  const r = await call("POST", "/api/joins/889001/approve", {}, "admin");
  assert.equal(r.status, 200);
  assert.equal(r.body.full_name, "Kamola");
  assert.equal(r.body.telegram_linked, true);
  assert.match(tgCalls.find(c => c.method === "sendMessage" && c.body.chat_id === 889001).body.text, /qo'shildingiz, Kamola/);
  assert.equal((await call("POST", "/api/joins/889001/approve", {}, "admin")).status, 410); // so'rov allaqachon ko'rib chiqilgan

  assert.equal((await call("POST", "/api/joins/889002/reject", null, "admin")).body.ok, true);
  const left = (await call("GET", "/api/joins", null, "admin")).body;
  assert.ok(!left.some(j => j.tg_id === 889001 || j.tg_id === 889002));
});
