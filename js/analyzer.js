/* Qalqan — анализатор ссылок, SMS и QR-кодов.
   Только чистые функции, без DOM и сети: работает в браузере (window.FSAnalyzer)
   и в Node (автотесты: npm test). Онлайн-проверки делает backend.js / функция check-url,
   а здесь их результаты превращаются в понятные причины и итоговую оценку риска. */
(function (root, factory) {
  "use strict";
  var api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  if (root) root.FSAnalyzer = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  /* ---------- Пороги ---------- */
  const THRESHOLDS = { danger: 60, warning: 25 };
  const clamp = (n) => Math.max(0, Math.min(100, Math.round(n)));
  const verdictOf = (score) =>
    score >= THRESHOLDS.danger ? "danger" : score >= THRESHOLDS.warning ? "warning" : "safe";

  /* ---------- Справочники ---------- */
  const CC_TLDS = ("ac ad ae af ag ai al am ao aq ar as at au aw ax az ba bb bd be bf bg bh bi bj bm bn bo br bs bt bw by bz " +
    "ca cc cd cf cg ch ci ck cl cm cn co cr cu cv cw cx cy cz de dj dk dm do dz ec ee eg er es et eu fi fj fk fm fo fr " +
    "ga gd ge gf gg gh gi gl gm gn gp gq gr gs gt gu gw gy hk hm hn hr ht hu id ie il im in io iq ir is it je jm jo jp " +
    "ke kg kh ki km kn kp kr kw ky kz la lb lc li lk lr ls lt lu lv ly ma mc md me mg mh mk ml mm mn mo mp mq mr ms mt " +
    "mu mv mw mx my mz na nc ne nf ng ni nl no np nr nu nz om pa pe pf pg ph pk pl pm pn pr ps pt pw py qa re ro rs ru " +
    "rw sa sb sc sd se sg sh si sk sl sm sn so sr ss st su sv sx sy sz tc td tf tg th tj tk tl tm tn to tr tt tv tw tz " +
    "ua ug uk us uy uz va vc ve vg vi vn vu wf ws ye yt za zm zw").split(" ");
  const GTLDS = ("com net org info biz xyz top online site website store shop app dev club pro vip live life world today " +
    "space tech link click fun icu cyou rest bond sbs cfd buzz cam monster quest lol zip mov work loan win bid download " +
    "stream racing review party date faith men gdn trade science cricket accountant best one asia mobi name tel travel " +
    "jobs museum aero coop edu gov mil int news blog cloud digital email group media network solutions services support " +
    "systems agency center company global help host money finance bank insurance capital credit loans cash casino bet " +
    "games game poker pics photo photos video tube chat social page wiki ltd inc llc moscow kiwi rocks ninja guru expert " +
    "academy school college university love art design studio market events team tools zone city land house express " +
    "delivery discount sale deals promo gift gifts plus lat country kim icu run fit health care clinic care").split(" ");
  const IDN_TLDS = ["рф", "қаз", "бел", "укр", "срб", "мкд", "онлайн", "сайт", "рус", "москва", "орг", "ком", "дети"];
  const KNOWN_TLDS = new Set([...CC_TLDS, ...GTLDS, ...IDN_TLDS]);

  const RISKY_TLDS_HIGH = new Set(("zip mov click top xyz icu cyou rest bond sbs cfd buzz cam monster quest lol tk ml ga cf gq " +
    "work loan win bid download stream racing review party date faith men gdn trade science cricket accountant country kim").split(" "));
  const RISKY_TLDS_MED = new Set("online site website live fun shop store support info biz club pro vip life today world space tech link best one cc ws pw su".split(" "));

  const MULTI_SUFFIXES = new Set(("com.kz org.kz net.kz gov.kz edu.kz mil.kz co.uk org.uk ac.uk gov.uk me.uk com.ru net.ru org.ru " +
    "msk.ru spb.ru com.ua org.ua in.ua kiev.ua com.tr com.br com.au net.au org.au co.jp ne.jp or.jp co.kr co.in com.cn " +
    "com.hk com.sg co.nz co.za com.mx com.ar com.pl co.il com.my com.ph co.id com.vn com.uz co.uz").split(" "));

  // Бесплатные хостинги и туннели: на них часто размещают фишинговые страницы
  const HOSTING_SUFFIXES = ("github.io gitlab.io vercel.app netlify.app pages.dev workers.dev web.app firebaseapp.com " +
    "herokuapp.com glitch.me repl.co replit.app onrender.com surge.sh weebly.com wixsite.com blogspot.com wordpress.com " +
    "square.site webflow.io framer.website framer.app carrd.co ngrok.io ngrok-free.app ngrok.app trycloudflare.com " +
    "000webhostapp.com azurewebsites.net appspot.com r2.dev ipfs.io dweb.link myshopify.com tilda.ws ucoz.ru narod.ru " +
    "godaddysites.com notion.site jimdosite.com mystrikingly.com glide.page b-cdn.net web.core.windows.net " +
    "blob.core.windows.net s3.amazonaws.com").split(" ");

  const SHORTENERS = new Set(("bit.ly bitly.com tinyurl.com t.co goo.gl is.gd cutt.ly clck.ru shorturl.at rb.gy ow.ly tiny.cc " +
    "s.id v.gd u.to qps.ru vk.cc t.ly rebrand.ly short.io bl.ink buff.ly surl.li tiny.one urlz.fr shorturl.com").split(" "));
  const MESSENGER_HOSTS = new Set(["t.me", "telegram.me", "wa.me", "api.whatsapp.com", "chat.whatsapp.com", "invite.viber.com"]);

  // Бренды, под которые чаще всего подделываются в Казахстане и мире.
  //   tokens  — что ищем в адресе («^» = только в начале слова: иначе pineapple.com стал бы «Apple»);
  //   domains — официальные сайты; labels — с чем сравниваем опечатки (kaspl.kz, paypa1.com);
  //   local   — казахстанский бренд: на странице ищем его название не только в заголовке.
  const BRANDS = [
    ["Kaspi", ["kaspi"], ["kaspi.kz"], ["kaspi"], 1],
    ["Halyk Bank", ["halyk", "homebank"], ["halykbank.kz", "homebank.kz", "halyk.kz", "halykmarket.kz", "onlinebank.kz"], ["halykbank", "homebank"], 1],
    ["Jusan", ["jusan"], ["jusan.kz", "jusanbank.kz"], ["jusan"], 1],
    ["ForteBank", ["fortebank"], ["forte.kz", "fortebank.com"], ["fortebank"], 1],
    ["Bereke Bank", ["berekebank"], ["berekebank.kz"], ["berekebank"], 1],
    ["Freedom Bank", ["freedombank", "^ffin"], ["freedombank.kz", "ffin.kz", "bankffin.kz"], ["freedombank"], 1],
    ["Home Credit", ["homecredit"], ["homecredit.kz"], ["homecredit"], 1],
    ["eGov", ["^egov", "^e-gov"], ["egov.kz", "gov.kz"], ["egov"], 1],
    ["Kazpost", ["kazpost", "kazpochta"], ["post.kz", "kazpost.kz"], ["kazpost"], 1],
    ["OLX", ["^olx"], ["olx.kz", "olx.uz", "olx.ua", "olx.pl", "olx.com"], [], 1],
    ["Kolesa", ["^kolesa"], ["kolesa.kz"], ["kolesa"], 1],
    ["Krisha", ["^krisha"], ["krisha.kz"], ["krisha"], 1],
    ["Wildberries", ["wildberries"], ["wildberries.ru", "wildberries.kz", "wb.ru"], ["wildberries"], 1],
    ["Ozon", ["^ozon"], ["ozon.ru", "ozon.kz"], ["ozon"], 1],
    ["Beeline", ["^beeline"], ["beeline.kz", "beeline.ru"], ["beeline"], 1],
    ["Kcell", ["kcell"], ["kcell.kz"], ["kcell"], 1],
    ["Google", ["^google", "^gmail"], ["google.com", "google.kz", "google.ru", "gmail.com", "youtube.com", "goo.gl", "g.co",
      "googleusercontent.com", "googleapis.com", "gstatic.com", "googlevideo.com", "googletagmanager.com",
      "googlesyndication.com", "googleadservices.com", "withgoogle.com"], ["google", "gmail"], 0],
    ["Apple", ["^apple", "icloud", "^itunes"], ["apple.com", "icloud.com"], ["apple", "icloud"], 0],
    ["Microsoft", ["microsoft", "office365", "^outlook"], ["microsoft.com", "live.com", "outlook.com", "office.com",
      "microsoftonline.com", "office365.com"], ["microsoft", "outlook"], 0],
    ["PayPal", ["paypal"], ["paypal.com", "paypal.me"], ["paypal"], 0],
    ["Instagram", ["instagram"], ["instagram.com"], ["instagram"], 0],
    ["Facebook", ["facebook"], ["facebook.com", "fb.com", "meta.com"], ["facebook"], 0],
    ["WhatsApp", ["whatsapp"], ["whatsapp.com", "whatsapp.net", "wa.me"], ["whatsapp"], 0],
    ["Telegram", ["telegram"], ["telegram.org", "t.me", "telegram.me"], ["telegram"], 0],
    ["Steam", ["steamcommunity", "steampowered"], ["steamcommunity.com", "steampowered.com"], ["steamcommunity", "steampowered"], 0],
    ["Binance", ["binance"], ["binance.com"], ["binance"], 0],
    ["Netflix", ["netflix"], ["netflix.com"], ["netflix"], 0],
    ["Sberbank", ["sberbank"], ["sberbank.ru", "sber.ru", "sberbank.kz"], ["sberbank"], 0],
    ["Tinkoff", ["tinkoff"], ["tinkoff.ru", "tbank.ru"], ["tinkoff"], 0],
    ["Yandex", ["yandex"], ["yandex.ru", "yandex.kz", "ya.ru", "yandex.com"], ["yandex"], 0],
  ].map(([name, tokens, domains, labels, local]) => ({ name, tokens, domains, labels, local: !!local }));

  const EXTRA_TRUSTED = ("gov.kz google.com youtube.com gmail.com wikipedia.org github.com gitlab.com stackoverflow.com " +
    "microsoft.com apple.com yandex.kz yandex.ru ya.ru mail.ru vk.com ok.ru 2gis.kz 2gis.ru hh.kz hh.ru linkedin.com x.com " +
    "twitter.com tiktok.com zoom.us reddit.com amazon.com ebay.com aliexpress.com aliexpress.ru temu.com booking.com " +
    "airbnb.com spotify.com openai.com chatgpt.com claude.ai anthropic.com narxoz.kz nu.edu.kz kaznu.kz enu.kz sdu.edu.kz " +
    "kbtu.kz bcc.kz eubank.kz nationalbank.kz enpf.kz altel.kz telecom.kz tele2.kz activ.kz market.kz lamoda.kz " +
    "technodom.kz sulpak.kz mechta.kz chocofamily.kz aviata.kz airastana.com flyarystan.com railways.kz tengrinews.kz " +
    "nur.kz zakon.kz inform.kz forbes.kz").split(" ");
  const TRUSTED = new Set([...EXTRA_TRUSTED, ...BRANDS.flatMap((b) => b.domains)]);
  ["t.me", "telegram.me", "wa.me"].forEach((d) => TRUSTED.delete(d)); // мессенджер — не гарантия честности

  // Слова-приманки. Длинные ищем внутри слов, короткие — только целиком.
  const PHISH_SUBSTR = ["login", "logon", "signin", "verif", "secur", "account", "update", "confirm", "passw", "banking",
    "wallet", "bonus", "prize", "reward", "payment", "invoice", "refund", "unlock", "suspend", "recover", "authent",
    "delivery", "parcel", "compens", "lottery", "cashback", "giveaway", "podarok", "vyigr", "viigr", "kompens", "vyplat",
    "viplat", "dostavk", "posylk", "oplat", "akciy", "aktsiy", "keshbek"];
  const PHISH_EXACT = new Set(["pay", "win", "free", "gift", "card", "kyc", "otp", "tax", "fine", "claim", "priz", "promo", "auth"]);

  const DANGEROUS_EXT = new Set(["apk", "xapk", "apks", "exe", "scr", "msi", "bat", "cmd", "vbs", "jar", "ps1", "hta", "lnk"]);
  const ARCHIVE_EXT = new Set(["zip", "rar", "7z", "iso", "img", "dmg", "pkg", "docm", "xlsm"]);

  /* ---------- Вспомогательные функции для доменов ---------- */
  const isIPHost = (h) => /^\d{1,3}(\.\d{1,3}){3}$/.test(h) || /^\[[0-9a-f:.]+\]$/i.test(h);

  function hostingSuffix(host) {
    for (const s of HOSTING_SUFFIXES) if (host === s || host.endsWith("." + s)) return s;
    return null;
  }

  function registrableDomain(host) {
    host = String(host || "").toLowerCase().replace(/\.$/, "");
    if (!host || isIPHost(host)) return host;
    const labels = host.split(".");
    const hosting = hostingSuffix(host);
    if (hosting && host !== hosting) return labels.slice(-(hosting.split(".").length + 1)).join(".");
    if (labels.length <= 2) return host;
    if (MULTI_SUFFIXES.has(labels.slice(-2).join("."))) return labels.slice(-3).join(".");
    return labels.slice(-2).join(".");
  }

  function matchDomain(host, list) {
    const labels = host.split(".");
    for (let i = 0; i < labels.length - 1; i++) {
      const suffix = labels.slice(i).join(".");
      if (list.has ? list.has(suffix) : list.includes(suffix)) return suffix;
    }
    return null;
  }

  const officialBrand = (host) => BRANDS.find((b) => matchDomain(host, b.domains)) || null;

  /* Punycode (RFC 3492): xn--80ak6aa92e → яндекс. Нужен, чтобы показать настоящий вид домена. */
  function punyDecode(input) {
    const base = 36, tMin = 1, tMax = 26, skew = 38, damp = 700;
    const digitOf = (c) => (c >= 48 && c < 58 ? c - 22 : c >= 65 && c < 91 ? c - 65 : c >= 97 && c < 123 ? c - 97 : base);
    const adapt = (delta, num, first) => {
      let k = 0;
      delta = first ? Math.floor(delta / damp) : delta >> 1;
      delta += Math.floor(delta / num);
      for (; delta > ((base - tMin) * tMax) >> 1; k += base) delta = Math.floor(delta / (base - tMin));
      return Math.floor(k + ((base - tMin + 1) * delta) / (delta + skew));
    };
    const out = [];
    let i = 0, n = 128, bias = 72;
    let basic = input.lastIndexOf("-");
    if (basic < 0) basic = 0;
    for (let j = 0; j < basic; j++) out.push(input.charCodeAt(j));
    for (let idx = basic > 0 ? basic + 1 : 0; idx < input.length;) {
      const oldi = i;
      for (let w = 1, k = base; ; k += base) {
        if (idx >= input.length) throw new Error("punycode");
        const digit = digitOf(input.charCodeAt(idx++));
        if (digit >= base) throw new Error("punycode");
        i += digit * w;
        const t = k <= bias ? tMin : k >= bias + tMax ? tMax : k - bias;
        if (digit < t) break;
        w *= base - t;
      }
      const len = out.length + 1;
      bias = adapt(i - oldi, len, oldi === 0);
      n += Math.floor(i / len);
      i %= len;
      out.splice(i++, 0, n);
    }
    return String.fromCodePoint(...out);
  }

  function toUnicodeHost(host) {
    return String(host || "").split(".").map((l) => {
      if (!/^xn--/i.test(l)) return l;
      try { return punyDecode(l.slice(4).toLowerCase()); } catch (e) { return l; }
    }).join(".");
  }

  // Похожие символы: 0→o, 1→l, rn→m … Так «kasp1» и «kaspl» сводятся к «kaspi».
  function deconfuse(s) {
    return String(s).toLowerCase()
      .replace(/rn/g, "m").replace(/vv/g, "w").replace(/cl/g, "d")
      .replace(/[1i!|]/g, "l").replace(/0/g, "o").replace(/3/g, "e").replace(/4|@/g, "a")
      .replace(/5|\$/g, "s").replace(/7/g, "t").replace(/8/g, "b").replace(/9|q/g, "g");
  }
  // Кириллица, похожая на латиницу (атака-омограф: kаspi.kz с русской «а»)
  const CYR_TO_LAT = { "а": "a", "в": "b", "е": "e", "ё": "e", "к": "k", "м": "m", "н": "h", "о": "o", "р": "p", "с": "c",
    "т": "t", "у": "y", "х": "x", "і": "i", "ј": "j", "ѕ": "s", "ԁ": "d", "ɡ": "g", "һ": "h", "ӏ": "l", "ԛ": "q", "ԝ": "w", "ү": "y" };
  const skeleton = (s) => deconfuse([...String(s).toLowerCase()].map((c) => CYR_TO_LAT[c] || c).join(""));

  function osaDistance(a, b) {
    const m = a.length, n = b.length;
    if (Math.abs(m - n) > 2) return 3;
    const d = [];
    for (let i = 0; i <= m; i++) { d.push(new Array(n + 1).fill(0)); d[i][0] = i; }
    for (let j = 0; j <= n; j++) d[0][j] = j;
    for (let i = 1; i <= m; i++) {
      for (let j = 1; j <= n; j++) {
        const cost = a[i - 1] === b[j - 1] ? 0 : 1;
        d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + cost);
        if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
      }
    }
    return d[m][n];
  }
  const sameLetters = (a, b) => [...a].sort().join("") === [...b].sort().join("");

  // Бренд в адресе. lookalike = совпал только после замены похожих символов (ka5pi, rnicrosoft) — это опаснее.
  function brandByToken(host) {
    const h = deconfuse(host);
    for (const b of BRANDS) {
      for (const raw of b.tokens) {
        const strict = raw[0] === "^";
        const tok = strict ? raw.slice(1) : raw;
        const t = deconfuse(tok);
        const test = (s, x) => (strict ? new RegExp("(^|[.-])" + x.replace(/-/g, "\\-")).test(s) : s.includes(x));
        if (test(host, tok)) return { brand: b, lookalike: false };
        if (test(h, t)) return { brand: b, lookalike: true };
      }
    }
    return null;
  }

  // Опечатки в имени домена: kaspl.kz, paypa1.com, rnicrosoft.com, halykbnk.kz
  function typosquatBrand(domain) {
    const label = domain.split(".")[0];
    if (label.length < 4) return null;
    const nl = deconfuse(label);
    for (const b of BRANDS) {
      for (const bl of b.labels) {
        if (label === bl) continue;
        if (nl === deconfuse(bl)) return b;
        if (label[0] !== bl[0]) continue; // finance ≠ binance, cloud ≠ icloud
        const d = osaDistance(label, bl);
        const similar = bl.length >= 9 ? d <= 2
          : bl.length >= 6 ? d === 1 && label.length === bl.length
          : d === 1 && label.length === bl.length && sameLetters(label, bl);
        if (similar) return b;
      }
    }
    return null;
  }

  function homographBrand(hostUnicode) {
    for (const label of hostUnicode.split(".")) {
      if (!/[^\x00-\x7f]/.test(label)) continue;
      const sk = skeleton(label);
      for (const b of BRANDS) for (const bl of b.labels) if (sk === deconfuse(bl)) return b;
    }
    return null;
  }

  const mixedScript = (hostUnicode) =>
    hostUnicode.split(".").some((l) => /[a-z]/i.test(l) && /[Ѐ-ӿͰ-Ͽ]/.test(l));

  // Какие бренды упомянуты в тексте (заголовок страницы, путь ссылки)
  const BRAND_WORDS = { "Kazpost": ["казпочта", "қазпошта"], "eGov": ["электронное правительство"], "Kaspi": ["каспи"], "Halyk Bank": ["халык"] };
  function detectBrands(text, onlyLocal) {
    const s = String(text || "").toLowerCase();
    return BRANDS.filter((b) => (!onlyLocal || b.local) && (
      b.tokens.some((t) => t[0] !== "^" && t.length >= 5 && s.includes(t)) ||
      (b.name.length >= 5 && s.includes(b.name.toLowerCase())) || (BRAND_WORDS[b.name] || []).some((w) => s.includes(w))));
  }

  const isOfficialFor = (brand, host) => !!(host && matchDomain(String(host).toLowerCase(), brand.domains));

  function phishingWords(hostWithoutTld, rest) {
    let decoded = rest;
    try { decoded = decodeURIComponent(rest); } catch (e) { /* оставляем как есть */ }
    const tokens = (hostWithoutTld + " " + decoded).toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
    const found = [];
    for (const t of tokens) {
      const hit = PHISH_EXACT.has(t) ? t : PHISH_SUBSTR.find((w) => t.includes(w));
      if (hit && !found.includes(hit)) found.push(hit);
    }
    return found;
  }

  function hasRedirectParam(u) {
    if (/\/(https?:|www\.)/i.test(u.pathname)) return true;
    for (const [, v] of u.searchParams) if (/^(https?:\/\/|www\.|\/\/)/i.test(v.trim())) return true;
    return false;
  }

  function fileExt(pathname) {
    const last = pathname.split("/").pop() || "";
    const i = last.lastIndexOf(".");
    return i > 0 ? last.slice(i + 1).toLowerCase() : "";
  }

  /* ---------- Анализ одной ссылки ---------- */
  function normalizeInput(raw) {
    let s = String(raw == null ? "" : raw).trim();
    s = s.replace(/^[<"'«“(\[]+/, "").replace(/[>"'»”)\]]+$/, "").replace(/[.,;:!?…]+$/u, "");
    s = s.replace(/^hxxp/i, "http").replace(/\[\.\]/g, ".");
    if (!s || /\s/.test(s)) return null;
    let assumed = false;
    const hasScheme = /^[a-z][a-z0-9+.-]*:/i.test(s) && !/^[a-z0-9.-]+:\d+(\/|$)/i.test(s);
    if (!hasScheme) { s = "https://" + s.replace(/^\/+/, ""); assumed = true; }
    return { text: s, assumed };
  }

  function analyzeURL(raw) {
    const norm = normalizeInput(raw);
    if (!norm) return { ok: false, error: "invalid" };
    let u;
    try { u = new URL(norm.text); } catch (e) { return { ok: false, error: "invalid" }; }
    const scheme = u.protocol.replace(":", "").toLowerCase();
    const reasons = [];
    const add = (code, w, params) => reasons.push({ code, w, params: params || null });

    if (scheme !== "http" && scheme !== "https") {
      if (["javascript", "data", "vbscript", "file", "blob"].includes(scheme)) {
        add("bad_protocol", 70, { scheme });
        return { ok: true, input: String(raw).trim(), url: u.href.slice(0, 300), scheme, schemeAssumed: false, host: "",
          hostUnicode: "", domain: "", isIP: false, trusted: false, reasons, score: 70, verdict: verdictOf(70) };
      }
      return { ok: false, error: "not_web", scheme };
    }

    const host = u.hostname.toLowerCase().replace(/\.$/, "");
    const isIP = isIPHost(host);
    if (!host || (!isIP && !host.includes("."))) return { ok: false, error: "invalid" };
    const labels = host.split(".");
    const tld = isIP ? "" : labels[labels.length - 1];
    if (!isIP && norm.assumed && !KNOWN_TLDS.has(tld) && !tld.startsWith("xn--")) return { ok: false, error: "invalid" };

    const hostUnicode = isIP ? host : toUnicodeHost(host);
    const domain = isIP ? host : registrableDomain(host);
    const trustedMatch = isIP ? null : matchDomain(host, TRUSTED);
    const trusted = !!trustedMatch;

    if (scheme === "http" && !norm.assumed) add("no_https", 15);
    if (isIP) add("ip_host", 35);
    if (u.username || u.password) add("userinfo", 40);
    if (u.port && u.port !== "80" && u.port !== "443") add("nonstd_port", 15, { port: u.port });

    if (!isIP && host.includes("xn--")) {
      const homo = trusted ? null : homographBrand(hostUnicode);
      if (homo) add("homograph", 60, { shown: hostUnicode, brand: homo.name, official: homo.domains[0] });
      else if (mixedScript(hostUnicode)) add("mixed_script", 45, { shown: hostUnicode });
      else add("idn", 0, { shown: hostUnicode });
    }

    if (!trusted && !isIP) {
      const imp = brandByToken(host);
      if (imp && imp.lookalike) add("typosquat", 60, { brand: imp.brand.name, official: imp.brand.domains[0] });
      else if (imp) add("brand_impersonation", 50, { brand: imp.brand.name, official: imp.brand.domains[0] });
      else {
        const ty = typosquatBrand(domain);
        if (ty) add("typosquat", 60, { brand: ty.name, official: ty.domains[0] });
        const inPath = detectBrands(u.pathname + " " + u.search, true)[0];
        if (!ty && inPath) add("brand_in_path", 20, { brand: inPath.name, official: inPath.domains[0] });
      }
      if (SHORTENERS.has(host) || SHORTENERS.has(domain)) add("shortener", 25);
      const hosting = hostingSuffix(host);
      if (hosting && host !== hosting) add("free_hosting", 15, { platform: hosting });
      if (RISKY_TLDS_HIGH.has(tld)) add("risky_tld", 20, { tld });
      else if (RISKY_TLDS_MED.has(tld)) add("risky_tld_med", 8, { tld });
      const sub = labels.length - domain.split(".").length;
      if (sub >= 3) add("many_subdomains", 15, { n: sub });
      const hyphens = (domain.split(".")[0].match(/-/g) || []).length;
      if (hyphens >= 2) add("many_hyphens", hyphens >= 3 ? 12 : 6, { n: hyphens });
      const words = phishingWords(labels.slice(0, -1).join("."), u.pathname + " " + u.search);
      if (words.length) add("phishing_words", Math.min(25, 10 + 5 * words.length), { words: words.slice(0, 4).join(", ") });
      if (MESSENGER_HOSTS.has(host)) add("messenger_link", 10);
    }

    const ext = fileExt(u.pathname);
    if (DANGEROUS_EXT.has(ext)) add("file_download", 40, { ext });
    else if (ARCHIVE_EXT.has(ext)) add("archive_download", 15, { ext });
    if (hasRedirectParam(u)) add("redirect_param", 12);
    if (u.href.length > 150) add("long_url", 5, { n: u.href.length });
    if (trusted) add("trusted", 0, { domain: trustedMatch });

    const score = clamp(reasons.reduce((s, r) => s + r.w, 0));
    return { ok: true, input: String(raw).trim(), url: u.href, scheme, schemeAssumed: norm.assumed, host, hostUnicode,
      domain, isIP, trusted, reasons, score, verdict: verdictOf(score) };
  }

  /* ---------- Поиск ссылок в тексте SMS ---------- */
  const L = "a-z0-9\\u0430-\\u044f\\u0451\\u04d9\\u0493\\u049b\\u04a3\\u04e9\\u04b1\\u04af\\u04bb\\u0456";
  const LINK_RE = new RegExp(
    "(?:\\b(?:https?|hxxps?):\\/\\/|\\bwww\\.)[^\\s<>\"'«»“”]+" +
    "|(?<![\\p{L}\\p{N}@._%+\\-\\/])(?:[" + L + "](?:[" + L + "-]{0,61}[" + L + "])?\\.)+" +
    "(?:xn--[a-z0-9-]{2,59}|[a-z]{2,24}|рф|қаз|онлайн|сайт|рус|бел|укр|орг|ком)(?::\\d{2,5})?" +
    "(?:[/?#][^\\s<>\"'«»“”]*)?(?![\\p{L}\\p{N}])" +
    "|(?<![\\d.])\\d{1,3}(?:\\.\\d{1,3}){3}(?::\\d{2,5})?\\/[^\\s<>\"'«»“”]*",
    "giu");

  function extractLinks(text) {
    const src = String(text || "");
    const out = [];
    const seen = new Set();
    LINK_RE.lastIndex = 0;
    let m;
    while ((m = LINK_RE.exec(src)) && out.length < 10) {
      const raw = m[0].replace(/[.,;:!?…'"»”)\]}]+$/u, "");
      if (!raw) continue;
      if (!/^(https?|hxxps?):\/\//i.test(raw) && !/^www\./i.test(raw) && !/^\d/.test(raw)) {
        const tld = raw.split(/[/:?#]/)[0].toLowerCase().split(".").pop();
        if (!KNOWN_TLDS.has(tld) && !tld.startsWith("xn--")) continue;
      }
      const key = raw.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({ raw, index: m.index, length: raw.length });
    }
    return out;
  }

  function isSingleLink(text) {
    const t = String(text || "").trim();
    if (!t || /\s/.test(t)) return false;
    if (/^[a-z][a-z0-9+.-]*:/i.test(t) && !/^[a-z0-9.-]+:\d+/i.test(t)) return true;
    const links = extractLinks(t);
    return links.length === 1 && links[0].raw.length >= t.length - 2;
  }

  /* ---------- Признаки мошеннического сообщения (RU / KZ / EN) ---------- */
  const B = "(?<![\\p{L}])"; // начало слова для кириллицы
  const R = (s) => new RegExp(s, "giu");
  const MSG_RULES = [
    { code: "credentials", w: 35, re: [
      R("код\\p{L}*\\s+(из|в)\\s+(смс|sms)"), R("(смс|sms)[-\\s]?код"), R("одноразов\\p{L}*\\s+(код|пароль)"),
      R("(?<!не\\s)(назов|сообщ|продикт|скаж|отправ)\\p{L}*\\s+(нам\\s+|мне\\s+)?(код|пароль|cvv|пин)"),
      R(B + "(cvv2?|cvc|пин[-\\s]?код|pin[-\\s]?code)(?![\\p{L}])"), R("(данн|номер|реквизит)\\p{L}*\\s+(вашей\\s+|своей\\s+)?карт"),
      R("(подтверд|обнов|актуализ|верифиц|верифика)\\p{L}*\\s+(ваши\\s+|свои\\s+)?(данн|личност|аккаунт|учетн|учётн|карт)"),
      R("логин\\p{L}*\\s+и\\s+парол"), R("кодты\\s+(айт|жібер|хабарла)"),
      R("(verify|confirm|update)\\s+(your\\s+)?(account|identity|details|card|payment)"), R("(one[-\\s]?time|verification|security)\\s+code"),
      R("card\\s+(number|details)") ] },
    { code: "threat", w: 20, re: [
      R("заблокир"), R("блокировк"), R("приостановл"), R(B + "арест"), R("штраф"), R("задолженност"), R("судебн"), R("уголовн"),
      R("подозрительн\\p{L}*\\s+(операц|вход|активн|перевод)"), R("несанкционирован"), R("бұғат"),
      R("\\b(blocked|suspended|locked|deactivated|unauthori[sz]ed)\\b"), R("unusual\\s+(activity|sign[-\\s]?in)") ] },
    { code: "urgency", w: 15, re: [
      R("срочно"), R("немедленно"), R("в\\s+течени[еи]\\s+\\d+\\s*(час|мин|сут|дн)"), R("последн\\p{L}*\\s+(предупрежд|шанс|день|напомина)"),
      R("истека\\p{L}*"), R("не\\s+позднее"), R("шұғыл"), R("дереу"),
      R("\\b(urgent|immediately|asap|final\\s+notice|last\\s+chance|act\\s+now|expires?\\s+today)\\b"), R("within\\s+\\d+\\s+hours?") ] },
    { code: "prize", w: 20, re: [
      R("выигр"), R(B + "приз"), R("подар"), R("бонус"), R("к[эе]шб[еэ]к"), R("компенсац"), R(B + "выплат"), R("розыгрыш"),
      R("лотере"), R("бесплатн"), R("ұтыс"), R("сыйлық"), R("жүлде"),
      R("\\b(you\\s+(have\\s+)?won|winner|prize|reward|gift\\s*card|claim\\s+(your|now))\\b") ] },
    { code: "money", w: 25, re: [
      R("(переведи|переведите|перечислите|скиньте|отправьте\\s+(деньги|сумму))"), R("пополн\\p{L}*\\s+(сч[её]т|баланс|карт)"),
      R("(безопасн|резервн|защищ[её]нн)\\p{L}*\\s+сч[её]т"), R("(займ|кредит|несие)\\p{L}*\\s+(одобрен|оформлен|мақұлдан)"),
      R("предоплат"), R("ақша\\p{L}*\\s+(аудар|жібер|сал)"), R("\\b(send|transfer|wire)\\s+(money|funds)\\b"),
      R("\\bpay\\s+(now|the\\s+fee)\\b"), R("\\bsafe\\s+account\\b") ] },
    { code: "delivery", w: 15, re: [
      R("посылк"), R(B + "доставк"), R("таможн"), R("(не\\s+удалось|невозможно)\\s+доставить"), R("пошлин"), R("трек[-\\s]?номер"),
      R("kazpost|казпочт|сдэк|cdek"), R("сәлемдеме"), R("\\b(parcel|package|shipment|customs)\\b") ] },
    { code: "impersonation", w: 15, re: [
      R("служб\\p{L}*\\s+безопасности"), R("сотрудник\\p{L}*\\s+(банка|полиции|кнб|мвд|нацбанка)"),
      R(B + "(kaspi|каспи|halyk|халык|egov|е-?гов|нацбанк|енпф|цон|налогов)"), R("\\b(bank|police|tax)\\s+(security|department|office)\\b") ] },
    { code: "family", w: 25, re: [
      R(B + "(мама|мам|папа|пап|сынок|доча|дочка)(?=[,!\\s.])"), R("попал\\p{L}*\\s+в\\s+(беду|аварию|дтп|полицию|больницу)"),
      R(B + "дтп(?![\\p{L}])"), R("мой\\s+новый\\s+номер"), R("не\\s+могу\\s+(говорить|позвонить)"), R("\\b(new\\s+number|in\\s+trouble)\\b") ] },
    { code: "investment", w: 20, re: [
      R("инвест"), R("пассивн\\p{L}*\\s+доход"), R(B + "заработ"), R("гарантированн\\p{L}*\\s+(доход|прибыл)"), R("крипт"),
      R("биткоин|bitcoin|usdt"), R("удвои|удвое"), R("\\b(guaranteed|passive)\\s+(income|profit|returns?)\\b"), R("investment\\s+opportunit") ] },
    { code: "app_install", w: 30, re: [
      R("(скача|установ|загруз)\\p{L}*\\s+(приложени|программ|файл)"), R("\\.apk(?![\\p{L}])"), R("anydesk|teamviewer|rustdesk|ammyy|quicksupport"),
      R("удал[её]нн\\p{L}*\\s+доступ"), R("\\b(download|install)\\s+(the\\s+)?(app|application|apk)\\b"), R("\\bremote\\s+access\\b") ] },
    { code: "messenger", w: 10, re: [
      R("(напишите|пишите|свяжитесь)\\p{L}*\\s+(с\\s+нами\\s+|нам\\s+)?(в|через)\\s+(whatsapp|ватсап|вотсап|telegram|телеграм)"),
      R("\\b(contact|message)\\s+us\\s+on\\s+(whatsapp|telegram)\\b") ] },
    { code: "link_push", w: 10, re: [
      R("(перейд|пройд|нажм|кликн|откро)\\p{L}*\\s+(по\\s+|на\\s+)?ссылк"), R("по\\s+ссылке"), R("сілтеме"),
      R("\\b(click|tap|follow|open)\\s+(the\\s+|this\\s+)?link\\b") ] },
  ];
  const HOOK_FLAGS = ["credentials", "threat", "prize", "money", "urgency"];

  function combineMessage(textScore, linkScores) {
    const lm = linkScores && linkScores.length ? Math.max(...linkScores) : 0;
    return clamp(Math.max(textScore, lm) + Math.min(textScore, lm) / 2);
  }

  function analyzeMessage(text) {
    const src = String(text || "").slice(0, 5000);
    const links = extractLinks(src).map((l) => Object.assign({}, l, { analysis: analyzeURL(l.raw) })).filter((l) => l.analysis.ok);
    // Текст ссылок не должен давать «текстовые» признаки (иначе kaspi-bonus.xyz посчитается дважды)
    let masked = src;
    for (const l of links) masked = masked.slice(0, l.index) + " ".repeat(l.length) + masked.slice(l.index + l.length);
    const flags = [];
    for (const rule of MSG_RULES) {
      const matches = [];
      for (const re of rule.re) {
        re.lastIndex = 0;
        for (const m of masked.matchAll(re)) {
          if (m[0].trim() && !matches.some((x) => x.index === m.index)) matches.push({ index: m.index, length: m[0].length, text: m[0] });
          if (matches.length >= 6) break;
        }
      }
      if (matches.length) flags.push({ code: rule.code, w: rule.w, matches });
    }
    let textScore = flags.reduce((s, f) => s + f.w, 0);
    if (links.length && flags.some((f) => HOOK_FLAGS.includes(f.code))) textScore += 10;
    textScore = clamp(textScore);
    const score = combineMessage(textScore, links.map((l) => l.analysis.score));
    return { text: src, links, flags, textScore, score, verdict: verdictOf(score) };
  }

  /* Разбивает текст на куски для подсветки: ссылки и подозрительные фразы */
  function highlight(text, links, flags) {
    const ranges = [];
    (links || []).forEach((l, i) => ranges.push({ start: l.index, end: l.index + l.length, kind: "link", ref: i }));
    (flags || []).forEach((f) => f.matches.forEach((m) => ranges.push({ start: m.index, end: m.index + m.length, kind: "flag", ref: f.code })));
    ranges.sort((a, b) => a.start - b.start || (a.kind === "link" ? -1 : 1));
    const parts = [];
    let pos = 0;
    for (const r of ranges) {
      if (r.start < pos) continue; // пересечение — оставляем первый (ссылки важнее)
      if (r.start > pos) parts.push({ kind: "text", text: text.slice(pos, r.start) });
      parts.push({ kind: r.kind, ref: r.ref, text: text.slice(r.start, r.end) });
      pos = r.end;
    }
    if (pos < text.length) parts.push({ kind: "text", text: text.slice(pos) });
    return parts;
  }

  /* ---------- Онлайн-проверки → причины и итоговая оценка ---------- */
  function safeHost(url) {
    try { return new URL(url).hostname.toLowerCase(); } catch (e) { return ""; }
  }

  function scoreWeb(checks, local) {
    const reasons = [];
    const add = (code, w, params, hard) => reasons.push({ code, w, params: params || null, hard: !!hard, web: true });
    const c = checks || {};
    if (c.gsb && c.gsb.status === "match") add("gsb_match", 100, { threats: (c.gsb.threats || []).join(", ") || "—" }, true);
    if (c.urlhaus && c.urlhaus.status === "listed") add("urlhaus_listed", 100, { threat: c.urlhaus.threat || "malware" }, true);
    else if (c.urlhaus && c.urlhaus.status === "host_listed") add("urlhaus_host", 40, { n: c.urlhaus.url_count || 1 });
    if (c.cf && c.cf.status === "blocked") add("cf_blocked", 90, null, true);
    if (c.quad9 && c.quad9.status === "blocked") add("quad9_blocked", 80, null, true);
    if (c.vt && (c.vt.status === "ok" || c.vt.status === "domain")) {
      const m = c.vt.malicious || 0, s = c.vt.suspicious || 0;
      const total = m + s + (c.vt.harmless || 0) + (c.vt.undetected || 0);
      if (m >= 3) add("vt_malicious", 90, { n: m, total }, true);
      else if (m >= 1) add("vt_some", 35, { n: m, total });
      else if (s >= 2) add("vt_suspicious", 15, { n: s, total });
    }
    if (c.dns && c.dns.status === "nxdomain") add("dns_nx", 30);
    if (c.rdap && c.rdap.status === "ok" && typeof c.rdap.days === "number") {
      if (c.rdap.days < 30) add("age_new", 35, { days: c.rdap.days });
      else if (c.rdap.days < 180) add("age_young", 15, { days: c.rdap.days });
      else if (c.rdap.days > 730) add("age_old", -10, { years: Math.floor(c.rdap.days / 365) });
    }
    const finalHost = c.redirects && c.redirects.final_url ? safeHost(c.redirects.final_url) : "";
    if (finalHost && local && local.ok && registrableDomain(finalHost) !== local.domain) {
      add("redirect_other", 10, { to: finalHost, hops: c.redirects.hops || 1 });
    }
    if (c.content && c.content.status === "ok") {
      const pageHost = safeHost(c.content.url) || finalHost || (local && local.host) || "";
      // Мировые бренды — только по заголовку («Войти через Google» есть на многих честных сайтах)
      const seen = detectBrands(c.content.title || "").concat(detectBrands(c.content.text || "", true));
      const foreign = seen.filter((b) => !isOfficialFor(b, pageHost));
      const asks = c.content.password || c.content.card || c.content.otp;
      if (foreign.length && asks) add("content_brand_form", 50, { brand: foreign[0].name, official: foreign[0].domains[0] });
      else if (c.content.card) add("content_card", 25);
      else if (c.content.password && !(local && local.trusted)) add("content_password", 8);
      if (c.content.download) add("content_download", 30, { type: c.content.content_type || "" });
      if (c.content.external_form) add("content_external_form", 15, { host: c.content.external_form });
      if (c.content.meta_refresh) add("content_refresh", 10);
    }
    return { score: reasons.reduce((s, r) => s + r.w, 0), reasons, hard: reasons.some((r) => r.hard) };
  }

  /* Итог по ссылке: локальные правила + онлайн-проверки (+ анализ конечного адреса после перенаправлений) */
  function finalize(local, checks) {
    if (!local || !local.ok) return local;
    let reasons = local.reasons.slice();
    let trusted = local.trusted;
    let finalAnalysis = null;
    const fin = checks && checks.redirects && checks.redirects.final_url;
    if (fin) {
      const fl = analyzeURL(fin);
      // http://site → https://site: сайт всё-таки использует шифрование
      if (fl.ok && fl.domain === local.domain && fl.scheme === "https") reasons = reasons.filter((r) => r.code !== "no_https");
      if (fl.ok && fl.domain !== local.domain) {
        finalAnalysis = fl;
        trusted = fl.trusted;
        // Короткая ссылка раскрыта — штрафуем уже за конечный сайт, а не за сокращатель
        reasons = reasons.map((r) => (r.code === "shortener" ? Object.assign({}, r, { w: 5, params: { resolved: true } }) : r));
        for (const r of fl.reasons) if (!reasons.some((x) => x.code === r.code)) reasons.push(Object.assign({}, r, { via: fl.host }));
        if (fl.trusted) reasons = reasons.filter((r) => !["phishing_words", "risky_tld", "risky_tld_med", "many_subdomains"].includes(r.code) || r.via);
      }
    }
    const web = scoreWeb(checks, local);
    let score = reasons.reduce((s, r) => s + r.w, 0) + web.score;
    if (web.hard) score = Math.max(score, 90);
    score = clamp(score);
    return Object.assign({}, local, {
      reasons: reasons.concat(web.reasons), score, verdict: verdictOf(score), trusted,
      finalUrl: fin || null, finalAnalysis, webHard: web.hard, localScore: local.score,
    });
  }

  /* ---------- Что внутри QR-кода ---------- */
  function classifyQR(text) {
    const s = String(text || "").trim();
    if (!s) return { type: "empty" };
    if (/^WIFI:/i.test(s)) {
      const get = (k) => { const m = s.match(new RegExp("[;:]" + k + ":((?:\\\\.|[^;])*)", "i")); return m ? m[1].replace(/\\(.)/g, "$1") : ""; };
      return { type: "wifi", ssid: get("S"), security: (get("T") || "nopass").toUpperCase(), hidden: /true/i.test(get("H")) };
    }
    if (/^tel:/i.test(s)) return { type: "tel", value: s.slice(4) };
    if (/^(smsto|sms):/i.test(s)) { const p = s.split(":"); return { type: "sms", value: p[1] || "", body: p.slice(2).join(":") }; }
    if (/^mailto:/i.test(s)) return { type: "email", value: s.slice(7).split("?")[0] };
    if (/^BEGIN:VCARD/i.test(s)) return { type: "contact" };
    if (/^(bitcoin|ethereum|litecoin|tron|usdt|ton):/i.test(s)) return { type: "crypto", value: s.slice(0, 120) };
    if (isSingleLink(s)) return { type: "url", url: s };
    const links = extractLinks(s);
    return links.length ? { type: "text_with_link", url: links[0].raw, text: s } : { type: "text", text: s };
  }

  return {
    THRESHOLDS, BRANDS, verdictOf, clamp, analyzeURL, extractLinks, isSingleLink, analyzeMessage, combineMessage,
    highlight, scoreWeb, finalize, classifyQR, registrableDomain, toUnicodeHost, punyDecode, isIPHost, hostingSuffix,
    detectBrands, normalizeInput, safeHost,
  };
});
