/* Qalqan — QR-сканер (Premium): камера или фото, распознавание прямо в браузере (jsQR),
   затем проверка содержимого. Ссылка никогда не открывается автоматически. */
(function () {
  "use strict";
  const A = window.FSAnalyzer, B = window.FSBackend, I = window.FSI18n, App = window.FSApp;
  const { t, th, esc } = I;
  const $ = (s) => document.querySelector(s);
  const JSQR = {
    src: "https://cdn.jsdelivr.net/npm/jsqr@1.4.0/dist/jsQR.js",
    integrity: "sha384-b5Ya4Bq3qCyz39m2ISh+4DxjAIljdeFwK/BsXLuj9gugaNwAcj/ia15fxNZL9Nlx",
  };
  let lib = null, stream = null, raf = 0;

  function loadLib() {
    if (window.jsQR) return Promise.resolve(window.jsQR);
    lib = lib || new Promise((resolve, reject) => {
      const s = document.createElement("script");
      s.src = JSQR.src;
      s.integrity = JSQR.integrity;
      s.crossOrigin = "anonymous";
      s.referrerPolicy = "no-referrer";
      s.onload = () => (window.jsQR ? resolve(window.jsQR) : reject(new Error("jsqr")));
      s.onerror = () => { lib = null; reject(new Error("jsqr")); };
      document.head.appendChild(s);
    });
    return lib;
  }
  const premium = () => !!B.me.is_premium;
  const status = (text) => { $("#qrStatus").textContent = text || ""; };

  function renderLock() {
    const locked = !premium();
    const lock = $("#qrLock"), inner = $("#qrInner");
    lock.hidden = !locked;
    inner.classList.toggle("locked-preview", locked);
    if (locked) { inner.setAttribute("inert", ""); App.html(lock, App.lockCard("lock.qr")); stopCamera(); }
    else { inner.removeAttribute("inert"); lock.innerHTML = ""; }
  }

  async function startCamera() {
    if (!premium()) { renderLock(); return; }
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) { status(t("qr.cam_unsupported")); return; }
    let decode;
    try { decode = await loadLib(); } catch (e) { status(t("qr.lib_error")); return; }
    stopCamera();
    try {
      stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: "environment" } }, audio: false });
    } catch (e) {
      status(e && (e.name === "NotAllowedError" || e.name === "SecurityError") ? t("qr.cam_denied") : t("qr.cam_unsupported"));
      return;
    }
    const video = $("#qrVideo");
    video.srcObject = stream;
    video.hidden = false;
    $("#qrStop").hidden = false;
    await video.play().catch(() => {});
    status(t("qr.scanning"));
    const canvas = $("#qrCanvas");
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    let last = 0;
    const tick = (ts) => {
      if (!stream) return;
      raf = requestAnimationFrame(tick);
      if (ts - last < 150 || video.readyState < 2 || !video.videoWidth) return; // ~7 кадров в секунду хватает
      last = ts;
      const scale = Math.min(1, 720 / Math.max(video.videoWidth, video.videoHeight));
      const w = Math.round(video.videoWidth * scale), h = Math.round(video.videoHeight * scale);
      canvas.width = w;
      canvas.height = h;
      ctx.drawImage(video, 0, 0, w, h);
      const code = decode(ctx.getImageData(0, 0, w, h).data, w, h, { inversionAttempts: "dontInvert" });
      if (code && code.data) { stopCamera(); handle(code.data); }
    };
    raf = requestAnimationFrame(tick);
  }

  function stopCamera() {
    cancelAnimationFrame(raf);
    raf = 0;
    if (stream) { stream.getTracks().forEach((tr) => tr.stop()); stream = null; }
    const video = $("#qrVideo");
    if (video) { video.srcObject = null; video.hidden = true; }
    const stop = $("#qrStop");
    if (stop) stop.hidden = true;
  }

  async function fromFile(file) {
    if (!premium()) { renderLock(); return; }
    if (!file || !/^image\//.test(file.type)) { status(t("qr.notfound")); return; }
    let decode;
    try { decode = await loadLib(); } catch (e) { status(t("qr.lib_error")); return; }
    stopCamera();
    status(t("common.loading"));
    try {
      const bmp = await createImageBitmap(file);
      const scale = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
      const w = Math.max(1, Math.round(bmp.width * scale)), h = Math.max(1, Math.round(bmp.height * scale));
      const canvas = $("#qrCanvas");
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext("2d", { willReadFrequently: true });
      ctx.drawImage(bmp, 0, 0, w, h);
      if (bmp.close) bmp.close();
      const code = decode(ctx.getImageData(0, 0, w, h).data, w, h, { inversionAttempts: "attemptBoth" });
      if (code && code.data) handle(code.data);
      else status(t("qr.notfound"));
    } catch (e) { status(t("qr.notfound")); }
  }

  function handle(text) {
    status("");
    const q = A.classifyQR(text);
    const result = $("#qrResult");
    result.fsState = null;
    result.dataset.seq = "";
    App.html(result, "");
    let info = "";
    if (q.type === "wifi") {
      const open = q.security === "NOPASS" || !q.security;
      info = App.notice(open ? "warning" : "", th("qr.wifi", { ssid: q.ssid || "—", sec: open ? "—" : q.security }) + (open ? "<br>" + th("qr.wifi_open") : ""));
    } else if (q.type === "tel") info = App.notice("warning", th("qr.tel", { v: q.value }));
    else if (q.type === "sms") info = App.notice("warning", th("qr.sms", { v: q.value }));
    else if (q.type === "email") info = App.notice("", th("qr.email", { v: q.value }));
    else if (q.type === "contact") info = App.notice("", th("qr.contact"));
    else if (q.type === "crypto") info = App.notice("danger", th("qr.crypto"));
    else if (q.type === "empty") info = App.notice("", th("qr.empty"));
    else if (q.type === "text") info = App.notice("safe", th("qr.text"));
    const shown = String(text).slice(0, 600) + (String(text).length > 600 ? "…" : "");
    App.html($("#qrContent"), `<div class="box"><h4>${th("qr.content")}</h4><div class="msg-text mono">${esc(shown)}</div></div>${info}`);
    if (q.type === "url") App.runCheck(q.url, { container: result, kind: "qr" });
    else if (q.type === "text_with_link") App.runCheck(q.text, { container: result, kind: "qr" });
    else if (q.type === "sms" && q.body && A.extractLinks(q.body).length) App.runCheck(q.body, { container: result, kind: "qr" });
  }

  App.page("qr", renderLock);
  App.onPage((p) => { if (p !== "qr") stopCamera(); });
  App.action("qr-camera", startCamera);
  App.action("qr-stop", () => { stopCamera(); status(""); });
  $("#qrFile").addEventListener("change", (e) => { const f = e.target.files[0]; e.target.value = ""; fromFile(f); });
  document.addEventListener("visibilitychange", () => { if (document.hidden) stopCamera(); });
})();
