// Vaqt bilan ishlash. Barcha vaqtlar bazada epoch millisekundda saqlanadi,
// "bugun", "ertaga" kabi tushunchalar esa maktabning mahalliy vaqti (Toshkent, UTC+5) bo'yicha hisoblanadi.

export const DAY = 86_400_000;
export const HOUR = 3_600_000;
export const MIN = 60_000;

const offset = () => Number(process.env.TZ_OFFSET_MIN ?? 300) * MIN;

/** Mahalliy kun boshlanishi (00:00) — epoch ms */
export const startOfDay = (ts = Date.now()) => Math.floor((ts + offset()) / DAY) * DAY - offset();

/** Bugundan `days` kun keyin, mahalliy vaqt bilan h:m */
export const atDay = (days, h, m = 0, now = Date.now()) => startOfDay(now) + days * DAY + h * HOUR + m * MIN;

export const isToday = (ts, now = Date.now()) => ts != null && startOfDay(ts) === startOfDay(now);

/** Mahalliy sana qismlari */
export function localParts(ts) {
  const d = new Date(ts + offset());
  return { y: d.getUTCFullYear(), mo: d.getUTCMonth(), d: d.getUTCDate(), h: d.getUTCHours(), mi: d.getUTCMinutes(), wd: d.getUTCDay() };
}

const MON = ["yan", "fev", "mar", "apr", "may", "iyun", "iyul", "avg", "sen", "okt", "noy", "dek"];
const hhmm = ts => { const p = localParts(ts); return `${String(p.h).padStart(2, "0")}:${String(p.mi).padStart(2, "0")}`; };

/** "Bugun, 15:00", "Ertaga, 13:00–14:00", "11-dek" */
export function fmtDue(task, now = Date.now()) {
  if (!task.due_at) return "muddatsiz";
  const diff = Math.round((startOfDay(task.due_at) - startOfDay(now)) / DAY);
  const p = localParts(task.due_at);
  const day = diff === 0 ? "Bugun" : diff === 1 ? "Ertaga" : diff === -1 ? "Kecha" : `${p.d}-${MON[p.mo]}`;
  if (task.start_at && task.end_at) return `${day}, ${hhmm(task.start_at)}–${hhmm(task.end_at)}`;
  return task.all_day ? day : `${day}, ${hhmm(task.due_at)}`;
}

export const fmtMin = m => !m ? "" : m >= 60 ? `${Math.floor(m / 60)} soat${m % 60 ? " " + (m % 60) + " daq" : ""}` : `${m} daq`;
