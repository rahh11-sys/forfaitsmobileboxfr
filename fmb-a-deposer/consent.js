(function () {
  var ID = "G-5DWG26WV38", KEY = "fmb-consent", SIX_MONTHS = 15552000000;
  if (/\.(workers\.dev|netlify\.app)$/.test(location.hostname)) return;
  function read() { try { var c = JSON.parse(localStorage.getItem(KEY)); return c && Date.now() - c.at < SIX_MONTHS ? c.ok : null; } catch (e) { return null; } }
  function save(ok) { try { localStorage.setItem(KEY, JSON.stringify({ ok: ok, at: Date.now() })); } catch (e) {} }
  var loaded = false;
  function gtag() { window.dataLayer.push(arguments); }
  function track(name) { if (loaded) gtag("event", name); }
  function load() {
    if (loaded) return; loaded = true;
    window.dataLayer = window.dataLayer || [];
    gtag("js", new Date());
    var q = new URLSearchParams(location.search), keep = new URLSearchParams();
    q.forEach(function (v, k) { if (/^utm_/.test(k)) keep.set(k, v); });
    var clean = location.origin + location.pathname + (String(keep) ? "?" + keep : "");
    gtag("config", ID, { page_location: clean, cookie_expires: 33696000, cookie_update: false, allow_google_signals: false, allow_ad_personalization_signals: false });
    var s = document.createElement("script"); s.async = true; s.src = "https://www.googletagmanager.com/gtag/js?id=" + ID; document.head.appendChild(s);
    if (location.pathname === "/merci/" && q.get("sent") === "1") { track("generate_lead"); history.replaceState(null, "", "/merci/"); }
  }
  function withdraw() {
    document.cookie.split(";").forEach(function (c) {
      var n = c.split("=")[0].trim();
      if (n.indexOf("_ga") === 0) ["", ";domain=." + location.hostname.replace(/^www\./, "")].forEach(function (d) { document.cookie = n + "=;max-age=0;path=/" + d; });
    });
    if (loaded) { window["ga-disable-" + ID] = true; location.reload(); }
  }
  function banner() {
    if (document.getElementById("fmb-cc")) return;
    var d = document.createElement("div"); d.id = "fmb-cc"; d.setAttribute("role", "dialog"); d.setAttribute("aria-label", "Cookies de mesure d’audience");
    d.style.cssText = "position:fixed;left:12px;right:12px;bottom:12px;z-index:9999;max-width:760px;margin:auto;background:#0b1f3f;color:#fff;border:1px solid #d8b878;border-radius:14px;padding:16px;font:14px/1.5 Arial,sans-serif;box-shadow:0 10px 30px #0006";
    d.innerHTML = '<p style="margin:0 0 10px">Avec votre accord, Google Analytics dépose des cookies pour mesurer l’audience du site. Le refus ne change rien à votre navigation. <a style="color:#f5dfaa" href="/mentions-legales-et-confidentialite/#cookies">En savoir plus</a></p>';
    [["Refuser", false], ["Accepter", true]].forEach(function (o) {
      var b = document.createElement("button"); b.type = "button"; b.textContent = o[0];
      b.style.cssText = "background:#e9c983;color:#101d35;border:0;border-radius:24px;padding:10px 0;width:130px;margin-right:10px;font-weight:700;cursor:pointer";
      b.onclick = function () { save(o[1]); d.remove(); if (o[1]) load(); else withdraw(); };
      d.appendChild(b);
    });
    document.body.appendChild(d);
  }
  document.addEventListener("click", function (e) {
    var a = e.target.closest && e.target.closest("a");
    if (e.target.closest && e.target.closest("[data-cookies]")) { e.preventDefault(); banner(); }
    else if (a && /demander-une-comparaison/.test(a.getAttribute("href") || "")) track("clic_comparer");
    else if (a && /tester-son-eligibilite/.test(a.getAttribute("href") || "")) track("clic_eligibilite");
  });
  var choice = read();
  if (choice === true) load(); else if (choice === null) banner();
  var link = document.createElement("p"); link.innerHTML = '<a href="#" data-cookies style="color:#f5dfaa">Gérer les cookies</a>'; link.style.cssText = "text-align:center;margin:0;padding:10px;background:#061a36";
  document.body.appendChild(link);
})();
