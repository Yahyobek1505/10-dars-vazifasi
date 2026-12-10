# IT-Line Vazifalar — backend (MVP)

REST API, Telegram bot va avtomatik eslatmalar. Node.js 22 va Express.
Ma'lumotlar bazasi: kompyuterda — SQLite fayli (sozlash shart emas), Vercel'da — PostgreSQL (Neon). `DATABASE_URL` berilsa, Postgres ishlatiladi.

## Ishga tushirish

```bash
cd task-manager/backend
npm install
cp .env.example .env        # SESSION_SECRET'ni o'zgartiring, BOT_TOKEN'ni qo'ying
npm run seed                # namunaviy xodimlar, doskalar, vazifalar + taklif kodlari
npm start                   # http://localhost:3000/api/health
npm test                    # 47 ta test (Postgres'da: TEST_DATABASE_URL=postgres://... npm test)
```

`STATIC_DIR=..` bersangiz, server sahifalarni ham beradi:
- `http://localhost:3000/?dev=1` — kompyuter versiyasi: Kanban (drag-and-drop), Ro'yxat, Matritsa, Hisobot, Xodimlar
- `http://localhost:3000/app.html?dev=1` — Telegram Mini App
- `?dev=<xodim id>` faqat `ALLOW_DEV_LOGIN=1` bo'lganda ishlaydi; production'da kirish Telegram orqali
- `prototip.html`, `mini-app.html` — dastlabki prototiplar (namunaviy ma'lumotlar brauzerda saqlanadi)

## Vercel'ga joylashtirish

Vercel loyihasi `task-manager/` papkasidan quriladi (`task-manager/vercel.json`): prototiplar statik sahifa, `/api/*` — serverless funksiya (`task-manager/api/index.js`).

1. Vercel'da **Add New → Project** → GitHub repo → **Root Directory: `task-manager`** → Deploy.
2. **Storage → Create Database → Neon (Postgres)** → loyihaga ulang (`DATABASE_URL` o'zi qo'shiladi).
3. **Settings → Environment Variables**:
   - `SESSION_SECRET` — uzun tasodifiy satr
   - `CRON_SECRET` — uzun tasodifiy satr (cron va sozlash sahifasi kaliti)
   - `BOT_TOKEN` — @BotFather tokeni
   - (ixtiyoriy) **Storage → Create → Blob** ("Private") → loyihaga ulang: `BLOB_STORE_ID` o'zi qo'shiladi (OIDC orqali ishlaydi) va biriktirilgan fayllar Blob'da saqlanadi. Ulanmasa, fayllar Postgres bazasining o'zida turadi (har biri 4 MB gacha).
4. **Redeploy** qiling, so'ng bir marta oching: `https://<loyiha>.vercel.app/api/setup?key=<CRON_SECRET>`
   — baza va Direktor akkaunti yaratiladi, bot webhook'ga ulanadi, Direktor uchun Telegram havola chiqadi.
5. Eslatmalar va kechikishlar uch yo'l bilan tekshiriladi:
   - **Avtomatik:** har qanday so'rov (bot xabari, Mini App, sayt) kelganda, oxirgi tekshiruvdan 1 daqiqa o'tgan bo'lsa — fonda. O'chirish: `AUTO_TICK=0`.
   - **Vercel Cron:** kuniga bir marta (08:00 Toshkent) — ertalabki hisobot kafolatli ketishi uchun.
   - **cron-job.org (tavsiya):** hech kim ilovani ochmagan paytda ham eslatmalar o'z vaqtida kelishi uchun har 1–5 daqiqaga
     `https://<loyiha>.vercel.app/api/cron/tick?key=<CRON_SECRET>` ni qo'shing.

Eslatma: bot bir vaqtda faqat bitta joyda ishlay oladi. Vercel'da webhook ulangach, kompyuterdagi `npm start` botni yana polling'ga qaytaradi — sinovni tugatgach `/api/setup` ni qayta oching.

## Telegram bot

1. @BotFather'da bot yarating va tokenni `.env` dagi `BOT_TOKEN` ga yozing.
2. Admin Mini App'da **⚙️ → 👥 Xodimlar** bo'limida xodim qo'shadi va taklif havolasini oladi (yoki API: `POST /api/users`).
3. Xodim botga `/start <invite_code>` yuboradi (yoki `https://t.me/<bot>?start=<invite_code>` havolasini ochadi). Agar admin xodimning Telegram username'ini oldindan kiritgan bo'lsa, oddiy `/start` yetarli.
   Tizimda topilmagan odam botga yozsa, botga ulangan adminlarga so'rov boradi (sutkasiga bir marta): admin uni ro'yxatdagi xodimga bog'laydi, yangi xodim sifatida qo'shadi yoki rad etadi — bitta tugma bilan.
4. Mini App manzili: Vercel'da avtomatik `https://<sayt>/app.html`. `/api/setup` ochilganda bot menyusiga «Vazifalar» tugmasi qo'shiladi. Boshqa manzil kerak bo'lsa — `WEBAPP_URL`.

Bot imkoniyatlari:
- Oddiy matn yuborilsa, vazifa yaratiladi: `ertaga 15:00 jadval tayyorlash @Aziz !dolzarb #o'quv ~2s`
- `/bugun`, `/mening`, `/kechikkan`, `/berganlarim`, `/taymer`, `/yordam`
- Yangi vazifa, eslatma va kechikish xabarlari ostida tugmalar: 👍 Qabul qildim · ✅ Bajarildi · ⏰ Ertaga · ▶️ Taymer · 📂 Ochish
- Vazifa xabariga javob (Reply) qilib rasm, hujjat, video yoki ovozli xabar yuborilsa — vazifaga biriktiriladi (izohi bilan); matn yozilsa — izoh bo'ladi
- Vazifa bajarilganda, qabul qilinganda yoki tekshiruvga o'tganda bergan xodimga xabar
- Har kuni ertalab (`DIGEST_HOUR`, standart 08:00) bugungi va kechikkan vazifalar ro'yxati

## Avtomatik qoidalar

| Qachon | Nima bo'ladi |
|---|---|
| Muddat o'tdi | Ustuvorlik "Dolzarb"ga ko'tariladi, mas'ul va bergan xodimga xabar |
| Eslatma vaqti keldi (o'z vaqtida / 15 daq / 1 soat / 1 kun oldin) | Mas'ulga eslatma |
| Checklist to'liq bajarildi | Vazifa "Tekshiruvda"ga o'tadi |
| "Jarayonda"ga o'tkazilmoqda | Bir xodimda 3 tadan ko'p bo'lsa, rad etiladi (409) |
| Takrorlanuvchi vazifa bajarildi | Keyingisi yaratiladi (har kuni / ish kunlari / har hafta / har oy) |
| Taymer yoqildi | "Yangi" vazifa "Jarayonda"ga o'tadi; xodimning avvalgi taymeri to'xtaydi (bir vaqtda bittasi) |
| Vazifa bajarildi / o'chirildi | Undagi yoqiq taymerlar to'xtaydi |
| Taymer 12 soatdan beri yoqiq | 12 soat bilan yopiladi, xodimga xabar |

## Rollar

| Rol | Ko'radi | O'zgartiradi |
|---|---|---|
| `admin` | Hammasini | Hammasini, xodim va doska qo'shadi, hisobotlar |
| `manager` | O'z bo'limi doskalari + o'zi mas'ul yoki bergan vazifalar | O'z bo'limidagi vazifalar, doska yaratadi, bo'lim hisoboti |
| `staff` | O'z bo'limi doskalari + o'zi mas'ul yoki bergan vazifalar | O'zi mas'ul yoki bergan vazifalar (mas'ulni almashtirish va o'chirish — faqat bergan xodim yoki rahbar) |

## API

Barcha so'rovlar (kirishdan tashqari) `Authorization: Bearer <token>` talab qiladi. Vaqtlar epoch millisekundda.

| Metod | Manzil | Tavsif |
|---|---|---|
| POST | `/api/auth/telegram` | `{ initData }` — Mini App'dan kirish → `{ token, user }` |
| POST | `/api/auth/bot` | Kompyuterdan kirish: `{ code, url }` — `url` botni ochadi, foydalanuvchi «✅ Ha» ni bosadi |
| GET | `/api/auth/bot/:code` | 202 — kutilmoqda, 200 — `{ token, user }`, 410 — eskirgan (5 daqiqa, bir martalik) |
| POST | `/api/telegram/webhook` | Telegram yangilanishlari (maxfiy sarlavha bilan himoyalangan) |
| GET/POST | `/api/cron/tick` | Eslatmalar, kechikishlar, ertalabki hisobot — `CRON_SECRET` bilan |
| GET | `/api/setup?key=` | Bir martalik sozlash: baza, Direktor, webhook — `CRON_SECRET` bilan |
| POST | `/api/auth/dev` | `{ user_id }` — faqat `ALLOW_DEV_LOGIN=1` bo'lsa (lokal sinov) |
| GET | `/api/me` | Joriy xodim va yorliqlar soni |
| GET/POST | `/api/users`, PATCH `/api/users/:id` | Xodimlar (qo'shish/o'zgartirish — admin) |
| GET/POST | `/api/joins`; `/api/joins/:tgId/approve` `{user_id?}`; `/api/joins/:tgId/reject` | Botga kirgan, tizimda yo'q odamlarning so'rovlari (admin): mavjud xodimga bog'lash, yangi xodim yaratish yoki rad etish |
| GET | `/api/departments`, `/api/boards`; POST `/api/boards` | Bo'limlar va doskalar (har bir doska `columns` bilan) |
| POST/PATCH/DELETE | `/api/boards/:id/columns[/:colId]`; PUT `/api/boards/:id/columns/order` `{ids}` | Doska ustunlari: nom, rang, holat turi (new/doing/review/done), tartib. Admin yoki shu bo'lim rahbari. Har bir turda kamida bitta ustun qoladi |
| GET | `/api/tasks?tab=&board=&priority=&assignee=&status=&tag=&q=&sort=` | `tab`: active · mine · given · today · late · review · done · all; `sort`: due · priority · created |
| GET | `/api/tasks/counts` | Faol / Mening / Bugun / Kechikkan / Tekshiruvda / o'qilmagan xabarlar |
| POST | `/api/tasks/parse` | `{ text }` — tez yozuvdan nima tanilganini ko'rsatadi (saqlamaydi) |
| POST | `/api/tasks` | `{ text }` (tez yozuv) yoki `{ title, description, priority, assignee_id, board_id, due_at \| start_at+end_at, all_day, estimate_min, reminder, repeat_rule, tags, checklist }` |
| GET/PATCH/DELETE | `/api/tasks/:id` | Vazifa (checklist, izohlar, tarix bilan) |
| POST | `/api/tasks/:id/move` | `{ status }`: new · doing · review · done · cancelled; yoki `{ column_id }` — doska ustuniga (turi boshqacha bo'lsa, holat ham o'zgaradi) |
| POST | `/api/tasks/:id/postpone` | Ertaga shu vaqtga ko'chirish |
| POST/PATCH/DELETE | `/api/tasks/:id/checklist[/:itemId]` | Checklist qadamlari |
| POST | `/api/tasks/:id/comments` | Izoh |
| POST | `/api/tasks/:id/files` | Fayl biriktirish: tana — faylning o'zi (`Content-Type: application/octet-stream`), sarlavhalar `X-File-Name` (URL-kodlangan) va `X-File-Type`. 4 MB gacha, vazifaga 20 tagacha |
| GET/DELETE | `/api/tasks/:id/files/:fileId` | Yuklab olish (`?inline=1` — rasm/PDF brauzerda ochiladi) va o'chirish (yuklagan xodim yoki vazifani bergan) |
| POST | `/api/tasks/:id/files/:fileId/link` | Tokensiz yuklab olish havolasi, 10 daqiqa amal qiladi (Telegram Mini App uchun) |
| GET | `/api/timer`; POST `/api/timer/stop` | Joriy taymer (yo'q bo'lsa `null`) va uni to'xtatish |
| POST | `/api/tasks/:id/timer` | Shu vazifada taymerni boshlash |
| POST | `/api/tasks/:id/time` | `{ minutes }`: vaqtni qo'lda qo'shish (1–1440) |
| DELETE | `/api/tasks/:id/time/:entryId` | Vaqt yozuvini o'chirish (o'ziniki yoki rahbar) |
| GET | `/api/notifications`; POST `/api/notifications/read` | Bildirishnomalar |
| GET | `/api/reports/summary?from=&to=` | Xodimlar bo'yicha: bajarilgan, o'z vaqtida %, ochiq, kechikkan, sarflangan vaqt |

## Tuzilma

```
src/
  index.js      kompyuterda ishga tushirish (API + bot polling + har daqiqalik tick)
  runtime.js    muhit o'zgaruvchilaridan ilovani yig'ish (kompyuter va Vercel uchun umumiy)
  app.js        REST API, Telegram webhook, /api/cron/tick, /api/setup
  service.js    biznes mantiq: vazifalar, ruxsatlar, qoidalar, bildirishnomalar
  parse.js      tez yozuv / ovozli matn tahlili
  bot.js        Telegram bot (long polling)
  telegram.js   Bot API mijozi va xabar tugmalari
  auth.js       Telegram initData tekshiruvi, sessiya tokeni
  db.js         baza adapterlari: SQLite va PostgreSQL
  storage.js    biriktirilgan fayllar: Vercel Blob yoki bazaning o'zi
  erp.js        ITLINE platformasi bilan integratsiya (kalit tekshiruvi, xodimlar ro'yxati)
  tz.js         Toshkent vaqti bilan ishlash
  seed.js       namunaviy ma'lumotlar
```

## Keyingi qadamlar

- 2-bosqich: moslashtiriladigan ustunlar
