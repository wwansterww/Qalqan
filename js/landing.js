/* Qalqan — главная страница.
   Эффекты повторяют лендинг JUZ40 Copilot: интро с 3D-Землёй (Three.js), анимации прокрутки (GSAP + ScrollTrigger),
   плавная прокрутка (Lenis), курсор, «магнитные» кнопки, прелоадер. Добавлено: тексты RU/EN, живые цифры из базы,
   пример проверки в карточке (считает тот же анализатор, что и приложение).
   Если библиотеки с CDN не загрузились, страница остаётся рабочей — просто без анимаций. */
(function () {
  "use strict";
  const I = window.FSI18n, A = window.FSAnalyzer, CFG = window.FS_CONFIG || {};
  const $ = (s) => document.querySelector(s);
  const $$ = (s) => Array.from(document.querySelectorAll(s));
  const REDUCED = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const LITE = document.documentElement.classList.contains("lite");
  const hasGSAP = typeof window.gsap !== "undefined";
  const hasST = hasGSAP && typeof window.ScrollTrigger !== "undefined";
  if (hasST) gsap.registerPlugin(ScrollTrigger);

  // Интро всегда начинается с самого верха
  window.scrollTo(0, 0);

  /* ── Тексты RU / EN: русские берём из разметки, английские — здесь ───────────── */
  const EN = {
    "ld.meta_title": "Qalqan — check the link before you click",
    "ld.skip": "Skip to content",
    "ld.nav_features": "Features",
    "ld.nav_how": "How it works",
    "ld.nav_checks": "What we check",
    "ld.nav_pricing": "Pricing",
    "ld.login": "Sign in",
    "ld.intro_sub": "Protection from online fraud",
    "ld.intro_desc": "Links. SMS. QR codes. Checked before you click.",
    "ld.eyebrow": "Qalqan · link and SMS checks",
    "ld.h1_1": "Check",
    "ld.h1_2": "links",
    "ld.h1_3": "first",
    "ld.lead": "Qalqan checks links, SMS and QR codes with phishing rules and 9 online threat sources — and explains in plain words within seconds whether it is safe to tap. Free, no sign-up needed.",
    "ld.cta_check": "Check a link",
    "ld.desc1": "What it does",
    "ld.desc2": "Links · SMS · QR codes",
    "ld.desc3": "Verdict · reasons · advice",
    "ld.pv_risk": "Risk",
    "ld.pv_signs": "Fraud signals",
    "ld.badge": "CHECK A LINK • QALQAN • ",
    "ld.marquee": "Check before you click",
    "ld.why": "Why",
    "ld.man1": "Qalqan is a shield against fraud for everyone",
    "ld.man2": "who has <span class=\"hl\">a phone and a bank card</span>.",
    "ld.man3": "<span class=\"mute\">Paste a link or SMS — learn the truth before you click.</span>",
    "ld.st_sources": "Online sources",
    "ld.st_brands": "Brands recognised",
    "ld.st_formats": "Formats: links, SMS, QR",
    "ld.st_online": "Online",
    "ld.stats_live": "Live data from the Qalqan database",
    "ld.feat_t1": "All in one",
    "ld.feat_t2": "check",
    "ld.f1_t": "Threat databases",
    "ld.f1_d": "Google Safe Browsing, VirusTotal, URLhaus, Cloudflare and Quad9 filters — in a single check.",
    "ld.f2_t": "Whole SMS",
    "ld.f2_d": "Paste the message as it is: we find every link and highlight scam phrases.",
    "ld.f3_t": "QR scanner",
    "ld.f3_d": "Camera or photo: see where a QR code on a parking meter or a flyer really leads.",
    "ld.f4_t": "Short links",
    "ld.f4_d": "We expand bit.ly and other shorteners and check the final site, not the wrapper.",
    "ld.f5_t": "Brand fakes",
    "ld.f5_d": "Kaspi, Halyk, eGov, Kazpost, OLX and 25 more brands: we catch look-alike sites and typos in addresses.",
    "ld.f6_t": "AI assistant",
    "ld.f6_d": "Explains the result in plain words and tells you what to do if you have already opened the link.",
    "ld.how_t1": "Three simple",
    "ld.how_t2": "steps",
    "ld.s1_t": "Paste",
    "ld.s1_d": "A link, SMS text or a photo of a QR code — right in your browser, nothing to install.",
    "ld.s2_t": "We check",
    "ld.s2_d": "Phishing rules and 9 online threat sources work at the same time.",
    "ld.s3_t": "Decide",
    "ld.s3_d": "A “safe / suspicious / dangerous” verdict, the reasons and what to do next.",
    "ld.chk_t1": "16 checks",
    "ld.chk_t2": "in one",
    "ld.c1": "DNS (Google)",
    "ld.c2": "Cloudflare filter",
    "ld.c3": "Quad9 filter",
    "ld.c4": "Domain age",
    "ld.c5": "Redirects",
    "ld.c6": "Google Safe Browsing",
    "ld.c7": "VirusTotal",
    "ld.c8": "URLhaus",
    "ld.c9": "Page content",
    "ld.c10": "Brand impersonation",
    "ld.c11": "Look-alike sites",
    "ld.c12": "Risky domain zones",
    "ld.c13": "Letter spoofing (Punycode)",
    "ld.c14": "IP instead of a domain",
    "ld.c15": "Short links",
    "ld.c16": "Scam phrases",
    "ld.cta_t": "Start today",
    "ld.cta_d": "With Qalqan a link check takes seconds. Free, no sign-up needed.",
    "ld.copy": "© 2026 Qalqan. All rights reserved.",
  };
  const RU_DYN = {};

  function harvest() {
    const ru = {};
    const put = (k, v) => { if (k && k.startsWith("ld.") && !(k in ru)) ru[k] = v; };
    $$("[data-i18n]").forEach((el) => put(el.dataset.i18n, el.textContent.trim()));
    $$("[data-i18n-html]").forEach((el) => put(el.dataset.i18nHtml, el.innerHTML.trim()));
    $$("[data-i18n-aria]").forEach((el) => put(el.dataset.i18nAria, el.getAttribute("aria-label") || ""));
    return ru;
  }
  if (I) {
    I.extend({ ru: Object.assign(harvest(), RU_DYN), en: EN });
    I.apply();
    $$("[data-lang]").forEach((b) => b.addEventListener("click", () => I.setLang(b.dataset.lang)));
    I.onChange(() => {
      renderPreview();
      renderStats();
      if (hasST) ScrollTrigger.refresh();
    });
  }
  const t = (k, p) => (I ? I.t(k, p) : k);
  const fmt = (n) => (I ? I.fmtNum(n) : String(n));

  /* ── Карточка-пример: настоящий результат анализатора для фишинговой ссылки ─── */
  const SAMPLE = "kaspi-bonus.xyz/verify";
  function renderPreview() {
    if (!A) return;
    const a = A.analyzeURL(SAMPLE);
    if (!a || !a.ok) return;
    $("#pvHost").textContent = SAMPLE;
    const pill = $("#pvPill");
    pill.className = "pill" + (a.verdict === "safe" ? "" : " " + a.verdict);
    pill.textContent = t("b." + a.verdict);
    const score = $("#pvScore");
    score.textContent = a.score + "/100";
    score.className = a.verdict === "danger" ? "red" : a.verdict === "safe" ? "green" : "";
    $("#pvSigns").textContent = String(a.reasons.filter((r) => r.w > 0).length);
  }
  renderPreview();

  /* ── Живые цифры: сколько проверок сделано на сайте (публичная статистика без личных данных) ─ */
  let live = null;
  async function loadStats() {
    const url = String(CFG.SUPABASE_URL || "").replace(/\/+$/, ""), key = CFG.SUPABASE_ANON_KEY;
    if (!/^https:\/\/[a-z0-9-]+\.supabase\.co$/i.test(url) || !key) return null;
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), 6000);
    try {
      const r = await fetch(url + "/rest/v1/rpc/fs_public_stats", {
        method: "POST",
        headers: { apikey: key, "Content-Type": "application/json" },
        body: "{}",
        credentials: "omit",
        referrerPolicy: "no-referrer",
        signal: ctl.signal,
      });
      if (!r.ok) return null;
      const d = await r.json();
      const n = (v) => (Number.isFinite(Number(v)) && Number(v) >= 0 ? Math.floor(Number(v)) : null);
      const s = { checks: n(d && d.checks_total), danger: n(d && d.danger_total), users: n(d && d.users) };
      return s.checks == null || s.danger == null || s.users == null ? null : s;
    } catch (e) {
      return null;
    } finally {
      clearTimeout(timer);
    }
  }
  // Подписи под живыми цифрами склоняются: «1 пользователь», «1 234 проверки», «210 опасных найдено»
  const FORMS = {
    ru: { checks: ["проверка", "проверки", "проверок"], danger: ["опасная найдена", "опасные найдены", "опасных найдено"],
      users: ["пользователь", "пользователя", "пользователей"], sources: ["онлайн-источник", "онлайн-источника", "онлайн-источников"] },
    en: { checks: ["check run", "checks run"], danger: ["dangerous found", "dangerous found"], users: ["user", "users"], sources: ["online source", "online sources"] },
  };
  function renderStats() {
    if (!live) return;
    const forms = FORMS[I && I.lang === "en" ? "en" : "ru"];
    const items = [[live.checks, "checks"], [live.danger, "danger"], [live.users, "users"], [9, "sources"]];
    const stats = $$("#stats .stat");
    items.forEach(([n, key], i) => {
      const st = stats[i];
      if (!st) return;
      const num = st.querySelector(".num"), lab = st.querySelector(".lab");
      let c = num.querySelector(".count");
      if (!c || num.childNodes.length !== 1) {
        num.textContent = "";
        c = document.createElement("span");
        c.className = "count";
        num.append(c);
      }
      c.dataset.to = String(n);
      c.textContent = fmt(n);
      delete lab.dataset.i18n;
      lab.textContent = I ? I.plural(n, forms[key]) : forms[key][forms[key].length - 1];
    });
    $("#statsNote").hidden = false;
  }
  loadStats().then((s) => {
    if (!s) return;
    live = s;
    renderStats();
    $$("#stats .count").forEach(observeCount);
  });

  /* ── 3D Земля (Three.js) ───────────────────────────────────────────────────── */
  const TEX = "https://cdn.jsdelivr.net/gh/mrdoob/three.js@r128/examples/textures/planets/";
  function whenThree(cb) {
    if (window.THREE) { cb(); return; }
    const s = document.getElementById("threeLib");
    if (s) s.addEventListener("load", () => { if (window.THREE) cb(); }, { once: true });
  }
  function initEarth() {
    const canvas = document.getElementById("earthCanvas");
    if (!canvas || typeof window.THREE === "undefined") return;
    try {
      const scene = new THREE.Scene();
      const camera = new THREE.PerspectiveCamera(45, 1, 0.1, 100);
      camera.position.z = 3.35;
      const renderer = new THREE.WebGLRenderer({ canvas: canvas, alpha: true, antialias: !LITE });
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, LITE ? 1.5 : 2));
      if (THREE.sRGBEncoding) renderer.outputEncoding = THREE.sRGBEncoding;
      const SEG = LITE ? 64 : 96;

      const group = new THREE.Group();
      const BASE_X = 0.46, BASE_Y = 3.54; // наклон: Казахстан — в видимой верхней части шара
      group.rotation.x = BASE_X;
      group.rotation.y = BASE_Y;
      scene.add(group);

      const loader = new THREE.TextureLoader();
      loader.setCrossOrigin("anonymous");
      const maxAniso = renderer.capabilities.getMaxAnisotropy ? renderer.capabilities.getMaxAnisotropy() : 1;
      function loadTex(name, isColor, onLoad) {
        const tex = loader.load(TEX + name, onLoad);
        tex.anisotropy = maxAniso;
        if (isColor && THREE.sRGBEncoding) tex.encoding = THREE.sRGBEncoding;
        return tex;
      }

      // Шар показываем, когда загрузилась основная текстура — без вспышки белой сферы
      const earthMap = loadTex("earth_atmos_2048.jpg", true, () => canvas.classList.add("ready"));
      const earthBump = LITE ? null : loadTex("earth_normal_2048.jpg", false);
      const earthClouds = loadTex("earth_clouds_1024.png", true);

      const earth = new THREE.Mesh(
        new THREE.SphereGeometry(1, SEG, SEG),
        new THREE.MeshPhysicalMaterial({
          map: earthMap,
          normalMap: earthBump,
          roughness: 0.92,
          metalness: 0,
          clearcoat: 0.12,
          clearcoatRoughness: 0.85,
        })
      );
      group.add(earth);

      // Тонкий слой облаков
      const clouds = new THREE.Mesh(
        new THREE.SphereGeometry(1.012, SEG, SEG),
        new THREE.MeshLambertMaterial({ map: earthClouds, transparent: true, opacity: 0.28, depthWrite: false })
      );
      group.add(clouds);

      // Огни городов на ночной стороне
      if (!LITE) {
        const earthLights = loadTex("earth_lights_2048.png", true);
        const nightMesh = new THREE.Mesh(
          new THREE.SphereGeometry(1.003, SEG, SEG),
          new THREE.ShaderMaterial({
            uniforms: { nightMap: { value: earthLights }, sunDir: { value: new THREE.Vector3(5.2, 2.3, 4.8).normalize() } },
            vertexShader: "varying vec2 vUv; varying vec3 vNW; void main(){ vUv = uv; vNW = normalize(mat3(modelMatrix) * normal); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }",
            fragmentShader: "uniform sampler2D nightMap; uniform vec3 sunDir; varying vec2 vUv; varying vec3 vNW; void main(){ float d = dot(normalize(vNW), normalize(sunDir)); float night = smoothstep(0.12, -0.30, d); vec3 c = texture2D(nightMap, vUv).rgb; gl_FragColor = vec4(c * night * 1.6, 1.0); }",
            transparent: true, blending: THREE.AdditiveBlending, depthWrite: false,
          })
        );
        earth.add(nightMesh);
      }

      // Свечение атмосферы — в цвете Qalqan
      const glowMat = new THREE.ShaderMaterial({
        uniforms: { glowColor: { value: new THREE.Color("#5FE3BF") }, coefficient: { value: 0.42 }, power: { value: 2.8 } },
        vertexShader: "varying vec3 vN; void main(){ vN = normalize(normalMatrix * normal); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }",
        fragmentShader: "varying vec3 vN; uniform vec3 glowColor; uniform float coefficient; uniform float power; void main(){ float i = pow( max(coefficient - dot(vN, vec3(0.0,0.0,1.0)), 0.0), power ); gl_FragColor = vec4(glowColor, 1.0) * i; }",
        side: THREE.BackSide, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false,
      });
      group.add(new THREE.Mesh(new THREE.SphereGeometry(1.22, 64, 64), glowMat));

      const atmosphere = new THREE.Mesh(
        new THREE.SphereGeometry(1.025, 64, 64),
        new THREE.MeshBasicMaterial({ color: "#5FE3BF", transparent: true, opacity: 0.08, side: THREE.BackSide, blending: THREE.AdditiveBlending, depthWrite: false })
      );
      group.add(atmosphere);

      // Боковой свет: настоящая граница дня и ночи
      const key = new THREE.DirectionalLight("#ffffff", 1.58); key.position.set(5.2, 2.3, 4.8); scene.add(key);
      const rim = new THREE.DirectionalLight("#5FE3BF", 0.92); rim.position.set(-4, 1.3, -2); scene.add(rim);
      scene.add(new THREE.AmbientLight("#7fe8c8", 0.12));

      function resize() {
        const wrapper = document.querySelector(".earth-canvas-wrapper") || canvas.parentElement;
        const r = wrapper.getBoundingClientRect();
        const size = Math.max(1, Math.round(Math.min(r.width, r.height)));
        canvas.style.width = size + "px";
        canvas.style.height = size + "px";
        renderer.setSize(size, size, false);
        camera.aspect = 1;
        camera.updateProjectionMatrix();
      }
      window.addEventListener("resize", resize, { passive: true });
      if (window.visualViewport) window.visualViewport.addEventListener("resize", resize, { passive: true });
      resize();

      // Земля плавно поворачивается за курсором; в покое Казахстан смотрит на нас
      let tX = 0, tY = 0, cX = 0, cY = 0;
      if (window.matchMedia("(hover:hover)").matches) {
        window.addEventListener("mousemove", (e) => {
          tY = (e.clientX / window.innerWidth - 0.5) * 1.05;
          tX = (e.clientY / window.innerHeight - 0.5) * 0.5;
        }, { passive: true });
      }
      let running = false;
      function renderFrame() {
        if (!running) return;
        cX += (tX - cX) * 0.045;
        cY += (tY - cY) * 0.045;
        group.rotation.x = BASE_X + cX;
        group.rotation.y = BASE_Y + cY;
        clouds.rotation.y += 0.0010;
        scene.position.y = (window.scrollY || 0) * 0.00035;
        renderer.render(scene, camera);
        requestAnimationFrame(renderFrame);
      }
      const startEarth = () => { if (!running && !document.hidden) { running = true; renderFrame(); } };
      const stopEarth = () => { running = false; };

      // Рисуем шар только пока интро на экране и вкладка активна
      const introWrapEl = document.getElementById("introWrap");
      if ("IntersectionObserver" in window && introWrapEl) {
        new IntersectionObserver((en) => {
          en.forEach((e) => (e.isIntersecting ? startEarth() : stopEarth()));
        }, { threshold: 0 }).observe(introWrapEl);
      }
      document.addEventListener("visibilitychange", () => (document.hidden ? stopEarth() : startEarth()));
      startEarth();
    } catch (e) { /* без WebGL интро работает и без шара */ }
  }
  whenThree(initEarth);

  /* ── Плавная прокрутка (Lenis) ─────────────────────────────────────────────── */
  let lenis = null;
  if (!REDUCED && !LITE && typeof window.Lenis !== "undefined") {
    try {
      lenis = new Lenis({ duration: 1.1, smoothWheel: true });
      document.documentElement.classList.add("lenis");
      (function raf(time) { lenis.raf(time); requestAnimationFrame(raf); })();
      if (hasST) lenis.on("scroll", ScrollTrigger.update);
    } catch (e) { lenis = null; }
  }
  function pinTop() {
    window.scrollTo(0, 0);
    if (lenis) lenis.scrollTo(0, { immediate: true });
  }

  $$('a[href^="#"]').forEach((a) => {
    a.addEventListener("click", (e) => {
      const id = a.getAttribute("href");
      if (id.length < 2) return;
      const el = document.querySelector(id);
      if (!el) return;
      e.preventDefault();
      if (lenis) lenis.scrollTo(el, { offset: -70 });
      else el.scrollIntoView({ behavior: REDUCED ? "auto" : "smooth" });
      if (el.tabIndex >= 0 || el.hasAttribute("tabindex")) el.focus({ preventScroll: true });
    });
  });

  /* ── Появление при прокрутке + кинематографичное интро ─────────────────────── */
  function playReveals() {
    pinTop();
    if (!hasST) return;
    gsap.utils.toArray(".line-i").forEach((el) => {
      gsap.set(el, { yPercent: 118 });
      gsap.to(el, { yPercent: 0, ease: "power4.out", duration: 1.05, scrollTrigger: { trigger: el, start: "top 92%" } });
    });
    gsap.utils.toArray(".fade-up").forEach((el) => {
      gsap.fromTo(el, { y: 36, autoAlpha: 0 }, { y: 0, autoAlpha: 1, ease: "power3.out", duration: 0.9, scrollTrigger: { trigger: el, start: "top 94%" } });
    });

    const introWrap = document.getElementById("introWrap");
    if (introWrap && !REDUCED) {
      pinTop();
      const earthAnim = document.getElementById("earthAnim");
      gsap.set(earthAnim, { scale: 1, y: 0, opacity: 1 });
      gsap.set("#introBlackout", { opacity: 0 });
      gsap.set("#introOverview", { opacity: 0, y: 70, scale: 0.96 });
      gsap.set("#introScan", { xPercent: -70 });
      gsap.set("#introBgword", { opacity: 0.10 });
      gsap.set("#introContent", { y: 0, scale: 1, opacity: 1 });
      gsap.set("#introHint", { opacity: 1 });
      gsap.set("#introSun", { opacity: 0.30, x: 0, y: 0 });
      gsap.set(".intro-stars", { y: 0, opacity: 0.82 });
      gsap.set(".depth-stars", { y: 0, opacity: 0.72 });

      const tl = gsap.timeline({ defaults: { ease: "none" }, scrollTrigger: { trigger: introWrap, start: "top top", end: "bottom bottom", scrub: true } });
      tl.to(earthAnim, { scale: 1.08, y: -42, duration: 0.20 }, 0)
        .to(earthAnim, { scale: 2.45, y: -285, duration: 0.52 }, 0.20)
        .to(earthAnim, { scale: 6.8, y: -640, duration: 0.28 }, 0.72)
        .to(earthAnim, { opacity: 0.10, duration: 0.22 }, 0.80)
        .to("#introBlackout", { opacity: 0.82, duration: 0.24 }, 0.66)
        .to("#introOverview", { opacity: 1, y: 0, scale: 1, duration: 0.26, ease: "power2.out" }, 0.72)
        .to("#introScan", { xPercent: 70, duration: 1 }, 0)
        .to("#introSun", { x: -80, y: -40, opacity: 0.08, duration: 1 }, 0)
        .to(".intro-stars", { y: -60, opacity: 0.42, duration: 1 }, 0)
        .to(".depth-stars", { y: -145, opacity: 0.24, duration: 1 }, 0)
        .to("#introBgword", { opacity: 0.025, y: -44, duration: 0.55 }, 0)
        .to("#introContent", { y: -120, scale: 0.94, opacity: 0, duration: 0.28 }, 0.03)
        .to(".intro-info", { y: -70, opacity: 0, duration: 0.24 }, 0.08)
        .to(".intro-topline", { y: -55, opacity: 0, duration: 0.24 }, 0.06)
        .to("#introHint", { opacity: 0, duration: 0.08 }, 0);
    }
    ScrollTrigger.create({
      trigger: ".cta",
      start: "top center",
      end: "bottom center",
      onEnter: () => document.body.classList.add("theme-dark"),
      onLeaveBack: () => document.body.classList.remove("theme-dark"),
    });
    ScrollTrigger.refresh();
    // Поздняя подгрузка шрифта сдвигает границы — пересчитываем
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => { if (window.ScrollTrigger) ScrollTrigger.refresh(); });
  }

  /* ── Счётчики ──────────────────────────────────────────────────────────────── */
  function countUp(el) {
    const to = parseInt(el.getAttribute("data-to"), 10) || 0, dur = 1400;
    if (REDUCED) { el.textContent = fmt(to); return; }
    let start = null;
    (function tick(ts) {
      if (!start) start = ts;
      const p = Math.min((ts - start) / dur, 1);
      el.textContent = fmt(Math.round(to * (1 - Math.pow(1 - p, 3))));
      if (p < 1) requestAnimationFrame(tick);
    })(performance.now());
  }
  const io = "IntersectionObserver" in window ? new IntersectionObserver((en) => {
    en.forEach((e) => { if (e.isIntersecting) { countUp(e.target); io.unobserve(e.target); } });
  }, { threshold: 0.6 }) : null;
  function observeCount(c) { if (io) io.observe(c); }
  $$(".count").forEach(observeCount);

  /* ── Перемешивание букв при наведении ─────────────────────────────────────── */
  $$("[data-swap]").forEach((el) => {
    let busy = false;
    el.addEventListener("mouseenter", () => {
      if (busy || REDUCED) return;
      busy = true;
      const original = el.textContent;
      const GLYPHS = I && I.lang === "en" ? "ABCDEFGHIJKLMNOPQRSTUVWXYZ#@%&*" : "АБВГДЕЖЗИКЛМНОПРСТУФХЦЧШ#@%&*";
      const total = original.length;
      let iter = 0;
      const id = setInterval(() => {
        el.textContent = original.split("").map((ch, i) => {
          if (ch === " ") return " ";
          if (i < iter) return original[i];
          return GLYPHS[Math.floor(Math.random() * GLYPHS.length)];
        }).join("");
        iter += 0.5;
        if (iter >= total) { clearInterval(id); el.textContent = original; busy = false; }
      }, 34);
    });
  });

  /* ── «Магнитные» кнопки ────────────────────────────────────────────────────── */
  if (!REDUCED && !LITE && window.matchMedia("(hover:hover)").matches) {
    $$(".magnetic").forEach((el) => {
      el.addEventListener("mousemove", (e) => {
        const r = el.getBoundingClientRect();
        el.style.transform = "translate(" + (e.clientX - r.left - r.width / 2) * 0.25 + "px," + (e.clientY - r.top - r.height / 2) * 0.35 + "px)";
      });
      el.addEventListener("mouseleave", () => { el.style.transform = ""; });
    });
  }

  /* ── Курсор ────────────────────────────────────────────────────────────────── */
  (function () {
    if (LITE || REDUCED || !window.matchMedia("(hover:hover)").matches) return;
    const dot = document.getElementById("cursorDot"), ring = document.getElementById("cursorRing");
    if (!dot || !ring) return;
    let mx = 0, my = 0, rx = 0, ry = 0;
    window.addEventListener("mousemove", (e) => {
      mx = e.clientX; my = e.clientY;
      dot.style.transform = "translate(" + mx + "px," + my + "px) translate(-50%,-50%)";
    });
    (function loop() {
      rx += (mx - rx) * 0.18; ry += (my - ry) * 0.18;
      ring.style.transform = "translate(" + rx + "px," + ry + "px) translate(-50%,-50%)";
      requestAnimationFrame(loop);
    })();
    $$("a,button,.card,.subj,.magnetic").forEach((el) => {
      el.addEventListener("mouseenter", () => ring.classList.add("hot"));
      el.addEventListener("mouseleave", () => ring.classList.remove("hot"));
    });
  })();

  /* ── Шапка: плотная при прокрутке, скрыта во время интро ───────────────────── */
  const hdr = document.getElementById("hdr");
  const onScroll = () => hdr.classList.toggle("solid", window.scrollY > 40);
  window.addEventListener("scroll", onScroll, { passive: true });
  onScroll();
  const introEl = document.getElementById("introWrap");
  if (introEl) {
    if (!hasST || REDUCED) introEl.style.height = "100vh";
    const introHeader = () => hdr.classList.toggle("hide-intro", window.scrollY < window.innerHeight * (hasST && !REDUCED ? 2.35 : 0.6));
    window.addEventListener("scroll", introHeader, { passive: true });
    window.addEventListener("resize", introHeader, { passive: true });
    introHeader();
    // Клавиатура: шапка появляется, когда в неё попадает фокус
    hdr.addEventListener("focusin", () => hdr.classList.remove("hide-intro"));
  }

  /* ── Прелоадер → появление ─────────────────────────────────────────────────── */
  function finishLoad() {
    const loader = document.getElementById("loader"), mid = document.getElementById("loaderMid");
    if (!loader || !mid) { playReveals(); return; }
    if (hasGSAP && !REDUCED) {
      gsap.timeline({ onComplete: () => { loader.remove(); mid.remove(); playReveals(); } })
        .to(mid, { autoAlpha: 0, duration: 0.4 })
        .to(".loader-col", { yPercent: -100, duration: 0.7, ease: "power4.inOut", stagger: 0.06 }, "-=0.1");
    } else {
      loader.remove(); mid.remove(); playReveals();
    }
  }
  function runPreloader() {
    const num = document.getElementById("loaderNum"), fill = document.getElementById("loaderFill");
    if (REDUCED || !num || !fill) { finishLoad(); return; }
    let v = 0;
    const id = setInterval(() => {
      v += Math.max(1, Math.round((100 - v) * 0.12));
      if (v >= 100) { v = 100; clearInterval(id); setTimeout(finishLoad, 220); }
      num.textContent = v;
      fill.style.width = v + "%";
    }, 70);
  }
  if (document.readyState === "complete") runPreloader();
  else window.addEventListener("load", runPreloader);
  setTimeout(() => {
    const l = document.getElementById("loader"); if (l) l.remove();
    const m = document.getElementById("loaderMid"); if (m) m.remove();
  }, 6000);

  if ("serviceWorker" in navigator && location.protocol === "https:") navigator.serviceWorker.register("sw.js").catch(() => {});
})();
