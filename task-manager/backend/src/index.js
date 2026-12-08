// Kompyuterda ishga tushirish: API + Telegram bot (long polling) + har daqiqalik eslatmalar
import { buildFromEnv } from "./runtime.js";

const { svc, bot, app, digestHour } = await buildFromEnv();
const port = Number(process.env.PORT ?? 3000);
app.listen(port, () => console.log(`API ishlayapti: http://localhost:${port}/api/health`));

const tick = () => svc.tick({ digestHour }).catch(e => console.error("Rejalashtiruvchi xatosi:", e));
tick();
setInterval(tick, 60_000);

if (bot) {
  bot.startPolling();
  console.log("Telegram bot ishga tushdi");
} else {
  console.log("BOT_TOKEN berilmagan — Telegram bot o'chiq");
}
