// Namunaviy ma'lumotlar: filial, bo'limlar, xodimlar, doskalar va bir nechta vazifa (sinov uchun).
import { randomBytes } from "node:crypto";
import { atDay } from "./tz.js";

export async function seedDemo(db, svc) {
  if (Number((await db.get("SELECT COUNT(*) AS n FROM users")).n) > 0) return null;
  const now = svc.now();
  const ins = async (sql, ...p) => Number((await db.get(`${sql} RETURNING id`, p)).id);

  const branch = await ins("INSERT INTO branches (name, address, radius_m) VALUES (?,?,?)", "IT-Line — Bosh filial", "Toshkent", 300);
  const dep = {};
  for (const [k, n] of [["edu", "O'quv bo'limi"], ["mkt", "Marketing"], ["adm", "Administratsiya"]]) dep[k] = await ins("INSERT INTO departments (name, branch_id) VALUES (?,?)", n, branch);
  // Taklif kodlari tasodifiy: ular orqali Telegram akkaunti xodimga bog'lanadi
  const user = (full_name, role, department_id, position, color) =>
    ins("INSERT INTO users (full_name, role, department_id, position, color, invite_code, created_at) VALUES (?,?,?,?,?,?,?)",
      full_name, role, department_id, position, color, randomBytes(4).toString("hex"), now);
  const u = {
    admin: await user("Direktor", "admin", dep.adm, "Direktor", "#14b8a6"),
    aziz: await user("Aziz Karimov", "manager", dep.edu, "O'quv bo'limi rahbari", "#6366f1"),
    dilnoza: await user("Dilnoza Rahimova", "staff", dep.edu, "Mentor", "#ec4899"),
    malika: await user("Malika Yusupova", "manager", dep.mkt, "Marketolog", "#0ea5e9"),
    sardor: await user("Sardor Tursunov", "staff", dep.adm, "Administrator", "#f59e0b"),
  };
  const board = (name, department_id, color) => ins("INSERT INTO boards (name, department_id, color, created_at) VALUES (?,?,?,?)", name, department_id, color, now);
  const b = { edu: await board("O'quv bo'limi", dep.edu, "#6366f1"), mkt: await board("Marketing", dep.mkt, "#ec4899"), adm: await board("Administratsiya", dep.adm, "#14b8a6") };

  const as = async id => svc.getUser(id);
  await svc.createTask(await as(u.admin), { title: "Bugungi davomatni tekshirish", priority: "high", assignee_id: u.sardor, board_id: b.adm, due_at: atDay(0, 10, 0, now), estimate_min: 30, repeat_rule: "weekdays", tags: ["davomat"] });
  await svc.createTask(await as(u.admin), { title: "Dekabr oyi dars jadvalini tayyorlash", priority: "high", assignee_id: u.aziz, board_id: b.edu, due_at: atDay(1, 15, 0, now), estimate_min: 120, tags: ["o'quv"],
    checklist: ["Guruhlar ro'yxatini olish", "Xonalar bandligini tekshirish", "Jadvalni o'qituvchilar bilan kelishish"] });
  await svc.createTask(await as(u.aziz), { title: "Frontend guruhi uchun oraliq imtihon", priority: "mid", assignee_id: u.dilnoza, board_id: b.edu, due_at: atDay(3, 11, 0, now), estimate_min: 90, tags: ["imtihon"] });
  await svc.createTask(await as(u.admin), { title: "Ochiq eshiklar kuni uchun banner", priority: "mid", assignee_id: u.malika, board_id: b.mkt, due_at: atDay(2, 17, 0, now), estimate_min: 90, tags: ["dizayn"] });
  await svc.createTask(await as(u.admin), { title: "Oylik to'lovlar hisobotini tayyorlash", assignee_id: u.sardor, board_id: b.adm, tags: ["to'lov"] });
  return { users: u, boards: b, departments: dep };
}
