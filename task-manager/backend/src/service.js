// Biznes mantiq: vazifalar, ruxsatlar, avtomatik qoidalar va bildirishnomalar.
// API (app.js) ham, Telegram bot (bot.js) ham shu yerdagi funksiyalarni chaqiradi.
// Barcha funksiyalar asinxron: baza SQLite ham, PostgreSQL ham bo'lishi mumkin (db.js).

import { randomBytes } from "node:crypto";
import { parseQuick } from "./parse.js";
import { createStorage, MAX_FILE_BYTES } from "./storage.js";
import { DAY, MIN, HOUR, atDay, startOfDay, localParts, fmtDue, fmtMin } from "./tz.js";

export const STATUSES = ["new", "doing", "review", "done", "cancelled"];
export const STATUS_NAMES = { new: "Yangi", doing: "Jarayonda", review: "Tekshiruvda", done: "Bajarildi", cancelled: "Bekor qilingan" };
export const PRIORITIES = ["high", "mid", "low", "none"];
export const PRIORITY_NAMES = { high: "Dolzarb", mid: "O'rta", low: "Quyi", none: "Belgilanmagan" };
export const REMINDERS = { none: null, ontime: 0, "15m": 15 * MIN, "1h": HOUR, "1d": DAY };
export const REPEATS = ["none", "daily", "weekdays", "weekly", "monthly"];
export const ROLES = ["admin", "manager", "staff"];
/** Bir xodimda bir vaqtda shu holatda nechta vazifa bo'lishi mumkin */
export const WIP_LIMITS = { doing: 3 };
export const COLUMN_KINDS = ["new", "doing", "review", "done"]; // doska ustunlari bog'lanadigan holatlar
const MAX_COLUMNS = 12;
const ACTIVE = "t.status NOT IN ('done','cancelled')";
const COLORS = ["#6366f1", "#ec4899", "#14b8a6", "#f59e0b", "#0ea5e9", "#8b5cf6", "#ef4444", "#22c55e"];
const TIMING_KEYS = ["due_at", "start_at", "end_at", "all_day", "estimate_min", "reminder", "repeat_rule"];

export class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
const bad = msg => new HttpError(400, msg);
const forbidden = (msg = "Bu amal uchun ruxsat yo'q") => new HttpError(403, msg);
const notFound = (msg = "Topilmadi") => new HttpError(404, msg);

/**
 * @param db        db.js dagi adapter (SQLite yoki PostgreSQL)
 * @param notifier  { send(user, text, { task, kind }) } — Telegram'ga yuboradi (bo'lmasa — jim)
 * @param clock     joriy vaqtni qaytaruvchi funksiya (testlar uchun)
 */
export function createService(db, notifier = null, clock = () => Date.now(), storage = createStorage()) {
  const now = () => clock();
  const q = (sql, ...p) => db.all(sql, p);
  const one = (sql, ...p) => db.get(sql, p);
  const run = (sql, ...p) => db.run(sql, p);
  const insert = async (sql, ...p) => Number((await db.get(`${sql} RETURNING id`, p)).id);
  const count = async (sql, ...p) => Number((await db.get(sql, p))?.n ?? 0);

  /* ---------------- Foydalanuvchilar ---------------- */
  const getUser = id => one("SELECT * FROM users WHERE id = ?", id);
  const activeUser = async id => {
    const u = await getUser(id);
    if (!u || !u.active) throw bad("Mas'ul xodim topilmadi yoki faol emas");
    return u;
  };
  const publicUser = u => u && ({
    id: u.id, full_name: u.full_name, position: u.position, role: u.role, department_id: u.department_id,
    telegram_username: u.telegram_username, color: u.color, active: !!u.active, telegram_linked: !!u.telegram_id,
    erp_linked: u.erp_id != null,
  });
  const listUsers = async () => (await q("SELECT * FROM users WHERE active = 1 ORDER BY full_name")).map(publicUser);
  // "@ali", "ali", "t.me/ali" yoki "https://t.me/ali" — hammasi "ali"
  const cleanUsername = v => (v ? String(v).trim().replace(/^(https?:\/\/)?(www\.)?(t|telegram)\.me\//i, "").replace(/^@/, "").replace(/[/?#].*$/, "").trim() || null : null);

  async function createUser(actor, input) {
    if (actor.role !== "admin") throw forbidden("Xodim qo'shish faqat admin uchun");
    const full_name = str(input.full_name, "Ism", 2, 120);
    const role = input.role ?? "staff";
    if (!ROLES.includes(role)) throw bad("Rol noto'g'ri");
    const invite = randomBytes(4).toString("hex");
    const n = await count("SELECT COUNT(*) AS n FROM users");
    try {
      const id = await insert(`INSERT INTO users (full_name, position, role, department_id, telegram_username, invite_code, color, created_at)
                               VALUES (?,?,?,?,?,?,?,?)`,
        full_name, input.position ?? null, role, input.department_id ?? null, cleanUsername(input.telegram_username), invite, COLORS[n % COLORS.length], now());
      return { ...publicUser(await getUser(id)), invite_code: invite };
    } catch (e) {
      if (/UNIQUE|duplicate key/i.test(e.message)) throw new HttpError(409, "Bu Telegram username allaqachon band");
      throw e;
    }
  }

  async function updateUser(actor, id, patch) {
    if (actor.role !== "admin") throw forbidden("Faqat admin");
    if (!(await getUser(id))) throw notFound("Xodim topilmadi");
    const f = {};
    if (patch.full_name !== undefined) f.full_name = str(patch.full_name, "Ism", 2, 120);
    if (patch.position !== undefined) f.position = patch.position;
    if (patch.role !== undefined) { if (!ROLES.includes(patch.role)) throw bad("Rol noto'g'ri"); f.role = patch.role; }
    if (patch.department_id !== undefined) f.department_id = patch.department_id;
    if (patch.active !== undefined) f.active = patch.active ? 1 : 0;
    if (patch.telegram_username !== undefined) f.telegram_username = cleanUsername(patch.telegram_username);
    await setFields("users", id, f);
    return publicUser(await getUser(id));
  }

  /** Yangi taklif kodi (admin xodimni qayta ulamoqchi bo'lsa) */
  async function resetInvite(actor, id) {
    if (actor.role !== "admin") throw forbidden("Faqat admin");
    if (!(await getUser(id))) throw notFound("Xodim topilmadi");
    const invite = randomBytes(4).toString("hex");
    await run("UPDATE users SET invite_code = ?, telegram_id = NULL WHERE id = ?", invite, id);
    return { invite_code: invite };
  }

  /** Telegram akkauntini xodimga bog'lash: taklif kodi orqali yoki oldindan kiritilgan username orqali */
  async function linkTelegram(from, inviteCode) {
    let u = await one("SELECT * FROM users WHERE telegram_id = ?", from.id);
    if (u) return u.active ? u : null;
    if (inviteCode) u = await one("SELECT * FROM users WHERE invite_code = ? AND telegram_id IS NULL", inviteCode);
    if (!u && from.username) u = await one("SELECT * FROM users WHERE lower(telegram_username) = lower(?) AND telegram_id IS NULL", from.username);
    if (!u || !u.active) return null;
    // Username boshqa xodimda band bo'lsa, eskisini saqlaymiz
    const taken = from.username && await one("SELECT id FROM users WHERE lower(telegram_username) = lower(?) AND id <> ?", from.username, u.id);
    await run("UPDATE users SET telegram_id = ?, telegram_username = ?, invite_code = NULL WHERE id = ?",
      from.id, taken ? u.telegram_username : (from.username ?? u.telegram_username), u.id);
    return getUser(u.id);
  }
  const userByTelegram = tgId => one("SELECT * FROM users WHERE telegram_id = ? AND active = 1", tgId);

  /* ---------------- Botga kirgan notanish odam: admin tasdiqlaydi ---------------- */
  // So'rov meta jadvalida: join:<telegram_id> → {ts, name, username, rejected?}
  const JOIN_REPEAT = 24 * 60 * MIN; // bir odam adminlarni sutkasiga bir martadan ko'p bezovta qilmasin
  const JOIN_TTL = 7 * 24 * 60 * MIN;
  const tgName = from => [from.first_name, from.last_name].filter(Boolean).join(" ").trim().slice(0, 120);
  async function getJoin(tgId) {
    const r = await one("SELECT value FROM meta WHERE key = ?", `join:${Number(tgId)}`);
    if (!r) return null;
    try { const j = JSON.parse(r.value); return now() - j.ts > JOIN_TTL ? null : j; } catch { return null; }
  }
  /** Yangi so'rov bo'lsa — kimga yuborish (adminlar) va kimga bog'lash mumkin (ulanmagan xodimlar) */
  async function requestJoin(from) {
    const old = await getJoin(from.id);
    if (old && now() - old.ts < JOIN_REPEAT) return { fresh: false, sent: !!old.sent, rejected: !!old.rejected, admins: [], candidates: [] };
    const admins = await q("SELECT * FROM users WHERE role = 'admin' AND active = 1 AND telegram_id IS NOT NULL ORDER BY id");
    const req = { ts: now(), name: tgName(from), username: cleanUsername(from.username), sent: admins.length > 0 };
    await run("DELETE FROM meta WHERE key = ?", `join:${from.id}`);
    await run("INSERT INTO meta (key, value) VALUES (?, ?)", `join:${from.id}`, JSON.stringify(req));
    const candidates = await q("SELECT id, full_name, position FROM users WHERE active = 1 AND telegram_id IS NULL ORDER BY full_name LIMIT 6");
    return { fresh: true, sent: req.sent, rejected: false, request: req, admins, candidates };
  }
  /** Admin tasdiqlaydi: mavjud (hali ulanmagan) xodimga bog'lash yoki yangi xodim yaratish */
  async function approveJoin(actor, tgId, targetId = null) {
    if (actor.role !== "admin") throw forbidden("Faqat admin tasdiqlay oladi");
    const req = await getJoin(tgId);
    if (!req || req.rejected) throw new HttpError(410, "Bu so'rov allaqachon ko'rib chiqilgan yoki eskirgan");
    if (await one("SELECT id FROM users WHERE telegram_id = ?", tgId)) throw new HttpError(409, "Bu Telegram akkaunti allaqachon xodimga ulangan");
    const free = req.username && !(await one("SELECT id FROM users WHERE lower(telegram_username) = lower(?) AND id <> ?", req.username, targetId ?? -1));
    let id = targetId;
    await db.transaction(async () => {
      if (targetId) {
        const u = await getUser(targetId);
        if (!u || !u.active) throw notFound("Xodim topilmadi");
        if (u.telegram_id) throw new HttpError(409, `${u.full_name} boshqa Telegram akkauntiga ulangan`);
        await run("UPDATE users SET telegram_id = ?, telegram_username = ?, invite_code = NULL WHERE id = ?", tgId, free ? req.username : u.telegram_username, targetId);
      } else {
        const n = await count("SELECT COUNT(*) AS n FROM users");
        const name = req.name.length >= 2 ? req.name : (req.username ? `@${req.username}` : "Yangi xodim");
        id = await insert(`INSERT INTO users (full_name, role, telegram_id, telegram_username, color, created_at) VALUES (?,?,?,?,?,?)`,
          name, "staff", tgId, free ? req.username : null, COLORS[n % COLORS.length], now());
      }
      await run("DELETE FROM meta WHERE key = ?", `join:${tgId}`);
    });
    return getUser(id);
  }
  /** Kutayotgan so'rovlar (saytdagi «Xodimlar» sahifasi uchun) */
  async function listJoins(actor) {
    if (actor.role !== "admin") throw forbidden("Faqat admin");
    const out = [];
    for (const r of await q("SELECT key, value FROM meta WHERE key LIKE 'join:%'")) {
      let j; try { j = JSON.parse(r.value); } catch { continue; }
      if (j.rejected || now() - j.ts > JOIN_TTL) continue;
      out.push({ tg_id: Number(r.key.slice(5)), name: j.name || null, username: j.username || null, at: j.ts });
    }
    return out.sort((a, b) => b.at - a.at);
  }
  async function rejectJoin(actor, tgId) {
    if (actor.role !== "admin") throw forbidden("Faqat admin");
    const req = await getJoin(tgId);
    if (!req || req.rejected) return false;
    await run("UPDATE meta SET value = ? WHERE key = ?", JSON.stringify({ ...req, rejected: true }), `join:${tgId}`);
    return req;
  }

  /* ---------------- Doskalar ---------------- */
  // Har bir doskada ustunlar bor; har biri tizim holatlaridan biriga (kind) bog'langan.
  // Ustuni yo'q doskaga standart to'rttasi yaratiladi (bir vaqtda ikki so'rov kelsa, noyob indeks takrorni to'xtatadi).
  async function ensureColumns() {
    const empty = await q("SELECT id FROM boards b WHERE NOT EXISTS (SELECT 1 FROM board_columns c WHERE c.board_id = b.id)");
    for (const b of empty) {
      for (const [i, kind] of COLUMN_KINDS.entries()) {
        await run("INSERT INTO board_columns (board_id, name, kind, position, is_default, created_at) VALUES (?,?,?,?,1,?) ON CONFLICT DO NOTHING",
          b.id, STATUS_NAMES[kind], kind, i, now());
      }
    }
  }
  async function listBoards() {
    await ensureColumns();
    const [boards, cols] = await Promise.all([q("SELECT * FROM boards ORDER BY id"), q("SELECT * FROM board_columns ORDER BY board_id, position, id")]);
    return boards.map(b => ({ ...b, columns: cols.filter(c => c.board_id === b.id).map(shapeColumn) }));
  }
  const shapeColumn = c => ({ id: c.id, board_id: c.board_id, name: c.name, kind: c.kind, color: c.color, position: c.position });
  async function getBoard(id) {
    const b = (await listBoards()).find(x => x.id === Number(id));
    if (!b) throw notFound("Doska topilmadi");
    return b;
  }
  async function createBoard(actor, input) {
    if (actor.role === "staff") throw forbidden("Doska yaratish rahbar yoki admin uchun");
    const name = str(input.name, "Doska nomi", 2, 80);
    const dep = actor.role === "admin" ? (input.department_id ?? null) : actor.department_id;
    const id = await insert("INSERT INTO boards (name, department_id, color, created_at) VALUES (?,?,?,?)", name, dep, input.color ?? null, now());
    return getBoard(id);
  }

  /* ---------------- Doska ustunlari ---------------- */
  // Ustunlarni admin yoki doska bo'limining rahbari boshqaradi
  async function boardForEdit(actor, boardId) {
    const b = await getBoard(boardId);
    const ok = actor.role === "admin" || (actor.role === "manager" && actor.department_id != null && b.department_id === actor.department_id);
    if (!ok) throw forbidden("Ustunlarni faqat admin yoki shu bo'lim rahbari o'zgartira oladi");
    return b;
  }
  const columnOf = (b, colId) => {
    const c = b.columns.find(x => x.id === Number(colId));
    if (!c) throw notFound("Ustun topilmadi");
    return c;
  };
  const colColor = v => (v == null || v === "" ? null : /^#[0-9a-f]{6}$/i.test(String(v)) ? String(v) : (() => { throw bad("Rang #rrggbb ko'rinishida bo'lsin"); })());

  async function createColumn(actor, boardId, input = {}) {
    const b = await boardForEdit(actor, boardId);
    if (b.columns.length >= MAX_COLUMNS) throw bad(`Bir doskada ko'pi bilan ${MAX_COLUMNS} ta ustun bo'ladi`);
    const kind = input.kind ?? "doing";
    if (!COLUMN_KINDS.includes(kind)) throw bad("Ustun turi noto'g'ri");
    const name = str(input.name, "Ustun nomi", 1, 40);
    // Yangi ustun shu turdagi oxirgi ustundan keyin turadi
    const after = b.columns.filter(c => c.kind === kind).at(-1) ?? b.columns.at(-1);
    const pos = after ? after.position + 1 : 0;
    await db.transaction(async () => {
      await run("UPDATE board_columns SET position = position + 1 WHERE board_id = ? AND position >= ?", b.id, pos);
      await insert("INSERT INTO board_columns (board_id, name, kind, color, position, created_at) VALUES (?,?,?,?,?,?)", b.id, name, kind, colColor(input.color), pos, now());
    });
    return getBoard(b.id);
  }

  async function updateColumn(actor, boardId, colId, patch = {}) {
    const b = await boardForEdit(actor, boardId);
    const c = columnOf(b, colId);
    const f = {};
    if (patch.name !== undefined) f.name = str(patch.name, "Ustun nomi", 1, 40);
    if (patch.color !== undefined) f.color = colColor(patch.color);
    if (patch.kind !== undefined && patch.kind !== c.kind) {
      if (!COLUMN_KINDS.includes(patch.kind)) throw bad("Ustun turi noto'g'ri");
      if (b.columns.filter(x => x.kind === c.kind).length < 2) throw bad(`"${STATUS_NAMES[c.kind]}" turidagi yagona ustun — turini o'zgartirib bo'lmaydi`);
      if (await count("SELECT COUNT(*) AS n FROM tasks WHERE column_id = ? AND deleted_at IS NULL", c.id)) throw bad("Ustunda vazifalar bor — turini o'zgartirishdan oldin ularni boshqa ustunga o'tkazing");
      f.kind = patch.kind; f.is_default = 0;
    }
    if (Object.keys(f).length) await setFields("board_columns", c.id, f);
    return getBoard(b.id);
  }

  async function deleteColumn(actor, boardId, colId) {
    const b = await boardForEdit(actor, boardId);
    const c = columnOf(b, colId);
    if (b.columns.filter(x => x.kind === c.kind).length < 2) throw bad(`"${STATUS_NAMES[c.kind]}" turidagi yagona ustunni o'chirib bo'lmaydi`);
    await db.transaction(async () => {
      // Vazifalari shu turdagi birinchi ustunga tushadi
      await run("UPDATE tasks SET column_id = NULL WHERE column_id = ?", c.id);
      await run("DELETE FROM board_columns WHERE id = ?", c.id);
    });
    return getBoard(b.id);
  }

  async function reorderColumns(actor, boardId, ids) {
    const b = await boardForEdit(actor, boardId);
    const order = Array.isArray(ids) ? ids.map(Number) : [];
    const known = new Set(b.columns.map(c => c.id));
    if (order.length !== known.size || new Set(order).size !== order.length || !order.every(id => known.has(id))) throw bad("Ustunlar ro'yxati to'liq emas");
    await db.transaction(async () => {
      for (const [i, id] of order.entries()) await run("UPDATE board_columns SET position = ? WHERE id = ?", i, id);
    });
    return getBoard(b.id);
  }

  /** Vazifani doskadagi ustunga o'tkazish; ustun turi boshqacha bo'lsa, holat ham o'zgaradi */
  async function moveToColumn(actor, id, colId) {
    const t = await loadTask(actor, id, "edit");
    const c = columnOf(await getBoard(t.board_id), colId);
    let res = null;
    if (c.kind !== t.status) res = await moveTask(actor, id, c.kind);
    await run("UPDATE tasks SET column_id = ? WHERE id = ?", c.id, id);
    const fresh = await getTask(actor, id);
    if (res?.next_task_id) fresh.next_task_id = res.next_task_id;
    return fresh;
  }
  const listDepartments = () => q("SELECT * FROM departments ORDER BY id");
  const defaultBoard = async actor =>
    (await one("SELECT id FROM boards WHERE department_id = ? ORDER BY id LIMIT 1", actor.department_id ?? -1))?.id
    ?? (await one("SELECT id FROM boards ORDER BY id LIMIT 1"))?.id;

  /* ---------------- Ruxsatlar ---------------- */
  // Ko'rish: admin — hammasi; boshqalar — o'z bo'limi doskalaridagi, o'zi mas'ul yoki o'zi bergan vazifalar
  const visibleSql = actor => actor.role === "admin"
    ? { sql: "1=1", params: [] }
    : { sql: "(t.assignee_id = ? OR t.creator_id = ? OR b.department_id = ?)", params: [actor.id, actor.id, actor.department_id ?? -1] };
  const boardDept = async task => (await one("SELECT department_id FROM boards WHERE id = ?", task.board_id))?.department_id ?? null;
  const isDeptManager = async (actor, t) => actor.role === "manager" && actor.department_id != null && (await boardDept(t)) === actor.department_id;
  const canView = async (actor, t) => actor.role === "admin" || t.assignee_id === actor.id || t.creator_id === actor.id || (actor.department_id != null && (await boardDept(t)) === actor.department_id);
  const canEdit = async (actor, t) => actor.role === "admin" || t.assignee_id === actor.id || t.creator_id === actor.id || isDeptManager(actor, t);
  const canManage = async (actor, t) => actor.role === "admin" || t.creator_id === actor.id || isDeptManager(actor, t);

  async function loadTask(actor, id, need = "view") {
    const t = await one("SELECT * FROM tasks WHERE id = ? AND deleted_at IS NULL", id);
    if (!t || !(await canView(actor, t))) throw notFound("Vazifa topilmadi");
    if (need === "edit" && !(await canEdit(actor, t))) throw forbidden("Bu vazifani faqat mas'ul, bergan xodim yoki bo'lim rahbari o'zgartira oladi");
    if (need === "manage" && !(await canManage(actor, t))) throw forbidden("Bu amalni faqat vazifani bergan xodim yoki bo'lim rahbari bajara oladi");
    return t;
  }

  /* ---------------- Tarix va bildirishnomalar ---------------- */
  const log = (taskId, userId, action, details = null) =>
    run("INSERT INTO activity_log (task_id, user_id, action, details, created_at) VALUES (?,?,?,?,?)", taskId, userId, action, details, now());

  // Telegram'ga yuborish kutiladi: serverless muhitda javobdan keyin jarayon to'xtatilishi mumkin
  async function notify(userId, task, kind, text) {
    const nid = await insert("INSERT INTO notifications (user_id, task_id, kind, text, created_at) VALUES (?,?,?,?,?)", userId, task?.id ?? null, kind, text, now());
    const user = await getUser(userId);
    if (!notifier || !user?.telegram_id || !user.active) return;
    try {
      if (await notifier.send(user, text, { task, kind })) await run("UPDATE notifications SET sent_tg = 1 WHERE id = ?", nid);
    } catch (e) {
      console.error("Telegram xabari yuborilmadi:", e.message);
    }
  }
  const name = async id => (await getUser(id))?.full_name ?? "—";
  const taskLine = t => `«${t.title}»\n📅 ${fmtDue(t, now())} · 🚩 ${PRIORITY_NAMES[t.priority]}`;

  const listNotifications = async (actor, limit = 50) =>
    (await q("SELECT id, task_id, kind, text, read, created_at FROM notifications WHERE user_id = ? ORDER BY id DESC LIMIT ?", actor.id, Math.min(+limit || 50, 200)))
      .map(n => ({ ...n, read: !!n.read }));
  async function markNotificationsRead(actor, ids) {
    if (Array.isArray(ids) && ids.length) {
      for (const id of ids) await run("UPDATE notifications SET read = 1 WHERE user_id = ? AND id = ?", actor.id, Number(id));
    } else await run("UPDATE notifications SET read = 1 WHERE user_id = ?", actor.id);
    return { unread: await count("SELECT COUNT(*) AS n FROM notifications WHERE user_id = ? AND read = 0", actor.id) };
  }

  /* ---------------- Vazifalar: o'qish ---------------- */
  // now() — butun son, shuning uchun SQL ichiga to'g'ridan-to'g'ri qo'yiladi
  const listSql = () => `
    SELECT t.*, b.name AS board_name, b.department_id AS board_department_id,
      (SELECT COALESCE(SUM(COALESCE(e.ended_at, ${Math.trunc(now())}) - e.started_at), 0) FROM time_entries e WHERE e.task_id = t.id) AS spent_ms,
      (SELECT COUNT(*) FROM time_entries e WHERE e.task_id = t.id AND e.ended_at IS NULL) AS timers_running,
      (SELECT COUNT(*) FROM checklist_items c WHERE c.task_id = t.id) AS checklist_total,
      (SELECT COUNT(*) FROM checklist_items c WHERE c.task_id = t.id AND c.done = 1) AS checklist_done,
      (SELECT COUNT(*) FROM comments m WHERE m.task_id = t.id) AS comment_count,
      (SELECT COUNT(*) FROM attachments f WHERE f.task_id = t.id) AS file_count,
      (SELECT group_concat(tag, ',') FROM task_tags g WHERE g.task_id = t.id) AS tag_list
    FROM tasks t JOIN boards b ON b.id = t.board_id`;

  function shape(t) {
    const { tag_list, spent_ms, timers_running, ...rest } = t;
    return {
      ...rest, all_day: !!t.all_day, escalated: !!t.escalated,
      spent_min: Math.floor(Number(spent_ms ?? 0) / MIN), timer_running: Number(timers_running ?? 0) > 0,
      tags: tag_list ? tag_list.split(",").sort() : [],
      is_late: !!(t.due_at && t.due_at < now() && !["done", "cancelled"].includes(t.status)),
      due_label: t.due_at ? fmtDue(t, now()) : null,
    };
  }

  function tabWhere(actor, tab) {
    const today = startOfDay(now());
    switch (tab ?? "active") {
      case "active": return [ACTIVE, []];
      case "mine": return [`${ACTIVE} AND t.assignee_id = ?`, [actor.id]];
      case "given": return [`${ACTIVE} AND t.creator_id = ? AND t.assignee_id <> ?`, [actor.id, actor.id]];
      case "today": return [`${ACTIVE} AND t.due_at >= ? AND t.due_at < ?`, [today, today + DAY]];
      case "late": return [`${ACTIVE} AND t.due_at < ?`, [now()]];
      case "review": return [`t.status = 'review'`, []];
      case "done": return [`t.status = 'done'`, []];
      case "all": return ["1=1", []];
      default: throw bad("Noma'lum yorliq (tab)");
    }
  }

  async function listTasks(actor, f = {}) {
    const vis = visibleSql(actor);
    const [tw, tp] = tabWhere(actor, f.tab);
    const where = ["t.deleted_at IS NULL", vis.sql, tw];
    const params = [...vis.params, ...tp];
    if (f.board) { where.push("t.board_id = ?"); params.push(+f.board); }
    if (f.priority) { if (!PRIORITIES.includes(f.priority)) throw bad("Ustuvorlik noto'g'ri"); where.push("t.priority = ?"); params.push(f.priority); }
    if (f.assignee) { where.push("t.assignee_id = ?"); params.push(+f.assignee); }
    if (f.status) { if (!STATUSES.includes(f.status)) throw bad("Holat noto'g'ri"); where.push("t.status = ?"); params.push(f.status); }
    if (f.tag) { where.push("EXISTS (SELECT 1 FROM task_tags g WHERE g.task_id = t.id AND g.tag = ?)"); params.push(String(f.tag).toLowerCase()); }
    if (f.q) { where.push("(t.title LIKE ? OR t.description LIKE ?)"); params.push(`%${f.q}%`, `%${f.q}%`); }
    const prio = "CASE t.priority WHEN 'high' THEN 0 WHEN 'mid' THEN 1 WHEN 'low' THEN 2 ELSE 3 END";
    const order = { priority: `${prio}, t.due_at IS NULL, t.due_at`, created: "t.created_at DESC", due: `t.due_at IS NULL, t.due_at, ${prio}` }[f.sort ?? "due"];
    if (!order) throw bad("Saralash noto'g'ri");
    const limit = Math.min(Math.max(+f.limit || 200, 1), 500);
    return (await q(`${listSql()} WHERE ${where.join(" AND ")} ORDER BY ${order}, t.id LIMIT ${limit}`, ...params)).map(shape);
  }

  async function counts(actor) {
    const vis = visibleSql(actor);
    const res = {};
    for (const tab of ["active", "mine", "today", "late", "review"]) {
      const [tw, tp] = tabWhere(actor, tab);
      res[tab] = await count(`SELECT COUNT(*) AS n FROM tasks t JOIN boards b ON b.id = t.board_id WHERE t.deleted_at IS NULL AND ${vis.sql} AND ${tw}`, ...vis.params, ...tp);
    }
    res.unread = await count("SELECT COUNT(*) AS n FROM notifications WHERE user_id = ? AND read = 0", actor.id);
    return res;
  }

  async function getTask(actor, id) {
    await loadTask(actor, id);
    const t = shape(await one(`${listSql()} WHERE t.id = ?`, id));
    t.checklist = (await q("SELECT id, text, done, position FROM checklist_items WHERE task_id = ? ORDER BY position, id", id)).map(c => ({ ...c, done: !!c.done }));
    t.comments = await q("SELECT c.id, c.text, c.created_at, c.user_id, u.full_name AS user_name FROM comments c JOIN users u ON u.id = c.user_id WHERE c.task_id = ? ORDER BY c.id", id);
    t.activity = await q("SELECT a.action, a.details, a.created_at, u.full_name AS user_name FROM activity_log a LEFT JOIN users u ON u.id = a.user_id WHERE a.task_id = ? ORDER BY a.id DESC LIMIT 50", id);
    t.permissions = { edit: await canEdit(actor, t), manage: await canManage(actor, t) };
    t.time_entries = (await q(`SELECT e.id, e.user_id, u.full_name AS user_name, e.started_at, e.ended_at, e.manual
                               FROM time_entries e JOIN users u ON u.id = e.user_id WHERE e.task_id = ? ORDER BY e.started_at DESC LIMIT 30`, id))
      .map(e => ({ ...e, manual: !!e.manual, minutes: Math.floor(((e.ended_at ?? now()) - e.started_at) / MIN) }));
    t.my_timer = t.time_entries.find(e => e.user_id === actor.id && e.ended_at == null)?.started_at ?? null;
    t.attachments = (await q(`SELECT f.id, f.name, f.mime, f.size, f.user_id, u.full_name AS user_name, f.created_at
                              FROM attachments f JOIN users u ON u.id = f.user_id WHERE f.task_id = ? ORDER BY f.id`, id))
      .map(f => ({ ...f, can_delete: f.user_id === actor.id || t.permissions.manage }));
    return t;
  }

  /* ---------------- Vazifalar: yozish ---------------- */
  function normalizeTiming(input, base = {}) {
    // Muddat: due_at (Sana rejimi) yoki start_at + end_at (Davomiylik rejimi)
    const out = {};
    const has = k => input[k] !== undefined;
    if (has("start_at") || has("end_at")) {
      const s = input.start_at ?? null, e = input.end_at ?? null;
      if ((s == null) !== (e == null)) throw bad("Boshlanish va tugash vaqti birga berilishi kerak");
      if (s != null) {
        if (!(num(s) && num(e))) throw bad("Vaqt noto'g'ri");
        if (e <= s) throw bad("Tugash vaqti boshlanishdan keyin bo'lishi kerak");
        Object.assign(out, { start_at: s, end_at: e, due_at: e });
        if (input.estimate_min === undefined && !input.all_day) out.estimate_min = Math.round((e - s) / MIN);
      } else Object.assign(out, { start_at: null, end_at: null });
    }
    if (has("due_at") && out.due_at === undefined) {
      if (input.due_at !== null && !num(input.due_at)) throw bad("Muddat noto'g'ri");
      out.due_at = input.due_at;
      if (!has("start_at")) Object.assign(out, { start_at: null, end_at: null });
    }
    if (has("all_day")) out.all_day = input.all_day ? 1 : 0;
    if (has("estimate_min")) {
      if (input.estimate_min !== null && !(Number.isInteger(input.estimate_min) && input.estimate_min >= 0 && input.estimate_min <= 10080)) throw bad("Taxminiy vaqt daqiqada, 0–10080");
      out.estimate_min = input.estimate_min;
    }
    if (has("reminder")) { if (!(input.reminder in REMINDERS)) throw bad("Eslatma noto'g'ri"); out.reminder = input.reminder; }
    if (has("repeat_rule")) { if (!REPEATS.includes(input.repeat_rule)) throw bad("Takrorlanish noto'g'ri"); out.repeat_rule = input.repeat_rule; }
    if (out.due_at !== undefined && out.due_at !== base.due_at) Object.assign(out, { escalated: 0, reminded_at: null });
    return out;
  }

  async function createTask(actor, input = {}) {
    let parsed = null;
    if (input.text) parsed = parseQuick(input.text, await q("SELECT id, full_name, telegram_username FROM users WHERE active = 1"), now());
    const title = str(input.title ?? parsed?.title, "Sarlavha", 1, 300);
    const priority = input.priority ?? parsed?.priority ?? "none";
    if (!PRIORITIES.includes(priority)) throw bad("Ustuvorlik noto'g'ri");
    const assignee = await activeUser(input.assignee_id ?? parsed?.assigneeId ?? actor.id);
    const boardId = input.board_id ?? await defaultBoard(actor);
    if (!boardId || !(await one("SELECT id FROM boards WHERE id = ?", boardId))) throw bad("Doska topilmadi");
    const timing = normalizeTiming({
      due_at: parsed?.dueAt ?? null,
      ...(parsed?.estimateMin != null ? { estimate_min: parsed.estimateMin } : {}),
      ...pick(input, TIMING_KEYS),
    });
    const tags = cleanTags(input.tags ?? parsed?.tags ?? []);
    const checklist = (input.checklist ?? []).map(c => str(typeof c === "string" ? c : c?.text, "Qadam", 1, 300));
    const ts = now();

    const id = await db.transaction(async () => {
      const id = await insert(`INSERT INTO tasks (board_id, title, description, priority, assignee_id, creator_id, due_at, start_at, end_at, all_day,
                               estimate_min, reminder, repeat_rule, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        boardId, title, String(input.description ?? "").slice(0, 10000), priority, assignee.id, actor.id,
        timing.due_at ?? null, timing.start_at ?? null, timing.end_at ?? null, timing.all_day ?? 0,
        timing.estimate_min ?? null, timing.reminder ?? "ontime", timing.repeat_rule ?? "none", ts, ts);
      await setTags(id, tags);
      for (const [i, text] of checklist.entries()) await run("INSERT INTO checklist_items (task_id, text, position) VALUES (?,?,?)", id, text, i);
      await log(id, actor.id, "created", input.via ?? null);
      return id;
    });
    const t = await one("SELECT * FROM tasks WHERE id = ?", id);
    if (assignee.id !== actor.id) await notify(assignee.id, t, "task_assigned", `🆕 Sizga yangi vazifa (${actor.full_name}):\n${taskLine(t)}`);
    return getTask(actor, id);
  }

  /** Mini App'da yozayotganda ko'rsatish uchun: matndan nimalar tanilganini qaytaradi (hech narsa saqlamaydi) */
  async function previewTask(text) {
    const users = await q("SELECT id, full_name, telegram_username FROM users WHERE active = 1");
    const p = parseQuick(String(text ?? "").slice(0, 500), users, now());
    const assignee = p.assigneeId ? users.find(u => u.id === p.assigneeId) : null;
    return {
      title: p.title, priority: p.priority, tags: p.tags, estimate_min: p.estimateMin,
      assignee_id: assignee?.id ?? null, assignee_name: assignee?.full_name ?? null,
      due_at: p.dueAt, due_label: p.dueAt ? fmtDue({ due_at: p.dueAt }, now()) : null,
    };
  }

  async function updateTask(actor, id, patch = {}) {
    const t = await loadTask(actor, id, "edit");
    const f = {};
    const changes = [];
    if (patch.title !== undefined) { f.title = str(patch.title, "Sarlavha", 1, 300); if (f.title !== t.title) changes.push("sarlavha"); }
    if (patch.description !== undefined) { f.description = String(patch.description ?? "").slice(0, 10000); changes.push("tavsif"); }
    if (patch.priority !== undefined) {
      if (!PRIORITIES.includes(patch.priority)) throw bad("Ustuvorlik noto'g'ri");
      if (patch.priority !== t.priority) { f.priority = patch.priority; changes.push(`ustuvorlik: ${PRIORITY_NAMES[patch.priority]}`); }
    }
    if (patch.board_id !== undefined && patch.board_id !== t.board_id) {
      if (!(await one("SELECT id FROM boards WHERE id = ?", patch.board_id))) throw bad("Doska topilmadi");
      f.board_id = patch.board_id; f.column_id = null; changes.push("doska");
    }
    let newAssignee = null;
    if (patch.assignee_id !== undefined && patch.assignee_id !== t.assignee_id) {
      if (!(await canManage(actor, t))) throw forbidden("Mas'ulni faqat vazifani bergan xodim yoki bo'lim rahbari o'zgartira oladi");
      newAssignee = await activeUser(patch.assignee_id);
      f.assignee_id = newAssignee.id; changes.push(`mas'ul: ${newAssignee.full_name}`);
    }
    const timing = normalizeTiming(pick(patch, TIMING_KEYS), t);
    if (timing.due_at !== undefined && timing.due_at !== t.due_at) changes.push(`muddat: ${timing.due_at ? fmtDue({ ...t, ...timing }, now()) : "olib tashlandi"}`);
    Object.assign(f, timing);
    const tags = patch.tags !== undefined ? cleanTags(patch.tags) : null;

    await db.transaction(async () => {
      if (Object.keys(f).length) await setFields("tasks", id, { ...f, updated_at: now() });
      if (tags) { await setTags(id, tags); changes.push("teglar"); }
      if (changes.length) await log(id, actor.id, "updated", changes.join("; "));
    });
    const fresh = await one("SELECT * FROM tasks WHERE id = ?", id);
    if (newAssignee && newAssignee.id !== actor.id) await notify(newAssignee.id, fresh, "task_assigned", `🆕 Sizga vazifa topshirildi (${actor.full_name}):\n${taskLine(fresh)}`);
    if (patch.status !== undefined) return moveTask(actor, id, patch.status);
    return getTask(actor, id);
  }

  async function moveTask(actor, id, status, { system = false } = {}) {
    const t = system ? await one("SELECT * FROM tasks WHERE id = ?", id) : await loadTask(actor, id, "edit");
    if (!STATUSES.includes(status)) throw bad("Holat noto'g'ri");
    if (t.status === status) return system ? null : getTask(actor, id);
    const limit = WIP_LIMITS[status];
    if (limit && !system) {
      const n = await count("SELECT COUNT(*) AS n FROM tasks WHERE assignee_id = ? AND status = ? AND deleted_at IS NULL AND id <> ?", t.assignee_id, status, id);
      if (n >= limit) throw new HttpError(409, `${await name(t.assignee_id)}da "${STATUS_NAMES[status]}" holatida allaqachon ${n} ta vazifa bor (limit: ${limit}). Avval birini yakunlang.`);
    }
    const ts = now();
    const next = await db.transaction(async () => {
      await run("UPDATE tasks SET status = ?, column_id = NULL, completed_at = ?, updated_at = ? WHERE id = ?", status, status === "done" ? ts : null, ts, id);
      if (["done", "cancelled"].includes(status)) await stopTaskTimers(id);
      await log(id, system ? null : actor.id, "status", `${STATUS_NAMES[t.status]} → ${STATUS_NAMES[status]}${system ? " (avtomatik)" : ""}`);
      if (t.status === "done" && t.repeat_rule !== "none") await unspawnRepeat(t);
      return status === "done" && t.repeat_rule !== "none" && t.due_at ? spawnRepeat(t) : null;
    });
    const actorId = system ? null : actor.id;
    const tellCreator = t.creator_id !== actorId && t.creator_id !== t.assignee_id;
    if (tellCreator && status === "done") await notify(t.creator_id, t, "task_done", `✅ ${await name(t.assignee_id)} vazifani bajardi:\n«${t.title}»`);
    if (tellCreator && status === "review") await notify(t.creator_id, t, "task_review", `👀 Tekshirishingiz kerak (${await name(t.assignee_id)}):\n«${t.title}»`);
    if (tellCreator && status === "doing" && t.status === "new") await notify(t.creator_id, t, "task_accepted", `👍 ${await name(t.assignee_id)} vazifani qabul qildi:\n«${t.title}»`);
    if (system) return next;
    const res = await getTask(actor, id);
    if (next) res.next_task_id = next;
    return res;
  }

  /** Takrorlanuvchi vazifa bajarilganda keyingisini yaratish */
  async function spawnRepeat(t) {
    const shift = nextOccurrence(t.due_at, t.repeat_rule) - t.due_at;
    const ts = now();
    const nid = await insert(`INSERT INTO tasks (board_id, title, description, priority, assignee_id, creator_id, due_at, start_at, end_at, all_day,
                              estimate_min, reminder, repeat_rule, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      t.board_id, t.title, t.description, t.escalated ? "mid" : t.priority, t.assignee_id, t.creator_id, t.due_at + shift,
      t.start_at ? t.start_at + shift : null, t.end_at ? t.end_at + shift : null, t.all_day, t.estimate_min, t.reminder, t.repeat_rule, ts, ts);
    await run("INSERT INTO task_tags (task_id, tag) SELECT CAST(? AS INTEGER), tag FROM task_tags WHERE task_id = ?", nid, t.id);
    await run("INSERT INTO checklist_items (task_id, text, position) SELECT CAST(? AS INTEGER), text, position FROM checklist_items WHERE task_id = ?", nid, t.id);
    await log(nid, null, "created", `takrorlanuvchi vazifa (#${t.id} dan)`);
    return nid;
  }

  /** Bajarilgan takroriy vazifa qayta ochilsa — undan yaratilgan, hali tegilmagan keyingi nusxani olib tashlash (dublikat bo'lmasin) */
  async function unspawnRepeat(t) {
    const child = await one(`SELECT k.id FROM tasks k JOIN activity_log a ON a.task_id = k.id AND a.action = 'created' AND a.details = ?
                             WHERE k.deleted_at IS NULL AND k.status = 'new' AND k.updated_at = k.created_at ORDER BY k.id DESC LIMIT 1`,
      `takrorlanuvchi vazifa (#${t.id} dan)`);
    if (!child) return;
    await run("UPDATE tasks SET deleted_at = ? WHERE id = ?", now(), child.id);
    await log(child.id, null, "deleted", `#${t.id} qayta ochildi`);
  }

  async function postponeTask(actor, id) {
    const t = await loadTask(actor, id, "edit");
    const base = t.due_at ? localParts(t.due_at) : { h: 18, mi: 0 };
    const due = atDay(1, base.h, base.mi, now());
    const patch = t.start_at ? { start_at: t.start_at + (due - t.due_at), end_at: due } : { due_at: due };
    return updateTask(actor, id, patch);
  }

  async function deleteTask(actor, id) {
    await loadTask(actor, id, "manage");
    await run("UPDATE tasks SET deleted_at = ?, updated_at = ? WHERE id = ?", now(), now(), id);
    await stopTaskTimers(id);
    await log(id, actor.id, "deleted");
    return { ok: true };
  }

  /* ---------------- Checklist va izohlar ---------------- */
  async function addChecklist(actor, taskId, text) {
    await loadTask(actor, taskId, "edit");
    const pos = Number((await one("SELECT COALESCE(MAX(position), -1) + 1 AS p FROM checklist_items WHERE task_id = ?", taskId)).p);
    await run("INSERT INTO checklist_items (task_id, text, position) VALUES (?,?,?)", taskId, str(text, "Qadam", 1, 300), pos);
    return getTask(actor, taskId);
  }
  async function updateChecklist(actor, taskId, itemId, patch) {
    const t = await loadTask(actor, taskId, "edit");
    if (!(await one("SELECT id FROM checklist_items WHERE id = ? AND task_id = ?", itemId, taskId))) throw notFound("Qadam topilmadi");
    if (patch.text !== undefined) await run("UPDATE checklist_items SET text = ? WHERE id = ?", str(patch.text, "Qadam", 1, 300), itemId);
    if (patch.done !== undefined) await run("UPDATE checklist_items SET done = ? WHERE id = ?", patch.done ? 1 : 0, itemId);
    // Qoida: hamma qadam bajarilsa — vazifa "Tekshiruvda"ga o'tadi
    const c = await one("SELECT COUNT(*) AS total, COALESCE(SUM(done), 0) AS done FROM checklist_items WHERE task_id = ?", taskId);
    if (patch.done && Number(c.total) > 0 && Number(c.total) === Number(c.done) && ["new", "doing"].includes(t.status)) {
      await log(taskId, actor.id, "auto", "Checklist to'liq bajarildi");
      await moveTask(actor, taskId, "review", { system: true });
    }
    return getTask(actor, taskId);
  }
  async function deleteChecklist(actor, taskId, itemId) {
    await loadTask(actor, taskId, "edit");
    await run("DELETE FROM checklist_items WHERE id = ? AND task_id = ?", itemId, taskId);
    return getTask(actor, taskId);
  }
  async function addComment(actor, taskId, text) {
    const t = await loadTask(actor, taskId);
    const body = str(text, "Izoh", 1, 4000);
    await run("INSERT INTO comments (task_id, user_id, text, created_at) VALUES (?,?,?,?)", taskId, actor.id, body, now());
    await log(taskId, actor.id, "comment");
    for (const uid of new Set([t.assignee_id, t.creator_id])) {
      if (uid !== actor.id) await notify(uid, t, "comment", `💬 ${actor.full_name} izoh qoldirdi («${t.title}»):\n${body.slice(0, 300)}`);
    }
    return getTask(actor, taskId);
  }

  /* ---------------- Biriktirilgan fayllar ---------------- */
  const MAX_FILES_PER_TASK = 20;
  const cleanFileName = v => {
    const n = String(v ?? "").replace(/[\\/\u0000-\u001f\u007f"<>|:*?]+/g, " ").replace(/\s+/g, " ").trim().slice(-120);
    return n && !/^\.+$/.test(n) ? n : "fayl";
  };
  const cleanMime = v => (/^[a-z0-9.+-]+\/[a-z0-9.+-]+$/i.test(String(v ?? "")) ? String(v).toLowerCase() : "application/octet-stream");

  /** Faylni vazifaga biriktirish: vazifani ko'ra oladigan har bir xodim (izoh kabi) */
  async function addAttachment(actor, taskId, { name, mime, data }) {
    const t = await loadTask(actor, taskId);
    const buf = Buffer.isBuffer(data) ? data : Buffer.from(data ?? []);
    if (!buf.length) throw bad("Fayl bo'sh");
    if (buf.length > MAX_FILE_BYTES) throw new HttpError(413, `Fayl hajmi ${Math.round(MAX_FILE_BYTES / 1024 / 1024)} MB dan oshmasin`);
    if (await count("SELECT COUNT(*) AS n FROM attachments WHERE task_id = ?", taskId) >= MAX_FILES_PER_TASK) throw bad(`Bitta vazifaga ko'pi bilan ${MAX_FILES_PER_TASK} ta fayl`);
    const fileName = cleanFileName(name), type = cleanMime(mime);
    const ext = (fileName.match(/\.[a-z0-9]{1,8}$/i)?.[0] ?? "").toLowerCase();
    const saved = await storage.put(`${taskId}/${randomBytes(8).toString("hex")}${ext}`, buf, type);
    try {
      await insert("INSERT INTO attachments (task_id, user_id, name, mime, size, storage, blob_url, data, created_at) VALUES (?,?,?,?,?,?,?,?,?)",
        taskId, actor.id, fileName, type, buf.length, saved.storage, saved.blob_url, saved.data, now());
    } catch (e) {
      await storage.remove(saved);
      throw e;
    }
    await log(taskId, actor.id, "file", `📎 ${fileName}`);
    for (const uid of new Set([t.assignee_id, t.creator_id])) {
      if (uid !== actor.id) await notify(uid, t, "file", `📎 ${actor.full_name} fayl biriktirdi («${t.title}»): ${fileName}`);
    }
    return getTask(actor, taskId);
  }

  /** Faylni yuklab olish uchun: { id, name, mime, size, data: Buffer }. withData=false — faqat ruxsatni tekshirish */
  async function readAttachment(actor, taskId, fileId, { withData = true } = {}) {
    await loadTask(actor, taskId);
    const f = await one("SELECT id FROM attachments WHERE id = ? AND task_id = ?", fileId, taskId);
    if (!f) throw notFound("Fayl topilmadi");
    return withData ? readAttachmentById(fileId) : { id: fileId };
  }
  /** Imzolangan havola orqali (ruxsat havola berilganda tekshirilgan) */
  async function readAttachmentById(fileId) {
    const f = await one("SELECT f.* FROM attachments f JOIN tasks t ON t.id = f.task_id AND t.deleted_at IS NULL WHERE f.id = ?", fileId);
    if (!f) throw notFound("Fayl topilmadi");
    const data = await storage.read(f);
    if (!data) throw notFound("Fayl saqlangan joydan topilmadi");
    return { id: f.id, name: f.name, mime: f.mime, size: f.size, data };
  }

  async function deleteAttachment(actor, taskId, fileId) {
    const t = await loadTask(actor, taskId);
    const f = await one("SELECT id, user_id, name, storage, blob_url FROM attachments WHERE id = ? AND task_id = ?", fileId, taskId);
    if (!f) throw notFound("Fayl topilmadi");
    if (f.user_id !== actor.id && !(await canManage(actor, t))) throw forbidden("Faylni faqat yuklagan xodim yoki vazifani bergan xodim o'chira oladi");
    await run("DELETE FROM attachments WHERE id = ?", fileId);
    await storage.remove(f);
    await log(taskId, actor.id, "file", `📎 o'chirildi: ${f.name}`);
    return getTask(actor, taskId);
  }

  /* ---------------- Vaqt hisobi (taymer) ---------------- */
  // Har bir xodimda bir vaqtda faqat bitta taymer yoqiq bo'ladi (baza ham shuni kafolatlaydi: idx_time_running)
  const TIMER_MAX = 12 * HOUR; // unutilgan taymer shundan keyin avtomatik to'xtaydi
  const runningOf = userId => one(`SELECT e.*, t.title FROM time_entries e JOIN tasks t ON t.id = e.task_id WHERE e.user_id = ? AND e.ended_at IS NULL`, userId);

  async function closeEntry(e, endAt, note = "") {
    const { changes } = await run("UPDATE time_entries SET ended_at = ? WHERE id = ? AND ended_at IS NULL", endAt, e.id);
    if (changes) await log(e.task_id, e.user_id, "time", `⏱ ${fmtMin(Math.max(1, Math.round((endAt - e.started_at) / MIN)))}${note}`);
    return changes === 1;
  }
  async function stopTaskTimers(taskId) {
    for (const e of await q("SELECT * FROM time_entries WHERE task_id = ? AND ended_at IS NULL", taskId)) await closeEntry(e, now());
  }

  /** Joriy taymer (yo'q bo'lsa null) */
  async function currentTimer(actor) {
    const e = await runningOf(actor.id);
    return e ? { id: e.id, task_id: e.task_id, title: e.title, started_at: e.started_at } : null;
  }

  async function startTimer(actor, taskId) {
    const t = await loadTask(actor, taskId, "edit");
    if (["done", "cancelled"].includes(t.status)) throw bad("Yakunlangan vazifaga vaqt yozib bo'lmaydi");
    const cur = await runningOf(actor.id);
    if (cur?.task_id === taskId) return getTask(actor, taskId);
    try {
      await db.transaction(async () => {
        if (cur) await closeEntry(cur, now());
        await insert("INSERT INTO time_entries (task_id, user_id, started_at, created_at) VALUES (?,?,?,?)", taskId, actor.id, now(), now());
      });
    } catch (e) {
      if (/UNIQUE|duplicate key/i.test(e.message)) throw new HttpError(409, "Taymer allaqachon yoqilgan. Sahifani yangilang.");
      throw e;
    }
    // Ishni boshladi — "Yangi" vazifa "Jarayonda"ga o'tadi (limit to'lgan bo'lsa ham taymer ishlayveradi)
    if (t.status === "new") await moveTask(actor, taskId, "doing").catch(e => { if (!(e instanceof HttpError)) throw e; });
    const res = await getTask(actor, taskId);
    if (cur) res.stopped_task_id = cur.task_id;
    return res;
  }

  async function stopTimer(actor) {
    const cur = await runningOf(actor.id);
    if (!cur) return { stopped: null };
    await closeEntry(cur, now());
    return { stopped: { task_id: cur.task_id, title: cur.title, minutes: Math.round((now() - cur.started_at) / MIN) } };
  }

  /** Qo'lda vaqt qo'shish (taymerni yoqishni unutgan bo'lsa) */
  async function addTime(actor, taskId, minutes) {
    await loadTask(actor, taskId, "edit");
    if (!(Number.isInteger(minutes) && minutes >= 1 && minutes <= 1440)) throw bad("Vaqt daqiqada, 1–1440");
    const end = now();
    await insert("INSERT INTO time_entries (task_id, user_id, started_at, ended_at, manual, created_at) VALUES (?,?,?,?,1,?)", taskId, actor.id, end - minutes * MIN, end, end);
    await log(taskId, actor.id, "time", `⏱ ${fmtMin(minutes)} (qo'lda)`);
    return getTask(actor, taskId);
  }

  async function deleteTime(actor, taskId, entryId) {
    const t = await loadTask(actor, taskId);
    const e = await one("SELECT * FROM time_entries WHERE id = ? AND task_id = ?", entryId, taskId);
    if (!e) throw notFound("Yozuv topilmadi");
    if (e.user_id !== actor.id && !(await canManage(actor, t))) throw forbidden("Faqat o'zingizning yozuvingizni o'chira olasiz");
    await run("DELETE FROM time_entries WHERE id = ?", entryId);
    await log(taskId, actor.id, "time", `⏱ yozuv o'chirildi (${fmtMin(Math.max(1, Math.round(((e.ended_at ?? now()) - e.started_at) / MIN)))})`);
    return getTask(actor, taskId);
  }

  /** Unutilgan taymerlar: 12 soatdan oshsa, 12 soat bilan yopiladi va xodimga xabar beriladi */
  async function runStaleTimers() {
    const rows = await q("SELECT e.*, t.title, t.status FROM time_entries e JOIN tasks t ON t.id = e.task_id WHERE e.ended_at IS NULL AND e.started_at < ?", now() - TIMER_MAX);
    let n = 0;
    for (const e of rows) {
      if (!(await closeEntry(e, e.started_at + TIMER_MAX, " (avtomatik to'xtatildi)"))) continue;
      await notify(e.user_id, { id: e.task_id, title: e.title, status: e.status }, "timer_stale",
        `⏱ Taymer 12 soatdan beri yoqiq edi — avtomatik to'xtatildi:\n«${e.title}»\nKerak bo'lsa, vaqtni vazifa oynasida to'g'rilang.`);
      n++;
    }
    return n;
  }

  /* ---------------- Rejalashtirilgan ishlar ---------------- */
  /** Muddati o'tgan vazifalar: ustuvorlik "Dolzarb"ga ko'tariladi, mas'ul va bergan xodimga xabar */
  async function runOverdue() {
    const rows = await q(`SELECT * FROM tasks t WHERE deleted_at IS NULL AND ${ACTIVE} AND due_at IS NOT NULL AND due_at < ? AND escalated = 0`, now());
    for (const t of rows) {
      // Shart takrorlanadi: bir vaqtda ishlagan ikkita cron bir vazifani ikki marta xabar qilmasin
      const { changes } = await run("UPDATE tasks SET escalated = 1, priority = 'high', updated_at = ? WHERE id = ? AND escalated = 0", now(), t.id);
      if (!changes) continue;
      await log(t.id, null, "auto", t.priority === "high" ? "Muddat o'tdi" : "Muddat o'tdi — ustuvorlik \"Dolzarb\"ga ko'tarildi");
      await notify(t.assignee_id, t, "overdue", `⏰ Muddat o'tdi:\n«${t.title}»\nIloji boricha tezroq yakunlang yoki muddatni yangilang.`);
      if (t.creator_id !== t.assignee_id) await notify(t.creator_id, t, "overdue", `⏰ ${await name(t.assignee_id)}dagi vazifa muddati o'tdi:\n«${t.title}»`);
    }
    return rows.length;
  }

  /** Muddatdan oldingi eslatmalar */
  async function runReminders() {
    const rows = await q(`SELECT * FROM tasks t WHERE deleted_at IS NULL AND ${ACTIVE} AND due_at IS NOT NULL AND reminder <> 'none' AND reminded_at IS NULL AND due_at > ?`, now() - 5 * MIN);
    let n = 0;
    for (const t of rows) {
      const off = REMINDERS[t.reminder];
      if (t.due_at - off > now()) continue;
      const { changes } = await run("UPDATE tasks SET reminded_at = ? WHERE id = ? AND reminded_at IS NULL", now(), t.id);
      if (!changes) continue;
      await notify(t.assignee_id, t, "reminder", `🔔 Eslatma: ${off ? "muddat yaqinlashdi" : "vazifa vaqti keldi"}\n${taskLine(t)}`);
      n++;
    }
    return n;
  }

  /** Ertalabki hisobot: har bir xodimga bugungi va kechikkan vazifalari */
  async function dailyDigest() {
    const users = await q("SELECT * FROM users WHERE active = 1 AND telegram_id IS NOT NULL");
    const today = startOfDay(now());
    let sent = 0;
    for (const u of users) {
      const todays = await q(`SELECT * FROM tasks t WHERE deleted_at IS NULL AND ${ACTIVE} AND assignee_id = ? AND due_at >= ? AND due_at < ? ORDER BY due_at`, u.id, today, today + DAY);
      const late = await count(`SELECT COUNT(*) AS n FROM tasks t WHERE deleted_at IS NULL AND ${ACTIVE} AND assignee_id = ? AND due_at < ?`, u.id, now());
      if (!todays.length && !late) continue;
      const lines = todays.slice(0, 10).map((t, i) => `${i + 1}. ${t.title} — ${fmtDue(t, now()).replace("Bugun, ", "")}`);
      await notify(u.id, null, "digest", `☀️ Xayrli tong, ${u.full_name.split(" ")[0]}!\nBugun: ${todays.length} ta vazifa${late ? `, kechikkan: ${late} ta` : ""}.${lines.length ? "\n\n" + lines.join("\n") : ""}`);
      sent++;
    }
    return sent;
  }

  /** Navbat: `key` bo'yicha oxirgi ishga tushishdan minGap o'tgan bo'lsa true (bir vaqtda faqat bitta chaqiruv yutadi) */
  async function claimInterval(key, minGap) {
    const ts = Math.trunc(now());
    const { changes } = await run(
      "INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value WHERE CAST(meta.value AS BIGINT) <= ?",
      key, String(ts), ts - minGap);
    return changes === 1;
  }
  /** Avtomatik tekshiruv navbati (daqiqasiga bir martadan ko'p emas) */
  const claimTick = (minGap = MIN) => claimInterval("last_tick", minGap);

  /** Rejalashtiruvchi bir qadami: eslatmalar, kechikishlar va (kuniga bir marta) ertalabki hisobot */
  async function tick({ digestHour = 8 } = {}) {
    const res = { reminders: await runReminders(), overdue: await runOverdue(), timers: await runStaleTimers(), digest: 0 };
    const today = String(startOfDay(now()));
    if (localParts(now()).h >= digestHour) {
      // Atomar: faqat bitta chaqiruv kunlik hisobotni yuboradi
      const { changes } = await run(
        "INSERT INTO meta (key, value) VALUES ('last_digest_day', ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value WHERE meta.value <> excluded.value",
        today);
      if (changes) res.digest = await dailyDigest();
    }
    return res;
  }

  /* ---------------- Hisobot ---------------- */
  async function summary(actor, { from, to } = {}) {
    if (actor.role === "staff") throw forbidden("Hisobotlar rahbar va admin uchun");
    const f = num(from) ? Math.trunc(from) : startOfDay(now()) - 30 * DAY, t = num(to) ? Math.trunc(to) : now();
    const depFilter = actor.role === "manager" ? "AND b.department_id = ?" : "";
    const params = actor.role === "manager" ? [actor.department_id ?? -1] : [];
    // f, t va now() — tekshirilgan butun sonlar, shuning uchun SQL ichiga to'g'ridan-to'g'ri qo'yiladi
    const inRange = `t.status = 'done' AND t.completed_at BETWEEN ${f} AND ${t}`;
    const rows = await q(`
      SELECT u.id AS user_id, u.full_name,
        SUM(CASE WHEN ${inRange} THEN 1 ELSE 0 END) AS done,
        SUM(CASE WHEN ${inRange} AND t.due_at IS NOT NULL AND t.completed_at <= t.due_at THEN 1 ELSE 0 END) AS done_on_time,
        SUM(CASE WHEN ${inRange} AND t.due_at IS NOT NULL THEN 1 ELSE 0 END) AS done_with_due,
        SUM(CASE WHEN ${ACTIVE} THEN 1 ELSE 0 END) AS open,
        SUM(CASE WHEN ${ACTIVE} AND t.due_at < ${Math.trunc(now())} THEN 1 ELSE 0 END) AS late,
        SUM(CASE WHEN ${inRange} THEN COALESCE(t.estimate_min, 0) ELSE 0 END) AS done_estimate_min
      FROM users u JOIN tasks t ON t.assignee_id = u.id AND t.deleted_at IS NULL JOIN boards b ON b.id = t.board_id
      WHERE 1=1 ${depFilter} GROUP BY u.id, u.full_name ORDER BY u.full_name`, ...params);
    // Sarflangan vaqt: davr ichida boshlangan yozuvlar (yoqiq taymer — hozirgacha)
    const spent = await q(`
      SELECT u.id AS user_id, u.full_name, SUM(COALESCE(e.ended_at, ${Math.trunc(now())}) - e.started_at) AS ms
      FROM time_entries e JOIN users u ON u.id = e.user_id JOIN tasks t ON t.id = e.task_id AND t.deleted_at IS NULL JOIN boards b ON b.id = t.board_id
      WHERE e.started_at BETWEEN ${f} AND ${t} ${depFilter} GROUP BY u.id, u.full_name`, ...params);
    const byUser = new Map(rows.map(r => [r.user_id, r]));
    for (const s of spent) {
      if (!byUser.has(s.user_id)) byUser.set(s.user_id, { user_id: s.user_id, full_name: s.full_name, done: 0, done_on_time: 0, done_with_due: 0, open: 0, late: 0, done_estimate_min: 0 });
      byUser.get(s.user_id).spent_min = Math.floor(Number(s.ms) / MIN);
    }
    return [...byUser.values()].sort((a, b) => a.full_name.localeCompare(b.full_name))
      .map(r => ({ ...r, spent_min: r.spent_min ?? 0, on_time_pct: r.done_with_due ? Math.round(r.done_on_time / r.done_with_due * 100) : null }));
  }

  /* ---------------- Kompyuterdan kirish: bot orqali tasdiqlash ---------------- */
  // meta: key = "login:<kod>", value = "<yaratilgan vaqt>:<tasdiqlagan user id yoki bo'sh>"
  const LOGIN_TTL = 5 * MIN;
  const loginRow = async code => {
    if (!/^[0-9a-f]{24}$/.test(String(code))) return null;
    const r = await one("SELECT value FROM meta WHERE key = ?", `login:${code}`);
    if (!r) return null;
    const [created, uid] = r.value.split(":");
    // uid: bo'sh — kutilmoqda, "0" — Telegram akkaunti tizimda topilmadi, aks holda — tasdiqlagan xodim
    return { value: r.value, created: Number(created), denied: uid === "0", userId: uid && uid !== "0" ? Number(uid) : null, expired: now() - Number(created) > LOGIN_TTL };
  };
  async function createLogin() {
    for (const r of await q("SELECT key, value FROM meta WHERE key LIKE 'login:%'"))
      if (now() - Number(r.value.split(":")[0]) > LOGIN_TTL) await run("DELETE FROM meta WHERE key = ?", r.key);
    const code = randomBytes(12).toString("hex");
    await run("INSERT INTO meta (key, value) VALUES (?, ?)", `login:${code}`, `${now()}:`);
    return { code, expires_at: now() + LOGIN_TTL };
  }
  /** "pending" | "approved" | "expired" */
  async function loginStatus(code) {
    const r = await loginRow(code);
    return !r || r.expired || r.denied ? "expired" : r.userId ? "approved" : "pending";
  }
  /** Havolani ochgan Telegram akkaunti hech bir xodimga bog'lanmagan — sahifa kutib qolmasin */
  async function denyLogin(code) {
    const r = await loginRow(code);
    if (!r || r.expired || r.userId || r.denied) return false;
    await run("UPDATE meta SET value = ? WHERE key = ? AND value = ?", `${r.created}:0`, `login:${code}`, r.value);
    return true;
  }
  async function approveLogin(code, user, ok = true) {
    const r = await loginRow(code);
    if (!r || r.expired || r.userId || r.denied) return false;
    if (!ok) { await run("DELETE FROM meta WHERE key = ?", `login:${code}`); return true; }
    const { changes } = await run("UPDATE meta SET value = ? WHERE key = ? AND value = ?", `${r.created}:${user.id}`, `login:${code}`, r.value);
    return changes === 1;
  }
  /** Sahifa so'raydi: tasdiqlangan bo'lsa — foydalanuvchi (kod bir marta ishlaydi) */
  async function claimLogin(code) {
    const r = await loginRow(code);
    if (!r || r.expired) { if (r) await run("DELETE FROM meta WHERE key = ?", `login:${code}`); return { status: "expired" }; }
    if (r.denied) { await run("DELETE FROM meta WHERE key = ?", `login:${code}`); return { status: "unknown" }; }
    if (!r.userId) return { status: "pending" };
    const { changes } = await run("DELETE FROM meta WHERE key = ? AND value = ?", `login:${code}`, r.value);
    const user = changes === 1 ? await getUser(r.userId) : null;
    return user && user.active ? { status: "ok", user } : { status: "expired" };
  }

  /* ---------------- ITLINE platformasi (ERP) bilan integratsiya ---------------- */
  // Rollar: Direktor va tizim administratori — admin; o'quv bo'limi rahbari — bo'lim rahbari; qolganlar — xodim.
  // Rol va bo'lim faqat xodim birinchi marta qo'shilganda beriladi: keyin vazifalar tizimida qo'lda o'zgartirilishi mumkin.
  const ERP_ROLES = { super_admin: "admin", sysadmin: "admin", academic_head: "manager" };
  const erpDeptName = u => ["teacher", "academic_head"].includes(u.role) || u.department === "teachers" ? "O'quv bo'limi" : "Administratsiya";

  async function departmentByName(depName) {
    const d = await one("SELECT id FROM departments WHERE lower(name) = lower(?) ORDER BY id LIMIT 1", depName);
    if (d) return d.id;
    const id = await insert("INSERT INTO departments (name) VALUES (?)", depName);
    await insert("INSERT INTO boards (name, department_id, created_at) VALUES (?,?,?)", depName, id, now());
    return id;
  }

  /** Platformadan kelgan xodimlar ro'yxatini qo'llash. Qaytaradi: { created, updated, linked, deactivated } */
  async function syncErpRoster(roster) {
    const res = { created: 0, updated: 0, linked: 0, deactivated: 0 };
    const seen = new Set();
    for (const u of roster?.users ?? []) {
      const erpId = Number(u?.id);
      const fullName = typeof u?.full_name === "string" ? u.full_name.trim().slice(0, 120) : "";
      if (!Number.isInteger(erpId) || erpId <= 0 || fullName.length < 2) continue;
      seen.add(erpId);
      const active = u.active !== false;
      const position = typeof u.position === "string" && u.position.trim() ? u.position.trim().slice(0, 120) : null;
      let row = await one("SELECT * FROM users WHERE erp_id = ?", erpId);
      if (!row) {
        // Birinchi sinxronlash: vazifalar tizimida oldindan qo'shilgan xodim — ism-familiyasi aynan bir xil va yagona bo'lsa bog'lanadi
        const same = await q("SELECT * FROM users WHERE erp_id IS NULL AND lower(full_name) = lower(?)", fullName);
        if (same.length === 1) {
          row = same[0];
          await run("UPDATE users SET erp_id = ? WHERE id = ?", erpId, row.id);
          res.linked++;
        }
      }
      if (row) {
        const f = {};
        if (row.full_name !== fullName) f.full_name = fullName;
        if (position && row.position !== position) f.position = position;
        if (!!row.active !== active) { f.active = active ? 1 : 0; if (!active) res.deactivated++; }
        if (Object.keys(f).length) { await setFields("users", row.id, f); res.updated++; }
        continue;
      }
      if (!active) continue;
      const n = await count("SELECT COUNT(*) AS n FROM users");
      await insert(`INSERT INTO users (full_name, position, role, department_id, invite_code, color, erp_id, created_at) VALUES (?,?,?,?,?,?,?,?)`,
        fullName, position, ERP_ROLES[u.role] ?? "staff", await departmentByName(erpDeptName(u)),
        randomBytes(4).toString("hex"), COLORS[n % COLORS.length], erpId, now());
      res.created++;
    }
    // Platformada o'chirilgan (ro'yxatda yo'q) xodimlar nofaol qilinadi; vazifalari va tarixi saqlanadi
    if (roster?.users?.length) {
      for (const r of await q("SELECT id, erp_id FROM users WHERE erp_id IS NOT NULL AND active = 1")) {
        if (!seen.has(Number(r.erp_id))) { await run("UPDATE users SET active = 0 WHERE id = ?", r.id); res.deactivated++; }
      }
    }
    await run("INSERT INTO meta (key, value) VALUES ('erp_last_sync', ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value", JSON.stringify({ at: now(), ...res }));
    return res;
  }

  const userByErp = erpId => one("SELECT * FROM users WHERE erp_id = ? AND active = 1", Number(erpId));

  /** Parolsiz kirish kaliti bir martagina ishlaydi */
  async function claimErpJti(jti, expSec) {
    for (const r of await q("SELECT key, value FROM meta WHERE key LIKE 'erp_jti:%'")) if (Number(r.value) < now()) await run("DELETE FROM meta WHERE key = ?", r.key);
    const { changes } = await run("INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT (key) DO NOTHING", `erp_jti:${String(jti).slice(0, 80)}`, String(expSec * 1000 + 5 * MIN));
    return changes === 1;
  }

  async function erpStatus() {
    const r = await one("SELECT value FROM meta WHERE key = 'erp_last_sync'");
    let last = null; try { last = r ? JSON.parse(r.value) : null; } catch { /* eski yozuv */ }
    return { last_sync: last, linked: await count("SELECT COUNT(*) AS n FROM users WHERE erp_id IS NOT NULL AND active = 1") };
  }

  /**
   * Vazifalar tizimida avvaldan bor xodimni (Telegram'i ulangan, vazifalari bor) platformadan kelgan yozuv bilan birlashtirish.
   * Platforma yozuvidagi vazifalar va tarix shu xodimga o'tadi, platforma yozuvi esa nofaol bo'ladi.
   */
  async function linkErp(actor, id, fromId) {
    if (actor.role !== "admin") throw forbidden("Faqat admin");
    const target = await getUser(id), src = await getUser(fromId);
    if (!target || !src) throw notFound("Xodim topilmadi");
    if (target.erp_id != null) throw bad("Bu xodim allaqachon ITLINE platformasiga bog'langan");
    if (src.erp_id == null || src.id === target.id) throw bad("Platformadan kelgan xodimni tanlang");
    await db.transaction(async () => {
      const erpId = src.erp_id;
      await run("UPDATE users SET erp_id = NULL, active = 0 WHERE id = ?", src.id);
      await run("UPDATE users SET erp_id = ?, active = 1 WHERE id = ?", erpId, target.id);
      for (const [table, col] of [["tasks", "assignee_id"], ["tasks", "creator_id"], ["comments", "user_id"], ["activity_log", "user_id"], ["notifications", "user_id"], ["attachments", "user_id"]])
        await run(`UPDATE ${table} SET ${col} = ? WHERE ${col} = ?`, target.id, src.id);
      // Taymer: bir xodimda bitta yoqiq taymer qoidasi buzilmasin
      await run("UPDATE time_entries SET ended_at = ? WHERE user_id = ? AND ended_at IS NULL", now(), src.id);
      await run("UPDATE time_entries SET user_id = ? WHERE user_id = ?", target.id, src.id);
    });
    return publicUser(await getUser(target.id));
  }

  /* ---------------- Boshlang'ich sozlash ---------------- */
  /** Bo'sh bazaga: filial, bo'limlar, doskalar va bitta admin (Direktor). Taklif kodini qaytaradi. */
  async function bootstrap({ adminName = "Direktor" } = {}) {
    if (await count("SELECT COUNT(*) AS n FROM users")) return null;
    return db.transaction(async () => {
      const ts = now();
      const branch = await insert("INSERT INTO branches (name, address, radius_m) VALUES (?,?,?)", "IT-Line — Bosh filial", "Toshkent", 300);
      const deps = {};
      for (const [k, n, color] of [["edu", "O'quv bo'limi", "#6366f1"], ["mkt", "Marketing", "#ec4899"], ["adm", "Administratsiya", "#14b8a6"]]) {
        deps[k] = await insert("INSERT INTO departments (name, branch_id) VALUES (?,?)", n, branch);
        await insert("INSERT INTO boards (name, department_id, color, created_at) VALUES (?,?,?,?)", n, deps[k], color, ts);
      }
      const invite = randomBytes(4).toString("hex");
      const id = await insert("INSERT INTO users (full_name, role, department_id, position, color, invite_code, created_at) VALUES (?,?,?,?,?,?,?)",
        adminName, "admin", deps.adm, "Direktor", "#14b8a6", invite, ts);
      return { admin_id: id, invite_code: invite, departments: deps };
    });
  }

  /* ---------------- Yordamchilar ---------------- */
  async function setTags(id, tags) {
    await run("DELETE FROM task_tags WHERE task_id = ?", id);
    for (const g of tags) await run("INSERT INTO task_tags (task_id, tag) VALUES (?,?) ON CONFLICT DO NOTHING", id, g);
  }
  async function setFields(table, id, f) {
    const keys = Object.keys(f);
    if (!keys.length) return;
    await run(`UPDATE ${table} SET ${keys.map(k => `${k} = ?`).join(", ")} WHERE id = ?`, ...keys.map(k => f[k] ?? null), id);
  }

  return {
    // users
    getUser, publicUser, listUsers, createUser, updateUser, resetInvite, linkTelegram, userByTelegram,
    // boards
    listBoards, createBoard, listDepartments,
    createColumn, updateColumn, deleteColumn, reorderColumns, moveToColumn,
    // tasks
    listTasks, counts, getTask, createTask, previewTask, updateTask, moveTask, postponeTask, deleteTask,
    addChecklist, updateChecklist, deleteChecklist, addComment,
    addAttachment, readAttachment, readAttachmentById, deleteAttachment, storageKind: storage.kind,
    // time tracking
    currentTimer, startTimer, stopTimer, addTime, deleteTime, runStaleTimers,
    // notifications
    listNotifications, markNotificationsRead,
    // jobs
    runOverdue, runReminders, dailyDigest, tick, claimTick, claimInterval, summary, bootstrap,
    syncErpRoster, userByErp, claimErpJti, erpStatus, linkErp,
    createLogin, loginStatus, approveLogin, denyLogin, claimLogin,
    requestJoin, getJoin, approveJoin, rejectJoin, listJoins,
    now,
  };
}

/* ---------------- Umumiy yordamchilar ---------------- */
export function nextOccurrence(ts, rule) {
  const p = localParts(ts);
  switch (rule) {
    case "daily": return ts + DAY;
    case "weekly": return ts + 7 * DAY;
    case "weekdays": { const add = p.wd === 5 ? 3 : p.wd === 6 ? 2 : 1; return ts + add * DAY; }
    case "monthly": {
      const off = ts - Date.UTC(p.y, p.mo, p.d, p.h, p.mi); // vaqt zonasi siljishi
      const lastDay = new Date(Date.UTC(p.y, p.mo + 2, 0)).getUTCDate();
      return Date.UTC(p.y, p.mo + 1, Math.min(p.d, lastDay), p.h, p.mi) + off;
    }
    default: return ts;
  }
}
function str(v, label, min, max) {
  if (typeof v !== "string") throw bad(`${label} kiritilmagan`);
  const s = v.trim();
  if (s.length < min) throw bad(`${label} kiritilmagan`);
  if (s.length > max) throw bad(`${label} juda uzun (ko'pi bilan ${max} belgi)`);
  return s;
}
const num = v => typeof v === "number" && Number.isFinite(v);
const pick = (o, keys) => Object.fromEntries(keys.filter(k => o[k] !== undefined).map(k => [k, o[k]]));
function cleanTags(tags) {
  if (!Array.isArray(tags)) throw bad("Teglar ro'yxat bo'lishi kerak");
  return [...new Set(tags.map(t => String(t).trim().replace(/^#/, "").toLowerCase()).filter(Boolean))].slice(0, 20).map(t => t.slice(0, 40));
}
