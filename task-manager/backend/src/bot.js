// Telegram bot: buyruqlar, oddiy matndan vazifa yaratish va tugmalar (callback).
// Ikki rejimda ishlaydi: webhook (Vercel) yoki long polling (kompyuterda).
import { STATUS_NAMES, PRIORITY_NAMES, HttpError } from "./service.js";
import { fmtDue, fmtMin, MIN, localParts } from "./tz.js";
import { taskIdOfMessage } from "./telegram.js";
import { MAX_FILE_BYTES } from "./storage.js";

const HELP = `🤖 IT-Line Vazifalar boti

✍️ Vazifa qo'shish uchun shunchaki yozing:
ertaga 15:00 dars jadvalini tayyorlash @Aziz !dolzarb #o'quv ~2s

📋 Buyruqlar:
/bugun — bugungi vazifalarim
/mening — barcha faol vazifalarim
/kechikkan — muddati o'tganlar
/berganlarim — men bergan vazifalar
/taymer — yoqiq taymer (to'xtatish)
/yordam — shu yo'riqnoma

📎 Vazifa xabariga javob (Reply) qilib rasm yoki fayl yuborsangiz — vazifaga biriktiriladi, matn yozsangiz — izoh bo'ladi.`;

export const BOT_COMMANDS = [
  { command: "bugun", description: "Bugungi vazifalarim" },
  { command: "mening", description: "Faol vazifalarim" },
  { command: "kechikkan", description: "Muddati o'tganlar" },
  { command: "berganlarim", description: "Men bergan vazifalar" },
  { command: "taymer", description: "Yoqiq taymer" },
  { command: "yordam", description: "Yo'riqnoma" },
];

export function createBot({ svc, tg, webAppUrl = "" }) {
  const appButton = webAppUrl ? { inline_keyboard: [[{ text: "📱 Ilovani ochish", web_app: { url: webAppUrl } }]] } : undefined;
  const say = (chat_id, text, reply_markup) => tg("sendMessage", { chat_id, text, reply_markup });

  // Admin so'rovni tasdiqlagach — odamning o'ziga xabar (bot yoki sayt orqali tasdiqlansa ham)
  const welcome = (tgId, u) => say(tgId, `✅ Siz IT-Line Vazifalar tizimiga qo'shildingiz, ${u.full_name.split(" ")[0]}!\n\nKompyuterda kirish uchun sahifadagi «Telegram orqali kirish»ni qayta bosing.\n\n${HELP}`, appButton).catch(() => {});

  // Tanilmagan odam: adminlarga so'rov yuboriladi, ular bir tugma bilan qo'shadi
  async function unknownUser(chat, from, intro) {
    const who = from.username ? `@${from.username}` : "username'siz akkaunt";
    const r = await svc.requestJoin(from);
    if (r.fresh && r.admins.length) {
      const req = r.request;
      const text = `🆕 Botga tizimda yo'q odam kirdi:\n👤 ${req.name || "(ismsiz)"}\n✈️ ${req.username ? "@" + req.username : "username yo'q"}\n\nUni tizimga qo'shasizmi? Agar u ro'yxatdagi xodim bo'lsa — ismini tanlang.`;
      const kb = [
        ...r.candidates.map(c => [{ text: `🔗 ${c.full_name}${c.position ? " · " + c.position : ""}`.slice(0, 60), callback_data: `j:${from.id}:${c.id}` }]),
        [{ text: "➕ Yangi xodim sifatida", callback_data: `j:${from.id}:new` }, { text: "❌ Rad etish", callback_data: `j:${from.id}:no` }],
      ];
      for (const a of r.admins) await say(a.telegram_id, text, { inline_keyboard: kb }).catch(() => {});
    }
    return say(chat, `${intro} (${who}).\n\n` + (r.rejected
      ? "Administrator so'rovingizni rad etgan. Savol bo'lsa, unga to'g'ridan-to'g'ri murojaat qiling."
      : r.sent
        ? "📨 So'rovingiz administratorga yuborildi. U tasdiqlashi bilan shu yerga xabar keladi — keyin qaytadan kiring."
        : "Administratorga Telegram username'ingizni ayting yoki undan taklif havolasini so'rang."));
  }

  function listText(title, tasks) {
    if (!tasks.length) return `${title}\n\nHozircha vazifa yo'q 🎉`;
    const lines = tasks.slice(0, 20).map((t, i) =>
      `${i + 1}. ${t.priority === "high" ? "🔴" : t.priority === "mid" ? "🟡" : t.priority === "low" ? "🟢" : "⚪"} ${t.title}\n    📅 ${t.due_label ?? "muddatsiz"} · ${STATUS_NAMES[t.status]}${t.is_late ? " · ⚠️ kechikkan" : ""}`);
    return `${title} (${tasks.length})\n\n${lines.join("\n")}${tasks.length > 20 ? `\n\n…va yana ${tasks.length - 20} ta` : ""}`;
  }

  async function createdText(t) {
    const assignee = t.assignee_id === t.creator_id ? "O'zingiz" : (await svc.getUser(t.assignee_id)).full_name;
    return [`✅ Vazifa qo'shildi: «${t.title}»`,
      `👤 ${assignee}`,
      `📅 ${t.due_label ?? "muddatsiz"}`,
      `🚩 ${PRIORITY_NAMES[t.priority]}`,
      t.estimate_min ? `⏱ ${fmtMin(t.estimate_min)}` : null,
      t.tags.length ? `🏷 ${t.tags.map(g => "#" + g).join(" ")}` : null,
      t.due_at ? null : "\nMuddat qo'shsangiz, bot vaqtida eslatadi.",
    ].filter(Boolean).join("\n");
  }

  async function onMessage(msg) {
    const chat = msg.chat.id;
    if (msg.chat.type !== "private") return; // MVP: faqat shaxsiy chat
    const text = (msg.text ?? "").trim();
    const [cmd, ...rest] = text.split(/\s+/);
    const arg = rest.join(" ");

    if (cmd === "/start" && arg.startsWith("login_")) {
      const code = arg.slice(6);
      if (await svc.loginStatus(code) !== "pending") return say(chat, "⌛ Bu kirish havolasi eskirgan. Kompyuterdagi sahifani yangilab, qaytadan urinib ko'ring.");
      // Yangi xodim: admin kiritgan username bo'yicha shu yerning o'zida bog'lanadi
      const user = await svc.linkTelegram(msg.from, null);
      if (!user) {
        await svc.denyLogin(code);
        return unknownUser(chat, msg.from, "Siz hali vazifalar tizimiga qo'shilmagansiz");
      }
      if (await svc.loginStatus(code) !== "pending") return say(chat, "⌛ Bu kirish havolasi eskirgan. Kompyuterdagi sahifani yangilab, qaytadan urinib ko'ring.");
      return say(chat, "💻 Kompyuterda IT-Line Vazifalar sahifasiga kirmoqchimisiz?\n\nAgar havolani o'zingiz ochmagan bo'lsangiz, «Yo'q» ni bosing.", { inline_keyboard: [[
        { text: "✅ Ha, kiraman", callback_data: `l:${code}:ok` }, { text: "❌ Yo'q", callback_data: `l:${code}:no` },
      ]] });
    }

    if (cmd === "/start") {
      const user = await svc.linkTelegram(msg.from, arg || null);
      if (!user) return unknownUser(chat, msg.from, "Assalomu alaykum! Siz hali vazifalar tizimiga qo'shilmagansiz");
      return say(chat, `Xush kelibsiz, ${user.full_name.split(" ")[0]}! 👋\nEndi vazifalar shu yerga keladi.\n\n${HELP}`, appButton);
    }

    const user = await svc.userByTelegram(msg.from.id) ?? await svc.linkTelegram(msg.from, null);
    if (!user) return unknownUser(chat, msg.from, "Siz hali vazifalar tizimiga qo'shilmagansiz");

    // Vazifa xabariga javob: fayl — biriktiriladi, matn — izoh
    const replyTask = taskIdOfMessage(msg.reply_to_message);
    const media = mediaOf(msg);
    if (media) {
      if (!replyTask) return say(chat, "📎 Faylni vazifaga biriktirish uchun vazifa xabariga javob (Reply) qilib yuboring.");
      if (media.size > MAX_FILE_BYTES) return say(chat, `⚠️ Fayl hajmi ${Math.round(MAX_FILE_BYTES / 1024 / 1024)} MB dan oshmasin.`);
      try {
        const t = await svc.addAttachment(user, replyTask, { name: media.name, mime: media.mime, data: await tg.download(media.file_id) });
        const caption = (msg.caption ?? "").trim();
        if (caption) await svc.addComment(user, replyTask, caption);
        return say(chat, `📎 «${t.title}» vazifasiga biriktirildi: ${t.attachments.at(-1)?.name ?? media.name}`);
      } catch (e) {
        if (e instanceof HttpError) return say(chat, `⚠️ ${e.message}`);
        throw e;
      }
    }
    if (replyTask && text && !text.startsWith("/")) {
      try {
        const t = await svc.addComment(user, replyTask, text);
        return say(chat, `💬 «${t.title}» vazifasiga izoh qo'shildi.`);
      } catch (e) {
        if (e instanceof HttpError) return say(chat, `⚠️ ${e.message}`);
        throw e;
      }
    }

    switch (cmd) {
      case "/yordam": case "/help":
        return say(chat, HELP, appButton);
      case "/bugun": {
        const late = await svc.listTasks(user, { tab: "late", assignee: user.id });
        const today = (await svc.listTasks(user, { tab: "today", assignee: user.id })).filter(t => !t.is_late);
        return say(chat, listText("📅 Bugungi vazifalaringiz", [...late, ...today]), appButton);
      }
      case "/mening":
        return say(chat, listText("📋 Faol vazifalaringiz", await svc.listTasks(user, { tab: "mine" })), appButton);
      case "/kechikkan":
        return say(chat, listText("⚠️ Kechikkan vazifalar", (await svc.listTasks(user, { tab: "late" })).filter(t => t.assignee_id === user.id || t.creator_id === user.id)), appButton);
      case "/taymer": {
        const cur = await svc.currentTimer(user);
        if (!cur) return say(chat, "⏱ Hozir taymer yoqilmagan.\nVazifa xabaridagi «▶️ Taymer» tugmasi yoki ilova orqali boshlang.", appButton);
        return say(chat, `⏱ Taymer yoqiq: «${cur.title}»\nBoshlangan: ${fmtMin(Math.max(1, Math.round((svc.now() - cur.started_at) / MIN)))} oldin`,
          { inline_keyboard: [[{ text: "⏹ To'xtatish", callback_data: "tm:stop" }]] });
      }
      case "/berganlarim":
        return say(chat, listText("📤 Siz bergan vazifalar", await svc.listTasks(user, { tab: "given" })), appButton);
    }
    const isNew = cmd === "/new" || cmd === "/yangi";
    if (isNew && !arg) return say(chat, "Vazifa matnini yozing, masalan:\n/yangi ertaga 10:00 hisobot @Aziz");
    if (cmd?.startsWith("/") && !isNew) return say(chat, "Bunday buyruq yo'q. /yordam ni bosing.");

    const body = isNew ? arg : text;
    if (!body) return;
    try {
      const t = await svc.createTask(user, { text: body, via: "telegram" });
      return say(chat, await createdText(t), { inline_keyboard: [[
        { text: "🗑 Bekor qilish", callback_data: `t:${t.id}:undo` },
        ...(webAppUrl ? [{ text: "📂 Ochish", web_app: { url: `${webAppUrl}#task=${t.id}` } }] : []),
      ]] });
    } catch (e) {
      if (e instanceof HttpError) return say(chat, `⚠️ ${e.message}`);
      throw e;
    }
  }

  /** Xabardagi fayl: hujjat, rasm (eng kattasi), video, ovozli xabar yoki audio */
  function mediaOf(msg) {
    if (!(msg.document || msg.photo?.length || msg.video || msg.voice || msg.audio)) return null;
    const p = localParts((msg.date ?? 0) * 1000 || svc.now()), z = n => String(n).padStart(2, "0");
    const stamp = `${p.y}${z(p.mo + 1)}${z(p.d)}_${z(p.h)}${z(p.mi)}`;
    if (msg.document) return { file_id: msg.document.file_id, size: msg.document.file_size ?? 0, name: msg.document.file_name || `fayl_${stamp}`, mime: msg.document.mime_type };
    if (msg.photo?.length) { const p = msg.photo.at(-1); return { file_id: p.file_id, size: p.file_size ?? 0, name: `rasm_${stamp}.jpg`, mime: "image/jpeg" }; }
    if (msg.video) return { file_id: msg.video.file_id, size: msg.video.file_size ?? 0, name: msg.video.file_name || `video_${stamp}.mp4`, mime: msg.video.mime_type || "video/mp4" };
    if (msg.voice) return { file_id: msg.voice.file_id, size: msg.voice.file_size ?? 0, name: `ovozli_xabar_${stamp}.ogg`, mime: msg.voice.mime_type || "audio/ogg" };
    if (msg.audio) return { file_id: msg.audio.file_id, size: msg.audio.file_size ?? 0, name: msg.audio.file_name || `audio_${stamp}.mp3`, mime: msg.audio.mime_type || "audio/mpeg" };
    return null;
  }

  async function onCallback(cb) {
    const answer = text => tg("answerCallbackQuery", { callback_query_id: cb.id, text, show_alert: text.length > 60 });
    const jm = /^j:(\d+):(\d+|new|no)$/.exec(cb.data ?? "");
    if (jm) {
      const admin = await svc.userByTelegram(cb.from.id);
      if (!admin || admin.role !== "admin") return answer("Faqat admin tasdiqlay oladi");
      const tgId = Number(jm[1]);
      const edit = text => cb.message && tg("editMessageText", { chat_id: cb.message.chat.id, message_id: cb.message.message_id, text }).catch(() => {});
      try {
        if (jm[2] === "no") {
          const req = await svc.rejectJoin(admin, tgId);
          await answer(req ? "❌ Rad etildi" : "So'rov allaqachon ko'rib chiqilgan");
          if (req) await edit(`❌ Rad etildi: ${req.name || ""} ${req.username ? "@" + req.username : ""}`.trim());
          return;
        }
        const u = await svc.approveJoin(admin, tgId, jm[2] === "new" ? null : Number(jm[2]));
        await answer(`✅ ${u.full_name} qo'shildi`);
        await edit(`✅ Tizimga qo'shildi: ${u.full_name}${jm[2] === "new" ? "\nBo'limi va lavozimini saytdagi «Xodimlar» bo'limida belgilang." : ""}`);
        await welcome(tgId, u);
      } catch (e) {
        if (e instanceof HttpError) { await answer(e.message); if (e.status === 410 || e.status === 409) await edit(`ℹ️ ${e.message}`); return; }
        throw e;
      }
      return;
    }
    const lm = /^l:([0-9a-f]{24}):(ok|no)$/.exec(cb.data ?? "");
    if (lm) {
      const user = await svc.userByTelegram(cb.from.id);
      const done = user && await svc.approveLogin(lm[1], user, lm[2] === "ok");
      const note = !done ? "⌛ Havola eskirgan" : lm[2] === "ok" ? "✅ Kirish tasdiqlandi — kompyuterga qayting" : "❌ Kirish rad etildi";
      await answer(note);
      if (cb.message) await tg("editMessageText", { chat_id: cb.message.chat.id, message_id: cb.message.message_id, text: note }).catch(() => {});
      return;
    }
    if (cb.data === "tm:stop") {
      const user = await svc.userByTelegram(cb.from.id);
      if (!user) return answer("Bu tugma eskirgan");
      const { stopped } = await svc.stopTimer(user);
      const note = stopped ? `⏹ To'xtatildi: «${stopped.title}» — ${fmtMin(Math.max(1, stopped.minutes))}` : "Taymer allaqachon to'xtatilgan";
      await answer(note.slice(0, 190));
      if (cb.message) await tg("editMessageText", { chat_id: cb.message.chat.id, message_id: cb.message.message_id, text: note }).catch(() => {});
      return;
    }
    const m = /^t:(\d+):(accept|done|later|undo|timer)$/.exec(cb.data ?? "");
    const user = m && await svc.userByTelegram(cb.from.id);
    if (!m || !user) return answer("Bu tugma eskirgan");
    const id = Number(m[1]), action = m[2];
    try {
      let t, note;
      if (action === "accept") { t = await svc.moveTask(user, id, "doing"); note = "👍 Qabul qilindi — Jarayonda"; }
      if (action === "done") { t = await svc.moveTask(user, id, "done"); note = "✅ Bajarildi"; }
      if (action === "timer") {
        t = await svc.startTimer(user, id);
        note = `▶️ Taymer yoqildi. To'xtatish: /taymer`;
        if (cb.message) await tg("sendMessage", { chat_id: cb.message.chat.id, text: `⏱ Taymer yoqildi: «${t.title}»`, reply_markup: { inline_keyboard: [[{ text: "⏹ To'xtatish", callback_data: "tm:stop" }]] } }).catch(() => {});
        await answer(note);
        return t;
      }
      if (action === "later") { t = await svc.postponeTask(user, id); note = `⏰ Ko'chirildi: ${fmtDue(t, svc.now())}`; }
      if (action === "undo") {
        t = await svc.getTask(user, id);
        if (t.creator_id !== user.id || svc.now() - t.created_at > 10 * 60_000) return answer("Faqat yangi yaratilgan vazifani bekor qilish mumkin");
        await svc.deleteTask(user, id); note = "🗑 Bekor qilindi";
      }
      await answer(note);
      if (cb.message) await tg("editMessageText", { chat_id: cb.message.chat.id, message_id: cb.message.message_id, text: `${cb.message.text}\n\n${note}` }).catch(() => {});
      return t;
    } catch (e) {
      if (e instanceof HttpError) return answer(e.message);
      throw e;
    }
  }

  async function handleUpdate(u) {
    if (u?.message) return onMessage(u.message);
    if (u?.callback_query) return onCallback(u.callback_query);
  }

  /** Long polling: kompyuterda ishlatish uchun (webhook kerak emas) */
  let stopped = false;
  async function startPolling() {
    let offset = 0;
    await tg("deleteWebhook", {}).catch(() => {});
    await tg("setMyCommands", { commands: BOT_COMMANDS }).catch(() => {});
    while (!stopped) {
      try {
        const updates = await tg("getUpdates", { offset, timeout: 25, allowed_updates: ["message", "callback_query"] });
        for (const u of updates) {
          offset = u.update_id + 1;
          await handleUpdate(u).catch(e => console.error("Bot xatosi:", e));
        }
      } catch (e) {
        console.error("Telegram bilan aloqa xatosi:", e.message);
        await new Promise(r => setTimeout(r, 5000));
      }
    }
  }
  return { handleUpdate, startPolling, welcome, stop: () => { stopped = true; } };
}
