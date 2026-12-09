// Muhit o'zgaruvchilaridan butun ilovani yig'ish: kompyuterda (index.js) va Vercel'da (api/index.js) bir xil
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import { openDb } from "./db.js";
import { createService } from "./service.js";
import { createApp } from "./app.js";
import { createTelegramClient, createNotifier } from "./telegram.js";
import { createBot } from "./bot.js";
import { erpConfig } from "./erp.js";
import { createStorage } from "./storage.js";

const here = dirname(fileURLToPath(import.meta.url));

export async function buildFromEnv(env = process.env) {
  const url = env.DATABASE_URL || env.POSTGRES_URL || null;
  if (env.VERCEL && !url) throw new Error("Vercel'da DATABASE_URL (Neon Postgres) sozlanishi kerak: Storage → Neon → Connect");
  if (env.NODE_ENV === "production" && env.ALLOW_DEV_LOGIN === "1") throw new Error("ALLOW_DEV_LOGIN=1 production'da ruxsat etilmaydi");

  const db = await openDb({ url, file: env.DB_FILE ?? resolve(here, "../data/itline.db") });
  const tg = createTelegramClient(env.BOT_TOKEN);
  const publicUrl = env.PUBLIC_URL || (env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${env.VERCEL_PROJECT_PRODUCTION_URL}` : "");
  // Mini App manzili: alohida berilmasa, sayt https bo'lsa o'zidagi /app.html (Telegram faqat https qabul qiladi)
  const webAppUrl = env.WEBAPP_URL ?? (publicUrl.startsWith("https://") ? `${publicUrl}/app.html` : "");
  const svc = createService(db, createNotifier(tg, webAppUrl), undefined, createStorage({ blobToken: env.BLOB_READ_WRITE_TOKEN ?? "", blobStoreId: env.BLOB_STORE_ID ?? "" }));
  const bot = tg ? createBot({ svc, tg, webAppUrl }) : null;
  const digestHour = Number(env.DIGEST_HOUR ?? 8);
  const app = createApp({
    svc, tg, bot, publicUrl, digestHour, webAppUrl,
    autoTick: env.AUTO_TICK !== "0",
    erp: erpConfig(env),
    sessionSecret: env.SESSION_SECRET,
    botToken: env.BOT_TOKEN ?? "",
    cronSecret: env.CRON_SECRET ?? "",
    allowDevLogin: env.ALLOW_DEV_LOGIN === "1" && !env.VERCEL,
    corsOrigin: env.CORS_ORIGIN ?? "*",
    staticDir: env.STATIC_DIR ? resolve(env.STATIC_DIR) : null,
  });
  return { db, svc, tg, bot, app, digestHour };
}
