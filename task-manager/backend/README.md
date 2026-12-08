# IT-Line Vazifalar — backend (MVP)

REST API, Telegram bot va avtomatik eslatmalar. Node.js 22 va Express; ma'lumotlar bazasi SQLite (Node ichida o'rnatilgan, alohida server shart emas).

## Ishga tushirish

```bash
cd task-manager/backend
npm install
cp .env.example .env        # SESSION_SECRET'ni o'zgartiring, BOT_TOKEN'ni qo'ying
npm run seed                # namunaviy xodimlar, doskalar, vazifalar + taklif kodlari
npm start                   # http://localhost:3000/api/health
npm test                    # 27 ta test
```

`STATIC_DIR=..` bersangiz, server prototiplarni ham beradi: `http://localhost:3000/mini-app.html`.

## Telegram bot

1. @BotFather'da bot yarating va tokenni `.env` dagi `BOT_TOKEN` ga yozing.
2. Admin xodim qo'shadi (`POST /api/users`) va javobda `invite_code` oladi.
3. Xodim botga `/start <invite_code>` yuboradi (yoki `https://t.me/<bot>?start=<invite_code>` havolasini ochadi). Agar admin xodimning Telegram username'ini oldindan kiritgan bo'lsa, oddiy `/start` yetarli.
4. Mini App uchun `WEBAPP_URL` ga https manzil yozing; botda "📱 Ilovani ochish" tugmasi chiqadi.

Bot imkoniyatlari:
- Oddiy matn yuborilsa, vazifa yaratiladi: `ertaga 15:00 jadval tayyorlash @Aziz !dolzarb #o'quv ~2s`
- `/bugun`, `/mening`, `/kechikkan`, `/berganlarim`, `/yordam`
- Yangi vazifa, eslatma va kechikish xabarlari ostida tugmalar: 👍 Qabul qildim · ✅ Bajarildi · ⏰ Ertaga · 📂 Ochish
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
| POST | `/api/auth/dev` | `{ user_id }` — faqat `ALLOW_DEV_LOGIN=1` bo'lsa (lokal sinov) |
| GET | `/api/me` | Joriy xodim va yorliqlar soni |
| GET/POST | `/api/users`, PATCH `/api/users/:id` | Xodimlar (qo'shish/o'zgartirish — admin) |
| GET | `/api/departments`, `/api/boards`; POST `/api/boards` | Bo'limlar va doskalar |
| GET | `/api/tasks?tab=&board=&priority=&assignee=&status=&tag=&q=&sort=` | `tab`: active · mine · given · today · late · review · done · all; `sort`: due · priority · created |
| GET | `/api/tasks/counts` | Faol / Mening / Bugun / Kechikkan / Tekshiruvda / o'qilmagan xabarlar |
| POST | `/api/tasks` | `{ text }` (tez yozuv) yoki `{ title, description, priority, assignee_id, board_id, due_at \| start_at+end_at, all_day, estimate_min, reminder, repeat_rule, tags, checklist }` |
| GET/PATCH/DELETE | `/api/tasks/:id` | Vazifa (checklist, izohlar, tarix bilan) |
| POST | `/api/tasks/:id/move` | `{ status }`: new · doing · review · done · cancelled |
| POST | `/api/tasks/:id/postpone` | Ertaga shu vaqtga ko'chirish |
| POST/PATCH/DELETE | `/api/tasks/:id/checklist[/:itemId]` | Checklist qadamlari |
| POST | `/api/tasks/:id/comments` | Izoh |
| GET | `/api/notifications`; POST `/api/notifications/read` | Bildirishnomalar |
| GET | `/api/reports/summary?from=&to=` | Xodimlar bo'yicha: bajarilgan, o'z vaqtida %, ochiq, kechikkan |

## Tuzilma

```
src/
  index.js      serverni ishga tushirish (API + bot + rejalashtiruvchi)
  app.js        REST API manzillari
  service.js    biznes mantiq: vazifalar, ruxsatlar, qoidalar, bildirishnomalar
  parse.js      tez yozuv / ovozli matn tahlili
  bot.js        Telegram bot (long polling)
  telegram.js   Bot API mijozi va xabar tugmalari
  auth.js       Telegram initData tekshiruvi, sessiya tokeni
  scheduler.js  har daqiqalik eslatmalar va ertalabki hisobot
  db.js         SQLite sxemasi
  tz.js         Toshkent vaqti bilan ishlash
  seed.js       namunaviy ma'lumotlar
```

## Keyingi qadamlar

- Prototiplarni (`../index.html`, `../mini-app.html`) localStorage o'rniga shu API'ga ulash
- Production: PostgreSQL, HTTPS domen, bot uchun webhook
- 2-bosqich: fayl biriktirish, moslashtiriladigan ustunlar, vaqt hisobi (taymer)
