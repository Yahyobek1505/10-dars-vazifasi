// Namunaviy ma'lumotlar: filial, bo'limlar, xodimlar, doskalar va bir nechta vazifa.
import { randomBytes } from "node:crypto";
import { atDay } from "./tz.js";

export function seedDemo(db, svc) {
  if (db.prepare("SELECT COUNT(*) AS n FROM users").get().n > 0) return null;
  const now = svc.now();
  const run = (sql, ...p) => Number(db.prepare(sql).run(...p).lastInsertRowid);

  const branch = run("INSERT INTO branches (name, address, radius_m) VALUES (?,?,?)", "IT-Line — Bosh filial", "Toshkent", 300);
  const dep = {
    edu: run("INSERT INTO departments (name, branch_id) VALUES (?,?)", "O'quv bo'limi", branch),
    mkt: run("INSERT INTO departments (name, branch_id) VALUES (?,?)", "Marketing", branch),
    adm: run("INSERT INTO departments (name, branch_id) VALUES (?,?)", "Administratsiya", branch),
  };
  // Taklif kodlari tasodifiy: ular orqali Telegram akkaunti xodimga bog'lanadi
  const user = (full_name, role, department_id, position, color) =>
    run(`INSERT INTO users (full_name, role, department_id, position, color, invite_code, created_at) VALUES (?,?,?,?,?,?,?)`,
      full_name, role, department_id, position, color, randomBytes(4).toString("hex"), now);
  const u = {
    admin: user("Direktor", "admin", dep.adm, "Direktor", "#14b8a6"),
    aziz: user("Aziz Karimov", "manager", dep.edu, "O'quv bo'limi rahbari", "#6366f1"),
    dilnoza: user("Dilnoza Rahimova", "staff", dep.edu, "Mentor", "#ec4899"),
    malika: user("Malika Yusupova", "manager", dep.mkt, "Marketolog", "#0ea5e9"),
    sardor: user("Sardor Tursunov", "staff", dep.adm, "Administrator", "#f59e0b"),
  };
  const board = (name, department_id, color) => run("INSERT INTO boards (name, department_id, color, created_at) VALUES (?,?,?,?)", name, department_id, color, now);
  const b = { edu: board("O'quv bo'limi", dep.edu, "#6366f1"), mkt: board("Marketing", dep.mkt, "#ec4899"), adm: board("Administratsiya", dep.adm, "#14b8a6") };

  const as = id => svc.getUser(id);
  svc.createTask(as(u.admin), { title: "Bugungi davomatni tekshirish", priority: "high", assignee_id: u.sardor, board_id: b.adm, due_at: atDay(0, 10, 0, now), estimate_min: 30, repeat_rule: "weekdays", tags: ["davomat"] });
  svc.createTask(as(u.admin), { title: "Dekabr oyi dars jadvalini tayyorlash", priority: "high", assignee_id: u.aziz, board_id: b.edu, due_at: atDay(1, 15, 0, now), estimate_min: 120, tags: ["o'quv"],
    checklist: ["Guruhlar ro'yxatini olish", "Xonalar bandligini tekshirish", "Jadvalni o'qituvchilar bilan kelishish"] });
  svc.createTask(as(u.aziz), { title: "Frontend guruhi uchun oraliq imtihon", priority: "mid", assignee_id: u.dilnoza, board_id: b.edu, due_at: atDay(3, 11, 0, now), estimate_min: 90, tags: ["imtihon"] });
  svc.createTask(as(u.admin), { title: "Ochiq eshiklar kuni uchun banner", priority: "mid", assignee_id: u.malika, board_id: b.mkt, due_at: atDay(2, 17, 0, now), estimate_min: 90, tags: ["dizayn"] });
  svc.createTask(as(u.admin), { title: "Oylik to'lovlar hisobotini tayyorlash", assignee_id: u.sardor, board_id: b.adm, tags: ["to'lov"] });
  return { users: u, boards: b, departments: dep };
}
