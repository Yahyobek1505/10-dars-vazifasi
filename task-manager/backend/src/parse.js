// Tez qo'shish satrini tahlil qilish:
//   "ertaga 15:00 dars jadvalini tayyorlash @Aziz !dolzarb #o'quv ~2s"
//   "Ertaga soat 3 da Azizga jadvalni tayyorlash, dolzarb"   (ovozdan kelgan matn)
// Natija: sarlavha, muddat, mas'ul, ustuvorlik, teglar va taxminiy vaqt.

import { atDay } from "./tz.js";

const L = "\\p{L}";
const APOS = "'ʻʼ‘’`";

export function parseQuick(text, users = [], now = Date.now()) {
  const r = { title: String(text ?? ""), priority: null, tags: [], assigneeId: null, dueAt: null, estimateMin: null };

  // Mos kelgan qismni sarlavhadan olib tashlaydi; fn satr qaytarsa, o'sha qoldiriladi
  const take = (re, fn) => {
    r.title = r.title.replace(re, (...m) => { const keep = fn(...m); return typeof keep === "string" ? keep : " "; });
  };
  const norm = s => s.toLowerCase().replace(new RegExp(`[${APOS}]`, "g"), "'");
  const findUser = name => {
    const n = norm(name);
    return users.find(u => u.telegram_username && norm(u.telegram_username) === n)
      || users.find(u => norm(u.full_name).split(/\s+/)[0] === n)
      || (n.length >= 3 ? users.find(u => norm(u.full_name).startsWith(n)) : undefined);
  };

  // 1) Kun
  let day = null, time = null;
  take(new RegExp(`(?<![${L}])(bugun|ertaga|indinga)(?![${L}])`, "giu"), (_, d) => { day = { bugun: 0, ertaga: 1, indinga: 2 }[d.toLowerCase()]; });

  // 2) Ustuvorlik: !dolzarb / !orta / !quyi yoki shunchaki "dolzarb", "shoshilinch"
  take(new RegExp(`!(dolzarb|yuqori|muhim|o[${APOS}]?rta|quyi|past)(?![${L}])`, "giu"), (_, p) => {
    p = norm(p);
    r.priority = /dolzarb|yuqori|muhim/.test(p) ? "high" : /quyi|past/.test(p) ? "low" : "mid";
  });
  take(new RegExp(`(?<![${L}!])(dolzarb|shoshilinch)(?![${L}])`, "giu"), () => { r.priority ??= "high"; });

  // 3) Mas'ul: @username / @Ism yoki "Azizga"
  take(new RegExp(`@([${L}\\d_${APOS}]+)`, "gu"), (m, n) => {
    const u = findUser(n); if (!u) return m; r.assigneeId = u.id;
  });
  take(new RegExp(`(?<![${L}])(\\p{Lu}[\\p{Ll}${APOS}]+?)(ga|ka|qa)(?![${L}])`, "gu"), (m, n) => {
    if (r.assigneeId) return m;
    const u = users.find(x => norm(x.full_name).split(/\s+/)[0] === norm(n));
    if (!u) return m; r.assigneeId = u.id;
  });

  // 4) Teglar
  take(new RegExp(`#([${L}\\d_${APOS}-]+)`, "gu"), (_, g) => { r.tags.push(g.toLowerCase()); });

  // 5) Taxminiy vaqt: ~2s, ~30d, ~1.5s
  take(new RegExp(`~(\\d+(?:[.,]\\d+)?)\\s*(soat|s|daqiqa|daq|d|min|m)?(?![${L}])`, "giu"), (_, n, u) => {
    const v = parseFloat(n.replace(",", "."));
    r.estimateMin = Math.round(/^s/i.test(u ?? "s") ? v * 60 : v);
  });

  // 6) Soat: 15:00, 9.30, "soat 3 da"
  take(new RegExp(`(?<!\\d)(?:soat\\s*)?([01]?\\d|2[0-3])[:.]([0-5]\\d)(?!\\d)(\\s*da(?![${L}]))?`, "giu"), (_, h, m) => { time = [+h, +m]; });
  take(new RegExp(`(?<![${L}])soat\\s+(\\d{1,2})(\\s*(da|larda))?(?![${L}\\d])`, "giu"), (_, h) => {
    let H = +h; if (H >= 1 && H < 8) H += 12; // "soat 3 da" ish vaqtida — 15:00
    if (H <= 23) time = [H, 0];
  });

  if (day !== null || time) {
    const [h, m] = time ?? [18, 0];
    let due = atDay(day ?? 0, h, m, now);
    if (day === null && due < now) due = atDay(1, h, m, now); // faqat soat aytilgan va u o'tib ketgan — ertaga
    r.dueAt = due;
  }

  // Ortiqcha so'zlar va belgilarni tozalash
  r.title = r.title
    .replace(new RegExp(`(?<![${L}])(topshiring|topshir|vazifa\\s*:)(?![${L}])`, "giu"), " ")
    .replace(/\s+/g, " ")
    .replace(/\s+([,.!?])/g, "$1")
    .replace(/^[\s,.;:–-]+|[\s,;:–-]+$/g, "")
    .trim();
  if (r.title) r.title = r.title[0].toLocaleUpperCase("uz") + r.title.slice(1);
  return r;
}
