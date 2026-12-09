// Biriktirilgan fayllarni saqlash: ikki xil joy, bir xil interfeys.
//  - BLOB_READ_WRITE_TOKEN berilsa — Vercel Blob (yopiq, "private" fayllar)
//  - aks holda — fayl baytlari bazaning o'zida (kompyuterda, testlarda, Blob ulanmagan bo'lsa)
// Interfeys: put(key, buf, mime) → { storage, blob_url, data }, read(row) → Buffer, remove(row)

export const MAX_FILE_BYTES = 4 * 1024 * 1024; // Vercel funksiyasi so'rov tanasi 4.5 MB dan oshmaydi

export function createStorage({ blobToken = "" } = {}) {
  const db = {
    kind: "db",
    async put(key, buf) { return { storage: "db", blob_url: null, data: buf }; },
    async read(row) { return row.data == null ? null : Buffer.from(row.data); },
    async remove() {},
  };
  if (!blobToken) return db;

  let sdk = null;
  const blob = async () => (sdk ??= await import("@vercel/blob"));
  return {
    kind: "blob",
    async put(key, buf, mime) {
      const { put } = await blob();
      const r = await put(`tasks/${key}`, buf, { access: "private", token: blobToken, addRandomSuffix: true, contentType: mime });
      return { storage: "blob", blob_url: r.url, data: null };
    },
    async read(row) {
      if (row.storage !== "blob") return db.read(row);
      const { get } = await blob();
      const r = await get(row.blob_url, { access: "private", token: blobToken });
      if (!r?.stream) return null;
      return Buffer.from(await new Response(r.stream).arrayBuffer());
    },
    async remove(row) {
      if (row.storage !== "blob" || !row.blob_url) return;
      const { del } = await blob();
      await del(row.blob_url, { token: blobToken }).catch(e => console.error("Blob faylini o'chirib bo'lmadi:", e.message));
    },
  };
}
