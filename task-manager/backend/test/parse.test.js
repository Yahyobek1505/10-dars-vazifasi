import { test } from "node:test";
import assert from "node:assert/strict";
import { parseQuick } from "../src/parse.js";
import { atDay } from "../src/tz.js";

const users = [
  { id: 1, full_name: "Yahyobek O'rinboyev", telegram_username: "Yahyohon_15" },
  { id: 2, full_name: "Aziz Karimov", telegram_username: null },
  { id: 3, full_name: "Malika Yusupova", telegram_username: "malika_y" },
];
// 2026-12-08 09:00 Toshkent
const NOW = Date.UTC(2026, 11, 8, 4, 0);

test("to'liq qisqa yozuv", () => {
  const r = parseQuick("ertaga 15:00 dars jadvalini tayyorlash @Aziz !dolzarb #o'quv ~2s", users, NOW);
  assert.equal(r.title, "Dars jadvalini tayyorlash");
  assert.equal(r.assigneeId, 2);
  assert.equal(r.priority, "high");
  assert.deepEqual(r.tags, ["o'quv"]);
  assert.equal(r.estimateMin, 120);
  assert.equal(r.dueAt, atDay(1, 15, 0, NOW));
});

test("ovozdan kelgan gap: 'Azizga', 'soat 3 da', 'dolzarb'", () => {
  const r = parseQuick("Ertaga soat 3 da Azizga dars jadvalini tayyorlash, dolzarb", users, NOW);
  assert.equal(r.assigneeId, 2);
  assert.equal(r.priority, "high");
  assert.equal(r.dueAt, atDay(1, 15, 0, NOW));
  assert.equal(r.title, "Dars jadvalini tayyorlash");
});

test("telegram username va o'rta ustuvorlik", () => {
  const r = parseQuick("banner chizish @malika_y !o'rta ~30d", users, NOW);
  assert.equal(r.assigneeId, 3);
  assert.equal(r.priority, "mid");
  assert.equal(r.estimateMin, 30);
  assert.equal(r.dueAt, null);
});

test("noma'lum ism va '-ga' bilan tugaydigan so'z sarlavhada qoladi", () => {
  const r = parseQuick("Toshkentga borish @Bobur", users, NOW);
  assert.equal(r.title, "Toshkentga borish @Bobur");
  assert.equal(r.assigneeId, null);
});

test("faqat soat aytilgan va u o'tib ketgan — ertaga", () => {
  const r = parseQuick("hisobot 08:30", users, NOW);
  assert.equal(r.dueAt, atDay(1, 8, 30, NOW));
  const r2 = parseQuick("hisobot 17:00", users, NOW);
  assert.equal(r2.dueAt, atDay(0, 17, 0, NOW));
});

test("faqat kun aytilsa — 18:00", () => {
  assert.equal(parseQuick("indinga hisobot", users, NOW).dueAt, atDay(2, 18, 0, NOW));
});
