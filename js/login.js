/* Qalqan — страница входа: переключение языка, показ пароля, вход и сброс пароля через Supabase.
   После входа открывается приложение (app.html) на нужной странице (?next=pricing и т. п.). */
(function () {
  "use strict";

  // Ссылки из писем (подтверждение почты, сброс пароля) обрабатывает приложение
  if (/(^#|&)(access_token|refresh_token|error_description|error_code)=/.test(location.hash)) {
    location.replace("app.html" + location.search + location.hash);
    return;
  }

  const I = window.FSI18n, B = window.FSBackend;
  const $ = (id) => document.getElementById(id);
  const PAGES = ["home", "qr", "history", "pricing", "checkout", "account", "assistant", "admin", "about"];

  /* ---------- Тексты: русские берём из разметки, английские — здесь ---------- */
  function harvest() {
    const ru = {};
    document.querySelectorAll("[data-i18n]").forEach((el) => {
      const k = el.dataset.i18n;
      if (k.startsWith("lg.") && !(k in ru)) ru[k] = el.textContent.trim();
    });
    document.querySelectorAll("[data-i18n-ph]").forEach((el) => { ru[el.dataset.i18nPh] = el.getAttribute("placeholder") || ""; });
    document.querySelectorAll("[data-i18n-aria]").forEach((el) => { if (!(el.dataset.i18nAria in ru)) ru[el.dataset.i18nAria] = el.getAttribute("aria-label") || ""; });
    return ru;
  }
  const RU_DYN = {
    "lg.hide_pass": "Скрыть пароль",
    "lg.need_email": "Введите корректный email.",
    "lg.need_pass": "Введите пароль.",
    "lg.reset_need_email": "Введите email выше — и мы пришлём ссылку для смены пароля.",
    "lg.demo": "Демо-режим: сервер не подключён, вход не нужен. Открываем приложение…",
    "lg.already": "Вы уже вошли — открываем приложение…",
  };
  const EN = {
    "lg.title": "Qalqan — Sign in",
    "lg.back": "Home",
    "lg.kicker": "Protection from online fraud",
    "lg.side_title": "Check links, SMS and QR codes before you tap",
    "lg.p1": "10 full online checks a day — free",
    "lg.p2": "Check history and statistics in your account",
    "lg.p3": "Premium: QR scanner, AI assistant and page analysis",
    "lg.sample": "Imitates Kaspi · .xyz zone",
    "lg.sample_badge": "dangerous · 90/100",
    "lg.h1": "Sign in",
    "lg.lead": "Sign in to check links against threat databases and see your check history.",
    "lg.runner": "Check before you click",
    "lg.header": "SIGN IN",
    "lg.home": "Qalqan — home page",
    "lg.subtitle": "Link, SMS and QR checks",
    "lg.mini": "Protection from online fraud",
    "lg.email_label": "Email",
    "lg.email_ph": "Enter your email",
    "lg.pass_label": "Password",
    "lg.pass_ph": "Enter your password",
    "lg.show_pass": "Show password",
    "lg.hide_pass": "Hide password",
    "lg.forgot": "Forgot your password?",
    "lg.btn": "Sign in",
    "lg.no_account": "No account yet?",
    "lg.signup": "Sign up",
    "lg.footer": "© 2026 Qalqan · a student project at Narxoz University",
    "lg.help": "Help",
    "lg.need_email": "Enter a valid email.",
    "lg.need_pass": "Enter your password.",
    "lg.reset_need_email": "Enter your email above and we will send you a password reset link.",
    "lg.demo": "Demo mode: no server is connected, so no sign-in is needed. Opening the app…",
    "lg.already": "You are already signed in — opening the app…",
  };
  I.extend({ ru: Object.assign(harvest(), RU_DYN), en: EN });
  I.apply();
  document.querySelectorAll("[data-lang]").forEach((b) => b.addEventListener("click", () => I.setLang(b.dataset.lang)));

  /* ---------- Куда вернуться после входа ---------- */
  const next = new URLSearchParams(location.search).get("next");
  const target = "app.html#" + (next && PAGES.includes(next) && next !== "account" ? next : "home");

  /* ---------- Сообщения в карточке ---------- */
  const box = $("loginMsg");
  function say(text, ok) {
    box.textContent = text;
    box.classList.toggle("ok", !!ok);
    box.hidden = !text;
  }
  const errText = (e) => (e && e.key && I.has(e.key) ? I.t(e.key, e.extra || undefined) : I.t("common.error"));
  const validEmail = (s) => /^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,}$/.test(s);

  /* ---------- Показать / скрыть пароль ---------- */
  const pass = $("password"), eye = $("eyeBtn");
  eye.addEventListener("click", () => {
    const show = pass.type === "password";
    pass.type = show ? "text" : "password";
    eye.setAttribute("aria-pressed", String(show));
    eye.setAttribute("aria-label", I.t(show ? "lg.hide_pass" : "lg.show_pass"));
  });

  /* ---------- Вход ---------- */
  const form = $("loginForm"), email = $("username"), btn = $("loginBtn");
  let busy = false;
  const ready = B.init().catch(() => {});

  ready.then(() => {
    if (B.mode !== "cloud") return;
    if (B.user) { say(I.t("lg.already"), true); location.replace(target); }
  });

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (busy) return;
    const mail = email.value.trim().toLowerCase();
    if (B.mode !== "cloud") { say(I.t("lg.demo"), true); setTimeout(() => location.assign(target), 900); return; }
    if (!validEmail(mail)) { say(I.t("lg.need_email")); email.focus(); return; }
    if (!pass.value) { say(I.t("lg.need_pass")); pass.focus(); return; }
    busy = true;
    btn.disabled = true;
    say("");
    try {
      await ready;
      await B.signIn(mail, pass.value);
      location.replace(target);
    } catch (err) {
      say(errText(err));
      pass.select();
    } finally {
      busy = false;
      btn.disabled = false;
    }
  });

  /* ---------- Забыли пароль: письмо со ссылкой на введённую почту ---------- */
  $("forgotLink").addEventListener("click", async (e) => {
    e.preventDefault();
    if (B.mode !== "cloud") { say(I.t("acc.server_off")); return; }
    const mail = email.value.trim().toLowerCase();
    if (!validEmail(mail)) { say(I.t("lg.reset_need_email")); email.focus(); return; }
    try {
      await ready;
      await B.resetPassword(mail);
      say(I.t("acc.reset_sent", { email: mail }), true);
    } catch (err) {
      say(errText(err));
    }
  });

  if ("serviceWorker" in navigator && location.protocol === "https:") navigator.serviceWorker.register("sw.js").catch(() => {});
})();
