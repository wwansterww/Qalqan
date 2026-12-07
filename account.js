/* Аккаунты и оплата через базу данных. Включается, когда заполнен config.js */
(function(){
  const cfg = window.FS_CONFIG || {};
  const $ = id => document.getElementById(id);
  if(!cfg.SUPABASE_URL || !cfg.SUPABASE_ANON_KEY) return; // иначе сайт работает в демо-режиме

  let db = null, user = null, profile = null, rows = [];
  const STATUS = {pending:"На проверке", approved:"Оплачено", rejected:"Отклонено"};

  function msg(id, type, text){
    const b = $(id); b.style.display = "block"; b.className = "result " + type; b.textContent = text;
  }

  // Подменяем демо-логику настоящей
  // Учебный режим: доступ после «Подтвердить» хранится в этом браузере, чек не проверяется
  function premiumEnd(){
    let local = 0;
    try { if(user) local = Number(localStorage.getItem("fs_premium_" + user.id)) || 0; } catch(e){}
    return Math.max(local, Date.parse((profile && profile.premium_until) || "") || 0);
  }
  window.isPremium = () => premiumEnd() > Date.now();

  // Без входа открыта только страница регистрации
  const openPage = window.showPage;
  window.showPage = id => openPage(user ? id : "account");
  function lockSite(){
    document.querySelector("nav").style.display = user ? "" : "none";
  }

  window.openCheckout = function(plan){
    if(plan) selectPlan(plan);
    $("realResult").style.display = "none";
    if(!user){ showPage("account"); return; }
    showPage("checkout");
  };

  window.showPayMessage = function(type, text){
    if(!user){ msg("authResult","warning","🔒 Это Premium-функция. Войдите в аккаунт и оформите подписку."); showPage("account"); }
    else msg("realResult","warning","🔒 Эта функция доступна только в Premium.");
  };

  window.basicInfo = () => alert(isPremium() ? "Premium активен." : "У вас тариф Basic.");

  window.updatePayment = function(){
    const premium = isPremium();
    const until = premium ? new Date(premiumEnd()).toLocaleDateString("ru-RU") : "";
    $("planName").textContent = premium ? "Premium ⭐" : "Basic";
    $("basicBtn").textContent = premium ? "Basic" : "Current Plan";
    $("premiumBtn").textContent = premium ? "Продлить (до " + until + ")" : "1 месяц";
    $("premium3Btn").textContent = premium ? "Продлить на 3 месяца" : "3 месяца";
    $("premiumBtn").disabled = false;
    $("navQr").textContent = premium ? "QR Scanner" : "QR Scanner 🔒";
    $("navAssistant").textContent = premium ? "AI Assistant" : "AI Assistant 🔒";
    $("navAccount").textContent = user ? "Мой аккаунт" : "Войти";
    $("authForm").hidden = !!user;
    $("userBox").hidden = !user;
    const meta = (user && user.user_metadata) || {};
    $("userName").textContent = meta.name || "";
    $("userPhone").textContent = meta.phone || "";
    $("userEmail").textContent = (user && user.email) || "";
    $("userPlan").textContent = premium ? "Premium до " + until : "Basic";
    $("txRows").innerHTML = rows.map(t => `<tr>
      <td>${escapeHTML(new Date(t.created_at).toLocaleString("ru-RU"))}<br><span class="muted">#${escapeHTML(t.id)}</span></td>
      <td>Premium, ${t.plan === "m1" ? "1 месяц" : "3 месяца"}</td>
      <td>Чек ${escapeHTML(t.receipt_no)}</td>
      <td>${money(Number(t.amount))}</td>
      <td class="${t.status === "rejected" ? "bad-text" : "ok-text"}">${STATUS[t.status] || ""}</td></tr>`).join("");
    $("emptyTx").style.display = rows.length ? "none" : "block";
  };

  async function refresh(){
    if(!user){ profile = null; rows = []; updatePayment(); return; }
    const id = user.id;
    const [p, t] = await Promise.all([
      db.from("profiles").select("premium_until").eq("id", id).single(),
      db.from("payments").select("*").order("created_at", {ascending:false})
    ]);
    if(!user || user.id !== id) return; // пока грузили, пользователь вышел или сменился
    profile = p.data; rows = t.data || [];
    if(p.error || t.error) msg("authResult","danger","Не удалось загрузить данные аккаунта.");
    updatePayment();
  }

  async function auth(isSignUp){
    if(!db) return msg("authResult","danger","База данных не загрузилась. Обновите страницу.");
    const name = $("authName").value.trim(), code = $("authPass").value;
    const email = $("authEmail").value.trim().toLowerCase();
    if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return msg("authResult","warning","Введите электронную почту.");
    let digits = $("authPhone").value.replace(/\D/g,"");
    if(digits.length === 11 && digits[0] === "8") digits = "7" + digits.slice(1);
    if(digits.length === 10 && digits[0] === "7") digits = "7" + digits;
    if(isSignUp && !name) return msg("authResult","warning","Введите имя.");
    if(isSignUp && (digits.length < 11 || digits.length > 15)) return msg("authResult","warning","Введите номер телефона полностью, например +7 701 123 45 67.");
    if(code.length < 6) return msg("authResult","warning","Пароль должен быть не короче 6 символов.");
    if(isSignUp && code !== $("authPass2").value) return msg("authResult","warning","Пароли не совпадают.");
    const r = isSignUp
      ? await db.auth.signUp({email, password:code, options:{data:{name, phone:"+" + digits}, emailRedirectTo: location.href.split("#")[0]}})
      : await db.auth.signInWithPassword({email, password:code});
    if(r.error){
      const m = r.error.message;
      return msg("authResult","danger", /already registered/i.test(m) ? "Эта почта уже зарегистрирована. Откройте «Вход»."
        : /invalid login/i.test(m) ? "Неверная почта или пароль."
        : /not confirmed/i.test(m) ? "Почта ещё не подтверждена."
        : /security purposes|rate limit/i.test(m) ? "Слишком много попыток. Подождите немного и повторите."
        : "Ошибка: " + m);
    }
    $("authPass").value = $("authPass2").value = "";
    if(isSignUp && !r.data.session) return msg("authResult","safe","Проверьте почту и подтвердите адрес, затем откройте «Вход».");
  }

  async function sendReceipt(){
    const receipt = $("receiptInput").value.trim();
    if(!$("receiptFile").files[0]) return msg("realResult","warning","Прикрепите чек.");
    if(receipt.length < 4) return msg("realResult","warning","Введите номер чека.");
    if(!user) return showPage("account");
    const id = user.id, plan = $("planSelect").value;
    $("receiptBtn").disabled = true;
    // Номер чека записываем в базу; файл чека никуда не отправляется
    let error = null;
    try { error = (await db.rpc("submit_payment", {p_plan: plan, p_receipt: receipt})).error; }
    catch(e){ error = e; }
    $("receiptBtn").disabled = false;
    if(error && error.code === "23505") return msg("realResult","danger","Этот чек уже отправлен.");
    const until = Math.max(Date.now(), premiumEnd()) + (plan === "m1" ? 30 : 90) * 86400000;
    try { localStorage.setItem("fs_premium_" + id, until); }
    catch(e){ return msg("realResult","danger","Браузер не даёт сохранить доступ."); }
    $("receiptInput").value = $("receiptFile").value = "";
    msg("realResult","safe","Доступ открыт ✅ QR Scanner и AI Assistant доступны.");
    updatePayment();
    refresh();
  }

  // Переключаем страницы из демо в настоящий режим
  $("navAccount").hidden = false;
  $("demoCheckout").hidden = true;
  $("realCheckout").hidden = false;
  $("checkoutTitle").textContent = "Оплата Premium";
  $("txNote").textContent = "Ваши заявки на оплату.";
  $("demoBalanceCard").hidden = true;
  $("resetBtn").hidden = true;
  $("privacyText").textContent = "Имя, почта, номер телефона, подписка и заявки на оплату хранятся в базе данных (Supabase). Статистика проверок ссылок хранится в вашем браузере. Сообщения чата не сохраняются.";
  $("premiumNote").textContent = "QR Scanner и AI Assistant — функции Premium. AI Assistant работает по заданным правилам и не подключён к AI-модели.";
  if(cfg.PAY_LINK){ $("payLink").href = cfg.PAY_LINK; $("payLink").hidden = false; }
  $("cardNumber").textContent = cfg.CARD || "";
  $("cardOwner").textContent = cfg.CARD_OWNER || "";
  let signUp = true;
  function setMode(up){
    signUp = up;
    $("authForm").classList.toggle("signup", up);
    $("tabUp").classList.toggle("on", up);
    $("tabIn").classList.toggle("on", !up);
    $("submitBtn").textContent = up ? "Создать аккаунт" : "Войти";
    $("authResult").style.display = "none";
  }
  $("tabUp").onclick = () => setMode(true);
  $("tabIn").onclick = () => setMode(false);
  $("submitBtn").onclick = () => auth(signUp);
  document.querySelectorAll("[data-eye]").forEach(b => b.onclick = () => {
    const f = $(b.dataset.eye); f.type = f.type === "password" ? "text" : "password";
  });
  $("signOutBtn").onclick = async () => { await db.auth.signOut(); stopCamera(); $("chatBox").innerHTML = ""; greet(); showPage("home"); };
  $("receiptBtn").onclick = sendReceipt;
  $("refreshBtn").onclick = refresh;
  ["authPass","authPass2"].forEach(id => $(id).addEventListener("keydown", e => { if(e.key === "Enter") auth(signUp); }));
  // Демо-ответ помощника про цену заменяем на настоящий
  const price = ANSWERS.find(a => a.keys.test("premium"));
  price.ru = "Premium: ₸1,990 за 1 месяц или ₸4,990 за 3 месяца. Войдите в аккаунт и откройте Pricing.";
  price.en = "Premium is ₸1,990 for 1 month or ₸4,990 for 3 months. Sign in and open Pricing.";
  // Настоящий ИИ через функцию chat в Supabase
  window.askAssistant = async function(text){
    if(!isPremium()) return showPage("assistant");
    const safe = text.replace(/\d(?:[ -]?\d){12,18}/g, "[номер скрыт]");
    addMessage("user", safe);
    let answer = "", why = "";
    try {
      const r = await db.functions.invoke("chat", {body: {text: safe}});
      if(!r.error) answer = r.data.answer;
      else {
        why = r.error.name + ": " + r.error.message;
        try { const j = await r.error.context.json(); why += " | " + JSON.stringify(j); } catch(e){}
        try { why += " | status " + r.error.context.status; } catch(e){}
      }
    } catch(e){ why = String(e); }
    addMessage("bot", answer || "ИИ сейчас недоступен. Причина: " + why);
  };
  document.querySelector("#assistant p.muted").textContent = "ИИ-помощник (Google Gemini). Не вводите личные данные: сообщения отправляются в Google и могут использоваться для улучшения его сервисов.";
  $("premiumNote").textContent = "QR Scanner и AI Assistant — функции Premium. AI Assistant использует Google Gemini.";
  $("privacyText").textContent = $("privacyText").textContent.replace("Сообщения чата не сохраняются.", "Сообщения чата отправляются в Google Gemini.");
  updatePayment();
  lockSite();
  showPage("account");

  const s = document.createElement("script");
  s.src = "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.45.4/dist/umd/supabase.js";
  s.onerror = () => msg("authResult","danger","Не удалось подключиться к базе данных. Проверьте интернет.");
  s.onload = () => {
    db = window.supabase.createClient(cfg.SUPABASE_URL, cfg.SUPABASE_ANON_KEY);
    db.auth.onAuthStateChange((_e, session) => {
      const next = session ? session.user : null;
      if(!next || !user || next.id !== user.id){ profile = null; rows = []; }
      user = next;
      lockSite();
      if(!user) showPage("account");
      else if($("account").classList.contains("active")) showPage("home");
      setTimeout(refresh, 0);
    });
  };
  document.head.appendChild(s);
})();
