// Автотесты анализатора. Запуск: npm test  (или node --test tests/)
const test = require("node:test");
const assert = require("node:assert/strict");
const A = require("../js/analyzer.js");

const codes = (r) => r.reasons.map((x) => x.code);

test("официальные сайты не считаются опасными", () => {
  for (const url of ["https://kaspi.kz/login", "kaspi.kz", "https://www.google.com", "https://egov.kz/cms/ru", "https://kgd.gov.kz/ru"]) {
    const r = A.analyzeURL(url);
    assert.equal(r.ok, true, url);
    assert.equal(r.trusted, true, url);
    assert.equal(r.verdict, "safe", url);
    assert.ok(!codes(r).includes("phishing_words"), url);
  }
});

test("подделка под Kaspi в домене — опасно", () => {
  const r = A.analyzeURL("kaspi-bonus.xyz/login");
  assert.equal(r.verdict, "danger");
  assert.ok(codes(r).includes("brand_impersonation"));
  assert.ok(codes(r).includes("risky_tld"));
  assert.equal(r.reasons.find((x) => x.code === "brand_impersonation").params.official, "kaspi.kz");
});

test("опечатки и похожие символы: kaspl.kz, paypa1.com, rnicrosoft.com", () => {
  for (const url of ["https://kaspl.kz", "https://ka5pi-bonus.kz", "https://paypa1.com/signin"]) {
    const r = A.analyzeURL(url);
    assert.ok(codes(r).includes("typosquat"), url + " " + codes(r));
    assert.equal(r.verdict, "danger", url);
  }
  assert.ok(codes(A.analyzeURL("https://rnicrosoft.com")).includes("typosquat"));
  assert.ok(codes(A.analyzeURL("https://wildberies.ru")).includes("typosquat"));
  assert.ok(codes(A.analyzeURL("https://halykbnk.kz")).includes("brand_impersonation"));
});

test("нет ложных срабатываний на обычных словах", () => {
  for (const url of ["https://pineapple.com", "https://finance.com", "https://cloud.com", "https://krishna.com", "https://example.com"]) {
    const r = A.analyzeURL(url);
    assert.ok(!codes(r).includes("brand_impersonation") && !codes(r).includes("typosquat"), url + " " + codes(r));
    assert.equal(r.verdict, "safe", url);
  }
});

test("омограф: kаspi.kz с русской «а»", () => {
  const r = A.analyzeURL("https://kаspi.kz/");
  assert.ok(r.host.startsWith("xn--"));
  assert.ok(codes(r).includes("homograph"), codes(r).join());
  assert.equal(r.verdict, "danger");
  assert.equal(r.hostUnicode, "kаspi.kz");
});

test("punycode и кириллические домены", () => {
  assert.equal(A.toUnicodeHost("xn--e1afmkfd.xn--p1ai"), "пример.рф");
  const r = A.analyzeURL("пример.рф");
  assert.equal(r.ok, true);
  assert.ok(codes(r).includes("idn"));
  assert.equal(r.verdict, "safe");
});

test("IP-адрес, http, короткие ссылки, файлы, @ в адресе", () => {
  const ip = A.analyzeURL("http://192.168.1.10/admin");
  assert.ok(codes(ip).includes("ip_host") && codes(ip).includes("no_https"));
  assert.equal(ip.verdict, "warning");
  assert.equal(A.analyzeURL("bit.ly/3abcd").verdict, "warning");
  assert.ok(codes(A.analyzeURL("https://example.com/kaspi.apk")).includes("file_download"));
  const at = A.analyzeURL("https://kaspi.kz@evil.top/");
  assert.ok(codes(at).includes("userinfo"));
  assert.equal(at.domain, "evil.top");
  assert.equal(at.verdict, "danger");
});

test("опасные схемы и мусорный ввод", () => {
  assert.equal(A.analyzeURL("javascript:alert(1)").verdict, "danger");
  assert.equal(A.analyzeURL("hello").ok, false);
  assert.equal(A.analyzeURL("").ok, false);
  assert.equal(A.analyzeURL("просто текст").ok, false);
  assert.equal(A.analyzeURL("tel:+77001234567").ok, false);
});

test("регистрируемый домен", () => {
  assert.equal(A.registrableDomain("a.b.kaspi.kz"), "kaspi.kz");
  assert.equal(A.registrableDomain("shop.example.com.kz"), "example.com.kz");
  assert.equal(A.registrableDomain("evil.github.io"), "evil.github.io");
  assert.equal(A.registrableDomain("x.y.evil.github.io"), "evil.github.io");
});

test("поиск ссылок в SMS", () => {
  const raw = (t) => A.extractLinks(t).map((l) => l.raw);
  assert.deepEqual(raw("Ваша посылка задержана. Оплатите доставку: kazpost-delivery.top/pay?id=123."), ["kazpost-delivery.top/pay?id=123"]);
  assert.deepEqual(raw("Пишите на support@kaspi.kz или зайдите на www.kaspi.kz."), ["www.kaspi.kz"]);
  assert.deepEqual(raw("Версия 1.5, т.е. файл node.js и index.html"), []);
  assert.deepEqual(raw("Ссылка: (https://bit.ly/abc), спасибо"), ["https://bit.ly/abc"]);
  assert.deepEqual(raw("Зайди на 192.168.0.1/login быстро"), ["192.168.0.1/login"]);
  assert.deepEqual(raw("Сайт пример.рф работает"), ["пример.рф"]);
  assert.equal(A.isSingleLink("kaspi.kz"), true);
  assert.equal(A.isSingleLink("https://kaspi.kz/a?b=c"), true);
  assert.equal(A.isSingleLink("зайди на kaspi.kz"), false);
});

test("мошеннические SMS распознаются", () => {
  const cases = [
    "Kaspi: ваша карта заблокирована! Срочно перейдите по ссылке kaspi-help.top и подтвердите данные карты",
    "Мама, я попал в беду, срочно переведи 50000 на этот номер",
    "URGENT: Your account has been suspended. Verify your account at http://secure-login-paypa1.com",
    "Сіздің картаңыз бұғатталды. Шұғыл түрде сілтеме бойынша өтіңіз: halyk-kz.top",
    "Сотрудник службы безопасности банка: назовите код из SMS, чтобы отменить перевод",
    "Вы выиграли iPhone! Заберите приз: bit.ly/prize-kz",
  ];
  for (const text of cases) {
    const r = A.analyzeMessage(text);
    assert.notEqual(r.verdict, "safe", text + " → " + r.score);
  }
  const first = A.analyzeMessage(cases[0]);
  assert.equal(first.verdict, "danger");
  assert.equal(first.links.length, 1);
  const flagCodes = first.flags.map((f) => f.code);
  for (const c of ["threat", "urgency", "link_push", "credentials"]) assert.ok(flagCodes.includes(c), c);
  assert.equal(A.analyzeMessage(cases[1]).verdict, "danger");
});

test("обычные SMS не пугают пользователя", () => {
  for (const text of [
    "Код подтверждения: 4821. Никому не сообщайте код. Kaspi.kz",
    "Ваш заказ доставлен в пункт выдачи. Kaspi Магазин",
    "Встречаемся завтра в 10:00 у входа, не опаздывай",
    "Покупка 5 400 ₸ в MAGNUM. Доступно 120 000 ₸",
  ]) {
    assert.equal(A.analyzeMessage(text).verdict, "safe", text);
  }
});

test("подсветка не теряет текст", () => {
  const text = "Срочно! Карта заблокирована, перейдите: kaspi-help.top";
  const r = A.analyzeMessage(text);
  const parts = A.highlight(r.text, r.links, r.flags);
  assert.equal(parts.map((p) => p.text).join(""), text);
  assert.ok(parts.some((p) => p.kind === "link"));
  assert.ok(parts.some((p) => p.kind === "flag"));
});

test("онлайн-проверки меняют итог", () => {
  const blocked = A.finalize(A.analyzeURL("phishing.testcategory.com"), { cf: { status: "blocked" } });
  assert.equal(blocked.verdict, "danger");
  assert.ok(blocked.score >= 90);

  const young = A.finalize(A.analyzeURL("https://shop-example.com"), { rdap: { status: "ok", days: 5 } });
  assert.ok(young.reasons.some((r) => r.code === "age_new"));
  assert.equal(young.verdict, "warning");

  const vt = A.finalize(A.analyzeURL("https://example.org"), { vt: { status: "ok", malicious: 7, suspicious: 1, harmless: 60, undetected: 20 } });
  assert.equal(vt.verdict, "danger");

  // Короткая ссылка ведёт на официальный сайт → безопасно
  const toKaspi = A.finalize(A.analyzeURL("bit.ly/x1"), { redirects: { status: "ok", final_url: "https://kaspi.kz/shop", hops: 1 } });
  assert.equal(toKaspi.verdict, "safe", JSON.stringify(toKaspi.reasons));
  // Короткая ссылка ведёт на подделку → опасно
  const toFake = A.finalize(A.analyzeURL("bit.ly/x2"), { redirects: { status: "ok", final_url: "https://kaspi-bonus.xyz/login", hops: 1 } });
  assert.equal(toFake.verdict, "danger");

  // Страница выдаёт себя за Kaspi и просит пароль
  const page = A.finalize(A.analyzeURL("https://bonus-shop.com"), { content: { status: "ok", url: "https://bonus-shop.com",
    title: "Kaspi.kz — вход", text: "", password: true } });
  assert.ok(page.reasons.some((r) => r.code === "content_brand_form"));
  // «Войти через Google» на обычном сайте — не подделка
  const sso = A.finalize(A.analyzeURL("https://example.com"), { content: { status: "ok", url: "https://example.com",
    title: "Example", text: "Sign in with Google", password: true } });
  assert.ok(!sso.reasons.some((r) => r.code === "content_brand_form"));
});

test("содержимое QR-кода", () => {
  const wifi = A.classifyQR("WIFI:S:Cafe Free;T:nopass;;");
  assert.equal(wifi.type, "wifi");
  assert.equal(wifi.ssid, "Cafe Free");
  assert.equal(wifi.security, "NOPASS");
  assert.equal(A.classifyQR("https://kaspi.kz/pay").type, "url");
  assert.equal(A.classifyQR("tel:+77001234567").type, "tel");
  assert.equal(A.classifyQR("SMSTO:1414:YES").type, "sms");
  assert.equal(A.classifyQR("просто текст").type, "text");
  assert.equal(A.classifyQR("Оплата: kaspi-pay.top/qr").type, "text_with_link");
});
