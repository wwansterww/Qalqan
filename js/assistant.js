/* Qalqan — помощник. Для всех — базовые ответы по правилам и проверка присланных ссылок/SMS.
   Вошедшим — AI (Groq / Llama, запасной — Gemini) через серверную функцию chat; ключи хранятся только на сервере. */
(function () {
  "use strict";
  const A = window.FSAnalyzer, B = window.FSBackend, I = window.FSI18n, App = window.FSApp;
  const { t, th, esc } = I;
  const $ = (s) => document.querySelector(s);
  const dialog = []; // {role: "user" | "bot", text} — только в памяти, не сохраняется
  let pendingState = null, busy = false;

  const ANSWERS = [
    { keys: /ввел|ввёл|ввела|украл|украли|списали|взломал|взломали|перешел|перешёл|перешла|сообщил[аи]? код|назвал[аи]? код|stolen|hacked|i entered|i clicked|lost money/i,
      ru: "Действуйте спокойно, но быстро:\n1. Если вводили данные карты или называли код — сразу заблокируйте карту в приложении банка или по номеру на карте.\n2. Если вводили пароль — смените его на настоящем сайте и везде, где он повторяется.\n3. Включите двухфакторную защиту.\n4. Если скачали файл, не открывайте его и проверьте устройство антивирусом.\n5. Если пропали деньги — сообщите в банк и в полицию (102). Сохраните скриншоты.\nЕсли вы только открыли ссылку и ничего не вводили, закройте страницу и ничего не скачивайте.",
      en: "Act calmly but quickly:\n1. If you shared card data or a code, block the card in your bank app right away.\n2. Change any password you entered, everywhere you reuse it.\n3. Turn on two-factor authentication.\n4. Do not open downloaded files; scan your device.\n5. If money is missing, contact your bank and the police (102). Keep screenshots." },
    { keys: /служб\S* безопасност|звон\S* из банка|позвонил\S* из банка|сотрудник\S* банка|security service|call(ed|s)? from (the |my )?bank|bank employee/i,
      ru: "Это одна из самых частых схем. Настоящий банк **никогда** не просит назвать код из SMS, перевести деньги на «безопасный счёт» или установить приложение для удалённого доступа.\n• Положите трубку.\n• Сами позвоните в банк по номеру на обороте карты или в официальном приложении.\n• Никому не называйте коды, CVV и PIN.",
      en: "This is one of the most common scams. A real bank **never** asks for SMS codes, a transfer to a “safe account” or installing a remote-access app.\n• Hang up.\n• Call your bank yourself using the number on your card or in the official app.\n• Never share codes, CVV or PIN." },
    { keys: /sms|смс|код из|одноразов|otp|cvv|\bpin\b|пин-?код|code/i,
      ru: "Никому не сообщайте SMS-коды, CVV и PIN — даже тем, кто представляется сотрудником банка или полиции. Положите трубку и сами позвоните в банк по официальному номеру.",
      en: "Never share SMS codes, CVV or PIN, even with someone claiming to be your bank or the police. Hang up and call the official number yourself." },
    { keys: /парол|password/i,
      ru: "Надёжный пароль:\n• не короче 12–16 символов, можно фразу из нескольких случайных слов;\n• свой для каждого сайта;\n• без имени и даты рождения.\nИспользуйте менеджер паролей и двухфакторную защиту. Qalqan при регистрации проверяет пароль по базе утечек.",
      en: "A strong password:\n• 12–16+ characters, a phrase of random words works well;\n• unique for every site;\n• no names or birthdays.\nUse a password manager and two-factor authentication." },
    { keys: /qr|кюар/i,
      ru: "Откройте вкладку «QR-сканер»: включите камеру или загрузите фото QR-кода. Сканер покажет, что внутри, и проверит ссылку — сама она не откроется. Будьте осторожны с QR-кодами на наклейках: мошенники клеят свои поверх настоящих.",
      en: "Open the “QR scanner” tab, start the camera or upload a photo. It shows what is inside and checks the link without opening it. Be careful with stickers: scammers paste their own codes over real ones." },
    { keys: /фишинг|phishing|мошенн|обман|scam|fraud/i,
      ru: "Фишинг — это обман, при котором мошенники выдают себя за банк, магазин или знакомого, чтобы получить пароли, данные карты или деньги.\nПризнаки: спешка и угрозы, неожиданный выигрыш, странный адрес сайта, просьба назвать код.",
      en: "Phishing is when scammers pretend to be a bank, shop or someone you know to get passwords, card data or money.\nWarning signs: urgency and threats, surprise prizes, odd web addresses, requests for codes." },
    { keys: /премиум|premium|оплат|купить|подписк|тариф|pay|price|buy|trial|пробн/i,
      ru: () => `Premium: неделя — ${App.price("w1")}, месяц — ${App.price("m1")}, год — ${App.price("y1")} (вкладка «Тарифы»). Бесплатного пробного периода нет. В Premium: ${B.me.premium_limit} полных онлайн-проверок в день вместо ${B.me.free_limit}, анализ содержимого страниц и QR-сканер. AI-помощник бесплатен для всех. Как оплатить: оформите заказ — получите код, переведите сумму на карту с этим кодом в комментарии и прикрепите чек. Подписка включится, когда администратор подтвердит перевод.`,
      en: () => `Premium: a week — ${App.price("w1")}, a month — ${App.price("m1")}, a year — ${App.price("y1")} (see “Pricing”). There is no free trial. It gives ${B.me.premium_limit} full online checks per day instead of ${B.me.free_limit}, page content analysis and the QR scanner. The AI assistant is free for everyone. To pay, create an order, transfer the amount to the card with the order code in the comment and attach the receipt. The subscription starts when an administrator confirms the transfer.` },
    { keys: /ссылк|сайт|link|website|url/i,
      ru: "Вставьте ссылку или весь текст SMS прямо сюда — я проверю их по правилам и онлайн-базам угроз. Не открывайте подозрительную ссылку.",
      en: "Paste the link or the whole SMS here and I will check it with rules and online threat databases. Do not open a suspicious link." },
    { keys: /привет|здравствуй|салем|сәлем|hello|^hi\b|hey/i,
      ru: "Здравствуйте! Спросите про фишинг, пароли, SMS-коды или пришлите ссылку для проверки.",
      en: "Hello! Ask me about phishing, passwords or SMS codes, or send a link to check." },
  ];
  const answer = (a, ru) => { const v = ru ? a.ru : a.en; return typeof v === "function" ? v() : v; };
  // Язык ответа: по буквам в тексте (без учёта ссылок), иначе — язык интерфейса
  const isRu = (text) => {
    const plain = String(text).replace(/\S*[./:@]\S*/g, " ");
    return /[а-яёәғқңөұүһі]/i.test(plain) ? true : /[a-z]{2,}/i.test(plain) ? false : I.lang !== "en";
  };
  const maskCards = (s) => String(s).replace(/\d(?:[ -]?\d){12,18}/g, I.lang === "en" ? "[number hidden]" : "[номер скрыт]");

  function basicReply(text, state) {
    const ru = isRu(text);
    const incident = ANSWERS[0].keys.test(text) ? answer(ANSWERS[0], ru) : "";
    let check = "";
    if (state && (state.type === "link" || state.type === "msg")) {
      check = App.summary(state) + "\n\n" + I.list("adv." + (state.type === "link" ? state.fin.verdict : state.verdict)).map((x) => "• " + x).join("\n");
    } else if (state && state.type === "invalid" && state.error === "not_web") {
      check = t("check.not_web", { scheme: state.scheme });
    }
    if (incident) return incident + (check ? "\n\n" + check : "");
    if (check) return check;
    const found = ANSWERS.find((a) => a.keys.test(text));
    if (found) return answer(found, ru);
    return ru ? "Я базовый помощник и пока не знаю ответа. Спросите про фишинг, пароли, SMS-коды, звонки «из банка», Premium — или пришлите ссылку либо текст SMS."
      : "I am the basic assistant and do not know that yet. Ask about phishing, passwords, SMS codes, “bank” calls, Premium — or send a link or SMS text.";
  }

  // Безопасный мини-Markdown: сначала экранируем всё, потом добавляем только свои теги. Ссылки не делаем кликабельными.
  function md(text) {
    const inline = (s) => s.replace(/\*\*(.+?)\*\*/g, "<b>$1</b>").replace(/`([^`]+)`/g, "<code>$1</code>")
      .replace(/(^|[\s(])\*(?!\s)([^*]+?)\*(?=[\s).,!?:;]|$)/g, "$1<i>$2</i>");
    let out = "", list = null;
    const close = () => { if (list) { out += "</" + list + ">"; list = null; } };
    for (const raw of esc(text).split(/\r?\n/)) {
      const line = raw.trim();
      let m;
      if ((m = line.match(/^[-*•]\s+(.*)$/))) {
        if (list !== "ul") { close(); out += "<ul>"; list = "ul"; }
        out += "<li>" + inline(m[1]) + "</li>";
        continue;
      }
      if ((m = line.match(/^\d+[.)]\s+(.*)$/))) {
        if (list !== "ol") { close(); out += "<ol>"; list = "ol"; }
        out += "<li>" + inline(m[1]) + "</li>";
        continue;
      }
      close();
      if (!line) continue;
      if ((m = line.match(/^#{1,6}\s+(.*)$/))) { out += "<p><b>" + inline(m[1]) + "</b></p>"; continue; }
      out += "<p>" + inline(line) + "</p>";
    }
    close();
    return out;
  }

  function addMessage(role, text, tag) {
    const box = $("#chatBox");
    const el = document.createElement("div");
    el.className = "msg " + role;
    if (role === "user") el.textContent = text;
    else el.innerHTML = md(text) + (tag ? `<div class="meta">${esc(tag)}</div>` : "");
    box.appendChild(el);
    box.scrollTop = box.scrollHeight;
    return el;
  }
  function typing() {
    const box = $("#chatBox");
    const el = document.createElement("div");
    el.className = "msg bot";
    el.innerHTML = '<span class="typing" aria-label="…"><i></i><i></i><i></i></span>';
    box.appendChild(el);
    box.scrollTop = box.scrollHeight;
    return el;
  }

  // AI-помощник бесплатен для всех вошедших пользователей (гостям — ответы по правилам)
  const aiAvailable = () => !!(B.user && B.online && !B.me.banned);

  async function send(raw, state) {
    const text = maskCards(String(raw || "").trim()).slice(0, 1500);
    if (!text || busy) return;
    busy = true;
    $("#chatSend").disabled = true;
    addMessage("user", text);
    dialog.push({ role: "user", text });
    const dots = typing();
    try {
      // Если прислали ссылку или SMS — сначала проверяем, чтобы ответ опирался на настоящий результат
      if (!state && (A.isSingleLink(text) || A.extractLinks(text).length)) state = await App.runCheck(text, { headless: true, kind: "chat" });
      let reply = null, tag = t("as.basic_tag");
      if (aiAvailable()) {
        try {
          reply = await B.chat({ text, history: dialog.slice(0, -1).slice(-8), context: state ? App.summary(state) : "", lang: I.lang });
          tag = t("as.ai_tag");
        } catch (e) {
          console.warn("chat", e);
          tag = t("as.basic_tag") + " · " + t("as.ai_error") + (e && e.extra && e.extra.detail ? " (" + e.extra.detail + ")" : "");
        }
      }
      if (!reply) reply = basicReply(text, state);
      dots.remove();
      addMessage("bot", reply, tag);
      dialog.push({ role: "bot", text: reply });
    } catch (e) {
      dots.remove();
      addMessage("bot", t("common.error"));
    } finally {
      busy = false;
      $("#chatSend").disabled = false;
    }
  }

  function greet() {
    if (!$("#chatBox").children.length) addMessage("bot", t("as.greet"));
  }

  function renderNote() {
    const note = $("#chatNote");
    if (aiAvailable()) { note.className = "notice safe"; note.textContent = t("as.ai_note"); return; }
    note.className = "notice";
    if (B.user || B.mode !== "cloud") { note.textContent = t("as.basic_note"); return; } // заблокирован или демо-режим
    App.html(note, `${th("as.guest_note")}<br><a class="btn btn-primary btn-sm" href="#account?next=assistant">${th("top.login")}</a>`);
  }

  App.page("assistant", () => {
    renderNote();
    greet();
    if (pendingState) {
      const s = pendingState;
      pendingState = null;
      send(t("as.discuss"), s);
    }
    $("#chatInput").focus({ preventScroll: true });
  });
  App.form("chat", () => {
    const input = $("#chatInput");
    const text = input.value;
    input.value = "";
    send(text);
  });
  App.action("ask", (el) => send(t(el.dataset.arg)));
  App.action("chat-clear", () => { dialog.length = 0; $("#chatBox").innerHTML = ""; greet(); });

  window.FSAssistant = { discuss: (state) => { pendingState = state || null; }, md };
})();
