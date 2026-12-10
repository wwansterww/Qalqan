/* Qalqan — запускается до отрисовки главной страницы.
   1) Ссылки из писем (подтверждение почты, сброс пароля), «Поделиться» и установленное приложение
      сразу ведут в приложение app.html.
   2) На слабых устройствах включается облегчённый режим (класс lite): тот же дизайн без тяжёлых эффектов.
      Принудительно: ?lite — облегчённый, ?full — полный. */
(function () {
  "use strict";
  var loc = window.location;
  try {
    var h = loc.hash || "", q = loc.search || "";
    if (/(^#|&)(access_token|refresh_token|error_description|error_code)=/.test(h) || /[?&](text|url|title|code|error_description)=/.test(q)) {
      loc.replace("app.html" + q + h);
      return;
    }
    if (window.matchMedia && window.matchMedia("(display-mode: standalone)").matches) {
      loc.replace("app.html" + h);
      return;
    }
  } catch (e) { /* без перенаправления */ }

  try {
    var n = navigator, mm = window.matchMedia, qs = loc.search;
    if (!/[?&]full\b/.test(qs)) {
      var lite = /[?&]lite\b/.test(qs) ||
        (n.hardwareConcurrency || 8) <= 4 ||
        (n.deviceMemory || 8) <= 4 ||
        (n.connection && n.connection.saveData) ||
        (mm && mm("(prefers-reduced-motion: reduce)").matches) ||
        (mm && mm("(pointer: coarse)").matches) ||
        (mm && mm("(max-width: 860px)").matches);
      if (lite) document.documentElement.classList.add("lite");
    }
  } catch (e) { /* полный режим */ }
  document.documentElement.classList.add("js");
  // Интро всегда начинается с самого верха
  try { if ("scrollRestoration" in history) history.scrollRestoration = "manual"; } catch (e) { /* ок */ }
})();
