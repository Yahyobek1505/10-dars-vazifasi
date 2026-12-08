// Vercel serverless funksiyasi: /api/* so'rovlarini Express ilovasiga uzatadi
import { buildFromEnv } from "../backend/src/runtime.js";

let ready = null; // bir nusxa ichida baza va ilova qayta ishlatiladi

export default async function handler(req, res) {
  try {
    ready ??= buildFromEnv().then(x => x.app);
    const app = await ready;
    await new Promise(resolve => {
      res.on("finish", resolve);
      res.on("close", resolve);
      app(req, res);
    });
  } catch (e) {
    ready = null;
    console.error("Ishga tushirishda xato:", e);
    if (!res.headersSent) {
      res.statusCode = 500;
      res.setHeader("content-type", "application/json; charset=utf-8");
      res.end(JSON.stringify({ error: `Server sozlanmagan: ${e.message}` }));
    }
  }
}
