/* Qalqan — админ-панель: статистика, проверка оплат (подтвердить / отклонить), ручная выдача Premium.
   Права проверяет база данных (fs_is_admin): даже если открыть этот раздел вручную, без прав сервер ничего не отдаст. */
(function () {
  "use strict";
  const B = window.FSBackend, I = window.FSI18n, App = window.FSApp;
  const { t, th, esc } = I;
  const $ = (s, r) => (r || document).querySelector(s);
  let filter = "pending";

  function payRow(p) {
    const st = String(p.status || "pending");
    const cls = st === "approved" ? "b-safe" : st === "rejected" ? "b-danger" : "b-pending";
    const id = esc(p.id);
    const receipt = p.receipt_path
      ? `<button class="btn btn-ghost btn-sm" type="button" data-action="ad-receipt" data-arg="${esc(p.receipt_path)}">${window.FSIcon ? window.FSIcon("receipt") : ""}${th("ad.receipt")}</button>`
      : `<span class="muted small">${th("ad.no_receipt")}</span>`;
    const review = st === "pending"
      ? `<input class="ad-note" maxlength="300" placeholder="${esc(t("ad.note_ph"))}" aria-label="${esc(t("ad.note_ph"))}">` +
        `<div class="row"><button class="btn btn-primary btn-sm" type="button" data-action="ad-approve" data-arg="${id}">${window.FSIcon ? window.FSIcon("check") : ""}${th("ad.approve")}</button>` +
        `<button class="btn btn-danger btn-sm" type="button" data-action="ad-reject" data-arg="${id}">${window.FSIcon ? window.FSIcon("x") : ""}${th("ad.reject")}</button></div>`
      : "";
    return `<div class="pay-row"><div class="row"><span class="who">${esc(p.name || "—")} · ${esc(p.email || "—")} · ${esc(p.phone || "—")}</span>` +
      `<span class="badge ${cls}">${th("pay." + (I.has("pay." + st) ? st : "pending"))}</span></div>` +
      `<div class="meta">#${id} · ${esc(I.fmtDateTime(p.created_at))} · ${th("pay.plan_" + (p.plan === "m3" ? "m3" : "m1"))} · <b>${esc(I.fmtMoney(p.amount))}</b> · ${th("pay.receipt", { n: p.receipt_no || "—" })}</div>` +
      (p.premium_until ? `<div class="meta">${th("ad.until", { date: I.fmtDate(p.premium_until) })}</div>` : "") +
      (p.admin_note ? `<div class="meta">${th("pay.note", { note: p.admin_note })}</div>` : "") +
      `<div class="row">${receipt}</div>${review}</div>`;
  }

  async function render() {
    const body = $("#adminBody");
    if (!B.me.is_admin) { App.html(body, App.notice("warning", th("ad.forbidden"))); return; }
    if (!body.querySelector(".stats-grid")) App.html(body, App.spinner(th("common.loading")));
    let stats, list;
    try {
      [stats, list] = await Promise.all([B.admin.stats(), B.admin.payments(filter === "all" ? null : filter)]);
    } catch (e) {
      App.html(body, App.notice("danger", esc(App.errText(e))));
      return;
    }
    if (App.currentPage !== "admin") return;
    const cards = [
      ["users", I.fmtNum(stats.users)], ["premium_active", I.fmtNum(stats.premium_active)],
      ["payments_pending", I.fmtNum(stats.payments_pending)], ["revenue", I.fmtMoney(stats.revenue)],
      ["checks_total", I.fmtNum(stats.checks_total)], ["checks_today", I.fmtNum(stats.checks_today)],
      ["danger_total", I.fmtNum(stats.danger_total)], ["web_checks_today", I.fmtNum(stats.web_checks_today)],
    ].map(([k, v]) => `<div class="stat${k === "payments_pending" && stats.payments_pending ? " s-warning" : k === "danger_total" ? " s-danger" : ""}">${th("ad." + k)}<strong>${esc(v)}</strong></div>`).join("");
    const seg = ["pending", "approved", "rejected", "all"].map((f) =>
      `<button type="button" data-action="ad-filter" data-arg="${f}" class="${f === filter ? "on" : ""}" aria-pressed="${f === filter}">${th("ad.f_" + f)}</button>`).join("");
    const grantMsg = $("#grantMsg") ? $("#grantMsg").innerHTML : "";
    App.html(body,
      `<div class="stats-grid">${cards}</div>` +
      `<div class="card"><div class="row between"><h3>${th("ad.payments")}</h3>` +
      `<button class="btn btn-ghost btn-sm" type="button" data-action="ad-refresh">${window.FSIcon ? window.FSIcon("refresh") : ""}${th("ad.refresh")}</button></div>` +
      `<div class="seg" role="group">${seg}</div>${list.length ? list.map(payRow).join("") : `<p class="muted">${th("ad.empty")}</p>`}</div>` +
      `<div class="card"><h3>${th("ad.grant")}</h3><form data-form="ad-grant" class="row" novalidate>` +
      `<input id="grantEmail" type="email" autocomplete="off" maxlength="254" placeholder="${esc(t("ad.grant_email"))}" aria-label="${esc(t("ad.grant_email"))}">` +
      `<input id="grantDays" type="number" min="0" max="366" value="30" aria-label="${esc(t("ad.grant_days"))}" title="${esc(t("ad.grant_days"))}">` +
      `<button class="btn btn-primary" type="submit">${th("ad.grant_btn")}</button></form>` +
      `<p class="muted small">${th("ad.grant_days")}</p><div id="grantMsg" aria-live="polite">${grantMsg}</div></div>`);
  }

  async function review(el, approve) {
    const id = el.dataset.arg;
    const row = el.closest(".pay-row");
    const noteEl = $(".ad-note", row);
    const note = noteEl ? noteEl.value.trim() : "";
    if (!approve && !confirm(t("ad.reject_confirm", { id }))) return;
    row.querySelectorAll("button,input").forEach((b) => { b.disabled = true; });
    try {
      const r = await B.admin.review(id, approve, note || null);
      App.toast(t("ad.reviewed", { id, status: t(approve ? "pay.approved" : "pay.rejected") }) + (r.mailed ? " · " + t("mail.sent") : ""), approve ? "safe" : "warning");
      if (B.user && r.user_id === B.user.id) B.refreshMe();
      render();
    } catch (e) {
      App.toast(App.errText(e), "danger");
      row.querySelectorAll("button,input").forEach((b) => { b.disabled = false; });
    }
  }

  App.page("admin", render);
  App.action("ad-filter", (el) => { filter = el.dataset.arg; render(); });
  App.action("ad-refresh", render);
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
  App.form("ad-grant", async (form) => {
    const email = $("#grantEmail").value.trim().toLowerCase();
    const days = parseInt($("#grantDays").value, 10);
    const msg = $("#grantMsg");
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) { App.html(msg, App.notice("warning", th("err.email"))); return; }
    if (isNaN(days) || days < 0 || days > 366) { App.html(msg, App.notice("warning", th("ad.grant_days"))); return; }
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
