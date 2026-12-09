// ITLINE platformasi (maktab ERP'si) bilan integratsiya.
//  - ERP_API_URL           — platforma manzili, masalan https://itline-maktabi-platformasi-new.vercel.app
//  - ERP_INTEGRATION_KEY   — xodimlar ro'yxatini olish kaliti (platformadagi TASKS_INTEGRATION_KEY bilan bir xil)
//  - ERP_SSO_SECRET        — parolsiz kirish kalitlarini tekshirish siri (platformadagi TASKS_SSO_SECRET bilan bir xil)
// Biror qiymat bo'sh bo'lsa — integratsiya o'chiq, tizim mustaqil ishlayveradi.
import { createHmac, timingSafeEqual } from "node:crypto";

export const SSO_ISSUER = "itline-erp";
export const SSO_AUDIENCE = "itline-tasks";

export function erpConfig(env = process.env) {
  const url = (env.ERP_API_URL ?? "").replace(/\/+$/, "");
  const key = env.ERP_INTEGRATION_KEY ?? "";
  const ssoSecret = env.ERP_SSO_SECRET ?? "";
  return { url, key, ssoSecret, enabled: !!(url && key && ssoSecret) };
}

/**
 * Platforma bergan bir martalik kalitni (HS256 JWT) tekshiradi.
 * @returns {object|null} { sub, name, role, jti, exp } yoki null
 */
export function verifyErpToken(token, secret, now = Date.now()) {
  if (!secret || typeof token !== "string") return null;
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  const [h, p, sig] = parts;
  let header, payload;
  try {
    header = JSON.parse(Buffer.from(h, "base64url").toString());
    payload = JSON.parse(Buffer.from(p, "base64url").toString());
  } catch { return null; }
  if (header.alg !== "HS256") return null; // "none" va boshqa algoritmlar qabul qilinmaydi
  const expected = createHmac("sha256", secret).update(`${h}.${p}`).digest("base64url");
  const a = Buffer.from(expected), b = Buffer.from(sig);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  const sec = now / 1000;
  if (payload.iss !== SSO_ISSUER || payload.aud !== SSO_AUDIENCE) return null;
  if (!Number.isFinite(payload.exp) || payload.exp < sec - 5) return null; // 5 soniya soat farqiga
  if (Number.isFinite(payload.iat) && payload.iat > sec + 60) return null;
  if (!/^\d+$/.test(String(payload.sub ?? "")) || typeof payload.jti !== "string" || payload.jti.length < 8) return null;
  return payload;
}

/** Platformadan xodimlar ro'yxatini olish: { users: [{ id, full_name, role, position, department, active }] } */
export async function fetchRoster({ url, key }, fetchImpl = globalThis.fetch) {
  const res = await fetchImpl(`${url}/api/integrations/tasks/roster/`, {
    headers: { authorization: `Bearer ${key}`, accept: "application/json" },
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) throw new Error(`ITLINE platformasi javobi: ${res.status}`);
  const data = await res.json();
  if (!Array.isArray(data?.users)) throw new Error("ITLINE platformasi ro'yxati noto'g'ri");
  return data;
}
