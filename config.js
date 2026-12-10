// Настройки Qalqan (публичные — их видит любой посетитель сайта).
// Секретные ключи (service_role, Gemini, VirusTotal, почта) сюда НЕ вставлять: они хранятся
// в Supabase → Edge Functions → Secrets. Подробнее — README.md.
window.FS_CONFIG = {
  SUPABASE_URL: "https://ejvqvdsqjszsbvleltmw.supabase.co",           // адрес проекта Supabase; пусто — демо-режим без сервера
  SUPABASE_ANON_KEY: "sb_publishable_C3ssvibsCxwMO16nHaUJvg__f1Se55n",  // публичный ключ (anon / publishable)
  PAY_LINK: "https://kaspi.kz",          // ссылка на оплату (например, Kaspi Pay / QR)
  CARD: "4400 4303 2012 1988",           // карта для перевода (видна всем посетителям!)
  CARD_OWNER: "Ayazhan.O",               // имя получателя
  CONTACT_EMAIL: "corporate@fraudshield.kz", // почта для тарифа «Для бизнеса»
  LIMITS: { free: 10, premium: 300 },    // только для показа до входа; настоящие лимиты — в SQL (fs_daily_limit)
};
