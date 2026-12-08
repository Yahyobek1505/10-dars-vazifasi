// npm run seed — bo'sh bazaga namunaviy ma'lumotlar qo'shadi va taklif kodlarini chiqaradi
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import { openDb } from "./db.js";
import { createService } from "./service.js";
import { seedDemo } from "./seed.js";

const here = dirname(fileURLToPath(import.meta.url));
const db = await openDb({ url: process.env.DATABASE_URL || process.env.POSTGRES_URL || null, file: process.env.DB_FILE ?? resolve(here, "../data/itline.db") });
const svc = createService(db);
const res = await seedDemo(db, svc);
if (!res) {
  console.log("Bazada allaqachon ma'lumot bor — hech narsa qo'shilmadi.");
} else {
  console.log("Namunaviy ma'lumotlar qo'shildi. Xodimlar va Telegram taklif kodlari:");
  for (const u of await db.all("SELECT id, full_name, role, invite_code FROM users ORDER BY id")) {
    console.log(`  #${u.id}  ${u.full_name.padEnd(20)} ${u.role.padEnd(8)} /start ${u.invite_code}`);
  }
}
await db.close();
