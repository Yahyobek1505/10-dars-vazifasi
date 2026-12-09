// Telegram Bot API bilan ishlash (kutubxonasiz, to'g'ridan-to'g'ri HTTPS).

/** @returns {(method: string, body?: object) => Promise<any>} yoki token bo'lmasa null */
export function createTelegramClient(token, fetchImpl = globalThis.fetch) {
  if (!token) return null;
  const call = async (method, body = {}) => {
    const res = await fetchImpl(`https://api.telegram.org/bot${token}/${method}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    const json = await res.json();
    if (!json.ok) throw new Error(`Telegram ${method}: ${json.description}`);
    return json.result;
  };
  /** Foydalanuvchi yuborgan faylni yuklab olish (Bot API: 20 MB gacha) */
  call.download = async fileId => {
    const f = await call("getFile", { file_id: fileId });
    const res = await fetchImpl(`https://api.telegram.org/file/bot${token}/${f.file_path}`, { signal: AbortSignal.timeout(20_000) });
    if (!res.ok) throw new Error(`Telegram faylni bermadi: ${res.status}`);
    return Buffer.from(await res.arrayBuffer());
  };
  return call;
}

/** Bot xabari qaysi vazifaga tegishli: tugmalardagi t:<id>:… yoki #task=<id> */
export function taskIdOfMessage(m) {
  for (const row of m?.reply_markup?.inline_keyboard ?? []) for (const b of row) {
    const id = /^t:(\d+):/.exec(b.callback_data ?? "")?.[1] ?? /#task=(\d+)/.exec(b.web_app?.url ?? b.url ?? "")?.[1];
    if (id) return Number(id);
  }
  return null;
}

/** Vazifa xabari ostidagi tugmalar */
export function taskKeyboard(task, kind, webAppUrl) {
  const rows = [];
  if (task && ["task_assigned", "reminder", "overdue"].includes(kind) && !["done", "cancelled"].includes(task.status)) {
    rows.push([
      ...(task.status === "new" ? [{ text: "👍 Qabul qildim", callback_data: `t:${task.id}:accept` }] : []),
      { text: "✅ Bajarildi", callback_data: `t:${task.id}:done` },
    ]);
    rows.push([{ text: "⏰ Ertaga", callback_data: `t:${task.id}:later` }, { text: "▶️ Taymer", callback_data: `t:${task.id}:timer` }]);
  }
  if (task && webAppUrl) rows.push([{ text: "📂 Ochish", web_app: { url: `${webAppUrl}#task=${task.id}` } }]);
  return rows.length ? { inline_keyboard: rows } : undefined;
}

/** service.js uchun bildirishnoma yuboruvchi */
export function createNotifier(tg, webAppUrl) {
  if (!tg) return null;
  return {
    async send(user, text, { task, kind } = {}) {
      await tg("sendMessage", { chat_id: user.telegram_id, text, reply_markup: taskKeyboard(task, kind, webAppUrl) });
      return true;
    },
  };
}
