// Ma'lumotlar bazasi: ikki xil adapter, bir xil interfeys.
//  - DATABASE_URL (yoki POSTGRES_URL) berilsa — PostgreSQL (Vercel + Neon)
//  - aks holda — SQLite fayli (kompyuterda ishlatish va testlar uchun)
// Interfeys: all(sql, params), get(sql, params), run(sql, params), transaction(fn), close()
// SQL'da `?` belgilari ishlatiladi; Postgres adapteri ularni $1, $2 ... ga aylantiradi.

import { AsyncLocalStorage } from "node:async_hooks";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";

function schema(dialect) {
  const PG = dialect === "pg";
  const ID = PG ? "BIGSERIAL PRIMARY KEY" : "INTEGER PRIMARY KEY";
  const INT = PG ? "BIGINT" : "INTEGER"; // vaqtlar millisekundda — 32 bitga sig'maydi
  return `
CREATE TABLE IF NOT EXISTS branches (
  id ${ID},
  name TEXT NOT NULL,
  address TEXT,
  lat REAL, lng REAL, radius_m ${INT}
);
CREATE TABLE IF NOT EXISTS departments (
  id ${ID},
  name TEXT NOT NULL,
  branch_id ${INT} REFERENCES branches(id),
  head_id ${INT}
);
CREATE TABLE IF NOT EXISTS users (
  id ${ID},
  full_name TEXT NOT NULL,
  position TEXT,
  role TEXT NOT NULL DEFAULT 'staff' CHECK (role IN ('admin','manager','staff')),
  department_id ${INT} REFERENCES departments(id),
  telegram_id ${INT} UNIQUE,
  telegram_username TEXT,
  invite_code TEXT UNIQUE,
  color TEXT,
  active ${INT} NOT NULL DEFAULT 1,
  created_at ${INT} NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_users_tg_username ON users (lower(telegram_username));
CREATE TABLE IF NOT EXISTS boards (
  id ${ID},
  name TEXT NOT NULL,
  department_id ${INT} REFERENCES departments(id),
  color TEXT,
  created_at ${INT} NOT NULL
);
CREATE TABLE IF NOT EXISTS tasks (
  id ${ID},
  board_id ${INT} NOT NULL REFERENCES boards(id),
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  priority TEXT NOT NULL DEFAULT 'none' CHECK (priority IN ('high','mid','low','none')),
  status TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('new','doing','review','done','cancelled')),
  assignee_id ${INT} NOT NULL REFERENCES users(id),
  creator_id ${INT} NOT NULL REFERENCES users(id),
  due_at ${INT},
  start_at ${INT},
  end_at ${INT},
  all_day ${INT} NOT NULL DEFAULT 0,
  estimate_min ${INT},
  reminder TEXT NOT NULL DEFAULT 'ontime' CHECK (reminder IN ('none','ontime','15m','1h','1d')),
  repeat_rule TEXT NOT NULL DEFAULT 'none' CHECK (repeat_rule IN ('none','daily','weekdays','weekly','monthly')),
  escalated ${INT} NOT NULL DEFAULT 0,
  reminded_at ${INT},
  completed_at ${INT},
  created_at ${INT} NOT NULL,
  updated_at ${INT} NOT NULL,
  deleted_at ${INT}
);
CREATE INDEX IF NOT EXISTS idx_tasks_assignee ON tasks(assignee_id, status);
CREATE INDEX IF NOT EXISTS idx_tasks_board ON tasks(board_id, status);
CREATE INDEX IF NOT EXISTS idx_tasks_due ON tasks(due_at);
CREATE TABLE IF NOT EXISTS task_tags (
  task_id ${INT} NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  tag TEXT NOT NULL,
  PRIMARY KEY (task_id, tag)
);
CREATE TABLE IF NOT EXISTS checklist_items (
  id ${ID},
  task_id ${INT} NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  text TEXT NOT NULL,
  done ${INT} NOT NULL DEFAULT 0,
  position ${INT} NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS comments (
  id ${ID},
  task_id ${INT} NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  user_id ${INT} NOT NULL REFERENCES users(id),
  text TEXT NOT NULL,
  created_at ${INT} NOT NULL
);
CREATE TABLE IF NOT EXISTS activity_log (
  id ${ID},
  task_id ${INT} NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  user_id ${INT} REFERENCES users(id),
  action TEXT NOT NULL,
  details TEXT,
  created_at ${INT} NOT NULL
);
CREATE TABLE IF NOT EXISTS notifications (
  id ${ID},
  user_id ${INT} NOT NULL REFERENCES users(id),
  task_id ${INT} REFERENCES tasks(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,
  text TEXT NOT NULL,
  read ${INT} NOT NULL DEFAULT 0,
  sent_tg ${INT} NOT NULL DEFAULT 0,
  created_at ${INT} NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_notif_user ON notifications(user_id, read);
CREATE TABLE IF NOT EXISTS time_entries (
  id ${ID},
  task_id ${INT} NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  user_id ${INT} NOT NULL REFERENCES users(id),
  started_at ${INT} NOT NULL,
  ended_at ${INT},
  manual ${INT} NOT NULL DEFAULT 0,
  created_at ${INT} NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_time_task ON time_entries(task_id);
CREATE INDEX IF NOT EXISTS idx_time_user ON time_entries(user_id, ended_at);
CREATE UNIQUE INDEX IF NOT EXISTS idx_time_running ON time_entries(user_id) WHERE ended_at IS NULL;
CREATE TABLE IF NOT EXISTS attachments (
  id ${ID},
  task_id ${INT} NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  user_id ${INT} NOT NULL REFERENCES users(id),
  name TEXT NOT NULL,
  mime TEXT NOT NULL,
  size ${INT} NOT NULL,
  storage TEXT NOT NULL,
  blob_url TEXT,
  data ${PG ? "BYTEA" : "BLOB"},
  created_at ${INT} NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_attach_task ON attachments(task_id);
CREATE TABLE IF NOT EXISTS board_columns (
  id ${ID},
  board_id ${INT} NOT NULL REFERENCES boards(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('new','doing','review','done')),
  color TEXT,
  position ${INT} NOT NULL DEFAULT 0,
  is_default ${INT} NOT NULL DEFAULT 0,
  created_at ${INT} NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_bcol_board ON board_columns(board_id, position);
CREATE UNIQUE INDEX IF NOT EXISTS idx_bcol_default ON board_columns(board_id, kind) WHERE is_default = 1;
CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT);
`;
}

// Mavjud bazalarga keyin qo'shilgan ustunlar (CREATE TABLE IF NOT EXISTS ularni qo'shmaydi)
const COLUMNS = [
  ["users", "erp_id", "INT"], // ITLINE platformasidagi foydalanuvchi ID'si (integratsiya)
  ["tasks", "column_id", "INT"], // doskadagi moslashtirilgan ustun (NULL — shu holatdagi birinchi ustun)
];
const AFTER = `CREATE UNIQUE INDEX IF NOT EXISTS idx_users_erp ON users (erp_id);`;

/** Sozlamalarga qarab bazani ochadi va jadvallarni yaratadi */
export async function openDb({ url = null, file = ":memory:" } = {}) {
  return url ? openPostgres(url) : openSqlite(file);
}

async function openSqlite(file) {
  const { DatabaseSync } = await import("node:sqlite");
  if (file !== ":memory:") mkdirSync(dirname(file), { recursive: true });
  const raw = new DatabaseSync(file);
  raw.exec("PRAGMA foreign_keys = ON;");
  if (file !== ":memory:") raw.exec("PRAGMA journal_mode = WAL;");
  raw.exec(schema("sqlite"));
  for (const [table, col, type] of COLUMNS) {
    if (!raw.prepare(`PRAGMA table_info(${table})`).all().some(c => c.name === col)) raw.exec(`ALTER TABLE ${table} ADD COLUMN ${col} ${type === "INT" ? "INTEGER" : type}`);
  }
  raw.exec(AFTER);
  const plain = r => (r ? { ...r } : r);
  return {
    dialect: "sqlite",
    async all(sql, p = []) { return raw.prepare(sql).all(...p).map(plain); },
    async get(sql, p = []) { return plain(raw.prepare(sql).get(...p)); },
    async run(sql, p = []) { return { changes: Number(raw.prepare(sql).run(...p).changes) }; },
    async transaction(fn) {
      // node:sqlite sinxron ishlaydi: tranzaksiya ichida tarmoq kutilmaydi, shuning uchun so'rovlar aralashmaydi
      raw.exec("BEGIN");
      try { const r = await fn(); raw.exec("COMMIT"); return r; }
      catch (e) { raw.exec("ROLLBACK"); throw e; }
    },
    async close() { raw.close(); },
  };
}

async function openPostgres(url) {
  const { default: pg } = await import("pg");
  pg.types.setTypeParser(20, v => Number(v));   // BIGINT → son
  pg.types.setTypeParser(1700, v => Number(v)); // NUMERIC (SUM natijasi) → son
  const pool = new pg.Pool({ connectionString: url, max: Number(process.env.PG_POOL_MAX ?? 3), idleTimeoutMillis: 10_000 });
  const als = new AsyncLocalStorage(); // tranzaksiya ichidagi so'rovlar bitta ulanishdan o'tsin
  const conn = () => als.getStore() ?? pool;
  const tr = sql => {
    let i = 0;
    return sql
      .replace(/\?/g, () => `$${++i}`)
      .replace(/group_concat\(([^,]+),\s*','\)/gi, "string_agg($1, ',')")
      .replace(/\bLIKE\b/g, "ILIKE");
  };
  const query = async (sql, p) => conn().query(tr(sql), p);

  // Bir vaqtda ishga tushgan nusxalar jadvallarni ikki marta yaratmasin
  const c = await pool.connect();
  try {
    await c.query("SELECT pg_advisory_lock(727001)");
    await c.query(schema("pg"));
    for (const [table, col, type] of COLUMNS) await c.query(`ALTER TABLE ${table} ADD COLUMN IF NOT EXISTS ${col} ${type === "INT" ? "BIGINT" : type}`);
    await c.query(AFTER);
  } finally {
    await c.query("SELECT pg_advisory_unlock(727001)").catch(() => {});
    c.release();
  }

  return {
    dialect: "pg",
    async all(sql, p = []) { return (await query(sql, p)).rows; },
    async get(sql, p = []) { return (await query(sql, p)).rows[0]; },
    async run(sql, p = []) { return { changes: (await query(sql, p)).rowCount }; },
    async transaction(fn) {
      if (als.getStore()) return fn();
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        const r = await als.run(client, fn);
        await client.query("COMMIT");
        return r;
      } catch (e) {
        await client.query("ROLLBACK").catch(() => {});
        throw e;
      } finally { client.release(); }
    },
    async close() { await pool.end(); },
  };
}
