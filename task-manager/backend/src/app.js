// REST API (Express), Telegram webhook, cron va bir martalik sozlash sahifasi
import express from "express";
import { createHmac, timingSafeEqual } from "node:crypto";
import { HttpError } from "./service.js";
import { verifyInitData, signToken, verifyToken } from "./auth.js";
import { BOT_COMMANDS } from "./bot.js";
import { verifyErpToken, fetchRoster } from "./erp.js";
import { MAX_FILE_BYTES } from "./storage.js";

/** Webhook maxfiy kaliti bot tokenidan hosil qilinadi — alohida sozlama shart emas */
export const webhookSecretFor = botToken => createHmac("sha256", botToken).update("itline-webhook").digest("hex").slice(0, 48);

export function createApp({
  svc, sessionSecret, botToken = "", tg = null, bot = null, cronSecret = "", publicUrl = "",
  allowDevLogin = false, corsOrigin = "*", staticDir = null, digestHour = 8, webAppUrl = "", autoTick = false,
  erp = { enabled: false }, fetchImpl = globalThis.fetch,
}) {
  if (!sessionSecret || sessionSecret.length < 16) throw new Error("SESSION_SECRET kamida 16 belgidan iborat bo'lishi kerak");
  const app = express();
  app.disable("x-powered-by");
  app.set("trust proxy", true);
  app.use(express.json({ limit: "200kb" }));
  app.use((req, res, next) => {
    res.set("Access-Control-Allow-Origin", corsOrigin);
    res.set("Access-Control-Allow-Headers", "content-type, authorization");
    res.set("Access-Control-Allow-Methods", "GET, POST, PATCH, DELETE, OPTIONS");
    if (req.method === "OPTIONS") return res.sendStatus(204);
    next();
  });
  // ITLINE platformasidan xodimlar ro'yxati: soatiga bir marta (avtomatik tekshiruv yoki cron bilan)
  const erpSync = async () => svc.syncErpRoster(await fetchRoster(erp, fetchImpl));
  const maybeErpSync = async () => {
    if (erp.enabled && await svc.claimInterval("erp_sync_tick", 60 * 60_000)) return erpSync().catch(e => { console.error("ITLINE sinxronlash xatosi:", e.message); return null; });
    return null;
  };
  const fullTick = async () => {
    const res = await svc.tick({ digestHour });
    const synced = await maybeErpSync();
    return synced ? { ...res, erp: synced } : res;
  };

  // Avtomatik tekshiruv: har qanday so'rov kelganda, oxirgisidan 1 daqiqa o'tgan bo'lsa — eslatmalar va kechikishlar.
  // Javobni kutdirmaydi; Vercel'da waitUntil orqali funksiya tekshiruv tugaguncha yashaydi.
  if (autoTick) app.use("/api", (req, res, next) => {
    if (!req.path.startsWith("/cron/")) {
      const job = svc.claimTick().then(won => won && fullTick()).catch(e => console.error("Avtomatik tekshiruv xatosi:", e));
      globalThis[Symbol.for("@vercel/request-context")]?.get?.()?.waitUntil?.(job);
    }
    next();
  });
  const baseUrl = req => publicUrl || `https://${req.get("x-forwarded-host") ?? req.get("host")}`;
  const secretOk = (given, expected) => {
    if (!expected || typeof given !== "string") return false;
    const a = Buffer.from(given), b = Buffer.from(expected);
    return a.length === b.length && timingSafeEqual(a, b);
  };
  // Cron va sozlash: "Authorization: Bearer <CRON_SECRET>" (Vercel Cron shunday yuboradi) yoki ?key=<CRON_SECRET>
  const requireCron = (req, res, next) => {
    if (!cronSecret) throw new HttpError(503, "CRON_SECRET sozlanmagan");
    const given = (req.get("authorization") ?? "").replace(/^Bearer\s+/i, "") || String(req.query.key ?? "");
    if (!secretOk(given, cronSecret)) throw new HttpError(401, "Kalit noto'g'ri");
    next();
  };

  // Bot nomi (taklif havolalari uchun) — bir marta so'raladi
  let botUsername = null;
  const getBotUsername = async () => {
    if (botUsername || !tg) return botUsername;
    try { botUsername = (await tg("getMe")).username; } catch { /* bot vaqtincha javob bermasa — havolasiz ishlaymiz */ }
    return botUsername;
  };

  /* ---------- Kirish ---------- */
  const issue = user => ({ token: signToken({ uid: user.id }, sessionSecret), user: svc.publicUser(user) });

  app.post("/api/auth/telegram", async (req, res) => {
    const tgUser = verifyInitData(req.body?.initData, botToken);
    if (!tgUser) throw new HttpError(401, "Telegram ma'lumotlari tasdiqlanmadi");
    const user = await svc.linkTelegram(tgUser, req.body?.invite ?? null);
    if (!user) throw new HttpError(403, "Siz hali tizimga qo'shilmagansiz. Admin bilan bog'laning.");
    res.json(issue(user));
  });

  // Kompyuterdan kirish: sahifa kod oladi → foydalanuvchi botda tasdiqlaydi → sahifa token oladi
  app.post("/api/auth/bot", async (req, res) => {
    const bot = await getBotUsername();
    if (!bot) throw new HttpError(503, "Telegram bot ulanmagan");
    const { code, expires_at } = await svc.createLogin();
    res.json({ code, expires_at, url: `https://t.me/${bot}?start=login_${code}` });
  });
  app.get("/api/auth/bot/:code", async (req, res) => {
    const r = await svc.claimLogin(req.params.code);
    if (r.status === "ok") return res.json(issue(r.user));
    if (r.status === "pending") return res.status(202).json({ pending: true });
    if (r.status === "unknown") throw new HttpError(403, "Bu Telegram akkaunti vazifalar tizimiga qo'shilmagan. Administrator sizni «Xodimlar» bo'limida Telegram username'ingiz bilan qo'shsin, keyin qaytadan kiring.");
    throw new HttpError(410, "Kirish havolasi eskirdi. Qaytadan urinib ko'ring.");
  });

  // ITLINE platformasidan parolsiz kirish: platforma 60 soniyalik bir martalik kalit beradi (docs: backend/README.md)
  app.post("/api/auth/erp", async (req, res) => {
    if (!erp.enabled) throw new HttpError(503, "ITLINE platformasi bilan integratsiya sozlanmagan");
    const claims = verifyErpToken(req.body?.token, erp.ssoSecret, svc.now());
    if (!claims) throw new HttpError(401, "Kirish kaliti noto'g'ri yoki eskirgan. ITLINE platformasidan qaytadan oching.");
    if (!(await svc.claimErpJti(claims.jti, claims.exp))) throw new HttpError(401, "Bu kirish kaliti allaqachon ishlatilgan. ITLINE platformasidan qaytadan oching.");
    let user = await svc.userByErp(claims.sub);
    if (!user) {
      // Yangi xodim: ro'yxatni darhol yangilaymiz
      try { await erpSync(); } catch (e) { console.error("ITLINE sinxronlash xatosi:", e.message); }
      user = await svc.userByErp(claims.sub);
    }
    if (!user) throw new HttpError(403, "Siz vazifalar tizimida topilmadingiz. Administratorga murojaat qiling.");
    res.json(issue(user));
  });

  if (allowDevLogin) {
    // Faqat lokal sinov uchun: ALLOW_DEV_LOGIN=1
    app.post("/api/auth/dev", async (req, res) => {
      const user = await svc.getUser(Number(req.body?.user_id));
      if (!user || !user.active) throw new HttpError(404, "Foydalanuvchi topilmadi");
      res.json(issue(user));
    });
  }

  app.get("/api/health", (req, res) => res.json({ ok: true, time: svc.now(), bot: !!tg }));

  /* ---------- Telegram webhook ---------- */
  app.post("/api/telegram/webhook", async (req, res) => {
    if (!bot || !secretOk(req.get("x-telegram-bot-api-secret-token"), webhookSecretFor(botToken))) return res.sendStatus(401);
    try {
      await bot.handleUpdate(req.body);
    } catch (e) {
      console.error("Bot xatosi:", e); // Telegram qayta-qayta yubormasligi uchun baribir 200 qaytaramiz
    }
    res.json({ ok: true });
  });

  /* ---------- Cron: eslatmalar, kechikishlar, ertalabki hisobot ---------- */
  app.all("/api/cron/tick", requireCron, async (req, res) => res.json(await fullTick()));

  /* ---------- Bir martalik sozlash: baza + admin + webhook ---------- */
  app.get("/api/setup", requireCron, async (req, res) => {
    const lines = [];
    let link = null;
    const boot = await svc.bootstrap();
    if (boot) lines.push("✅ Baza tayyorlandi: filial, 3 ta bo'lim, 3 ta doska va Direktor akkaunti yaratildi.");
    else lines.push("ℹ️ Baza avval sozlangan — ma'lumotlarga tegilmadi.");
    if (tg) {
      try {
        const me = await tg("getMe");
        await tg("setWebhook", { url: `${baseUrl(req)}/api/telegram/webhook`, secret_token: webhookSecretFor(botToken), allowed_updates: ["message", "callback_query"] });
        await tg("setMyCommands", { commands: BOT_COMMANDS });
        if (webAppUrl) {
          await tg("setChatMenuButton", { menu_button: { type: "web_app", text: "Vazifalar", web_app: { url: webAppUrl } } });
          lines.push(`✅ Bot menyusiga «Vazifalar» tugmasi qo'shildi: ${webAppUrl}`);
        }
        lines.push(`✅ Bot @${me.username} webhook'ga ulandi: ${baseUrl(req)}/api/telegram/webhook`);
        if (boot) link = `https://t.me/${me.username}?start=${boot.invite_code}`;
      } catch (e) {
        lines.push(`❌ Telegram: ${e.message}`);
      }
    } else lines.push("⚠️ BOT_TOKEN sozlanmagan — bot o'chiq.");
    if (boot && !link) lines.push(`Direktor taklif kodi: ${boot.invite_code} (botga /start ${boot.invite_code})`);
    res.type("html").send(`<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
      <title>IT-Line Vazifalar — sozlash</title>
      <body style="font-family:system-ui;max-width:640px;margin:40px auto;padding:0 16px;line-height:1.6">
      <h2>IT-Line Vazifalar — sozlash</h2>${lines.map(l => `<p>${esc(l)}</p>`).join("")}
      ${link ? `<p><b>Direktor uchun havola</b> (faqat bir marta ishlaydi):<br><a href="${esc(link)}">${esc(link)}</a></p>` : ""}
      <p style="color:#666">Bu sahifani qayta ochish xavfsiz: mavjud ma'lumotlar o'zgarmaydi, faqat webhook yangilanadi.</p></body>`);
  });

  /* ---------- Fayllar ---------- */
  const fileSig = (fileId, exp) => createHmac("sha256", sessionSecret).update(`file:${fileId}:${exp}`).digest("base64url").slice(0, 32);
  const sendFile = (res, f, inline = false) => {
    const safe = SAFE_INLINE.has(f.mime); // boshqa turlar brauzerda ochilmaydi, faqat yuklab olinadi
    res.set({
      "Content-Type": safe ? f.mime : "application/octet-stream",
      "Content-Disposition": `${safe && inline ? "inline" : "attachment"}; filename="${asciiName(f.name)}"; filename*=UTF-8''${encodeURIComponent(f.name)}`,
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "private, no-store",
    });
    // PDF'ni brauzer "sandbox" ichida ko'rsatmaydi; qolgan turlar uchun sahifa skript ishga tushira olmaydi
    if (f.mime !== "application/pdf") res.set("Content-Security-Policy", "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; sandbox");
    res.send(f.data);
  };
  app.get("/api/files/:fileId/:exp/:sig", async (req, res) => {
    const fileId = Number(req.params.fileId), exp = Number(req.params.exp);
    if (!Number.isInteger(fileId) || !Number.isInteger(exp) || !secretOk(req.params.sig, fileSig(fileId, exp))) throw new HttpError(403, "Havola noto'g'ri");
    if (exp * 1000 < svc.now()) throw new HttpError(410, "Havola eskirgan. Ilovadan qaytadan oching.");
    sendFile(res, await svc.readAttachmentById(fileId), req.query.inline === "1");
  });

  /* ---------- Shundan keyingi barcha so'rovlar token talab qiladi ---------- */
  const api = express.Router();
  api.use(async (req, res, next) => {
    const p = verifyToken((req.get("authorization") ?? "").replace(/^Bearer\s+/i, ""), sessionSecret);
    const user = p && await svc.getUser(p.uid);
    if (!user || !user.active) throw new HttpError(401, "Avval tizimga kiring");
    req.user = user;
    next();
  });
  const id = v => { const n = Number(v); if (!Number.isInteger(n) || n <= 0) throw new HttpError(400, "ID noto'g'ri"); return n; };
  const send = (fn, status = 200) => async (req, res) => res.status(status).json(await fn(req));

  api.get("/me", send(async req => ({ user: svc.publicUser(req.user), counts: await svc.counts(req.user), bot_username: await getBotUsername(), erp: erp.enabled ? { url: erp.url } : null, file_max: MAX_FILE_BYTES,
    joins: req.user.role === "admin" ? (await svc.listJoins(req.user)).length : 0 })));

  api.get("/users", send(() => svc.listUsers()));
  api.post("/users", send(req => svc.createUser(req.user, req.body ?? {}), 201));
  api.patch("/users/:id", send(req => svc.updateUser(req.user, id(req.params.id), req.body ?? {})));
  api.post("/users/:id/invite", send(req => svc.resetInvite(req.user, id(req.params.id))));
  api.post("/users/:id/link-erp", send(req => svc.linkErp(req.user, id(req.params.id), id(req.body?.from_user_id))));

  const adminOnly = req => { if (req.user.role !== "admin") throw new HttpError(403, "Faqat admin"); };
  // Botga kirgan, lekin tizimda yo'q odamlarning so'rovlari
  api.get("/joins", send(req => svc.listJoins(req.user)));
  api.post("/joins/:tgId/approve", send(async req => {
    const tgId = id(req.params.tgId);
    const u = await svc.approveJoin(req.user, tgId, req.body?.user_id != null ? id(req.body.user_id) : null);
    if (bot?.welcome) await bot.welcome(tgId, u);
    return svc.publicUser(u);
  }));
  api.post("/joins/:tgId/reject", send(async req => ({ ok: !!(await svc.rejectJoin(req.user, id(req.params.tgId))) })));
  api.get("/integrations/erp/status", send(async req => { adminOnly(req); return { enabled: !!erp.enabled, url: erp.url || null, ...(await svc.erpStatus()) }; }));
  api.post("/integrations/erp/sync", send(async req => {
    adminOnly(req);
    if (!erp.enabled) throw new HttpError(503, "ITLINE platformasi bilan integratsiya sozlanmagan");
    try { return await erpSync(); } catch (e) { throw new HttpError(502, `ITLINE platformasidan ro'yxat olinmadi: ${e.message}`); }
  }));

  api.get("/departments", send(() => svc.listDepartments()));
  api.get("/boards", send(() => svc.listBoards()));
  api.post("/boards", send(req => svc.createBoard(req.user, req.body ?? {}), 201));
  api.post("/boards/:id/columns", send(req => svc.createColumn(req.user, id(req.params.id), req.body ?? {}), 201));
  api.put("/boards/:id/columns/order", send(req => svc.reorderColumns(req.user, id(req.params.id), req.body?.ids)));
  api.patch("/boards/:id/columns/:colId", send(req => svc.updateColumn(req.user, id(req.params.id), id(req.params.colId), req.body ?? {})));
  api.delete("/boards/:id/columns/:colId", send(req => svc.deleteColumn(req.user, id(req.params.id), id(req.params.colId))));

  api.get("/tasks", send(req => svc.listTasks(req.user, req.query)));
  api.get("/tasks/counts", send(req => svc.counts(req.user)));
  api.post("/tasks/parse", send(req => svc.previewTask(req.body?.text)));
  api.post("/tasks", send(req => svc.createTask(req.user, { ...(req.body ?? {}), via: "web" }), 201));
  api.get("/tasks/:id", send(req => svc.getTask(req.user, id(req.params.id))));
  api.patch("/tasks/:id", send(req => svc.updateTask(req.user, id(req.params.id), req.body ?? {})));
  api.delete("/tasks/:id", send(req => svc.deleteTask(req.user, id(req.params.id))));
  api.post("/tasks/:id/move", send(req => req.body?.column_id != null
    ? svc.moveToColumn(req.user, id(req.params.id), id(req.body.column_id))
    : svc.moveTask(req.user, id(req.params.id), req.body?.status)));
  api.post("/tasks/:id/postpone", send(req => svc.postponeTask(req.user, id(req.params.id))));

  api.post("/tasks/:id/checklist", send(req => svc.addChecklist(req.user, id(req.params.id), req.body?.text), 201));
  api.patch("/tasks/:id/checklist/:itemId", send(req => svc.updateChecklist(req.user, id(req.params.id), id(req.params.itemId), req.body ?? {})));
  api.delete("/tasks/:id/checklist/:itemId", send(req => svc.deleteChecklist(req.user, id(req.params.id), id(req.params.itemId))));
  api.post("/tasks/:id/comments", send(req => svc.addComment(req.user, id(req.params.id), req.body?.text), 201));

  // Fayllar: tana — faylning o'zi (application/octet-stream), nomi va turi sarlavhalarda
  api.post("/tasks/:id/files", express.raw({ type: "application/octet-stream", limit: MAX_FILE_BYTES }), send(req => {
    if (!Buffer.isBuffer(req.body)) throw new HttpError(400, "Fayl yuborilmadi");
    let name = req.get("x-file-name") ?? "";
    try { name = decodeURIComponent(name); } catch { /* kodlanmagan nom — o'zicha qoladi */ }
    return svc.addAttachment(req.user, id(req.params.id), { name, mime: req.get("x-file-type"), data: req.body });
  }, 201));
  api.get("/tasks/:id/files/:fileId", async (req, res) => sendFile(res, await svc.readAttachment(req.user, id(req.params.id), id(req.params.fileId)), req.query.inline === "1"));
  // Telegram Mini App ichida yuklab olish uchun: 10 daqiqa amal qiladigan imzolangan havola (sessiya tokeni manzilga chiqmaydi)
  api.post("/tasks/:id/files/:fileId/link", send(async req => {
    const f = await svc.readAttachment(req.user, id(req.params.id), id(req.params.fileId), { withData: false });
    const exp = Math.floor(svc.now() / 1000) + 600;
    return { url: `${baseUrl(req)}/api/files/${f.id}/${exp}/${fileSig(f.id, exp)}` };
  }));
  api.delete("/tasks/:id/files/:fileId", send(req => svc.deleteAttachment(req.user, id(req.params.id), id(req.params.fileId))));

  api.get("/timer", send(req => svc.currentTimer(req.user)));
  api.post("/timer/stop", send(req => svc.stopTimer(req.user)));
  api.post("/tasks/:id/timer", send(req => svc.startTimer(req.user, id(req.params.id))));
  api.post("/tasks/:id/time", send(req => svc.addTime(req.user, id(req.params.id), req.body?.minutes), 201));
  api.delete("/tasks/:id/time/:entryId", send(req => svc.deleteTime(req.user, id(req.params.id), id(req.params.entryId))));

  api.get("/notifications", send(req => svc.listNotifications(req.user, req.query.limit)));
  api.post("/notifications/read", send(req => svc.markNotificationsRead(req.user, req.body?.ids)));

  api.get("/reports/summary", send(req => svc.summary(req.user, { from: num(req.query.from), to: num(req.query.to) })));

  app.use("/api", api);
  app.use("/api", (req, res) => res.status(404).json({ error: "Bunday manzil yo'q" }));
  if (staticDir) app.use(express.static(staticDir));

  // Xatolar
  app.use((err, req, res, next) => {
    if (err instanceof HttpError) return res.status(err.status).json({ error: err.message });
    if (err.type === "entity.parse.failed") return res.status(400).json({ error: "JSON noto'g'ri" });
    if (err.type === "entity.too.large") return res.status(413).json({ error: req.path.includes("/files") ? `Fayl hajmi ${Math.round(MAX_FILE_BYTES / 1024 / 1024)} MB dan oshmasin` : "So'rov juda katta" });
    console.error(err);
    res.status(500).json({ error: "Serverda xatolik" });
  });
  return app;
}
const SAFE_INLINE = new Set(["image/png", "image/jpeg", "image/gif", "image/webp", "application/pdf"]);
const asciiName = n => n.replace(/[^\x20-\x7e]/g, "_").replace(/["\\]/g, "_");
const num = v => (v === undefined || v === "" ? undefined : Number(v));
const esc = s => String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
