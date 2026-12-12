/* Server bilan aloqa: kirish, roʻyxatdan oʻtish, natijalarni yuborish.
   Natijalar avval telefondagi navbatga (outbox) yoziladi va internet boʻlganda yuboriladi —
   shuning uchun ilova internetsiz ham toʻliq ishlaydi. */
(function () {
  "use strict";
  window.RU = window.RU || {};
  RU.routes = RU.routes || {};
  const LS = localStorage;
  const SESSION = "roundup.session", GUEST = "roundup.guest";

  // Server manzili: lokal sinovda (FastAPI sahifani ham beradi) — shu manzil, aks holda config.js dagi.
  const sameOrigin = /^(localhost|127\.0\.0\.1)$/.test(location.hostname) && location.port !== "8090";
  const BASE = sameOrigin ? "" : (window.RU_API_URL || "").replace(/\/$/, "");

  const read = (k, d) => { try { return JSON.parse(LS.getItem(k)) ?? d; } catch (e) { return d; } };
  const write = (k, v) => LS.setItem(k, JSON.stringify(v));

  let session = read(SESSION, null);           // {token, user}

  // ── EduTest (edukidsonline.uz) ichida ochilganda ──
  // Sahifa ichki oynada "?embed=1&ext_token=…" bilan ochiladi. Token darhol
  // manzildan olib tashlanadi (tarixda va ulashilgan havolada qolmasin).
  const qs = new URLSearchParams(location.search);
  if (qs.get("embed") === "1") sessionStorage.setItem("roundup.embed", "1");
  const EMBED = sessionStorage.getItem("roundup.embed") === "1" && window.parent !== window;
  const extToken = qs.get("ext_token");
  if (qs.has("ext_token") || qs.has("embed")) {
    history.replaceState(null, "", location.pathname + location.hash);
  }
  // EduTest oynasiga xabar (masalan, yopiq mavzu → toʻlov oynasini ochish).
  const toParent = (type, payload) => {
    if (EMBED) window.parent.postMessage({ source: "roundup-grammar", type, payload }, "*");
  };
  const listeners = [];
  const uid = () => (session ? session.user.id : null);
  const outboxKey = () => `roundup.outbox.u${uid()}`;
  const cacheKey = () => `roundup.cache.u${uid()}`;

  function friendly(status, data) {
    const d = data && data.detail;
    if (Array.isArray(d)) {
      const m = d[0] || {}, field = (m.loc || []).slice(-1)[0];
      const names = { login: "Login", password: "Parol", pin: "PIN", full_name: "Ism", class_code: "Sinf kodi", name: "Nomi", title: "Nomi", units: "Mavzular", names: "Ismlar" };
      if (/Value error, /.test(m.msg || "")) return m.msg.replace("Value error, ", "");
      if (field === "pin") return "PIN 4 ta raqamdan iborat boʻlishi kerak";
      if (field === "password") return "Parol kamida 6 belgi boʻlishi kerak";
      return `${names[field] || field || "Maʼlumot"} notoʻgʻri toʻldirilgan`;
    }
    if (typeof d === "string") return d;
    return status >= 500 ? "Serverda xatolik. Birozdan keyin urinib koʻring" : "Soʻrov bajarilmadi";
  }

  async function request(method, path, body, timeoutMs = 70000) {
    if (!BASE && !sameOrigin) throw new Error("Server manzili sozlanmagan");
    const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), timeoutMs);
    let res;
    try {
      res = await fetch(BASE + path, {
        method, signal: ctl.signal,
        headers: { "Content-Type": "application/json", ...(session ? { Authorization: "Bearer " + session.token } : {}) },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
    } catch (e) {
      throw Object.assign(new Error(navigator.onLine === false ? "Internet yoʻq" : "Serverga ulanib boʻlmadi. Internetni tekshiring"), { offline: true });
    } finally { clearTimeout(timer); }
    let data = null; try { data = await res.json(); } catch (e) {}
    if (res.status === 401 && session && !path.startsWith("/api/auth/")) { setSession(null); emit("logout"); }
    if (!res.ok) throw Object.assign(new Error(friendly(res.status, data)), { status: res.status });
    return data;
  }

  function setSession(s) {
    session = s;
    if (s) { write(SESSION, s); LS.removeItem(GUEST); } else LS.removeItem(SESSION);
  }
  const emit = (ev, data) => listeners.forEach((f) => { try { f(ev, data); } catch (e) { console.error(e); } });

  // ── Natijalar navbati ──
  const outbox = () => (uid() ? read(outboxKey(), []) : []);
  let flushing = null;
  function queue(attempt) {
    if (!session || session.user.role !== "student") return;
    const box = outbox(); box.push(attempt); write(outboxKey(), box);
    flush();
  }
  function flush() {
    if (!session || session.user.role !== "student") return Promise.resolve();
    if (flushing) return flushing;
    const box = outbox();
    flushing = request("POST", "/api/progress/sync", { attempts: box.slice(0, 200) })
      .then((r) => {
        const sent = new Set(box.slice(0, 200).map((a) => a.client_id));
        write(outboxKey(), outbox().filter((a) => !sent.has(a.client_id)));
        write(cacheKey(), { progress: r.progress, assignments: r.assignments, at: Date.now() });
        emit("synced", r);
        // Yuborish paytida navbatga yangi natijalar tushgan boʻlsa — ularni ham yuborish.
        if (outbox().length) setTimeout(flush, 0);
      })
      .catch((e) => { if (!e.offline) console.warn("sync:", e.message); })
      .finally(() => { flushing = null; });
    return flushing;
  }
  window.addEventListener("online", () => flush());

  RU.api = {
    base: BASE,
    embed: EMBED,
    toParent,
    // EduTest orqali kirish davom etmoqda (ekranda "yuklanmoqda" turadi)
    ssoPending: false,
    ssoError: null,
    // Barcha mavzular ochiqmi (grammatika obunasi yoki admin; serverda hisoblanadi)
    get paid() { return !!(session && session.user.paid); },
    get freeUnits() { return (session && session.user.free_units) || 3; },
    // Server manzili koʻrsatilmagan boʻlsa (config.js boʻsh) — hisoblar oʻchiq, ilova avvalgidek ishlaydi.
    enabled: sameOrigin || !!BASE,
    request,
    get user() { return session ? session.user : null; },
    get guest() { return LS.getItem(GUEST) === "1"; },
    setGuest() { LS.setItem(GUEST, "1"); },
    on(fn) { listeners.push(fn); },
    async login(login, secret) {
      const r = await request("POST", "/api/auth/login", { login, secret });
      setSession(r); emit("login", r.user); flush(); return r.user;
    },
    async register(kind, data) {
      const r = await request("POST", `/api/auth/register/${kind}`, data);
      setSession(r); emit("login", r.user); return r.user;
    },
    async refreshMe() {
      if (!session) return null;
      const u = await request("GET", "/api/me");
      session.user = u; write(SESSION, session); return u;
    },
    logout() { setSession(null); emit("logout"); },
    pending: () => outbox().length,
    cache: () => (uid() ? read(cacheKey(), null) : null),
    queue, flush,
    storageKey: () => (session && session.user.role === "student" ? `roundup.v1.u${uid()}` : "roundup.v1"),
  };
  if (extToken) {
    // Har ochilishda qayta tekshiriladi: ota-ona hozirgina toʻlagan boʻlsa, darhol ochiladi.
    RU.api.ssoPending = true;
    request("POST", "/api/auth/edutest", { token: extToken })
      .then((r) => { RU.api.ssoPending = false; setSession(r); emit("login", r.user); flush(); })
      .catch((e) => { RU.api.ssoPending = false; RU.api.ssoError = e.message; emit("sso_error", e.message); });
  } else if (session) {
    // Obuna holati (paid) har ochilishda serverdan qayta olinadi — telefondagi
    // eski qiymat (muddati tugagan yoki rol oʻzgargan) mavzularni ochib qoʻymasin.
    setTimeout(() => {
      flush();
      RU.api.refreshMe().then(() => emit("me")).catch(() => {});
    }, 800);
  }
})();
