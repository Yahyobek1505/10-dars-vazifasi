// Serverni ishga tushirish: API + Telegram bot + rejalashtiruvchi
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import { openDb } from "./db.js";
import { createService } from "./service.js";
import { createApp } from "./app.js";
import { createTelegramClient, createNotifier } from "./telegram.js";
import { createBot } from "./bot.js";
import { startScheduler } from "./scheduler.js";

const env = process.env;
const here = dirname(fileURLToPath(import.meta.url));
const production = env.NODE_ENV === "production";

if (production && env.ALLOW_DEV_LOGIN === "1") {
  console.error("ALLOW_DEV_LOGIN=1 production'da ruxsat etilmaydi.");
  process.exit(1);
}

const db = openDb(env.DB_FILE ?? resolve(here, "../data/itline.db"));
const tg = createTelegramClient(env.BOT_TOKEN);
const webAppUrl = env.WEBAPP_URL ?? "";
const svc = createService(db, createNotifier(tg, webAppUrl));

const app = createApp({
  svc,
  sessionSecret: env.SESSION_SECRET,
  botToken: env.BOT_TOKEN ?? "",
  allowDevLogin: env.ALLOW_DEV_LOGIN === "1",
  corsOrigin: env.CORS_ORIGIN ?? "*",
  staticDir: env.STATIC_DIR ? resolve(env.STATIC_DIR) : null,
});

const port = Number(env.PORT ?? 3000);
app.listen(port, () => console.log(`API ishlayapti: http://localhost:${port}/api/health`));

startScheduler({ svc, db, digestHour: Number(env.DIGEST_HOUR ?? 8) });

if (tg) {
  createBot({ svc, tg, webAppUrl }).startPolling();
  console.log("Telegram bot ishga tushdi");
} else {
  console.log("BOT_TOKEN berilmagan — Telegram bot o'chiq");
}
