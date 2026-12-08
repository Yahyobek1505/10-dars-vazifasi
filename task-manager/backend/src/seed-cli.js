// npm run seed — bo'sh bazaga namunaviy ma'lumotlar qo'shadi va taklif kodlarini chiqaradi
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import { openDb } from "./db.js";
import { createService } from "./service.js";
import { seedDemo } from "./seed.js";

const here = dirname(fileURLToPath(import.meta.url));
const db = openDb(process.env.DB_FILE ?? resolve(here, "../data/itline.db"));
const svc = createService(db);
const res = seedDemo(db, svc);
if (!res) {
  console.log("Bazada allaqachon ma'lumot bor — hech narsa qo'shilmadi.");
} else {
  console.log("Namunaviy ma'lumotlar qo'shildi. Xodimlar va Telegram taklif kodlari:");
  for (const u of db.prepare("SELECT id, full_name, role, invite_code FROM users").all()) {
    console.log(`  #${u.id}  ${u.full_name.padEnd(20)} ${u.role.padEnd(8)} /start ${u.invite_code}`);
  }
}
