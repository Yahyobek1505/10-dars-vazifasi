// Har daqiqada: eslatmalar va muddati o'tganlar; har kuni ertalab: kunlik hisobot.
import { localParts, startOfDay } from "./tz.js";

export function startScheduler({ svc, db, digestHour = 8, intervalMs = 60_000 }) {
  const getMeta = k => db.prepare("SELECT value FROM meta WHERE key = ?").get(k)?.value;
  const setMeta = (k, v) => db.prepare("INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").run(k, String(v));

  function tick() {
    try {
      svc.runReminders();
      svc.runOverdue();
      const now = svc.now();
      const today = String(startOfDay(now));
      if (localParts(now).h >= digestHour && getMeta("last_digest_day") !== today) {
        setMeta("last_digest_day", today);
        svc.dailyDigest();
      }
    } catch (e) {
      console.error("Rejalashtiruvchi xatosi:", e);
    }
  }
  tick();
  const timer = setInterval(tick, intervalMs);
  return { tick, stop: () => clearInterval(timer) };
}
