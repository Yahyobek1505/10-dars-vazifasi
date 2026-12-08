import { test } from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { verifyInitData, signToken, verifyToken } from "../src/auth.js";

const BOT = "123456:TEST-token";
export function makeInitData(user, botToken = BOT, authDate = Math.floor(Date.now() / 1000)) {
  const p = new URLSearchParams({ auth_date: String(authDate), query_id: "AAE", user: JSON.stringify(user) });
  const dcs = [...p.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([k, v]) => `${k}=${v}`).join("\n");
  const secret = createHmac("sha256", "WebAppData").update(botToken).digest();
  p.set("hash", createHmac("sha256", secret).update(dcs).digest("hex"));
  return p.toString();
}

test("to'g'ri initData qabul qilinadi", () => {
  const u = verifyInitData(makeInitData({ id: 42, username: "ali" }), BOT);
  assert.equal(u.id, 42);
});

test("boshqa token bilan imzolangan yoki o'zgartirilgan initData rad etiladi", () => {
  assert.equal(verifyInitData(makeInitData({ id: 42 }, "other:token"), BOT), null);
  const tampered = makeInitData({ id: 42 }).replace("42", "43");
  assert.equal(verifyInitData(tampered, BOT), null);
});

test("eskirgan initData rad etiladi", () => {
  assert.equal(verifyInitData(makeInitData({ id: 1 }, BOT, Math.floor(Date.now() / 1000) - 2 * 86400), BOT), null);
});

test("sessiya tokeni", () => {
  const t = signToken({ uid: 7 }, "secret-secret-secret");
  assert.equal(verifyToken(t, "secret-secret-secret").uid, 7);
  assert.equal(verifyToken(t, "boshqa-secret-secret"), null);
  assert.equal(verifyToken(signToken({ uid: 7 }, "secret-secret-secret", -10), "secret-secret-secret"), null);
});
