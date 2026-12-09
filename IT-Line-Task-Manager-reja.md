# IT-Line maktabi uchun Task Manager — reja

> Manba: TimePay, TickTick, Tasko (Telegram Mini App) va Trello platformalarining eng kuchli jihatlari.
> Eslatma: TimePay, TickTick va Tasko bo'yicha xulosalar foydalanuvchi yuborgan skrinshotlarga asoslangan. Trello bo'yicha xulosalar uning ma'lum funksiyalaridan olingan (sayt jonli ochilmadi).

---

## 1. Platformalardan nimani olamiz

| Platforma | Ajralib turgan jihati | IT-Line uchun nima olamiz |
|---|---|---|
| **TickTick** *(skrinshotlardan)* | Bayroqcha ko'rinishidagi rangli ustuvorlik: High 🔴 / Medium 🟡 / Low 🔵 / None. Ixcham vazifa kartasi: tepada sana, mas'ul va bayroqcha; pastda sarlavha, tavsif, checklist va loyiha nomi. Sana tanlagich ikki yorliqli: **Date** (Bugun / Ertaga / +7 kun / Kechqurun tugmalari, kalendar, Vaqt, Eslatma, Takrorlash) va **Duration** (boshlanish–tugash sanasi va soati, "All Day", vaqt zonasi Toshkent GMT+5, eslatma). Qo'shimcha menyu: fayl biriktirish, **shablondan qo'shish**, **eslatmaga aylantirish**. Kartada AI tugmasi (✦) va izohlar bor | Bayroqcha uslubidagi ustuvorlik, Date/Duration tanlagich, tezkor sana tugmalari, shablonlar, checklist, AI yordamchi |
| **TimePay** *(skrinshotdan)* | "Vazifalar ko'z oldingizda, bajarilishi nazorat ostida": chat, email va og'zaki topshiriqlar yo'qolmasligi uchun har bir topshiriq qayd etiladi, mas'ul belgilanadi, muddati kuzatiladi. **Drag & drop Kanban** doskalar. **Ustuvorlik, muddat va mas'ul**. Tashkilot tuzilmasi: **Filiallar → Bo'limlar → Lavozimlar → Xodimlar** (filialda manzil va radius, ya'ni joylashuvga qarab davomat). Bo'limlar: Boshqaruv paneli, Jadvallar, Moliya, Monitoring | Kanban, tashkilot tuzilmasi (filial, bo'lim, lavozim), vazifani filial yoki bo'limga bog'lash, monitoring paneli |
| **Tasko** *(skrinshotdan)* | Telegram ichida ishlaydigan **Mini App**, qorong'i mavzu. Tepada: profil (@username), **⇆ ish joyini almashtirish**, bildirishnomalar, yordam, sozlamalar. Yorliqlar: **Faol · Mening · Bugun · Kechikkan** (soni bilan). Qidiruv + filtr + saralash. Vazifalar **holat bo'yicha guruhlangan** ("YANGI", yig'iladigan, soni bilan). Ixcham karta: checkbox, sarlavha, mas'ul avatari, "…" menyusi. **🎤 Ovoz bilan vazifa qo'shish** va **+** tugmasi. Yangi foydalanuvchiga maslahat: *"Birinchi vazifa tayyor. Muddat qo'shsangiz, bot vaqtida eslatadi"* + **Muddat qo'shish** tugmasi | Telegram Mini App, 4 ta tezkor yorliq, holat bo'yicha guruhlash, ovozli kiritish, aqlli maslahatlar (onboarding), bir nechta ish joyi |
| **Trello** *(ma'lum funksiyalar)* | **Doska → Ustunlar (ro'yxatlar) → Kartalar**, kartani drag & drop bilan boshqa ustunga o'tkazish. Rangli **yorliqlar (labels)**, a'zolar, muddat, checklist, fayllar, karta muqovasi (rasm), izohlar va **faollik tarixi**. **Butler avtomatlashtirish**: "karta *Bajarildi*ga o'tsa → belgilash va xabar yuborish" kabi qoidalar. Doska va karta **shablonlari**, **maxsus maydonlar (custom fields)**, Power-Up integratsiyalari, Board / Table / Calendar / Timeline / Dashboard ko'rinishlari, arxiv, kuzatish (watch), klaviatura yorliqlari | Moslashtiriladigan ustunlar, avtomatlashtirish qoidalari, maxsus maydonlar, doska shablonlari, Table ko'rinishi, karta muqovasi va yorliqlar |

---

## 2. Vazifa (topshiriq) kartasi — maydonlar

| Maydon | Tavsif |
|---|---|
| **Sarlavha** | Majburiy, qisqa |
| **Tavsif** | Matn, havolalar, rasmlar |
| **Ustuvorlik (toifa)** | 🔴 **Dolzarb** · 🟡 **O'rta** · 🟢 **Quyi** (+ "Belgilanmagan"). TickTick'dagidek bayroqcha belgisi bilan ko'rsatiladi |
| **Holat (status)** | Yangi → Jarayonda → Tekshiruvda → Bajarildi (+ Bekor qilingan) |
| **Mas'ul** | Bitta asosiy javobgar xodim |
| **Kuzatuvchilar** | Natijani ko'rib turadigan boshqa xodimlar |
| **Deadline** | Sana + soat (Date rejimi) |
| **Vaqt oralig'i** | Boshlanish va tugash sanasi + soati, "Butun kun" belgisi, vaqt zonasi Toshkent GMT+5 (Duration rejimi). Kalendarda blok sifatida ko'rinadi |
| **Taxminiy vaqt** | Masalan: 2 soat 30 daqiqa. Duration'dan avtomatik hisoblanadi yoki qo'lda kiritiladi |
| **Haqiqiy sarflangan vaqt** | Taymer orqali yoki qo'lda kiritiladi |
| **Filial / bo'lim / loyiha** | TimePay'dagidek tuzilma: Filial → Bo'lim → Loyiha (o'quv bo'limi, marketing, administratsiya...) |
| **Teglar** | #dars, #reklama, #toʻlov, #imtihon ... |
| **Checklist** | Kichik qadamlar, foiz ko'rsatkichi bilan |
| **Fayllar** | Hujjat, rasm, video biriktirish |
| **Izohlar** | Muhokama, @eslatish (mention) |
| **Takrorlanish** | Har kuni / har hafta / har oy / maxsus |
| **Eslatma** | Deadline'dan 1 kun, 1 soat oldin va h.k. |
| **Tarix** | Kim, qachon, nimani o'zgartirgani (audit log) |

> **Muhim:** "Dolzarb / O'rta / Quyi" — bu *ustuvorlik*. *Holat* (Yangi, Jarayonda, Bajarildi) undan alohida bo'lgani ma'qul: shunda "dolzarb, lekin hali boshlanmagan" vazifalarni ko'rish mumkin bo'ladi.

---

## 3. Rollar va ruxsatlar

Tashkilot tuzilmasi TimePay'dagidek bo'ladi: **Filiallar → Bo'limlar → Lavozimlar → Xodimlar**. Rol lavozimga bog'lanadi, vazifalarni esa filial yoki bo'lim bo'yicha filtrlash mumkin.

| Rol | Imkoniyatlar |
|---|---|
| **Direktor / Admin** | Hamma narsa: foydalanuvchilar, bo'limlar, barcha vazifalar va hisobotlar |
| **Bo'lim rahbari / Menejer** | O'z bo'limida vazifa yaratish, taqsimlash, tekshirish, hisobot ko'rish |
| **Xodim (o'qituvchi, mentor, administrator, marketolog)** | O'ziga berilgan vazifalarni bajarish, vaqt yozish, izoh qoldirish, shaxsiy vazifa qo'shish |
| **O'quvchi** *(2-bosqich, ixtiyoriy)* | Uyga vazifalarni ko'rish, topshirish, holatini kuzatish |

---

## 4. Asosiy funksiyalar

### 4.1. Tez qo'shish (TickTick uslubida)
Bir qatorda yozish: `Ertaga 15:00 dars jadvalini tayyorlash @Aziz !dolzarb #o'quv ~2s`
- `ertaga 15:00` → deadline
- `@Aziz` → mas'ul
- `!dolzarb` → ustuvorlik
- `#o'quv` → teg
- `~2s` → taxminiy vaqt (2 soat)

### 4.1.1. Sana tanlagich (TickTick uslubida)
- **Date** yorlig'i: tezkor tugmalar (☀ Bugun, 🌅 Ertaga, +7 Keyingi hafta, 🌙 Bugun kechqurun), kalendar, **Vaqt**, **Eslatma**, **Takrorlash**
- **Duration** yorlig'i: boshlanish/tugash sanasi va soati, "Butun kun", vaqt zonasi, eslatma ("o'z vaqtida", 15 daqiqa oldin...), takrorlash
- Pastda **Tozalash** va **OK** tugmalari

### 4.1.2. Vazifa kartasi tuzilishi (TickTick uslubida)
- Tepada ixcham satr: sana · mas'ul · ustuvorlik bayroqchasi
- O'rtada: sarlavha, tavsif (kim taklif qilgan, qachon, kim nazorat qiladi) va checklist qadamlari
- Pastda: loyiha/filial nomi, matn formatlash, izohlar, "…" menyusi (fayl biriktirish, shablondan qo'shish, eslatmaga aylantirish)
- ✦ AI tugmasi: tavsifdan checklist yaratish, vaqtni taxmin qilish

### 4.1.3. Doskalar va Kanban (Trello + TimePay uslubida)
- Har bir bo'lim yoki loyiha uchun alohida **doska**
- **Ustunlar moslashtiriladi**: standart Yangi → Jarayonda → Tekshiruvda → Bajarildi, lekin har bir doska o'z ustunlarini qo'shishi mumkin (masalan, marketing: G'oya → Dizayn → Tasdiqlash → E'lon qilindi)
- Kartani **drag & drop** bilan boshqa ustunga o'tkazish holatni o'zgartiradi va tarixga yoziladi
- Ustunda **WIP limit** (masalan, "Jarayonda" ustunida bir xodimga 3 tadan ko'p vazifa bo'lmasin)
- Kartada: ustuvorlik bayroqchasi, rangli yorliqlar, mas'ul avatari, muddat (kechiksa qizil), checklist foizi (3/5), izohlar soni, ixtiyoriy muqova rasm
- Tez tahrirlash: kartani ochmasdan mas'ul, muddat va ustuvorlikni o'zgartirish
- Doska shablonlari: "Yangi guruh ochish", "Imtihon tashkil qilish", "Reklama kampaniyasi"

### 4.1.4. Avtomatlashtirish qoidalari (Trello Butler uslubida)
"**Agar … bo'lsa → … qil**" ko'rinishidagi oddiy qoidalar:
- Karta "Bajarildi"ga o'tsa → vazifa yopiladi, yaratuvchiga Telegram xabari boradi
- Karta "Tekshiruvda"ga o'tsa → bo'lim rahbari avtomatik kuzatuvchi bo'ladi
- Muddat o'tsa → ustuvorlik "Dolzarb"ga ko'tariladi, rahbarga xabar yuboriladi
- Har dushanba 09:00 da → "Haftalik reja" vazifasi shablondan yaratiladi
- Checklist to'liq bajarilsa → karta "Tekshiruvda"ga o'tadi

### 4.1.5. Maxsus maydonlar (Trello uslubida)
Har bir doska o'z maydonlarini qo'shishi mumkin: matn, raqam, sana, ro'yxat, checkbox. Masalan: "Guruh raqami", "Byudjet (so'm)", "O'quvchilar soni".

### 4.2. Ko'rinishlar
- **Ro'yxat** — ustuvorlik va deadline bo'yicha saralangan
- **Kanban (Doska)** — holat ustunlari, sudrab olib o'tish (drag & drop)
- **Jadval (Table)** — Excel'ga o'xshash ko'rinish: barcha maydonlar ustunlarda, ommaviy tahrirlash
- **Guruhlangan ro'yxat** (Tasko uslubida) — holat bo'yicha yig'iladigan bo'limlar ("YANGI 3", "JARAYONDA 5")
- **Kalendar** — kun/hafta/oy, deadline'lar bo'yicha
- **Eyzenxauer matritsasi** — Muhim/Shoshilinch 4 kvadrat
- *(2-bosqich)* **Timeline / Gantt** — loyihalar uchun

### 4.3. Aqlli ro'yxatlar
Asosiy ekranda Tasko'dagidek 4 ta tezkor yorliq (soni bilan): **Faol · Mening · Bugun · Kechikkan**.
Qo'shimcha ro'yxatlar: Ertaga · Shu hafta · Men bergan · Tekshiruvni kutayotgan.
Yonida qidiruv, filtr (mas'ul, ustuvorlik, teg, filial) va saralash (muddat, ustuvorlik, yaratilgan sana) tugmalari bo'ladi.

### 4.3.1. Ovoz bilan vazifa qo'shish (Tasko uslubida)
🎤 tugmasi: "Ertaga soat 3 da Azizga dars jadvalini tayyorlashni topshir, dolzarb" deb gapiriladi. Nutq matnga aylantiriladi va tez qo'shish satri kabi tahlil qilinadi: muddat, mas'ul, ustuvorlik avtomatik to'ldiriladi. Telegram botga yuborilgan ovozli xabar ham shunday ishlaydi.

### 4.3.2. Aqlli maslahatlar (onboarding)
Kichik bildirishnomalar foydalanuvchini keyingi qadamga undaydi: *"Vazifa yaratildi. Muddat qo'shsangiz, bot vaqtida eslatadi"* va **[Muddat qo'shish]** tugmasi. Xuddi shunday: mas'ul belgilanmagan, ustuvorlik tanlanmagan holatlar uchun.

### 4.4. Vaqt hisobi (TimePay24 uslubida)
- Vazifada **▶ Boshlash / ⏸ To'xtatish** taymeri
- Pomodoro rejimi (25/5 daqiqa)
- Taxminiy vs haqiqiy vaqt taqqoslash

### 4.5. Telegram bot (Tasko uslubida)
- Yangi vazifa berilganda xabar + tugmalar: **Qabul qildim / Bajarildi / Izoh**
- Deadline yaqinlashganda eslatma
- Har kuni ertalab "Bugungi vazifalaringiz" ro'yxati
- Botdan to'g'ridan-to'g'ri vazifa yaratish: `/new Hisobot tayyorlash ertaga @Aziz`
- **Telegram Mini App** (Tasko uslubida) — to'liq interfeys Telegram ichida: yorliqlar, qidiruv, kartalar, ovozli kiritish. Qo'shimcha login kerak emas, Telegram akkaunti orqali kiriladi
- Bir nechta ish joyi (⇆): bir xodim bir nechta filial yoki loyihada ishlasa, ular orasida tez almashadi

### 4.6. Bildirishnomalar
Platforma ichida (qo'ng'iroqcha), Telegram, ixtiyoriy email.
Hodisalar: yangi vazifa, holat o'zgarishi, izoh/mention, deadline yaqin, muddati o'tdi.

### 4.7. Hisobotlar va dashboard
- Bajarilgan / muddati o'tgan vazifalar soni (xodim, bo'lim bo'yicha)
- O'z vaqtida bajarish foizi
- Rejalashtirilgan va sarflangan vaqt
- Haftalik/oylik eksport (Excel, PDF)

### 4.8. Qo'shimcha qulayliklar
- Vazifa shablonlari (masalan, "Yangi guruh ochish" — tayyor checklist bilan)
- Qidiruv va filtrlar (mas'ul, teg, ustuvorlik, sana)
- Arxiv va savat (o'chirilganlarni tiklash)
- Qorong'i rejim, mobilga moslashuvchan dizayn
- O'zbek (lotin/kirill) va rus tillari

---

## 5. Ma'lumotlar bazasi (asosiy jadvallar)

```
branches     (id, nomi, manzil, lat, lng, radius_m)
departments  (id, nomi, filial_id, rahbar_id)
positions    (id, nomi, rol)
users        (id, ism, telefon, telegram_id, lavozim_id, bo'lim_id, aktiv)
projects     (id, nomi, bo'lim_id, rang)
tasks        (id, sarlavha, tavsif, ustuvorlik[dolzarb|orta|quyi],
              holat[yangi|jarayonda|tekshiruvda|bajarildi|bekor], board_id, column_id, tartib,
              masul_id, yaratuvchi_id, project_id, deadline,
              boshlanish, tugash, butun_kun, vaqt_zonasi, taxminiy_daqiqa, takrorlanish_qoidasi, parent_id,
              yaratilgan, yangilangan, bajarilgan_vaqt)
boards       (id, nomi, bo'lim_id, shablon_dan)
board_columns(id, board_id, nomi, tartib, wip_limit, yakuniy_mi)
custom_fields(id, board_id, nomi, turi, variantlar_json)
task_field_values (task_id, field_id, qiymat)
automation_rules  (id, board_id, trigger_json, action_json, aktiv)
labels       (id, board_id, nomi, rang)
task_watchers   (task_id, user_id)
task_templates  (id, nomi, tavsif, ustuvorlik, checklist_json)
checklist_items (id, task_id, matn, bajarildi, tartib)
tags / task_tags
comments     (id, task_id, user_id, matn, vaqt)
attachments  (id, task_id, fayl_url, nomi, hajmi)
time_entries (id, task_id, user_id, boshlandi, tugadi, daqiqa)
reminders    (id, task_id, vaqt, yuborildi)
activity_log (id, task_id, user_id, harakat, eski, yangi, vaqt)
notifications(id, user_id, turi, task_id, o'qildi)
```

---

## 6. Texnologiyalar (taklif)

| Qism | Texnologiya |
|---|---|
| Frontend | React (yoki Next.js) + TypeScript, Tailwind CSS, drag & drop uchun dnd-kit |
| Backend | Node.js (NestJS/Express) yoki Python (Django/FastAPI) |
| Baza | PostgreSQL |
| Real vaqt | WebSocket (Socket.IO) |
| Fon vazifalar | Redis + navbat (eslatmalar, takrorlanish, kunlik hisobot) |
| Telegram | Bot API (grammY / aiogram), keyinroq Mini App |
| Fayllar | S3-mos saqlash |

Agar IT-Line platformasining o'z stack'i bo'lsa, task manager uning ichida modul sifatida, umumiy foydalanuvchilar va avtorizatsiya bilan qurilgani yaxshi.

---

## 7. Ekranlar

1. Kirish (login / Telegram orqali kirish)
2. Dashboard — bugungi vazifalar, muddati o'tganlar, statistika
3. Vazifalar — Ro'yxat / Kanban / Kalendar / Matritsa almashtirgich
4. Vazifa kartasi (yon panel yoki modal)
5. Loyihalar va bo'limlar
6. Hisobotlar
7. Sozlamalar — foydalanuvchilar, rollar, teglar, shablonlar, bildirishnomalar

---

## 8. Bosqichlar

| Bosqich | Davomiyligi (taxm.) | Natija |
|---|---|---|
| **1. MVP** | 3–4 hafta | Foydalanuvchilar va rollar, vazifa CRUD, 3 ustuvorlik, holatlar, mas'ul, deadline, taxminiy vaqt, Ro'yxat + Kanban, izohlar, filtrlar, platforma ichidagi bildirishnomalar |
| **2. Qulaylik** | 2–3 hafta | Telegram bot va Mini App (4 yorliq, ovozli kiritish), moslashtiriladigan ustunlar, eslatmalar, checklist, fayllar, kalendar, taymer/vaqt hisobi, aqlli ro'yxatlar, tez qo'shish satri |
| **3. Boshqaruv** | 2–3 hafta | Avtomatlashtirish qoidalari, maxsus maydonlar, Jadval ko'rinishi, doska shablonlari, hisobotlar va eksport, takrorlanuvchi vazifalar, shablonlar, Eyzenxauer matritsasi, activity log |
| **4. Kengaytma** | keyinroq | O'quvchilar uchun uyga vazifa moduli, Gantt, mobil ilova, AI yordamchi (vazifani avtomatik bo'lish, vaqtni taxmin qilish) |

---

## 9. Muvaffaqiyat mezonlari
- Xodimlarning 90%+ i vazifalarni platforma orqali oladi
- Muddati o'tgan vazifalar ulushi oyiga kamayib boradi
- Vazifa berishdan qabul qilishgacha o'rtacha vaqt < 1 soat (Telegram bot hisobiga)
