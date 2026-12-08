// REST API (Express)
import express from "express";
import { HttpError } from "./service.js";
import { verifyInitData, signToken, verifyToken } from "./auth.js";

export function createApp({ svc, sessionSecret, botToken = "", allowDevLogin = false, corsOrigin = "*", staticDir = null }) {
  if (!sessionSecret || sessionSecret.length < 16) throw new Error("SESSION_SECRET kamida 16 belgidan iborat bo'lishi kerak");
  const app = express();
  app.disable("x-powered-by");
  app.use(express.json({ limit: "200kb" }));
  app.use((req, res, next) => {
    res.set("Access-Control-Allow-Origin", corsOrigin);
    res.set("Access-Control-Allow-Headers", "content-type, authorization");
    res.set("Access-Control-Allow-Methods", "GET, POST, PATCH, DELETE, OPTIONS");
    if (req.method === "OPTIONS") return res.sendStatus(204);
    next();
  });

  /* ---------- Kirish ---------- */
  const issue = user => ({ token: signToken({ uid: user.id }, sessionSecret), user: svc.publicUser(user) });

  app.post("/api/auth/telegram", (req, res) => {
    const tgUser = verifyInitData(req.body?.initData, botToken);
    if (!tgUser) throw new HttpError(401, "Telegram ma'lumotlari tasdiqlanmadi");
    const user = svc.linkTelegram(tgUser, req.body?.invite ?? null);
    if (!user) throw new HttpError(403, "Siz hali tizimga qo'shilmagansiz. Admin bilan bog'laning.");
    res.json(issue(user));
  });

  if (allowDevLogin) {
    // Faqat lokal sinov uchun: ALLOW_DEV_LOGIN=1
    app.post("/api/auth/dev", (req, res) => {
      const user = svc.getUser(Number(req.body?.user_id));
      if (!user || !user.active) throw new HttpError(404, "Foydalanuvchi topilmadi");
      res.json(issue(user));
    });
  }

  app.get("/api/health", (req, res) => res.json({ ok: true, time: svc.now() }));

  /* ---------- Shundan keyingi barcha so'rovlar token talab qiladi ---------- */
  const api = express.Router();
  api.use((req, res, next) => {
    const p = verifyToken((req.get("authorization") ?? "").replace(/^Bearer\s+/i, ""), sessionSecret);
    const user = p && svc.getUser(p.uid);
    if (!user || !user.active) throw new HttpError(401, "Avval tizimga kiring");
    req.user = user;
    next();
  });
  const id = v => { const n = Number(v); if (!Number.isInteger(n) || n <= 0) throw new HttpError(400, "ID noto'g'ri"); return n; };

  api.get("/me", (req, res) => res.json({ user: svc.publicUser(req.user), counts: svc.counts(req.user) }));

  api.get("/users", (req, res) => res.json(svc.listUsers()));
  api.post("/users", (req, res) => res.status(201).json(svc.createUser(req.user, req.body ?? {})));
  api.patch("/users/:id", (req, res) => res.json(svc.updateUser(req.user, id(req.params.id), req.body ?? {})));

  api.get("/departments", (req, res) => res.json(svc.listDepartments()));
  api.get("/boards", (req, res) => res.json(svc.listBoards()));
  api.post("/boards", (req, res) => res.status(201).json(svc.createBoard(req.user, req.body ?? {})));

  api.get("/tasks", (req, res) => res.json(svc.listTasks(req.user, req.query)));
  api.get("/tasks/counts", (req, res) => res.json(svc.counts(req.user)));
  api.post("/tasks", (req, res) => res.status(201).json(svc.createTask(req.user, { ...(req.body ?? {}), via: "web" })));
  api.get("/tasks/:id", (req, res) => res.json(svc.getTask(req.user, id(req.params.id))));
  api.patch("/tasks/:id", (req, res) => res.json(svc.updateTask(req.user, id(req.params.id), req.body ?? {})));
  api.delete("/tasks/:id", (req, res) => res.json(svc.deleteTask(req.user, id(req.params.id))));
  api.post("/tasks/:id/move", (req, res) => res.json(svc.moveTask(req.user, id(req.params.id), req.body?.status)));
  api.post("/tasks/:id/postpone", (req, res) => res.json(svc.postponeTask(req.user, id(req.params.id))));

  api.post("/tasks/:id/checklist", (req, res) => res.status(201).json(svc.addChecklist(req.user, id(req.params.id), req.body?.text)));
  api.patch("/tasks/:id/checklist/:itemId", (req, res) => res.json(svc.updateChecklist(req.user, id(req.params.id), id(req.params.itemId), req.body ?? {})));
  api.delete("/tasks/:id/checklist/:itemId", (req, res) => res.json(svc.deleteChecklist(req.user, id(req.params.id), id(req.params.itemId))));
  api.post("/tasks/:id/comments", (req, res) => res.status(201).json(svc.addComment(req.user, id(req.params.id), req.body?.text)));

  api.get("/notifications", (req, res) => res.json(svc.listNotifications(req.user, req.query.limit)));
  api.post("/notifications/read", (req, res) => res.json(svc.markNotificationsRead(req.user, req.body?.ids)));

  api.get("/reports/summary", (req, res) => res.json(svc.summary(req.user, { from: num(req.query.from), to: num(req.query.to) })));

  app.use("/api", api);
  app.use("/api", (req, res) => res.status(404).json({ error: "Bunday manzil yo'q" }));
  if (staticDir) app.use(express.static(staticDir));

  // Xatolar
  app.use((err, req, res, next) => {
    if (err instanceof HttpError) return res.status(err.status).json({ error: err.message });
    if (err.type === "entity.parse.failed") return res.status(400).json({ error: "JSON noto'g'ri" });
    console.error(err);
    res.status(500).json({ error: "Serverda xatolik" });
  });
  return app;
}
const num = v => (v === undefined || v === "" ? undefined : Number(v));
