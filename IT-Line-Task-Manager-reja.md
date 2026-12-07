# IT-Line maktabi uchun Task Manager — reja

> Manba: TimePay24, TickTick va Tasko (Telegram bot) kabi platformalarning eng kuchli jihatlari.
> Eslatma: TimePay va TickTick bo'yicha xulosalar foydalanuvchi yuborgan skrinshotlarga asoslangan. Tasko bot sahifasini ochib bo'lmadi, shuning uchun u bo'yicha xulosa taxminiy.

---

## 1. Platformalardan nimani olamiz

| Platforma | Ajralib turgan jihati | IT-Line uchun nima olamiz |
|---|---|---|
| **TickTick** *(skrinshotlardan)* | Bayroqcha ko'rinishidagi rangli ustuvorlik: High 🔴 / Medium 🟡 / Low 🔵 / None. Ixcham vazifa kartasi: tepada sana, mas'ul va bayroqcha; pastda sarlavha, tavsif, checklist va loyiha nomi. Sana tanlagich ikki yorliqli: **Date** (Bugun / Ertaga / +7 kun / Kechqurun tugmalari, kalendar, Vaqt, Eslatma, Takrorlash) va **Duration** (boshlanish–tugash sanasi va soati, "All Day", vaqt zonasi Toshkent GMT+5, eslatma). Qo'shimcha menyu: fayl biriktirish, **shablondan qo'shish**, **eslatmaga aylantirish**. Kartada AI tugmasi (✦) va izohlar bor | Bayroqcha uslubidagi ustuvorlik, Date/Duration tanlagich, tezkor sana tugmalari, shablonlar, checklist, AI yordamchi |
| **TimePay** *(skrinshotdan)* | "Vazifalar ko'z oldingizda, bajarilishi nazorat ostida": chat, email va og'zaki topshiriqlar yo'qolmasligi uchun har bir topshiriq qayd etiladi, mas'ul belgilanadi, muddati kuzatiladi. **Drag & drop Kanban** doskalar. **Ustuvorlik, muddat va mas'ul**. Tashkilot tuzilmasi: **Filiallar → Bo'limlar → Lavozimlar → Xodimlar** (filialda manzil va radius, ya'ni joylashuvga qarab davomat). Bo'limlar: Boshqaruv paneli, Jadvallar, Moliya, Monitoring | Kanban, tashkilot tuzilmasi (filial, bo'lim, lavozim), vazifani filial yoki bo'limga bog'lash, monitoring paneli |
| **Tasko bot** *(taxminiy)* | Vazifalarni to'g'ridan-to'g'ri Telegram orqali berish va qabul qilish, bildirishnomalar | Telegram bot: yangi vazifa, deadline eslatmasi, "Bajarildi" tugmasi, kunlik hisobot |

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

### 4.2. Ko'rinishlar
- **Ro'yxat** — ustuvorlik va deadline bo'yicha saralangan
- **Kanban** — holat ustunlari, sudrab olib o'tish (drag & drop)
- **Kalendar** — kun/hafta/oy, deadline'lar bo'yicha
- **Eyzenxauer matritsasi** — Muhim/Shoshilinch 4 kvadrat
- *(2-bosqich)* **Timeline / Gantt** — loyihalar uchun

### 4.3. Aqlli ro'yxatlar
Bugun · Ertaga · Shu hafta · Muddati o'tgan · Menga berilgan · Men bergan · Tekshiruvni kutayotgan

### 4.4. Vaqt hisobi (TimePay24 uslubida)
- Vazifada **▶ Boshlash / ⏸ To'xtatish** taymeri
- Pomodoro rejimi (25/5 daqiqa)
- Taxminiy vs haqiqiy vaqt taqqoslash

### 4.5. Telegram bot (Tasko uslubida)
- Yangi vazifa berilganda xabar + tugmalar: **Qabul qildim / Bajarildi / Izoh**
- Deadline yaqinlashganda eslatma
- Har kuni ertalab "Bugungi vazifalaringiz" ro'yxati
- Botdan to'g'ridan-to'g'ri vazifa yaratish: `/new Hisobot tayyorlash ertaga @Aziz`
- *(2-bosqich)* Telegram Mini App — to'liq interfeys Telegram ichida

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
              holat[yangi|jarayonda|tekshiruvda|bajarildi|bekor],
              masul_id, yaratuvchi_id, project_id, deadline,
              boshlanish, tugash, butun_kun, vaqt_zonasi, taxminiy_daqiqa, takrorlanish_qoidasi, parent_id,
              yaratilgan, yangilangan, bajarilgan_vaqt)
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
| **2. Qulaylik** | 2–3 hafta | Telegram bot, eslatmalar, checklist, fayllar, kalendar, taymer/vaqt hisobi, aqlli ro'yxatlar, tez qo'shish satri |
| **3. Boshqaruv** | 2–3 hafta | Hisobotlar va eksport, takrorlanuvchi vazifalar, shablonlar, Eyzenxauer matritsasi, activity log |
| **4. Kengaytma** | keyinroq | Telegram Mini App, o'quvchilar uchun uyga vazifa moduli, Gantt, mobil ilova, AI yordamchi (vazifani avtomatik bo'lish, vaqtni taxmin qilish) |

---

## 9. Muvaffaqiyat mezonlari
- Xodimlarning 90%+ i vazifalarni platforma orqali oladi
- Muddati o'tgan vazifalar ulushi oyiga kamayib boradi
- Vazifa berishdan qabul qilishgacha o'rtacha vaqt < 1 soat (Telegram bot hisobiga)
