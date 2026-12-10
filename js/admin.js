/* Qalqan — админ-панель.
   Обзор · Оплаты (подтвердить / отклонить заказ, открыть чек) · Пользователи (подписка, бан, права админа, удаление) ·
   Журнал действий · Настройки (Telegram-уведомления, цены тарифов, Premium по почте).
   Права проверяет база (fs_is_admin) и Edge Function "admin": без прав сервер ничего не отдаст и ничего не изменит. */
(function () {
  "use strict";
  const B = window.FSBackend, I = window.FSI18n, App = window.FSApp;
  const { t, th, esc } = I;
  const $ = (s, r) => (r || document).querySelector(s);
  const ic = (n) => (window.FSIcon ? window.FSIcon(n) : "");
  const money = (n) => I.fmtMoney(n);
  const planName = (code) => t("pay.plan_" + (["w1", "m1", "y1", "m3"].includes(code) ? code : "m1"));
  const daysText = (n) => n + " " + I.plural(n, I.lang === "en" ? ["day", "days"] : ["день", "дня", "дней"]);

  const TABS = ["overview", "payments", "users", "log", "settings"];
  let tab = null;
  let payFilter = "pending";
  let userFilter = "all", userQuery = "", userOffset = 0, userItems = [], userTotal = 0;

  const panel = () => $("#admPanel");
  const stillHere = () => App.currentPage === "admin" && !!panel();

  async function render() {
    const body = $("#adminBody");
    if (!B.me.is_admin) { App.html(body, App.notice("warning", th("ad.forbidden"))); return; }
    const pending = Number(B.me.admin_pending) || 0;
    if (!tab) tab = pending ? "payments" : "overview";
    const bar = TABS.map((k) =>
      `<button type="button" role="tab" data-action="ad-tab" data-arg="${k}" class="${k === tab ? "on" : ""}" aria-selected="${k === tab}">` +
      `${th("ad.tab_" + k)}${k === "payments" && pending ? ` <span class="nav-badge">${pending}</span>` : ""}</button>`).join("");
    App.html(body, `<div class="seg adm-tabs" role="tablist">${bar}</div><div id="admPanel">${App.spinner(th("common.loading"))}</div>`);
    try {
      if (tab === "overview") await renderOverview();
      else if (tab === "payments") await renderPayments();
      else if (tab === "users") await renderUsers(true);
      else if (tab === "log") await renderLog();
      else await renderSettings();
    } catch (e) {
      if (panel()) App.html(panel(), App.notice("danger", esc(App.errText(e))));
    }
  }

  /* ---------- Обзор ---------- */
  async function renderOverview() {
    const s = await B.admin.stats();
    if (!stillHere()) return;
    const cards = [
      ["users", I.fmtNum(s.users)], ["verified", I.fmtNum(s.verified)], ["premium_active", I.fmtNum(s.premium_active)], ["banned", I.fmtNum(s.banned)],
      ["payments_pending", I.fmtNum(s.payments_pending)], ["orders_awaiting", I.fmtNum(s.orders_awaiting)], ["revenue_30d", money(s.revenue_30d)], ["revenue", money(s.revenue)],
      ["checks_today", I.fmtNum(s.checks_today)], ["checks_total", I.fmtNum(s.checks_total)], ["danger_total", I.fmtNum(s.danger_total)], ["admins", I.fmtNum(s.admins)],
    ].map(([k, v]) => {
      const cls = k === "payments_pending" && s.payments_pending ? " s-warning" : k === "banned" && s.banned ? " s-danger" : k === "premium_active" ? " s-safe" : "";
      return `<div class="stat${cls}">${th("ad." + k)}<strong>${esc(v)}</strong></div>`;
    }).join("");
    App.html(panel(), `<div class="stats-grid">${cards}</div>` +
      (s.payments_pending ? App.notice("warning", th("ad.payments_pending") + ": <b>" + esc(I.fmtNum(s.payments_pending)) + "</b>" +
        `<br><button class="btn btn-primary btn-sm" type="button" data-action="ad-tab" data-arg="payments">${th("ad.tab_payments")}</button>`) : ""));
  }

  /* ---------- Оплаты ---------- */
  function payRow(p) {
    const st = String(p.status || "pending");
    const cls = { approved: "b-safe", rejected: "b-danger", pending: "b-gold", awaiting: "b-warning" }[st] || "b-pending";
    const open = st === "pending" || st === "awaiting" || st === "expired";
    const code = p.code || "#" + p.id;
    const receipt = p.receipt_path
      ? `<button class="btn btn-secondary btn-sm" type="button" data-action="ad-receipt" data-arg="${esc(p.receipt_path)}">${ic("receipt")}${th("ad.receipt")}</button>`
      : `<span class="muted small">${th(st === "awaiting" ? "ad.no_receipt_yet" : "ad.no_receipt")}</span>`;
    const dates = [th("ad.created", { date: I.fmtDateTime(p.created_at) })];
    if (p.submitted_at) dates.push(th("ad.submitted", { date: I.fmtDateTime(p.submitted_at) }));
    if (st === "awaiting" && p.expires_at) dates.push(th("ad.expires", { date: I.fmtDateTime(p.expires_at) }));
    if (p.reviewed_at) dates.push(th("ad.reviewed_at", { date: I.fmtDateTime(p.reviewed_at) }));
    const review = open
      ? `<div class="adm-review"><input class="adm-note" maxlength="300" placeholder="${esc(t("ad.note_ph"))}" aria-label="${esc(t("ad.note_ph"))}">` +
        `<button class="btn btn-primary btn-sm" type="button" data-action="ad-approve" data-arg="${esc(p.id)}">${ic("check")}${th("ad.approve")}</button>` +
        `<button class="btn btn-danger btn-sm" type="button" data-action="ad-reject" data-arg="${esc(p.id)}">${ic("x")}${th("ad.reject")}</button></div>`
      : "";
    return `<div class="pay-row adm-pay" data-code="${esc(code)}" data-amount="${esc(money(p.amount))}" data-days="${esc(p.days || "")}">` +
      `<div class="adm-pay-head"><span class="adm-code mono">${esc(code)}</span>` +
      `<span class="badge ${cls}">${th("pay." + (I.has("pay." + st) ? st : "pending"))}</span><span class="adm-amount">${esc(money(p.amount))}</span></div>` +
      `<div class="who">${esc(p.name || "—")} · ${esc(p.email || "—")}${p.phone ? " · " + esc(p.phone) : ""}` +
      (p.banned ? ` <span class="badge b-danger">${th("ad.user_banned")}</span>` : "") + `</div>` +
      `<div class="meta">${esc(planName(p.plan))}${p.days ? " · " + esc(daysText(p.days)) : ""} · ${dates.join(" · ")}` +
      (p.receipt_no ? " · " + th("pay.receipt", { n: p.receipt_no }) : "") + `</div>` +
      (p.granted_until ? `<div class="meta">${th("ad.until", { date: I.fmtDate(p.granted_until) })}</div>` : "") +
      (p.admin_note ? `<div class="meta">${th("pay.note", { note: p.admin_note })}</div>` : "") +
      `<div class="row">${receipt}</div>${review}</div>`;
  }

  async function renderPayments() {
    const list = await B.admin.payments(payFilter === "all" ? null : payFilter);
    if (!stillHere()) return;
    const seg = ["pending", "awaiting", "approved", "rejected", "all"].map((f) =>
      `<button type="button" data-action="ad-filter" data-arg="${f}" class="${f === payFilter ? "on" : ""}" aria-pressed="${f === payFilter}">${th("ad.f_" + f)}</button>`).join("");
    App.html(panel(), `<div class="card"><div class="row between"><h3>${th("ad.payments")}</h3>` +
      `<button class="btn btn-ghost btn-sm" type="button" data-action="ad-refresh">${ic("refresh")}${th("ad.refresh")}</button></div>` +
      `<div class="seg" role="group">${seg}</div>${list.length ? list.map(payRow).join("") : `<p class="muted">${th("ad.empty")}</p>`}</div>`);
  }

  async function review(el, approve) {
    const id = el.dataset.arg;
    const row = el.closest(".pay-row");
    const code = row.dataset.code, amount = row.dataset.amount, days = row.dataset.days || "—";
    const noteEl = $(".adm-note", row);
    const note = noteEl ? noteEl.value.trim() : "";
    if (approve && !confirm(t("ad.approve_confirm", { code, amount, days }))) return;
    if (!approve && !confirm(t("ad.reject_confirm", { code }))) return;
    row.querySelectorAll("button,input").forEach((b) => { b.disabled = true; });
    try {
      const r = await B.admin.review(id, approve, note || null);
      App.toast(t("ad.reviewed", { code, status: t(approve ? "pay.approved" : "pay.rejected") }) + (r.mailed ? " · " + t("mail.sent") : ""), approve ? "safe" : "warning");
      await B.refreshMe();
      render();
    } catch (e) {
      App.toast(App.errText(e), "danger");
      row.querySelectorAll("button,input").forEach((b) => { b.disabled = false; });
    }
  }

  /* ---------- Пользователи ---------- */
  function userRow(u) {
    const self = !!(B.user && B.user.id === u.id);
    const badges = [];
    if (u.is_admin) badges.push(`<span class="badge b-safe">${th("ad.b_admin")}</span>`);
    if (u.banned_at) badges.push(`<span class="badge b-danger">${th("ad.b_banned")}</span>`);
    badges.push(u.premium && !u.banned_at
      ? `<span class="badge b-gold">${th("ad.b_premium", { date: I.fmtDate(u.premium_until) })}</span>`
      : `<span class="badge b-pending">${th("ad.b_basic")}</span>`);
    if (!u.verified) badges.push(`<span class="badge b-warning">${th("ad.b_unverified")}</span>`);
    if (String(u.providers || "").includes("google")) badges.push(`<span class="badge b-pending">${th("ad.b_google")}</span>`);
    const meta = th("ad.u_meta", {
      created: I.fmtDate(u.created_at), last: u.last_sign_in_at ? I.fmtDateTime(u.last_sign_in_at) : t("ad.never"),
      checks: I.fmtNum(u.checks || 0), paid: money(u.paid || 0),
    });
    const uid = esc(u.id), em = esc(u.email || "");
    const act = (action, label, cls, extra) =>
      `<button class="btn ${cls || "btn-ghost"} btn-sm" type="button" data-action="${action}" data-arg="${uid}" data-email="${em}"${extra || ""}>${label}</button>`;
    let actions = "";
    if (!u.banned_at) actions += [7, 30, 365].map((n) => act("ad-days", ic("plus") + th("ad.add_days", { n }), "btn-secondary", ` data-days="${n}"`)).join("");
    if (u.premium) actions += act("ad-revoke", ic("minus") + th("ad.revoke"));
    if (!self) {
      if (!u.is_admin) actions += u.banned_at ? act("ad-unban", ic("check") + th("ad.unban"), "btn-secondary") : act("ad-ban", ic("ban") + th("ad.ban"), "btn-danger");
      if (!u.banned_at) actions += u.is_admin ? act("ad-unadmin", th("ad.remove_admin")) : act("ad-admin", ic("shield") + th("ad.make_admin"));
      if (!u.is_admin) actions += act("ad-delete", ic("trash") + th("ad.delete"), "btn-ghost adm-del");
    }
    return `<div class="adm-user${u.banned_at ? " is-banned" : ""}"><div class="adm-user-main">` +
      `<div class="who">${esc(u.name || "—")} <span class="muted">· ${em}</span></div>` +
      `<div class="adm-badges">${badges.join("")}</div><div class="meta">${meta}</div>` +
      (u.banned_at && u.ban_reason ? `<div class="meta">${th("acc.ban_reason", { reason: u.ban_reason })}</div>` : "") +
      `</div><div class="adm-user-actions">${actions}</div></div>`;
  }

  async function renderUsers(reset) {
    if (reset) { userOffset = 0; userItems = []; }
    const data = await B.admin.users(userQuery, userFilter, userOffset);
    if (!stillHere()) return;
    userItems = userItems.concat(data.items || []);
    userTotal = Number(data.total) || 0;
    const seg = ["all", "premium", "banned", "admins", "unverified"].map((f) =>
      `<button type="button" data-action="ad-ufilter" data-arg="${f}" class="${f === userFilter ? "on" : ""}" aria-pressed="${f === userFilter}">${th("ad.u_" + f)}</button>`).join("");
    App.html(panel(), `<div class="card"><form class="row adm-search" data-form="ad-search" role="search">` +
      `<input id="admQuery" type="search" maxlength="120" value="${esc(userQuery)}" placeholder="${esc(t("ad.search_ph"))}" aria-label="${esc(t("ad.search_ph"))}">` +
      `<button class="btn btn-primary" type="submit">${ic("search")}${th("ad.search")}</button></form>` +
      `<div class="seg" role="group">${seg}</div><p class="muted small">${th("ad.u_total", { n: I.fmtNum(userTotal) })}</p>` +
      (userItems.length ? userItems.map(userRow).join("") : `<p class="muted">${th("ad.empty")}</p>`) +
      (userItems.length < userTotal ? `<button class="btn btn-secondary" type="button" data-action="ad-more">${th("ad.more")}</button>` : "") + `</div>`);
  }

  // Общая обёртка для действий над пользователем: блокируем кнопку, показываем итог, обновляем список
  async function userAction(el, fn) {
    el.disabled = true;
    try {
      const msg = await fn();
      App.toast(msg || t("ad.done"), "safe");
      if (B.user && el.dataset.arg === B.user.id) await B.refreshMe();
      await renderUsers(true);
    } catch (e) {
      App.toast(App.errText(e), "danger");
      el.disabled = false;
    }
  }

  /* ---------- Журнал ---------- */
  async function renderLog() {
    const list = await B.admin.log();
    if (!stillHere()) return;
    const rows = list.map((l) => {
      const d = l.details || {};
      const extra = [];
      if (d.code) extra.push(d.code);
      if (d.plan && l.action !== "plan_update") extra.push(planName(d.plan));
      if (d.amount != null) extra.push(money(d.amount));
      if (d.days) extra.push(daysText(d.days));
      if (l.action === "plan_update" && d.plan) extra.unshift(t("plan.p_" + d.plan));
      if (d.reason) extra.push(d.reason);
      if (d.note) extra.push(d.note);
      const key = "ad.a_" + l.action;
      return `<tr><td>${esc(I.fmtDateTime(l.created_at))}</td><td class="wrap">${esc(l.admin_email || "—")}</td>` +
        `<td>${I.has(key) ? th(key) : esc(l.action)}</td><td class="wrap">${esc(l.target_email || d.email || "")}</td>` +
        `<td class="wrap muted small">${esc(extra.join(" · "))}</td></tr>`;
    }).join("");
    App.html(panel(), `<div class="card"><h3>${th("ad.tab_log")}</h3>` + (rows
      ? `<div class="table-wrap"><table class="table"><thead><tr><th>${th("col.date")}</th><th>${th("ad.col_admin")}</th><th>${th("ad.col_action")}</th>` +
        `<th>${th("ad.col_user")}</th><th>${th("ad.col_details")}</th></tr></thead><tbody>${rows}</tbody></table></div>`
      : `<p class="muted">${th("ad.log_empty")}</p>`) + `</div>`);
  }

  /* ---------- Настройки ---------- */
  async function renderSettings() {
    const [chat, plans] = await Promise.all([B.admin.myTg().catch(() => ""), B.plans(true)]);
    if (!stillHere()) return;
    const planRows = plans.filter((x) => ["w1", "m1", "y1"].includes(x.code)).map((x) =>
      `<form class="adm-plan" data-form="ad-plan" data-code="${esc(x.code)}" novalidate><b class="adm-plan-name">${th("plan.p_" + x.code)}</b>` +
      `<label class="field">${th("ad.plan_amount")}<input name="amount" type="number" min="1" max="1000000" step="1" value="${esc(x.amount)}"></label>` +
      `<label class="field">${th("ad.plan_days")}<input name="days" type="number" min="1" max="3660" step="1" value="${esc(x.days)}"></label>` +
      `<label class="check"><input name="active" type="checkbox"${x.active !== false ? " checked" : ""}> ${th("ad.plan_active")}</label>` +
      `<button class="btn btn-secondary btn-sm" type="submit">${th("ad.plan_save")}</button></form>`).join("");
    App.html(panel(),
      `<div class="card"><h3>${th("ad.tg_title")}</h3><p class="muted">${th("ad.tg_text")}</p>` +
      `<ol class="adm-steps"><li>${th("ad.tg_s1")}</li><li>${th("ad.tg_s2")}</li><li>${th("ad.tg_s3")}</li><li>${th("ad.tg_s4")}</li></ol>` +
      `<form class="row adm-tg" data-form="ad-tg" novalidate><input id="admTg" inputmode="numeric" maxlength="21" value="${esc(chat)}" placeholder="${esc(t("ad.tg_ph"))}" aria-label="${esc(t("ad.tg_ph"))}">` +
      `<button class="btn btn-primary" type="submit">${th("ad.tg_save")}</button>` +
      `<button class="btn btn-secondary" type="button" data-action="ad-tg-find">${ic("search")}${th("ad.tg_find")}</button>` +
      `<button class="btn btn-secondary" type="button" data-action="ad-tg-test">${ic("send")}${th("ad.tg_test")}</button></form>` +
      `<div id="admTgMsg" aria-live="polite"></div></div>` +
      `<div class="card"><h3>${th("ad.plans_title")}</h3><p class="muted small">${th("ad.plans_text")}</p>${planRows}<div id="admPlanMsg" aria-live="polite"></div></div>` +
      `<div class="card"><h3>${th("ad.grant")}</h3><form data-form="ad-grant" class="row" novalidate>` +
      `<input id="grantEmail" type="email" autocomplete="off" maxlength="254" placeholder="${esc(t("ad.grant_email"))}" aria-label="${esc(t("ad.grant_email"))}">` +
      `<input id="grantDays" type="number" min="0" max="3660" value="30" aria-label="${esc(t("ad.grant_days"))}" title="${esc(t("ad.grant_days"))}">` +
      `<button class="btn btn-primary" type="submit">${th("ad.grant_btn")}</button></form>` +
      `<p class="muted small">${th("ad.grant_days")}</p><div id="grantMsg" aria-live="polite"></div></div>`);
  }

  /* ---------- Привязка действий ---------- */
  App.page("admin", render);
  App.action("ad-tab", (el) => { tab = el.dataset.arg; render(); });
  App.action("ad-filter", (el) => { payFilter = el.dataset.arg; render(); });
  App.action("ad-refresh", async () => { await B.refreshMe(); render(); });
  App.action("ad-approve", (el) => review(el, true));
  App.action("ad-reject", (el) => review(el, false));
  App.action("ad-receipt", async (el) => {
    // Окно открываем сразу (иначе браузер заблокирует всплывающее окно), адрес — временная подписанная ссылка на 2 минуты
    const w = window.open("about:blank", "_blank");
    try {
      const url = await B.admin.receiptUrl(el.dataset.arg);
      if (w) { w.opener = null; w.location.href = url; } else location.assign(url);
    } catch (e) {
      if (w) w.close();
      App.toast(App.errText(e), "danger");
    }
  });
  App.action("ad-ufilter", (el) => { userFilter = el.dataset.arg; renderUsers(true).catch((e) => App.toast(App.errText(e), "danger")); });
  App.action("ad-more", (el) => { el.disabled = true; userOffset += 50; renderUsers(false).catch((e) => App.toast(App.errText(e), "danger")); });
  App.form("ad-search", () => { userQuery = $("#admQuery").value.trim(); renderUsers(true).catch((e) => App.toast(App.errText(e), "danger")); });
  App.action("ad-days", (el) => userAction(el, async () => {
    const r = await B.admin.setPremium(el.dataset.arg, parseInt(el.dataset.days, 10));
    return t("ad.granted", { date: I.fmtDate(r.premium_until) });
  }));
  App.action("ad-revoke", (el) => {
    if (!confirm(t("ad.revoke_confirm", { email: el.dataset.email }))) return;
    userAction(el, async () => { await B.admin.setPremium(el.dataset.arg, 0); return t("ad.revoked"); });
  });
  App.action("ad-ban", (el) => {
    const reason = prompt(t("ad.ban_prompt", { email: el.dataset.email }), "");
    if (reason === null) return;
    userAction(el, async () => {
      const r = await B.admin.userAction("ban", el.dataset.arg, reason.trim());
      if (r && r.login_blocked === false) App.toast(t("ad.login_blocked_fail"), "warning");
      return t("ad.done");
    });
  });
  App.action("ad-unban", (el) => {
    if (!confirm(t("ad.unban_confirm", { email: el.dataset.email }))) return;
    userAction(el, async () => { await B.admin.userAction("unban", el.dataset.arg); return t("ad.done"); });
  });
  App.action("ad-admin", (el) => {
    if (!confirm(t("ad.admin_confirm", { email: el.dataset.email }))) return;
    userAction(el, async () => { await B.admin.setAdmin(el.dataset.arg, true); return t("ad.done"); });
  });
  App.action("ad-unadmin", (el) => {
    if (!confirm(t("ad.unadmin_confirm", { email: el.dataset.email }))) return;
    userAction(el, async () => { await B.admin.setAdmin(el.dataset.arg, false); return t("ad.done"); });
  });
  App.action("ad-delete", (el) => {
    if (!confirm(t("ad.delete_confirm", { email: el.dataset.email }))) return;
    userAction(el, async () => { await B.admin.userAction("delete", el.dataset.arg); return t("ad.done"); });
  });
  App.form("ad-tg", async (form) => {
    const msg = $("#admTgMsg"), btn = $("button[type=submit]", form);
    const v = $("#admTg").value.trim();
    if (v && !/^-?\d{3,20}$/.test(v)) { App.html(msg, App.notice("warning", th("ad.err_chat"))); return; }
    btn.disabled = true;
    try { await B.admin.setTg(v); App.html(msg, App.notice("safe", th("ad.tg_saved"))); }
    catch (e) { App.html(msg, App.notice("danger", esc(App.errText(e)))); }
    finally { btn.disabled = false; }
  });
  App.action("ad-tg-find", async (el) => {
    const msg = $("#admTgMsg");
    el.disabled = true;
    try {
      const r = await B.admin.tgFind();
      if (r && r.ok && r.chats && r.chats.length) {
        App.html(msg, App.notice("", th("ad.tg_pick") + `<div class="row adm-tg-pick">` + r.chats.map((c) =>
          `<button class="btn btn-secondary btn-sm" type="button" data-action="ad-tg-pick" data-arg="${esc(c.id)}">` +
          `${esc(c.name || "—")}${c.username ? " · @" + esc(c.username) : ""} · ${esc(c.id)}</button>`).join("") + `</div>`));
      } else if (r && r.ok) App.html(msg, App.notice("warning", th("ad.tg_none")));
      else if (r && r.error === "tg_not_configured") App.html(msg, App.notice("warning", th("ad.tg_not_configured")));
      else App.html(msg, App.notice("danger", th("ad.tg_fail", { msg: (r && r.error) || "error" })));
    } finally { el.disabled = false; }
  });
  App.action("ad-tg-pick", async (el) => {
    const msg = $("#admTgMsg");
    $("#admTg").value = el.dataset.arg;
    el.disabled = true;
    try { await B.admin.setTg(el.dataset.arg); App.html(msg, App.notice("safe", th("ad.tg_saved") + ". " + th("ad.tg_then_test"))); }
    catch (e) { App.html(msg, App.notice("danger", esc(App.errText(e)))); el.disabled = false; }
  });
  App.action("ad-tg-test", async (el) => {
    const msg = $("#admTgMsg");
    el.disabled = true;
    try {
      const r = await B.admin.tgTest();
      if (r && r.ok) App.html(msg, App.notice("safe", th("ad.tg_ok")));
      else if (r && r.error === "tg_not_configured") App.html(msg, App.notice("warning", th("ad.tg_not_configured")));
      else if (r && r.error === "tg_no_chat") App.html(msg, App.notice("warning", th("ad.tg_no_chat")));
      else App.html(msg, App.notice("danger", th("ad.tg_fail", { msg: (r && r.error) || "error" })));
    } finally { el.disabled = false; }
  });
  App.form("ad-plan", async (form) => {
    const msg = $("#admPlanMsg"), btn = $("button[type=submit]", form);
    const code = form.dataset.code;
    const amount = parseInt(form.elements.amount.value, 10), days = parseInt(form.elements.days.value, 10);
    if (!(amount >= 1 && amount <= 1000000) || !(days >= 1 && days <= 3660)) { App.html(msg, App.notice("warning", th("co.err_plan"))); return; }
    btn.disabled = true;
    try {
      await B.admin.setPlan(code, amount, days, form.elements.active.checked);
      if (App.reloadPlans) await App.reloadPlans();
      App.html(msg, App.notice("safe", th("ad.plan_saved", { plan: t("plan.p_" + code) })));
    } catch (e) {
      App.html(msg, App.notice("danger", esc(App.errText(e))));
    } finally { btn.disabled = false; }
  });
  App.form("ad-grant", async (form) => {
    const email = $("#grantEmail").value.trim().toLowerCase();
    const days = parseInt($("#grantDays").value, 10);
    const msg = $("#grantMsg");
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) { App.html(msg, App.notice("warning", th("err.email"))); return; }
    if (isNaN(days) || days < 0 || days > 3660) { App.html(msg, App.notice("warning", th("ad.grant_days"))); return; }
    const btn = $("button[type=submit]", form);
    btn.disabled = true;
    try {
      const r = await B.admin.grant(email, days);
      App.html(msg, App.notice("safe", days === 0 ? th("ad.revoked") : th("ad.granted", { date: I.fmtDate(r.premium_until) })));
      if (B.user && r.user_id === B.user.id) B.refreshMe();
    } catch (e) {
      App.html(msg, App.notice("danger", esc(App.errText(e))));
    } finally { btn.disabled = false; }
  });
})();
