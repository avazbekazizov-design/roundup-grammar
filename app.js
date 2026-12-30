/* Round-Up Grammar — telefon uchun oflayn ilova.
   Hamma narsa shu faylda: ekranlar, mashqlarni tekshirish, yulduzlar, ovoz. */
(function () {
  "use strict";
  const $ = (s, r = document) => r.querySelector(s);
  const app = $("#app");
  const api = RU.api;
  const PASS = 0.7;          // mavzu oʻtilgan hisoblanishi uchun minimal natija
  const REVIEW_EVERY = 3;    // har 3 mavzudan keyin takrorlash testi
  const REVIEW_SIZE = 12;

  // ── Saqlash ──────────────────────────────────────────
  // Har bir oʻquvchi hisobining natijalari alohida saqlanadi; mehmon rejimi — "roundup.v1".
  let S, KEY;
  function loadState() {
    KEY = api.storageKey();
    S = { name: "", progress: {}, ex: {}, unlockAll: false, sound: true };
    try { Object.assign(S, JSON.parse(localStorage.getItem(KEY) || "{}")); } catch (e) {}
    S.ex = S.ex || {};
    const c = api.cache();
    if (c && c.progress) mergeProgress(c.progress);
  }
  // Serverdagi natijalar bilan birlashtirish: har mavzu boʻyicha eng yaxshisi olinadi.
  function mergeProgress(remote) {
    for (const [k, v] of Object.entries(remote || {})) {
      const o = S.progress[k] || { stars: 0, best: 0 };
      S.progress[k] = { stars: Math.max(o.stars, v.stars), best: Math.max(o.best, v.best) };
      // Mashqlar natijasi (boshqa qurilmada ishlangani ham koʻrinsin).
      if (v.ex) {
        S.ex = S.ex || {};
        const m = (S.ex[k] = S.ex[k] || {});
        for (const [i, b] of Object.entries(v.ex)) m[i] = Math.max(m[i] || 0, b);
      }
    }
  }
  const save = () => localStorage.setItem(KEY, JSON.stringify(S));
  loadState();
  if (!S.ex) S.ex = {};
  const prog = (k) => S.progress[k] || { stars: 0, best: 0 };
  const totalStars = () => Object.values(S.progress).reduce((a, p) => a + (p.stars || 0), 0);

  // ── Yordamchilar ─────────────────────────────────────
  const esc = (t) => String(t).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const strip = (h) => String(h).replace(/<[^>]+>/g, "");
  const norm = (t) => String(t).toLowerCase().replace(/[’‘`´]/g, "'").replace(/\s+/g, " ").trim().replace(/\s*[.!?,]+$/g, "").trim();
  const CONTR = { "won't": "will not", "can't": "cannot", "can not": "cannot", "shan't": "shall not" };
  const expand = (t) => t.replace(/\b(won't|can't|can not|shan't)/g, (m) => CONTR[m])
    .replace(/\b(\w+)n't\b/g, "$1 not").replace(/(\w)'m\b/g, "$1 am").replace(/(\w)'re\b/g, "$1 are")
    .replace(/(\w)'ve\b/g, "$1 have").replace(/(\w)'ll\b/g, "$1 will");
  const shuffle = (a) => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
  const starStr = (n) => "★".repeat(n) + "☆".repeat(3 - n);
  const toast = (msg) => { const t = $("#toast"); t.textContent = msg; t.hidden = false; clearTimeout(toast.t); toast.t = setTimeout(() => (t.hidden = true), 2200); };
  const book = (n) => RU.books.find((b) => b.n === n);
  // Sana: «17-dek» (brauzerlarning uz-UZ formati baʼzan «M12 17» chiqaradi).
  const MONTHS = ["yan", "fev", "mar", "apr", "may", "iyun", "iyul", "avg", "sen", "okt", "noy", "dek"];
  const fmtDate = (d) => { if (!d) return ""; const x = new Date(d); return `${x.getDate()}-${MONTHS[x.getMonth()]}`; };
  const units = (n) => RU.content[n] || null;

  // ── Ovoz: inglizcha talaffuz (qurilmaning oʻz TTS'i, internet shart emas) ──
  let voice = null;
  function pickVoice() {
    if (!("speechSynthesis" in window)) return;
    const vs = speechSynthesis.getVoices();
    voice = vs.find((v) => /en[-_]GB/i.test(v.lang)) || vs.find((v) => /en[-_]US/i.test(v.lang)) || vs.find((v) => /^en/i.test(v.lang)) || null;
  }
  if ("speechSynthesis" in window) { pickVoice(); speechSynthesis.onvoiceschanged = pickVoice; }
  function speak(text) {
    if (!("speechSynthesis" in window)) return toast("Bu qurilmada ovoz yoʻq");
    speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(strip(text).replace(/_+/g, " ").replace(/→/g, ","));
    u.lang = voice ? voice.lang : "en-GB"; if (voice) u.voice = voice; u.rate = 0.85;
    speechSynthesis.speak(u);
  }
  const sayBtn = (text) => `<button class="say" data-say="${esc(strip(text))}" aria-label="Eshitish">🔊</button>`;

  // ── Qisqa tovushlar (fayl kerak emas) ────────────────
  let actx = null;
  function beep(ok) {
    if (!S.sound) return;
    try {
      actx = actx || new (window.AudioContext || window.webkitAudioContext)();
      const notes = ok ? [660, 880] : [300, 220];
      notes.forEach((f, i) => {
        const o = actx.createOscillator(), g = actx.createGain();
        o.type = ok ? "sine" : "triangle"; o.frequency.value = f;
        const t = actx.currentTime + i * 0.12;
        g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.25, t + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.18);
        o.connect(g).connect(actx.destination); o.start(t); o.stop(t + 0.2);
      });
    } catch (e) {}
  }

  // ── Mavzular roʻyxati (takrorlash testlari bilan) ────
  function items(n) {
    const us = units(n) || [], list = [];
    us.forEach((u, i) => {
      list.push({ kind: "unit", i, key: `${n}-${i}` });
      const last = i === us.length - 1;
      if ((i + 1) % REVIEW_EVERY === 0 || (last && (i + 1) % REVIEW_EVERY > 1)) {
        const from = Math.floor(i / REVIEW_EVERY) * REVIEW_EVERY;
        list.push({ kind: "review", from, to: i, key: `${n}-r${from}` });
      }
    });
    // Kitob oxirida — barcha mavzulardan yakuniy sinov. Kaliti "n-r<oxirgi mavzu>": server uni
    // takrorlash testi kabi qabul qiladi (hech bir oddiy takrorlash bu raqamdan boshlanmaydi).
    if (us.length) list.push({ kind: "final", from: 0, to: us.length - 1, key: finKey(n) });
    return list;
  }
  const finKey = (n) => `${n}-r${(units(n) || []).length - 1}`;
  const finLeft = (n) => (units(n) || []).filter((_, i) => !done(n, i)).length;   // oʻtilmagan mavzular
  const finOpen = (n) => ochiqHammasi() || staff() || finLeft(n) === 0;
  const done = (n, i) => prog(`${n}-${i}`).stars > 0;
  // Admin va oʻqituvchi darslarni koʻrib chiqishi uchun ketma-ketlik qulfi ularga taʼsir qilmaydi.
  const staff = () => !!(api.user && (api.user.role === "admin" || api.user.role === "teacher"));
  // EduTest ichidagi bola: Round Up'ning oʻz sozlamalari (hisob, PIN, «hamma mavzularni
  // ochish», natijani oʻchirish) unga koʻrsatilmaydi — yulduzcha «Yulduzlarim»ni ochadi.
  const bolaEduTest = () => !!(api.embed && api.user && api.user.role === "student");
  const ochiqHammasi = () => S.unlockAll && !bolaEduTest();
  const unitOpen = (n, i) => ochiqHammasi() || staff() || i === 0 || done(n, i - 1);
  const reviewOpen = (n, it) => ochiqHammasi() || staff() || done(n, it.to);
  // Obuna: har kitobning dastlabki mavzulari (standart 3 ta) bepul, qolgani —
  // EduTest'dagi «Ingliz tili darslari» obunasi bilan (toʻlov oʻsha yerda, Click orqali).
  // TT qarori: ustozga Round Up bepul, lekin faqat DARSLIK — qoida, misol va mashqlar
  // tayyor javoblari bilan; mashq ishlash va natija yoʻq (server: auth.can_read).
  // Shunda oʻquvchi «ustoz» boʻlib roʻyxatdan oʻtsa ham bepul mashq ishlay olmaydi.
  const darslik = () => !!(api.user && api.user.role === "teacher");
  const unitPaid = (i) => api.paid || darslik() || i < api.freeUnits;
  const reviewPaid = (it) => api.paid || it.to < api.freeUnits;
  function payWall() {
    if (api.embed) { api.toParent("open_billing"); toast("🔑 Bu mavzu «Ingliz tili darslari» obunasi bilan ochiladi"); }
    else location.hash = "#pay";
  }
  function bookPct(n) {
    const us = units(n); if (!us) return 0;
    return Math.round((us.filter((_, i) => done(n, i)).length / us.length) * 100);
  }

  // ── Sarlavha ─────────────────────────────────────────
  function header(title, back) {
    $("#title").textContent = title;
    $("#back").hidden = !back;
    $("#back").onclick = () => (location.hash = back || "");
    $("#stars").textContent = "⭐ " + totalStars();
    window.scrollTo(0, 0);
  }

  // ── Ekranlar ─────────────────────────────────────────
  // books=true — kitoblar roʻyxati (oʻquvchi koʻrinishi) admin/oʻqituvchiga ham ochiladi (#k).
  function home(books = false) {
    const u = api.user;
    if (api.ssoPending) { header("Round-Up Grammar"); app.innerHTML = `<div class="card muted" style="text-align:center;padding:30px">📘<br>Yuklanmoqda…</div>`; return; }
    if (api.embed && api.ssoError && !u) {
      header("Round-Up Grammar");
      app.innerHTML = `<div class="card"><b>Kirib boʻlmadi</b><p class="muted">${esc(api.ssoError)}</p><button class="btn ghost" onclick="location.reload()">Qayta urinish</button></div>`;
      return;
    }
    // Oʻqituvchi Round Up'ga kirganda — kitoblar (tepada «Oʻquvchilar» va «Vazifalar» menyusi, staff.js).
    if (!books && u && u.role === "teacher" && RU.ui.teacherHome) return RU.ui.teacherHome();
    if (!books && u && u.role === "parent") return (location.hash = "#pa");
    if (!books && u && u.role === "admin") return (location.hash = "#ad");
    header("Round-Up Grammar");
    const name = u ? u.name.split(" ")[0] : S.name;
    const hi = name ? `Salom, ${esc(name)}! 👋` : "Salom! 👋";
    app.innerHTML = `
      <div class="hello">${hi}</div>
      ${darslik() ? `<div class="card paynote">📖 <b>Darslik koʻrinishi:</b> barcha mavzular — qoida, misollar va mashqlar tayyor javoblari bilan. Mashqlarni oʻquvchilar ishlaydi. Panelga qaytish — <button class="link" data-go="#">bu yerda</button>.</div>`
        : staff() ? `<div class="card paynote">👁 Oʻquvchi koʻrinishi${api.paid ? ": barcha mavzular sizga ochiq" : ""}. Panelga qaytish — <button class="link" data-go="#">bu yerda</button>.</div>` : assignmentsBlock()}
      <p class="muted" style="margin:-8px 2px 14px">Kitobni tanlang. Mavzular kitobdagi tartibda: avval dars, keyin mashqlar.</p>
      ${api.paid || darslik() ? "" : `<div class="card paynote">🔑 Har kitobning dastlabki ${api.freeUnits} ta mavzusi bepul. Qolgan mavzular «Ingliz tili darslari» obunasi bilan ochiladi. <button class="link" data-pay="1">Batafsil</button></div>`}
      ${booksGrid()}
      <button class="btn ghost" style="margin-top:18px" data-go="#s">${bolaEduTest() ? "⭐ Yulduzlarim" : "⚙️ Sozlamalar"}</button>`;
  }

  // Kitoblar panjarasi. withPct=false — oʻqituvchiga (oʻz natijasi kerak emas).
  function booksGrid(withPct = true) {
    return `<div class="books">${RU.books.map((b) => {
      const has = !!units(b.n), pct = bookPct(b.n);
      return `<button class="book" style="background:${b.color}" data-book="${b.n}">
        <div><div class="num">${b.n}</div><div class="lvl">New Round-Up · ${b.level}</div></div>
        ${has ? `<div><div class="lvl">${b.units.length} ta mavzu${withPct ? " · " + pct + "%" : ""}</div>${withPct ? `<div class="bar"><i style="width:${pct}%"></i></div>` : ""}</div>`
              : `<span class="soon">Tez orada</span>`}
      </button>`;
    }).join("")}</div>`;
  }

  // Oʻqituvchi bergan vazifalar (oʻquvchi hisobida)
  function assignmentsBlock() {
    const c = api.cache(), list = ((c && c.assignments) || []).filter((a) => Array.isArray(a.units));
    const open = list.filter((a) => !a.complete);
    if (!api.user || !list.length) return "";
    const due = (d) => fmtDate(d);
    return `<div class="card asg"><div class="asg-h"><b>📌 Vazifalar</b><span class="muted">${open.length ? open.length + " ta bajarilmagan" : "hammasi bajarilgan ✅"}</span></div>
      ${list.slice(0, 5).map((a) => {
        const next = a.units.find((k) => (prog(k).best || 0) < a.min_score);
        const go = next ? (next.includes("-r") ? `#b/${next.split("-")[0]}` : `#u/${next.replace("-", "/")}`) : "";
        return `<button class="asg-row ${a.complete ? "done" : ""}" ${go ? `data-go="${go}"` : "disabled"}>
          <span><b>${esc(a.title)}</b><small>${esc(a.class)}${a.due ? " · muddat: " + due(a.due) : ""}</small></span>
          <span class="asg-n">${a.done}/${a.total}</span></button>`;
      }).join("")}</div>`;
  }

  function bookScreen(n) {
    const b = book(n), us = units(n);
    if (!b) return (location.hash = "");
    header(`Kitob ${n}`, "#");
    if (!us) {
      app.innerHTML = `<div class="card"><b>New Round-Up ${n}</b><p class="muted">Bu kitob mavzulari tez orada qoʻshiladi. Mavzular roʻyxati:</p>
        <ol>${b.units.map((t) => `<li>${esc(t)}</li>`).join("")}</ol></div>`;
      return;
    }
    app.innerHTML = items(n).map((it) => {
      if (it.kind === "unit") {
        const p = prog(it.key), open = unitOpen(n, it.i);
        if (!unitPaid(it.i)) return `<button class="unit locked paylock" data-pay="1">
          <span class="n">🔑</span>
          <span class="t"><b>${esc(b.units[it.i])}</b><span>${esc(us[it.i].uz)}</span></span>
          <span class="s"><small>obuna</small></span></button>`;
        return `<button class="unit ${open ? "" : "locked"}" data-unit="${n}/${it.i}">
          <span class="n">${open ? it.i + 1 : "🔒"}</span>
          <span class="t"><b>${esc(b.units[it.i])}</b><span>${esc(us[it.i].uz)}</span></span>
          <span class="s">${p.stars ? starStr(p.stars) : ""}</span></button>`;
      }
      if (darslik()) return "";   // takrorlash — aralash test, darslikda kerak emas
      if (it.kind === "final") return finalRow(n, it, us.length);
      const p = prog(it.key), open = reviewOpen(n, it);
      if (!reviewPaid(it)) return `<button class="unit review locked paylock" data-pay="1">
        <span class="n">🔑</span><span class="t"><b>Takrorlash</b><span>${it.from + 1}–${it.to + 1}-mavzular boʻyicha test</span></span><span class="s"></span></button>`;
      return `<button class="unit review ${open ? "" : "locked"}" data-review="${n}/${it.from}/${it.to}">
        <span class="n">${open ? "✓" : "🔒"}</span>
        <span class="t"><b>Takrorlash</b><span>${it.from + 1}–${it.to + 1}-mavzular boʻyicha test</span></span>
        <span class="s">${p.stars ? starStr(p.stars) : ""}</span></button>`;
    }).join("") + (dictOf(n).length ? `<button class="unit dict" data-go="#d/${n}">
        <span class="n">📖</span><span class="t"><b>Lugʻat</b><span>${dictOf(n).length} ta soʻz — harflar boʻyicha</span></span>
        <span class="s"></span></button>` : "");
  }

  function finalRow(n, it, cnt) {
    const p = prog(it.key), txt = `Barcha ${cnt} ta mavzudan umumiy test`;
    if (!reviewPaid(it)) return `<button class="unit final locked paylock" data-pay="1"><span class="n">🔑</span>
      <span class="t"><b>Yakuniy sinov</b><span>${txt}</span></span><span class="s"><small>obuna</small></span></button>`;
    const open = finOpen(n), dr = ((S.fin || {})[n] || {}).draft;
    return `<button class="unit final ${open ? "" : "locked"}" data-final="${n}"><span class="n">${open ? "🏆" : "🔒"}</span>
      <span class="t"><b>Yakuniy sinov</b><span>${!open ? `${txt} · yana ${finLeft(n)} ta mavzu qoldi` : dr ? "Boshlangan — davom ettiring" : txt}</span></span>
      <span class="s">${p.best ? `<small class="fpct">${p.best}%</small> ` : ""}${p.stars ? starStr(p.stars) : ""}</span></button>`;
  }

  // ── Lugʻat: kitob oxiridagi soʻzlar, harflar boʻyicha (bepul, internetsiz) ──
  const dictOf = (n) => (RU.dict && RU.dict[n]) || [];
  const firstLetter = (w) => (String(w).replace(/^[^A-Za-z]+/, "").charAt(0) || "#").toUpperCase();
  function dictScreen(n, L) {
    const b = book(n), list = dictOf(n);
    if (!b || !list.length) return (location.hash = "#b/" + n);
    header(`Kitob ${n}: lugʻat`, "#b/" + n);
    const by = {};
    for (const w of list) (by[firstLetter(w[0])] = by[firstLetter(w[0])] || []).push(w);
    const letters = Object.keys(by).sort();
    const cur = by[L] ? L : null;
    const row = ([en, uz]) => `<div class="dw">${sayBtn(en)}<div><div class="en">${esc(en)}</div><div class="tr">${esc(uz)}</div></div></div>`;
    app.innerHTML = `<div class="card">
        <input id="dq" class="dq" type="search" placeholder="Soʻz qidirish (inglizcha yoki oʻzbekcha)" autocomplete="off">
        <div class="abc">${"ABCDEFGHIJKLMNOPQRSTUVWXYZ".split("").map((c) =>
          `<button class="${c === cur ? "on" : ""}" ${by[c] ? `data-letter="${c}"` : "disabled"}>${c}</button>`).join("")}</div>
      </div>
      <div class="card" id="dl">${cur
        ? `<h3 style="margin-top:0">${cur} <small class="muted">${by[cur].length} ta soʻz</small></h3>${by[cur].map(row).join("")}`
        : `<p class="muted" style="margin:0">Harfni bosing — shu harf bilan boshlanadigan soʻzlar chiqadi. Jami ${list.length} ta soʻz.</p>`}</div>`;
    const q = $("#dq");
    q.oninput = () => {
      const v = q.value.trim().toLowerCase();
      if (v.length < 2) return dictScreen(n, cur);
      const hit = list.filter(([en, uz]) => en.toLowerCase().includes(v) || uz.toLowerCase().includes(v)).slice(0, 80);
      $("#dl").innerHTML = hit.length ? hit.map(row).join("") : `<p class="muted" style="margin:0">Topilmadi.</p>`;
    };
  }

  function lessonScreen(n, i) {
    const b = book(n), u = (units(n) || [])[i];
    if (!u) return (location.hash = "#b/" + n);
    if (!unitPaid(i)) { payWall(); return (location.hash = "#b/" + n); }
    if (!unitOpen(n, i)) { toast("Avval oldingi mavzuni oʻting"); return (location.hash = "#b/" + n); }
    if (u.locked) return waitPaid(n, "#b/" + n);
    header(`${i + 1}. ${b.units[i]}`, "#b/" + n);
    const blocks = u.lesson.map((bl) => {
      if (bl.h) return `<h3>${bl.h}</h3>`;
      if (bl.p) return `<p>${bl.p}</p>`;
      if (bl.tip) return `<div class="tip">💡 ${bl.tip}</div>`;
      if (bl.table) return `<table>${bl.table.map((r, ri) => `<tr>${r.map((c) => ri ? `<td>${c}</td>` : `<th>${c}</th>`).join("")}</tr>`).join("")}</table>`;
      if (bl.ex) return `<div>${bl.ex.map(([en, tr]) => `<div class="ex">${sayBtn(en)}<div><div class="en">${en}</div><div class="tr">${tr}</div></div></div>`).join("")}</div>`;
      return "";
    }).join("");
    const words = u.words ? `<div class="card"><h3 style="margin-top:0">Soʻzlar</h3><div class="words">${u.words.map(([en, tr]) =>
      `<div class="word">${sayBtn(en)}<div><b>${esc(en)}</b><small>${esc(tr)}</small></div></div>`).join("")}</div></div>` : "";
    const p = prog(`${n}-${i}`);
    if (darslik()) {
      app.innerHTML = `
        <div class="card lesson"><h2>${esc(b.units[i])}</h2><div class="muted">${esc(u.uz)}</div>${blocks}</div>
        ${words}${solvedList(n, i)}`;
      return;
    }
    if (!u.ex) {
      app.innerHTML = `
        <div class="card lesson"><h2>${esc(b.units[i])}</h2><div class="muted">${esc(u.uz)}</div>${blocks}</div>
        ${words}
        <button class="btn ok" data-go="#p/${n}/${i}">✏️ Mashqlarni boshlash (${u.tasks.length} ta)</button>
        ${p.stars ? `<p class="muted" style="text-align:center">Eng yaxshi natija: ${p.best}% ${starStr(p.stars)}</p>` : ""}`;
      return;
    }
    // TT: pastdagi "Boshlash" tugmasi olib tashlandi — mashq tugmasining oʻzi ochadi;
    // navbatdagi mashq roʻyxatda "Shu yerdan" belgisi bilan ajralib turadi.
    const nx = nextEx(n, i), st = unitEx(n, i);
    app.innerHTML = `
      ${st.doneN ? unitBar(n, i) : ""}
      <div class="card lesson"><h2>${esc(b.units[i])}</h2><div class="muted">${esc(u.uz)}</div>${blocks}</div>
      ${words}
      ${exList(n, i, nx)}`;
  }

  // ── Kitob mashqlari ──────────────────────────────────
  // Mavzuda `ex` boʻlsa, mashqlar kitobdagidek guruhlangan: har biri kitob sahifasi,
  // mashq raqami va topshirigʻi bilan. `tasks` shulardan (tartib bilan) yigʻiladi.
  const EXOF = new Map();
  function prepBook(n) {
    (RU.content[n] || []).forEach((u) => {
      if (!u.ex || u._prep) return;
      u.tasks = [];
      u.ex.forEach((e) => e.t.forEach((t, k) => { u.tasks.push(t); EXOF.set(t, { e, k }); }));
      u._prep = true;
    });
  }
  Object.keys(RU.content || {}).forEach((n) => prepBook(+n));

  // ── Pullik mavzular mazmuni ──────────────────────────
  // Ochiq fayllarda (content/bookN.js) har kitobning dastlabki mavzulari toʻliq,
  // qolganlaridan faqat nomi ({uz, pages, locked}). Toʻliq mazmun obunasi bor
  // foydalanuvchiga serverdan beriladi va telefonda saqlanadi ("roundup-paid"
  // keshi) — keyin internetsiz ham ochiladi. Versiya oʻzgarsagina qayta yuklanadi.
  const PAID = "roundup-paid";
  const paidKey = (n) => new Request(`${location.origin}/__paid/u${api.user ? api.user.id : 0}/book${n}.json`);
  const paidV = {};
  async function paidCacheGet(n) { try { const r = await (await caches.open(PAID)).match(paidKey(n)); return r ? await r.json() : null; } catch (e) { return null; } }
  async function paidCachePut(n, d) { try { await (await caches.open(PAID)).put(paidKey(n), new Response(JSON.stringify(d), { headers: { "Content-Type": "application/json" } })); } catch (e) {} }
  function paidMerge(n, d) {
    const us = RU.content[n];
    if (!us || !d || !d.units) return;
    for (const [i, u] of Object.entries(d.units)) if (us[+i]) us[+i] = u;
    paidV[n] = d.v;
    prepBook(n);
  }
  const paidPending = {};
  function loadPaid(n, want) {
    if (!(api.paid || darslik()) || !api.user || !RU.content[n]) return Promise.resolve(false);
    if (!want && !RU.content[n].some((u) => u.locked)) return Promise.resolve(true);
    if (paidPending[n]) return paidPending[n];
    return (paidPending[n] = (async () => {
      const c = await paidCacheGet(n);
      if (c && (!want || c.v === want)) { paidMerge(n, c); return true; }
      try { const d = await api.request("GET", `/api/content/${n}`); await paidCachePut(n, d); paidMerge(n, d); return true; }
      catch (e) { if (c) { paidMerge(n, c); return true; } return false; }
    })().finally(() => { delete paidPending[n]; }));
  }
  let syncing = null;
  function syncPaid() {
    if (!(api.paid || darslik()) || !api.user) return Promise.resolve();
    if (syncing) return syncing;
    return (syncing = (async () => {
      let v = null;
      try { v = (await api.request("GET", "/api/content")).v; } catch (e) {}
      for (const b of RU.books) {
        if (!RU.content[b.n] || (v && paidV[b.n] === v[b.n])) continue;
        await loadPaid(b.n, v && v[b.n]);
      }
    })().finally(() => { syncing = null; }));
  }
  // Mavzu ochilganda mazmuni hali yuklanmagan boʻlsa — yuklab, ekranni qayta chizadi.
  function waitPaid(n, back) {
    header("Yuklanmoqda…", back);
    app.innerHTML = `<div class="card muted" style="text-align:center;padding:30px">📘<br>Mavzu yuklanmoqda…</div>`;
    const h = location.hash;
    loadPaid(n).then((ok) => {
      if (location.hash !== h) return;
      if (ok) return route();
      app.innerHTML = `<div class="card"><b>Mavzuni yuklab boʻlmadi</b><p class="muted">Bu mavzu birinchi marta ochilishi uchun internet kerak. Keyin internetsiz ham ishlaydi.</p><button class="btn ghost" id="again">Qayta urinish</button></div>`;
      $("#again").onclick = () => route();
    });
  }
  // ── Mashqlar kitobdagidek, bittadan ──────────────────
  // Mavzuda 20–500 ta topshiriq bor; bola ularni bir oʻtirishda ishlashi qiyin. Shuning uchun
  // har bir kitob mashqi alohida ishlanadi (3–30 ta savol). Har mashqning eng yaxshi natijasi
  // S.ex["kitob-mavzu"][mashq] da; mavzu natijasi — mashqlar natijasining savollar soni
  // boʻyicha oʻrtachasi (ishlanmagan mashq = 0). Mavzu 70% ga yetganda keyingisi ochiladi.
  function unitEx(n, i) {
    const u = (units(n) || [])[i], m = S.ex[`${n}-${i}`] || {};
    let sum = 0, all = 0, right = 0, doneN = 0;
    u.ex.forEach((e, k) => {
      const v = m[k], len = e.t.length;
      all += len;
      if (v != null) { doneN++; sum += v * len; right += Math.round((v * len) / 100); }
    });
    return { pct: all ? Math.round(sum / all) : 0, right, all, doneN, total: u.ex.length, m };
  }
  // Keyingi ishlanadigan mashq: birinchi ishlanmagani, boʻlmasa birinchi 70% dan pasti.
  function nextEx(n, i, after) {
    const u = units(n)[i], m = S.ex[`${n}-${i}`] || {}, L = u.ex.length;
    const from = after == null ? 0 : after + 1;
    for (let k = from; k < L; k++) if (m[k] == null) return k;
    for (let k = 0; k < L; k++) if (m[k] == null) return k;
    for (let k = 0; k < L; k++) if (m[k] < PASS * 100) return k;
    return after == null ? 0 : (after + 1) % L;
  }
  const stars3 = (pct) => (pct >= 90 ? 3 : pct >= 75 ? 2 : pct >= PASS * 100 ? 1 : 0);
  function unitBar(n, i) {
    const st = unitEx(n, i), p = prog(`${n}-${i}`), best = Math.max(st.pct, p.best);
    return `<div class="card ubar"><div class="ubar-h"><b>Mavzu natijasi: ${best}%</b><span>${p.stars ? starStr(p.stars) : ""}</span></div>
      <div class="bar"><i style="width:${best}%"></i><em style="left:${PASS * 100}%"></em></div>
      <small class="muted">${st.doneN}/${st.total} ta mashq bajarildi${best < PASS * 100 ? " · keyingi mavzu 70% da ochiladi" : ""}</small></div>`;
  }
  function exList(n, i, nx) {
    const u = units(n)[i], st = unitEx(n, i);
    return `<div class="card"><h3 style="margin-top:0">✏️ Mashqlar${u.pages ? ` <small class="muted">(kitobda ${esc(u.pages)}-betlar)</small>` : ""}</h3>
      <p class="muted" style="margin:0 0 10px">Mashqni bosing — barcha topshiriqlari bitta sahifada ochiladi.</p>
      <div class="exs">${u.ex.map((e, k) => {
        const v = st.m[k], cls = v == null ? "" : v >= PASS * 100 ? "ok" : "low";
        return `<button class="exrow c${k % 6} ${cls}${k === nx ? " next" : ""}" data-go="#p/${n}/${i}/${k}">
          <span class="n">${v != null && v >= PASS * 100 ? "✓" : e.n}</span>
          <span class="t"><b>${e.n}-mashq <small>(kitobda ${esc(e.p)}-bet)</small></b><span>${esc(e.uz)}</span></span>
          <span class="s">${v == null ? (k === nx ? `<em>Shu yerdan</em>` : `<small>${e.t.length} ta</small>`) : `<b>${v}%</b>`}<i>›</i></span></button>`;
      }).join("")}</div></div>`;
  }

  // ── Rasm-sahnalar ────────────────────────────────────
  // content/scenes.js: RU.scenes["kitob:bet:mashq"] = {s:"fon", it:[[kod,x%,y%,eni%,teskari?],…]}
  // sv — qoʻshimcha SVG shakllar (stol, hovuz…); yoki {per:[…]} — har bir savolga oʻz rasmi ("1F418 1F34E" qatori yoki sahna). Rasmlar: om/<kod>.svg (OpenMoji).
  const BG = (() => {
    const r = (n, f) => Array.from({ length: n }, (_, i) => f(i)).join("");
    const sky = '<rect width="400" height="300" fill="#bfe6ff"/>';
    return {
      garden: sky + '<rect y="170" width="400" height="130" fill="#8fd16a"/><g fill="#f5deb3" stroke="#c9a46a">' + r(14, (i) => `<rect x="${i * 30 + 4}" y="140" width="18" height="40" rx="3"/>`) + '<rect x="0" y="150" width="400" height="6"/></g>',
      park: sky + '<rect y="160" width="400" height="140" fill="#8fd16a"/><path d="M0 230 Q200 190 400 240 L400 260 Q200 215 0 252Z" fill="#e8d6a8"/>',
      room: '<rect width="400" height="300" fill="#fdf1dc"/><rect y="215" width="400" height="85" fill="#d9a86c"/><g stroke="#c08d52" stroke-width="2">' + r(9, (i) => `<line x1="${i * 55}" y1="215" x2="${i * 55 - 30}" y2="300"/>`) + '</g>',
      kitchen: '<rect width="400" height="300" fill="#e3f3ef"/><g fill="#fff" stroke="#cde7e0">' + r(40, (i) => `<rect x="${(i % 10) * 40}" y="${Math.floor(i / 10) * 30 + 20}" width="40" height="30"/>`) + '</g><rect y="225" width="400" height="75" fill="#c9b9a6"/><rect x="40" y="185" width="320" height="14" rx="4" fill="#9c6b3f"/><rect x="60" y="199" width="10" height="45" fill="#9c6b3f"/><rect x="330" y="199" width="10" height="45" fill="#9c6b3f"/>',
      class: '<rect width="400" height="300" fill="#f4efe6"/><rect x="90" y="30" width="220" height="110" rx="6" fill="#2f5d46" stroke="#8a6a44" stroke-width="8"/><rect y="230" width="400" height="70" fill="#c7b49a"/>',
      street: sky + '<g fill="#e9b98f" stroke="#b98a62">' + r(5, (i) => `<rect x="${i * 82 - 6}" y="${60 + (i % 2) * 30}" width="74" height="${130 - (i % 2) * 30}"/>`) + '</g><g fill="#bfe6ff">' + r(10, (i) => `<rect x="${(i % 5) * 82 + 10}" y="${i < 5 ? 105 : 140}" width="16" height="18"/>`) + '</g><rect y="190" width="400" height="22" fill="#d8d8d8"/><rect y="212" width="400" height="88" fill="#777"/><g fill="#fff">' + r(8, (i) => `<rect x="${i * 52 + 8}" y="254" width="30" height="5"/>`) + '</g>',
      beach: sky + '<rect y="130" width="400" height="80" fill="#4fb3e8"/><path d="M0 200 Q100 185 200 200 T400 195 L400 300 L0 300Z" fill="#f3dc9b"/>',
      farm: sky + '<rect y="165" width="400" height="135" fill="#a8d672"/><rect x="250" y="80" width="110" height="90" fill="#c8453a"/><path d="M240 85 L305 40 L370 85Z" fill="#8e2f27"/><rect x="290" y="120" width="30" height="50" fill="#f5deb3"/>',
      shop: '<rect width="400" height="300" fill="#fff6e8"/>' + r(3, (i) => `<rect x="20" y="${40 + i * 60}" width="360" height="8" fill="#b8865a"/>`) + '<rect y="230" width="400" height="70" fill="#d9c7ab"/>',
      snow: '<rect width="400" height="300" fill="#dceeff"/><rect y="170" width="400" height="130" fill="#ffffff"/><path d="M0 170 L80 70 L160 170Z M140 170 L240 50 L340 170Z" fill="#b9c9db"/>',
      sea: '<rect width="400" height="300" fill="#4fb3e8"/><rect y="0" width="400" height="90" fill="#bfe6ff"/><path d="M0 250 Q200 230 400 255 L400 300 L0 300Z" fill="#f3dc9b"/>',
      plain: '<rect width="400" height="300" fill="#f7f5ff"/>',
    };
  })();
  function sceneHtml(sc, k) {
    if (!sc) return "";
    if (sc.per) sc = sc.per[k];
    if (!sc) return "";
    if (typeof sc === "string") return `<div class="picrow">${sc.split(/\s+/).map((c) => c[0] === "#" ? `<span class="pn">${esc(c.slice(1))}</span>` : `<img src="om/${esc(c)}.svg" alt="" loading="lazy">`).join("")}</div>`;
    return `<div class="scene"><svg class="bg" viewBox="0 0 400 300" preserveAspectRatio="none">${BG[sc.s] || BG.plain}${sc.sv || ""}</svg>${(sc.it || []).map(([c, x, y, w, f]) =>
      c[0] === "#" ? `<span class="num" style="left:${x}%;top:${y}%">${esc(c.slice(1))}</span>`
        : c[0] === "@" ? `<span class="lbl" style="left:${x}%;top:${y}%">${esc(c.slice(1))}</span>`
        : `<img src="om/${esc(c)}.svg" alt="" loading="lazy" class="${f ? "f" : ""}" style="left:${x}%;top:${y}%;width:${w}%">`).join("")}</div>`;
  }

  // ── Mashq sessiyasi ──────────────────────────────────
  let sess = null, redoNow = false;
  function startPractice(n, i, e) {
    if (darslik()) return location.replace(`#u/${n}/${i}`);   // ustozda mashq ishlash yoʻq — darslik
    const u = (units(n) || [])[i];
    if (!u || !unitOpen(n, i) || !unitPaid(i)) return (location.hash = "#b/" + n);
    if (u.locked) return waitPaid(n, "#b/" + n);
    if (u.ex) {
      if (!(e >= 0 && e < u.ex.length)) return location.replace(`#p/${n}/${i}/${nextEx(n, i)}`);
      // TT: ishlangan mashq boʻsh sahifa boʻlib emas, avvalgi natijasi bilan ochiladi;
      // qayta ishlash — "🔁 Qayta ishlash" tugmasidan (redoNow).
      if (!redoNow && (S.ex[`${n}-${i}`] || {})[e] != null) return renderExReview(n, i, e);
      redoNow = false;
      const x = u.ex[e];
      sess = { n, i, e, key: `${n}-${i}`, back: `#u/${n}/${i}`, title: `${i + 1}. ${book(n).units[i]}`, next: nextAfter(n, `${n}-${i}`),
        queue: x.t.map((t) => ({ t, retry: false })), total: x.t.length, first: 0, done: 0, start: Date.now(), mistakes: [],
        tasks: x.t, wrongs: [], firstN: 0, shortForm: /qisqa|['ʼ’](?:m|s|re|ll|ve)\b/i.test(x.uz || ""),   // wrongs — [savol tartibi, bola javobi]: oʻqituvchi va ota-ona koʻradi
        items: x.t.map((t) => ({ t })) };
      return renderExPage();
    }
    sess = { n, key: `${n}-${i}`, back: `#u/${n}/${i}`, title: `${i + 1}. ${book(n).units[i]}`, next: nextAfter(n, `${n}-${i}`),
      queue: (u.ex ? u.tasks.slice() : shuffle(u.tasks)).map((t) => ({ t, retry: false })), total: u.tasks.length, first: 0, done: 0, start: Date.now(), mistakes: [] };
    renderTask();
  }
  function startReview(n, from, to) {
    if (darslik()) return location.replace("#b/" + n);
    const us = units(n) || [];
    const it = items(n).find((x) => x.kind === "review" && x.from === from && x.to === to);
    if (!it || !reviewPaid(it)) { payWall(); return (location.hash = "#b/" + n); }
    if (!reviewOpen(n, it)) { toast("Avval mavzularni oʻting"); return (location.hash = "#b/" + n); }
    if (us.slice(from, to + 1).some((x) => x.locked)) return waitPaid(n, "#b/" + n);
    let pool = []; for (let k = from; k <= to; k++) pool = pool.concat(us[k].tasks);
    const picked = shuffle(pool).slice(0, REVIEW_SIZE);
    sess = { n, key: it.key, back: `#b/${n}`, title: `Takrorlash ${from + 1}–${to + 1}`, next: nextAfter(n, it.key),
      queue: picked.map((t) => ({ t, retry: false })), total: picked.length, first: 0, done: 0, start: Date.now(), mistakes: [] };
    renderTask();
  }
  function nextAfter(n, key) {
    const list = items(n), k = list.findIndex((x) => x.key === key), nx = list[k + 1];
    if (!nx) return null;
    if (nx.kind === "final") return finOpen(n) ? `#f/${n}` : null;
    return nx.kind === "unit" ? `#u/${n}/${nx.i}` : `#r/${n}/${nx.from}/${nx.to}`;
  }

  // Savolda bir nechta boʻsh joy boʻlsa («What ___ this word ___?»), javob «does … mean» kabi
  // «…» yoki «/» bilan boʻlinadi va har bir qismi oʻz joyiga qoʻyiladi.
  function parts(q, a) {
    const n = (String(q).match(/_{3,}/g) || []).length;
    if (a == null) return Array(n).fill(null);
    const p = String(a).split(/\s*(?:…|\.\.\.|\/)\s*/);
    return n > 1 && p.length === n ? p : [String(a)].concat(Array(Math.max(0, n - 1)).fill(""));
  }
  const fill = (q, a) => { const p = parts(q, a); let k = 0;
    return esc(q).replace(/_{3,}/g, () => { const v = p[k++]; return v === "" ? "" : `<span class="gap">${v ? esc(v) : "&nbsp;"}</span>`; }); };
  const fillText = (q, a) => { if (!/_{3,}/.test(q)) return String(a); const p = parts(q, a); let k = 0;
    return String(q).replace(/_{3,}/g, () => p[k++]).replace(/\s*\([^)]*\)/g, "").replace(/\s{2,}/g, " ").trim(); };

  // Javob variantlari aralashtiriladi (toʻgʻrisi doim bir joyda turmasin). Mashqdagi barcha savollarda
  // variantlar bir xil boʻlsa (at/on/in, yes/no, Type 0/1/2…), kitobdagi tartib saqlanadi.
  // Boʻsh joy gap boshida boʻlsa («___ the boy watching TV?»), variant bosh harf bilan koʻrsatiladi.
  // («B: ___ I get you some water?», «It's cold. ___ the evening…» ham).
  const capAt = (q, v) => typeof v === "string" && /_{3,}/.test(q) && /(?:^|[.!?]|\b[A-Z][\w'ʻ]*:)\s*["“]?$/.test(String(q).split(/_{3,}/)[0]) ? v.charAt(0).toUpperCase() + v.slice(1) : v;
  function optOrder(cur, a, xo) {
    if (!cur.ord) {
      const fixed = xo && xo.e.t.length > 1 && xo.e.t.every((t) => t[0] === "c" && t[2].join("|") === a.join("|"));
      cur.ord = fixed ? a.map((_, k) => k) : shuffle(a.map((_, k) => k));
    }
    return cur.ord;
  }
  function renderTask() {
    const s = sess, cur = s.queue[0];
    if (!cur) return finish();
    header(s.title, s.back);
    const [type, q, a, c] = cur.t;
    const pct = Math.round((s.done / s.total) * 100);
    const xo = EXOF.get(cur.t);
    const head = `<div class="prog"><i style="width:${pct}%"></i></div>${xo ? `<div class="exh">📖 ${xo.e.p}-bet · ${xo.e.n}-mashq · ${xo.k + 1}/${xo.e.t.length}<b>${esc(xo.e.en)}</b><span>${esc(xo.e.uz)}</span></div>${sceneHtml((RU.scenes || {})[`${s.n}:${xo.e.p}:${xo.e.n}`], xo.k)}` : ""}`;
    let body = "";
    if (type === "c") {
      body = `<div class="qtype">Toʻgʻri javobni tanlang${cur.retry ? " · yana bir bor" : ""}</div>
        <div class="q" id="q">${fill(q)}</div>
        <div class="opts">${optOrder(cur, a, xo).map((k) => `<button class="opt" data-opt="${k}">${esc(capAt(q, a[k]))}</button>`).join("")}</div>`;
    } else if (type === "w") {
      body = `<div class="qtype">Boʻsh joyga yozing${cur.retry ? " · yana bir bor" : ""}</div>
        <div class="q" id="q">${fill(q)}</div>
        <input class="ans" id="ans" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" placeholder="${(String(q).match(/_{3,}/g) || []).length > 1 ? "1-javob / 2-javob" : "Javobni yozing…"}">
        <button class="btn" id="check" disabled>Tekshirish</button>`;
    } else if (type === "o") {
      const words = q.split(" ");
      let mix = shuffle(words.map((w, k) => ({ w, k })));
      for (let tries = 0; words.length > 1 && mix.map((x) => x.w).join(" ") === q && tries < 10; tries++) mix = shuffle(mix);
      cur.mix = mix; cur.built = [];
      body = `<div class="qtype">Soʻzlardan gap tuzing${cur.retry ? " · yana bir bor" : ""}</div>
        ${a ? `<div class="hint">«${esc(a)}»</div>` : ""}
        <div class="built" id="built"></div>
        <div class="pool" id="pool">${mix.map((x, k) => `<button class="chip" data-chip="${k}">${esc(x.w)}</button>`).join("")}</div>
        <button class="btn" id="check" disabled>Tekshirish</button>`;
    }
    app.innerHTML = `${head}<div class="card">${body}<div id="fb"></div></div>`;
    if (type === "w") {
      const inp = $("#ans"), btn = $("#check");
      inp.oninput = () => (btn.disabled = !inp.value.trim());
      inp.onkeydown = (e) => { if (e.key === "Enter" && inp.value.trim()) checkWrite(); };
      btn.onclick = checkWrite;
      setTimeout(() => inp.focus(), 50);
    }
    if (type === "o") $("#check").onclick = checkOrder;
  }

  // ── Ishlangan mashq: avvalgi natija ──────────────────
  // Bitta topshiriq: toʻgʻri javobi va (xato boʻlsa) bola yozgani. top — ustidagi kichik yozuv.
  function doneItem(t, k, ok, given, top) {
    const txt = t[0] === "o" ? t[1] : fillText(t[1], javobi(t));
    return `<div class="qi ${ok ? "right" : "wrong"}"><div class="qn">${k + 1}</div><div class="qb">${top || ""}
        <div class="q">${t[0] === "o" ? esc(t[1]) : fill(t[1], javobi(t))}</div>
        ${ok ? `<div class="fb right">✓ Toʻgʻri</div>`
          : `<div class="fb wrong">${sayBtn(txt)}<div>Sizning javobingiz: <s>${esc(given || "—")}</s><br>Toʻgʻri javob: <span style="font-weight:500">${esc(txt)}</span></div></div>`}
      </div></div>`;
  }
  function renderExReview(n, i, e) {
    const key = `${n}-${i}`, u = units(n)[i], x = u.ex[e];
    sess = null;
    header(`${i + 1}. ${book(n).units[i]}`, `#u/${n}/${i}`);
    const best = S.ex[key][e], last = ((S.exw || {})[key] || {})[e], st = stars3(best);
    const wrong = last ? new Map(last.w.map(([k, g]) => [k, g])) : null;
    const nx = nextEx(n, i, e);
    const items = wrong ? x.t.map((t, k) => doneItem(t, k, !wrong.has(k), wrong.get(k))).join("") : "";
    app.innerHTML = `<div class="exh">📖 ${x.n}-mashq (kitobda ${esc(x.p)}-bet) · ${x.t.length} ta topshiriq<b>${esc(x.en)}</b><span>${esc(x.uz)}</span></div>
      <div class="card result">
        <div class="big">${st ? starStr(st).replace(/★/g, "⭐").replace(/☆/g, "▫️") : "💪"}</div>
        <div class="score">${best}%</div>
        <p>Bu mashq ishlangan.${last && last.s !== best ? ` Oxirgi urinish: <b>${last.s}%</b>, eng yaxshi natija: <b>${best}%</b>.` : ""}</p>
        ${best < PASS * 100 ? `<p><b>Natijani oshirish uchun mashqni qayta ishlang.</b></p>` : ""}
      </div>
      ${wrong ? `<div class="card qpage"><div class="qtype">Oxirgi urinish javoblari</div>${items}</div>`
        : `<p class="muted" style="text-align:center">Bu urinishning javoblari saqlanmagan — faqat natija koʻrinadi.</p>`}
      <button class="btn ${best < PASS * 100 ? "ok" : "ghost"}" data-redo="${n}/${i}/${e}">🔁 Qayta ishlash</button>
      ${nx !== e && (S.ex[key] || {})[nx] == null ? `<button class="btn ${best < PASS * 100 ? "ghost" : "ok"}" data-go="#p/${n}/${i}/${nx}">Keyingi: ${u.ex[nx].n}-mashq ›</button>` : ""}
      <button class="btn ghost" data-go="#u/${n}/${i}">📖 Mavzuga qaytish</button>`;
    window.scrollTo(0, 0);
  }

  // ── Ustoz uchun: mashqlar yechilgan holda (darslik) ──
  const javobi = (t) => t[0] === "c" ? capAt(t[1], t[2][t[3]]) : t[0] === "w" ? (Array.isArray(t[2]) ? t[2][0] : t[2]) : t[1];
  function solvedTasks(ts) {
    return ts.map((t, k) => {
      const txt = t[0] === "o" ? t[1] : fillText(t[1], javobi(t));
      return `<div class="qi sv"><div class="qn">${k + 1}</div><div class="qb">
        ${t[0] === "o" ? `${t[2] ? `<div class="hint">«${esc(t[2])}»</div>` : ""}<div class="q">${esc(t[1])}</div>` : `<div class="q">${fill(t[1], javobi(t))}</div>`}
        ${t[0] === "c" ? `<div class="sv-opts">${t[2].map((o, j) => `<span class="${j === t[3] ? "on" : ""}">${esc(capAt(t[1], o))}</span>`).join("")}</div>` : ""}
      </div>${sayBtn(txt)}</div>`;
    }).join("");
  }
  function solvedList(n, i) {
    const u = units(n)[i];
    if (!u.ex) return u.tasks && u.tasks.length ? `<div class="card qpage"><h3 style="margin-top:0">✏️ Mashqlar — javoblari bilan</h3>${solvedTasks(u.tasks)}</div>` : "";
    return `<h3 class="sv-h">✏️ Mashqlar — javoblari bilan${u.pages ? ` <small class="muted">(kitobda ${esc(u.pages)}-betlar)</small>` : ""}</h3>` +
      u.ex.map((e) => `<details class="card sv-ex"><summary><b>${e.n}-mashq <small>(kitobda ${esc(e.p)}-bet)</small></b>
          <span>${esc(e.en)}</span><span class="muted">${esc(e.uz)} · ${e.t.length} ta</span></summary>
          <div class="qpage">${solvedTasks(e.t)}</div></details>`).join("");
  }

  // ── Kitob mashqi — bitta sahifada ────────────────────
  // TT soʻrovi: mashqning barcha topshiriqlari bitta oynada; har biridan keyin "Tekshirish" va
  // "Davom etish" emas — bola hammasini belgilab chiqadi, oxirida bitta "Tekshirish".
  // Natija: birinchi (yagona) urinishda toʻgʻri javoblar ulushi; xatolar joyida koʻrsatiladi.
  const QT = { c: "Toʻgʻri javobni tanlang", w: "Boʻsh joyga yozing", o: "Soʻzlardan gap tuzing" };
  function judgeItem(it, shortForm) {
    const [type, q, a, c] = it.t;
    if (type === "c") return it.ans == null ? null : { ok: it.ans === c, right: fillText(q, capAt(q, a[c])), given: a[it.ans] };
    if (type === "w") {
      const val = it.ans || "";
      if (!val.trim()) return null;
      const sep = (t) => norm(t).replace(/\s*(?:…|\.\.\.|\/|,)\s*/g, " / ");
      const answers = Array.isArray(a) ? a : [a];
      const full = !shortForm && !q.includes("→");   // qisqa shakl soʻralmasa «don't» ham, «do not» ham toʻgʻri
      const same = (x) => sep(x) === sep(val) || (full && !/^'/.test(x) && expand(sep(x)) === expand(sep(val)));
      return { ok: answers.some(same), right: fillText(q, capAt(q, answers[0])), given: val };
    }
    if (!it.mix || it.built.length !== it.mix.length) return null;
    const said = it.built.map((k) => it.mix[k].w).join(" ");
    return { ok: norm(said) === norm(q), right: q, given: said };
  }
  // Topshiriq oynachasi. o: one — hammasi bir turda (tur yozuvi tepada), sc — rasm, xo — mashqi, top — koʻrsatma.
  // Boshlangan sinov davom ettirilganda it.ans / it.mix / it.built tayyor keladi.
  function itemHtml(it, k, o) {
    const [type, q, a] = it.t;
    let w;
    if (type === "c") {
      w = `<div class="opts">${optOrder(it, a, o.xo).map((j) => `<button class="opt${it.ans === j ? " sel" : ""}" data-qk="${k}" data-qo="${j}">${esc(capAt(q, a[j]))}</button>`).join("")}</div>`;
    } else if (type === "w") {
      w = `<input class="ans" data-qk="${k}" value="${esc(it.ans || "")}" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" enterkeyhint="next" placeholder="${(String(q).match(/_{3,}/g) || []).length > 1 ? "1-javob / 2-javob" : "Javobni yozing…"}">`;
    } else {
      if (!it.mix) {
        const words = q.split(" ");
        let mix = shuffle(words.map((w2, j) => ({ w: w2, k: j })));
        for (let tries = 0; words.length > 1 && mix.map((m) => m.w).join(" ") === q && tries < 10; tries++) mix = shuffle(mix);
        it.mix = mix; it.built = [];
      }
      w = `${a ? `<div class="hint">«${esc(a)}»</div>` : ""}<div class="built" id="bu${k}"></div>
          <div class="pool" id="po${k}">${it.mix.map((m, j) => `<button class="chip" data-qk="${k}" data-qc="${j}">${esc(m.w)}</button>`).join("")}</div>`;
    }
    return `<div class="qi" id="qi${k}"><div class="qn">${k + 1}</div><div class="qb">
        ${o.top || (o.one ? "" : `<div class="qtype">${QT[type]}</div>`)}${o.sc && o.sc.per ? sceneHtml(o.sc, k) : ""}
        ${type === "o" ? "" : `<div class="q" id="q${k}">${fill(q)}</div>`}${w}<div id="fb${k}"></div></div></div>`;
  }
  const QEND = `<div id="qend"><div class="qcount" id="qcount"></div><button class="btn ok" id="qcheck">✅ Tekshirish</button></div>`;
  function bindPage() {
    const s = sess, inps = [...document.querySelectorAll("input.ans[data-qk]")];
    inps.forEach((inp, j) => {
      inp.oninput = () => { s.items[+inp.dataset.qk].ans = inp.value; qCount(); };
      inp.onkeydown = (e) => { if (e.key === "Enter") { e.preventDefault(); (inps[j + 1] || $("#qcheck")).focus(); } };
    });
    $("#qcheck").onclick = checkPage;
    qCount();
  }
  function renderExPage() {
    const s = sess, x = units(s.n)[s.i].ex[s.e], xo = { e: x };
    header(s.title, s.back);
    const sc = (RU.scenes || {})[`${s.n}:${x.p}:${x.n}`];
    const types = [...new Set(x.t.map((t) => t[0]))], one = types.length === 1 ? types[0] : null;
    const items = s.items.map((it, k) => itemHtml(it, k, { one, sc, xo })).join("");
    app.innerHTML = `<div class="exh">📖 ${x.n}-mashq (kitobda ${esc(x.p)}-bet) · ${x.t.length} ta topshiriq<b>${esc(x.en)}</b><span>${esc(x.uz)}</span></div>
      ${sc && !sc.per ? sceneHtml(sc, 0) : ""}
      <div class="card qpage">${one ? `<div class="qtype">${QT[one]}</div>` : ""}${items}</div>
      ${QEND}`;
    bindPage();
  }
  const judge = (it) => judgeItem(it, it.sf != null ? it.sf : sess.shortForm);   // yakuniy sinovda har savolning mashqi boshqa
  function qCount() {
    const s = sess, n = s.items.filter((it) => judge(it)).length;
    $("#qcount").innerHTML = `Javob berildi: <b>${n} / ${s.total}</b>`;
    s.items.forEach((it, k) => $("#qi" + k).classList.toggle("done", !!judge(it)));
    if (s.fin) { clearTimeout(s.dt); s.dt = setTimeout(() => { if (sess === s) saveDraft(); }, 500); }
  }
  function pickOpt(k, j) {
    const s = sess; if (!s || s.finished) return;
    s.items[k].ans = j;
    document.querySelectorAll(`#qi${k} .opt`).forEach((b) => b.classList.toggle("sel", +b.dataset.qo === j));
    qCount();
  }
  function drawB(k) {
    const it = sess.items[k];
    $("#bu" + k).innerHTML = it.built.map((j, pos) => `<button class="chip" data-qk="${k}" data-qb="${pos}">${esc(it.mix[j].w)}</button>`).join("");
    document.querySelectorAll(`#po${k} .chip`).forEach((b) => b.classList.toggle("used", it.built.includes(+b.dataset.qc)));
    qCount();
  }
  function pageChip(k, j) { if (sess && !sess.finished) { sess.items[k].built.push(j); drawB(k); } }
  function pageBuilt(k, pos) { if (sess && !sess.finished) { sess.items[k].built.splice(pos, 1); drawB(k); } }
  function checkPage() {
    const s = sess; if (!s || s.finished) return;
    const res = s.items.map(judge);
    const miss = res.findIndex((r) => !r);
    // Yakuniy sinovda bilmagan savolini boʻsh qoldirish mumkin: ikkinchi bosishda tekshiriladi.
    if (miss >= 0 && s.fin && s.warned && Date.now() - s.warned > 1200) {
      s.items.forEach((it, k) => { if (!res[k]) res[k] = { ok: false, given: "", right: it.t[0] === "o" ? it.t[1] : fillText(it.t[1], javobi(it.t)) }; });
    } else if (miss >= 0) {
      s.warned = Date.now();
      toast(`Hali ${res.filter((r) => !r).length} ta topshiriq javobsiz${s.fin ? ". Bilmasangiz, «Tekshirish»ni yana bosing" : ""}`);
      const el = $("#qi" + miss);
      el.scrollIntoView({ behavior: "smooth", block: "center" });
      el.classList.add("need"); setTimeout(() => el.classList.remove("need"), 1600);
      return;
    }
    s.first = 0; s.firstN = s.total; s.mistakes = []; s.wrongs = [];
    res.forEach((r, k) => {
      const it = s.items[k], [type, q, a, c] = it.t, box = $("#qi" + k);
      box.classList.add(r.ok ? "right" : "wrong");
      if (r.ok) s.first++;
      else { s.mistakes.push(q); s.wrongs.push([k, String(r.given == null ? "" : r.given).trim().slice(0, 80)]); }
      if (type === "c") {
        box.querySelectorAll(".opt").forEach((b) => { const j = +b.dataset.qo; b.disabled = true; if (j === c) b.classList.add("right"); else if (j === it.ans) b.classList.add("wrong"); });
        $("#q" + k).innerHTML = fill(q, capAt(q, a[c]));
      } else if (type === "w") {
        const inp = box.querySelector("input"); inp.disabled = true; inp.classList.add(r.ok ? "right" : "wrong");
        $("#q" + k).innerHTML = fill(q, capAt(q, Array.isArray(a) ? a[0] : a));
      } else {
        $("#bu" + k).classList.add(r.ok ? "right" : "wrong");
        $("#bu" + k).querySelectorAll("button").forEach((b) => (b.disabled = true));
        $("#po" + k).remove();
      }
      $("#fb" + k).innerHTML = r.ok ? `<div class="fb right">✓ Toʻgʻri</div>`
        : `<div class="fb wrong">${sayBtn(r.right)}<div>Toʻgʻri javob:<br><span style="font-weight:500">${esc(r.right)}</span></div></div>`;
    });
    $("#qend").remove();
    if (s.fin) return finishFinal(res);
    // Oxirgi urinish (qaysi topshiriq xato va bola nima yozgani) telefonda saqlanadi —
    // ishlangan mashq keyingi safar shu natija bilan ochiladi (renderExReview).
    S.exw = S.exw || {};
    (S.exw[s.key] = S.exw[s.key] || {})[s.e] = { s: Math.round((s.first / s.total) * 100), w: s.wrongs.slice(0, 100), at: Date.now() };
    finishEx();
  }

  function answered(ok, correctText, given) {
    const s = sess, cur = s.queue.shift();
    beep(ok);
    if (!cur.retry && s.firstN != null) s.firstN++;   // nechta savolga (kitob tartibida) javob berildi
    if (ok) { if (!cur.retry) s.first++; s.done++; }
    else if (!cur.retry) {
      s.queue.push({ t: cur.t, retry: true }); s.mistakes.push(cur.t[1]);
      if (s.wrongs) s.wrongs.push([s.tasks.indexOf(cur.t), String(given == null ? "" : given).trim().slice(0, 80)]);
    }   // xato savol oxirida yana bir marta chiqadi
    else s.done++;
    s.locked = true;
    const fb = $("#fb");
    fb.innerHTML = `<div class="fb ${ok ? "right" : "wrong"}">${sayBtn(correctText)}<div>${ok ? "Barakalla! 🎉" : "Toʻgʻri javob:"}<br><span style="font-weight:500">${esc(correctText)}</span></div></div>
      <button class="btn ${ok ? "ok" : ""}" id="next">Davom etish ›</button>`;
    $("#next").onclick = () => { s.locked = false; renderTask(); };
    $("#next").focus();
    $(".prog i").style.width = Math.round((s.done / s.total) * 100) + "%";
  }

  function checkChoice(k) {
    if (sess.locked) return;
    const [, q, opts, c] = sess.queue[0].t, ok = k === c;
    document.querySelectorAll(".opt").forEach((b) => { const j = +b.dataset.opt; b.disabled = true; if (j === c) b.classList.add("right"); else if (j === k) b.classList.add("wrong"); });
    $("#q").innerHTML = fill(q, capAt(q, opts[c]));
    answered(ok, fillText(q, capAt(q, opts[c])), opts[k]);
  }
  function checkWrite() {
    if (sess.locked) return;
    const [, q, a] = sess.queue[0].t, inp = $("#ans"), val = inp.value;
    const sep = (t) => norm(t).replace(/\s*(?:…|\.\.\.|\/|,)\s*/g, " / ");
    const answers = Array.isArray(a) ? a : [a];
    // Qisqa shakl soʻralmagan boʻlsa, «don't» va «do not» ikkalasi ham toʻgʻri.
    const full = !sess.shortForm && !q.includes("→");
    const same = (x) => sep(x) === sep(val) || (full && !/^'/.test(x) && expand(sep(x)) === expand(sep(val)));
    const ok = answers.some(same);
    inp.disabled = true; inp.classList.add(ok ? "right" : "wrong"); $("#check").remove();
    $("#q").innerHTML = fill(q, capAt(q, answers[0]));
    answered(ok, fillText(q, capAt(q, answers[0])), val);
  }
  function chipTap(k) {
    if (sess.locked) return;
    const cur = sess.queue[0];
    cur.built.push(k); drawBuilt();
  }
  function builtTap(pos) {
    if (sess.locked) return;
    sess.queue[0].built.splice(pos, 1); drawBuilt();
  }
  function drawBuilt() {
    const cur = sess.queue[0];
    $("#built").innerHTML = cur.built.map((k, pos) => `<button class="chip" data-built="${pos}">${esc(cur.mix[k].w)}</button>`).join("");
    document.querySelectorAll("#pool .chip").forEach((b) => b.classList.toggle("used", cur.built.includes(+b.dataset.chip)));
    $("#check").disabled = cur.built.length !== cur.mix.length;
  }
  function checkOrder() {
    if (sess.locked) return;
    const cur = sess.queue[0], q = cur.t[1];
    const said = cur.built.map((k) => cur.mix[k].w).join(" "), ok = norm(said) === norm(q);
    $("#built").classList.add(ok ? "right" : "wrong"); $("#check").remove();
    answered(ok, q, said);
  }

  // Bola mashqni oxirigacha ishlamay chiqib ketsa (boshqa sahifa, ilovani yopish) — ishlangan qismi
  // ham yuboriladi: oʻqituvchi va ota-ona qayergacha yetgani va xatolarini koʻradi. Natija va
  // yulduzlarga taʼsir qilmaydi (server ex.n < ex.t boʻlgan urinishni «chala» deb hisoblaydi).
  function savePartial() {
    const s = sess;
    if (s && s.fin) return saveDraft();   // yakuniy sinov: javoblar telefonda saqlanadi, keyin davom etadi
    if (s && s.items && !s.finished) {
      const r = s.items.map((it) => judgeItem(it, s.shortForm));
      s.firstN = r.filter(Boolean).length; s.first = r.filter((x) => x && x.ok).length; s.mistakes = []; s.wrongs = [];
      r.forEach((x, k) => { if (x && !x.ok) { s.mistakes.push(s.items[k].t[1]); s.wrongs.push([k, String(x.given == null ? "" : x.given).trim().slice(0, 80)]); } });
    }
    if (!s || s.firstN == null || s.finished || !s.firstN || s.firstN >= s.total || s.firstN === s.sentN) return;
    s.sentN = s.firstN;
    const st = unitEx(s.n, s.i);
    api.queue({ client_id: (crypto.randomUUID ? crypto.randomUUID() : Date.now() + "-" + Math.random().toString(36).slice(2)),
      unit: s.key, score: st.pct, stars: stars3(st.pct), correct: Math.min(2000, st.right), total: Math.max(1, Math.min(2000, st.all)),
      seconds: Math.min(21600, Math.round((Date.now() - s.start) / 1000)), mistakes: s.mistakes.slice(0, 60), at: new Date().toISOString(),
      ex: { i: s.e, s: Math.round((s.first / s.firstN) * 100), c: Math.min(s.first, 100), t: Math.min(s.total, 100), n: s.firstN,
            w: s.wrongs.filter((x) => x[0] >= 0).slice(0, 100) } });
  }
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden") savePartial(); });
  window.addEventListener("pagehide", savePartial);

  function finishEx() {
    const s = sess;
    s.finished = true;
    const pct = Math.round((s.first / s.total) * 100), u = units(s.n)[s.i];
    const m = (S.ex[s.key] = S.ex[s.key] || {});
    m[s.e] = Math.max(m[s.e] || 0, pct);
    const st = unitEx(s.n, s.i), old = prog(s.key), stars = stars3(st.pct);
    S.progress[s.key] = { stars: Math.max(stars, old.stars), best: Math.max(st.pct, old.best) };
    save();
    // Serverga mavzu boʻyicha yigʻma natija ketadi (oʻqituvchi va ota-ona mavzu kesimida koʻradi):
    // score — mavzuning hozirgi natijasi, correct/total — mavzu boʻyicha toʻgʻri / jami savollar.
    api.queue({ client_id: (crypto.randomUUID ? crypto.randomUUID() : Date.now() + "-" + Math.random().toString(36).slice(2)),
      unit: s.key, score: st.pct, stars, correct: Math.min(2000, st.right), total: Math.min(2000, st.all), seconds: Math.min(21600, Math.round((Date.now() - s.start) / 1000)),
      mistakes: s.mistakes.slice(0, 60), at: new Date().toISOString(),
      ex: { i: s.e, s: pct, c: Math.min(s.first, 100), t: Math.min(s.total, 100), w: s.wrongs.filter((x) => x[0] >= 0).slice(0, 100) } });
    const exStars = stars3(pct), opened = old.best < PASS * 100 && st.pct >= PASS * 100;
    if (exStars) beep(true);
    const nx = st.doneN < st.total || st.pct < PASS * 100 ? nextEx(s.n, s.i, s.e) : null, x = u.ex[s.e];
    const html = `<div class="card result">
      <div class="big">${exStars ? starStr(exStars).replace(/★/g, "⭐").replace(/☆/g, "▫️") : "💪"}</div>
      <div class="score">${pct}%</div>
      <p>${x.n}-mashq: ${s.total} ta topshiriqdan ${s.first} tasi toʻgʻri.${s.first < s.total ? " Xatolar yuqorida qizil bilan koʻrsatilgan." : ""}</p>
      ${opened ? `<p><b>🎉 Mavzu ${st.pct}% ga yetdi — keyingi mavzu ochildi!</b></p>` : exStars ? `<p><b>${exStars === 3 ? "Ajoyib!" : "Yaxshi!"}</b></p>` : `<p><b>Bu mashqni yana bir bor ishlab koʻring.</b></p>`}
      </div>
      ${unitBar(s.n, s.i)}
      ${nx != null && nx !== s.e ? `<button class="btn ok" data-go="#p/${s.n}/${s.i}/${nx}">Keyingi: ${u.ex[nx].n}-mashq (${u.ex[nx].t.length} ta) ›</button>` : ""}
      ${st.pct >= PASS * 100 && s.next ? `<button class="btn ${nx == null ? "ok" : "ghost"}" data-go="${s.next}">Keyingi mavzu ›</button>` : ""}
      <button class="btn ghost" data-retry="1">🔁 Shu mashqni qaytadan</button>
      <button class="btn ghost" data-go="${s.back}">📖 Mavzuga qaytish</button>`;
    if (s.items) {
      // Topshiriqlar (toʻgʻri/xato belgilari bilan) ekranda qoladi, natija ostidan chiqadi.
      const d = document.createElement("div");
      d.className = "qres"; d.innerHTML = html; app.appendChild(d);
      setTimeout(() => d.scrollIntoView({ behavior: "smooth", block: "start" }), 60);
    } else { header(s.title, s.back); app.innerHTML = html; }
    sess.finished = true;
  }

  // ── Kitob yakuniy sinovi ─────────────────────────────
  // TT: "хар бир китоб охирига утилган барча мавзулардан умумий тест якуний синов иши".
  // Har mavzudan teng miqdorda (3–5 ta, jami 54–72 ta; bitta tasodifiy xato mavzuni «zaif» qilib qoʻymasin) savol, har safar yangi toʻplam, kitob
  // tartibida bitta sahifada. Javoblar yozilgan sari saqlanadi (S.fin[n].draft) — chiqib ketsa
  // davom etadi; oxirgi natija S.fin[n].last da, qayta kirganda oʻsha koʻrinadi.
  const FIN_SIZE = 60;
  const finCount = (n) => Math.max(3, Math.round(FIN_SIZE / units(n).length));
  // Faqat oʻzi tushunarli savollar: rasm, matn, jadval yoki suhbat kontekstiga bogʻliqlari olinmaydi.
  const CTX = /matn|rasm|jadval|viktorina|hikoya|xat\b|suhbat|dialog|xarita|sanang|roʻyxat|yozuv|sherig|toʻgʻrimi|yakshanba|eslatma|kundalik|reklama|intervyu/i;
  function finFit(n, e, t, strict) {
    if ((RU.scenes || {})[`${n}:${e.p}:${e.n}`]) return false;
    const [type, q, a] = t;
    if (!strict) return true;
    if (CTX.test(e.uz || "") || String(q).length > 150 || /^…|^[A-B]: /.test(q)) return false;
    if (type === "c") return !/^(t|f|yes|no|true|false)$/i.test(a[0]) && a.join("").length < 220;
    if (type === "o") return q.split(" ").length <= 10;
    return /\(|→/.test(q) || /[a-z]+(,|\/| yoki) ?[a-z]+/i.test(e.uz || "");   // yozish: nima yozilishi savoldan bilinsin
  }
  function finPick(n) {
    const per = finCount(n), out = [];
    units(n).forEach((u, i) => {
      const got = [], seen = new Set();
      for (const strict of [true, false]) {
        // Har safar boshqa mashqdan, gap tuzish — mavzuda koʻpi bilan bitta.
        const exs = shuffle(u.ex.map((e, j) => ({ j, ts: shuffle(e.t.map((t, k) => ({ t, k })).filter((x) => finFit(n, e, x.t, strict))) })).filter((x) => x.ts.length));
        for (let r = 0; got.length < per && r < 40; r++) for (const x of exs) {
          if (got.length >= per) break;
          const c = x.ts[r];
          if (!c || seen.has(c.t[1]) || (c.t[0] === "o" && got.some((g) => g.t[0] === "o"))) continue;
          seen.add(c.t[1]); got.push({ u: i, e: x.j, k: c.k, t: c.t });
        }
        if (got.length >= per) break;
      }
      out.push(...got.sort((a, b) => a.e - b.e || a.k - b.k));
    });
    return out;
  }
  // Saqlangan savol manzili: [mavzu, mashq, tartib, savol boshi]. Kitob mazmuni yangilangan boʻlsa — null.
  const finRef = (it) => [it.u, it.e, it.k, String(it.t[1]).slice(0, 24)];
  function finFind(n, r) {
    const e = ((units(n)[r[0]] || {}).ex || [])[r[1]], t = e && e.t[r[2]];
    return t && String(t[1]).slice(0, 24) === r[3] ? { u: r[0], e: r[1], k: r[2], t } : null;
  }
  const finEx = (n, it) => units(n)[it.u].ex[it.e];
  const finTop = (n, it) => `<div class="ftask">${esc(finEx(n, it).uz)}</div>`;
  function saveDraft() {
    const s = sess;
    if (!s || !s.fin || s.finished || s.sk !== KEY) return;
    const any = s.items.some((it) => (it.t[0] === "o" ? it.built.length : it.ans != null && it.ans !== ""));
    if (!any) return;
    S.fin = S.fin || {};
    (S.fin[s.n] = S.fin[s.n] || {}).draft = { sec: Math.round((Date.now() - s.start) / 1000),
      q: s.items.map((it) => [finRef(it), it.t[0] === "o" ? [it.mix.map((m) => m.k), it.built] : it.ans == null ? null : it.ans]) };
    save();
  }
  function finDraft(n) {
    const d = ((S.fin || {})[n] || {}).draft;
    if (!d) return null;
    const items = d.q.map(([r, a]) => {
      const it = finFind(n, r);
      if (!it) return null;
      if (it.t[0] === "o") { const w = it.t[1].split(" "); if (a[0].length !== w.length) return null; it.mix = a[0].map((k) => ({ w: w[k], k })); it.built = a[1].slice(); }
      else if (a != null) it.ans = a;
      return it;
    });
    return items.every(Boolean) ? { items, sec: d.sec || 0 } : null;
  }
  function startFinal(n) {
    const us = units(n), back = "#b/" + n;
    if (!us || darslik()) return location.replace(us ? back : "#");
    const f = (S.fin || {})[n] || {}, it = items(n).find((x) => x.kind === "final");
    if (!reviewPaid(it)) { payWall(); if (api.embed) location.replace(back); return; }
    if (!finOpen(n)) { toast("Avval barcha mavzularni oʻting"); return location.replace(back); }
    if (us.some((u) => u.locked)) return waitPaid(n, back);
    const redo = redoNow, dr = redo ? null : finDraft(n);
    redoNow = false;
    if (!redo && !dr && (f.last || prog(it.key).best)) return renderFinalReview(n);
    const list = dr ? dr.items : finPick(n);
    list.forEach((x) => { x.sf = /qisqa|['ʼ’](?:m|s|re|ll|ve)\b/i.test(finEx(n, x).uz || ""); });
    sess = { n, fin: true, sk: KEY, key: it.key, back, title: "Yakuniy sinov", total: list.length, items: list,
      start: Date.now() - (dr ? dr.sec * 1000 : 0), mistakes: [] };
    header(sess.title, back);
    app.innerHTML = `<div class="exh">🏆 Yakuniy sinov · ${list.length} ta topshiriq<b>New Round-Up ${n}: barcha ${us.length} ta mavzu</b>
        <span>${dr ? "Boshlagan joyingizdan davom eting." : "Har mavzudan savollar bor."} Javoblar saqlanib boradi — chiqib, keyin davom ettirish mumkin.</span></div>
      <div class="card qpage">${list.map((x, k) => itemHtml(x, k, { xo: { e: finEx(n, x) }, top: finTop(n, x) })).join("")}</div>
      ${QEND}`;
    list.forEach((x, k) => { if (x.t[0] === "o" && x.built.length) drawB(k); });
    bindPage();
  }
  // Mavzular boʻyicha natija: q — [{u, ok}]. Xatosi borlari tepada, bosilsa dars ochiladi.
  function finTopics(n, q) {
    const m = new Map();
    q.forEach(({ u, ok }) => { const x = m.get(u) || { u, r: 0, t: 0 }; x.t++; if (ok) x.r++; m.set(u, x); });
    const row = (x) => `<button class="ftrow ${x.r === x.t ? "ok" : x.r ? "mid" : "low"}" data-go="#u/${n}/${x.u}"><span class="n">${x.u + 1}</span>
      <span class="t"><b>${esc(book(n).units[x.u])}</b><small>${esc(units(n)[x.u].uz)}</small></span><span class="s">${x.r}/${x.t}<i>›</i></span></button>`;
    const all = [...m.values()], weak = all.filter((x) => x.r < x.t).sort((a, b) => a.r / a.t - b.r / b.t || a.u - b.u), good = all.filter((x) => x.r === x.t);
    return `${weak.length ? `<div class="card"><h3 style="margin-top:0">📌 Takrorlash kerak <small class="muted">(${weak.length} ta mavzu)</small></h3>
        <p class="muted" style="margin:0 0 10px">Mavzuni bosing — darsi va mashqlari ochiladi.</p>${weak.map(row).join("")}</div>` : ""}
      ${good.length ? `<details class="card ftgood"><summary><b>✅ Yaxshi oʻzlashtirilgan: ${good.length} ta mavzu</b></summary>${good.map(row).join("")}</details>` : ""}`;
  }
  function finResult(n, pct, line) {
    const st = stars3(pct);
    return `<div class="card result"><div class="big">${st ? starStr(st).replace(/★/g, "⭐").replace(/☆/g, "▫️") : "💪"}</div>
      <div class="score">${pct}%</div><p>Round-Up ${n} · ${line}</p>
      <p><b>${st === 3 ? "🏆 Ajoyib! Kitobni aʼlo oʻzlashtirdingiz!" : st ? "🎉 Tabriklaymiz, yakuniy sinovdan oʻtdingiz!" : "Oʻtish uchun 70% kerak. Quyidagi mavzularni takrorlab, yana urinib koʻring."}</b></p></div>`;
  }
  const finButtons = (n, pct) => `<button class="btn ${pct < PASS * 100 ? "ok" : "ghost"}" data-retry="1">🔁 Yangi savollar bilan qayta ishlash</button>
      ${pct >= PASS * 100 && units(n + 1) ? `<button class="btn ok" data-go="#b/${n + 1}">Keyingi kitob: Round-Up ${n + 1} ›</button>` : ""}
      <button class="btn ghost" data-go="#b/${n}">📚 Mavzular roʻyxati</button>`;
  function finishFinal(res) {
    const s = sess, n = s.n, pct = Math.round((s.first / s.total) * 100), stars = stars3(pct), old = prog(s.key);
    s.finished = true; clearTimeout(s.dt);
    S.progress[s.key] = { stars: Math.max(stars, old.stars), best: Math.max(pct, old.best) };
    S.fin = S.fin || {};
    S.fin[n] = { last: { s: pct, at: Date.now(), q: s.items.map((it, k) => res[k].ok ? [finRef(it)] : [finRef(it), String(res[k].given || "").trim().slice(0, 80)]) } };
    save();
    api.queue({ client_id: (crypto.randomUUID ? crypto.randomUUID() : Date.now() + "-" + Math.random().toString(36).slice(2)),
      unit: s.key, score: pct, stars, correct: s.first, total: s.total, seconds: Math.max(0, Math.min(21600, Math.round((Date.now() - s.start) / 1000))),
      mistakes: s.mistakes.slice(0, 60), at: new Date().toISOString() });
    beep(stars > 0);
    // Tekshirilgach har savol ustida qaysi mavzudan ekani chiqadi.
    s.items.forEach((it, k) => { $(`#qi${k} .ftask`).textContent = `${it.u + 1}. ${book(n).units[it.u]}`; });
    $("#stars").textContent = "⭐ " + totalStars();
    const d = document.createElement("div");
    d.className = "qres";
    d.innerHTML = finResult(n, pct, `${s.total} ta topshiriqdan ${s.first} tasi toʻgʻri.${s.first < s.total ? " Xatolar yuqorida qizil bilan koʻrsatilgan." : ""}`)
      + finTopics(n, s.items.map((it, k) => ({ u: it.u, ok: res[k].ok }))) + finButtons(n, pct);
    app.appendChild(d);
    setTimeout(() => d.scrollIntoView({ behavior: "smooth", block: "start" }), 60);
  }
  function renderFinalReview(n) {
    const best = prog(finKey(n)).best, last = ((S.fin || {})[n] || {}).last;
    const q = last && last.q.map((x) => ({ it: finFind(n, x[0]), ok: x.length === 1, given: x[1] })).filter((x) => x.it);
    sess = null;
    header("Yakuniy sinov", "#b/" + n);
    const pct = last ? last.s : best;
    app.innerHTML = finResult(n, pct, last ? `Oxirgi urinish: <b>${fmtDate(last.at)}</b>.${best > pct ? ` Eng yaxshi natija: <b>${best}%</b>.` : ""}` : "Bu sinov ishlangan.")
      + (q ? finTopics(n, q.map((x) => ({ u: x.it.u, ok: x.ok }))) : `<p class="muted" style="text-align:center">Javoblar boshqa qurilmada — bu yerda faqat natija koʻrinadi.</p>`)
      + finButtons(n, pct)
      + (q ? `<details class="card ftgood"><summary><b>Oxirgi urinish javoblari</b></summary><div class="qpage" style="padding:6px 0 0">${q.map((x, k) =>
          doneItem(x.it.t, k, x.ok, x.given, `<div class="ftask">${x.it.u + 1}. ${esc(book(n).units[x.it.u])}</div>`)).join("")}</div></details>` : "");
  }

  function finish() {
    if (sess.e != null) return finishEx();
    const s = sess, pct = Math.round((s.first / s.total) * 100);
    const stars = pct >= 90 ? 3 : pct >= 75 ? 2 : pct >= PASS * 100 ? 1 : 0;
    const old = prog(s.key);
    if (stars > old.stars || pct > old.best) S.progress[s.key] = { stars: Math.max(stars, old.stars), best: Math.max(pct, old.best) };
    save();
    api.queue({ client_id: (crypto.randomUUID ? crypto.randomUUID() : Date.now() + "-" + Math.random().toString(36).slice(2)),
      unit: s.key, score: pct, stars, correct: s.first, total: s.total, seconds: Math.min(21600, Math.round((Date.now() - s.start) / 1000)),
      mistakes: s.mistakes.slice(0, 60), at: new Date().toISOString() });
    header(s.title, s.back);
    const passed = stars > 0;
    if (passed) beep(true);
    app.innerHTML = `<div class="card result">
      <div class="big">${passed ? starStr(stars).replace(/★/g, "⭐").replace(/☆/g, "▫️") : "💪"}</div>
      <div class="score">${pct}%</div>
      <p>${s.first} / ${s.total} ta savolga birinchi urinishda toʻgʻri javob berildi.</p>
      <p><b>${passed ? (stars === 3 ? "Ajoyib! Hammasi deyarli toʻgʻri!" : "Yaxshi! Keyingi mavzu ochildi.") : "Yana bir bor urinib koʻring — 70% ga yetsa, keyingi mavzu ochiladi."}</b></p>
      </div>
      ${passed && s.next ? `<button class="btn ok" data-go="${s.next}">Keyingi ›</button>` : ""}
      <button class="btn ghost" data-retry="1">🔁 Qaytadan ishlash</button>
      <button class="btn ghost" data-go="#b/${s.n}">📚 Mavzular roʻyxati</button>`;
    sess.finished = true;
  }

  function accountCard() {
    const u = api.user;
    if (!api.enabled) return "";
    if (!u) return `<div class="card"><b>Hisob</b><p class="muted">Hozir mehmon rejimidasiz: natijalar faqat shu telefonda, har kitobning ${api.freeUnits} ta mavzusi ochiq.
      Barcha mavzular va ota-ona uchun natijalar — <b>edukidsonline.uz</b> dagi «English → 📘 Round Up» boʻlimida.</p>
      <a class="btn" href="https://edukidsonline.uz" target="_blank" rel="noopener">edukidsonline.uz ni ochish</a>
      <button class="link" data-go="#login" style="display:block;margin:12px auto 0">Administrator kirishi</button></div>`;
    const roleName = { student: "Oʻquvchi", teacher: "Oʻqituvchi", parent: "Ota-ona", admin: "Administrator" }[u.role];
    const pend = api.pending();
    return `<div class="card"><b>Hisob</b>
      <p style="margin:8px 0">${esc(u.name)} · <span class="muted">${roleName}, login: ${esc(u.login)}</span></p>
      ${u.role === "student" ? `<p class="muted">Sinf: ${(u.classes || []).map((c) => esc(c.name)).join(", ") || "—"}</p>
        <div class="code-box"><span>Ota-ona kodi</span><b>${esc(u.parent_code || "")}</b></div>
        <p class="muted">Bu kodni ota-onangizga bering — ular oʻz ilovasida natijalaringizni koʻradi.</p>
        <p class="muted">${pend ? `⏳ ${pend} ta natija internet boʻlganda yuboriladi.` : "✅ Barcha natijalar serverga yuborilgan."}</p>` : ""}
      <button class="btn ghost" data-go="#pin">🔑 ${u.role === "student" ? "PIN" : "Parol"}ni oʻzgartirish</button>
      <button class="btn ghost" id="logout">Chiqish</button></div>`;
  }

  // TT: "юлдузчани боссам созламалар ва яна бир нималар чикяпти" — bola uchun
  // faqat yulduzlar (jami va kitoblar boʻyicha) hamda tovush.
  function starsScreen() {
    header("⭐ Yulduzlarim", "#");
    const rows = RU.books.filter((b) => units(b.n)).map((b) => {
      let st = 0, ot = 0;
      b.units.forEach((_, i) => { const p = prog(`${b.n}-${i}`); st += p.stars || 0; if (p.stars > 0) ot++; });
      st += prog(finKey(b.n)).stars || 0;
      return `<div class="yrow"><span class="ynum" style="background:${b.color}">${b.n}</span>
        <span class="yt"><b>New Round-Up · ${esc(b.level)}</b><small>${ot} / ${b.units.length} ta mavzu oʻtilgan${prog(finKey(b.n)).best ? ` · 🏆 ${prog(finKey(b.n)).best}%` : ""}</small></span>
        <span class="ys">⭐ ${st}</span></div>`;
    }).join("");
    app.innerHTML = `<div class="card result"><div class="big">⭐</div><div class="score">${totalStars()}</div>
        <p>Jami yulduzlaring. Har mashq va mavzu uchun 1–3 ta yulduz beriladi: qancha yaxshi ishlasang, shuncha koʻp.</p></div>
      <div class="card"><b>Kitoblar boʻyicha</b><div class="yrows">${rows}</div></div>
      <div class="card"><label class="set">Tovush effektlari <input type="checkbox" id="snd" ${S.sound ? "checked" : ""}></label>
        <p class="muted" style="margin:10px 0 8px">Inglizcha soʻzlar eshitilmasa, ovozni tekshiring:</p>
        <button class="btn ghost" data-say="Hello! How are you? I am fine, thank you.">🔊 Hello! How are you?</button></div>`;
    $("#snd").onchange = (e) => { S.sound = e.target.checked; save(); };
  }

  function settings() {
    if (bolaEduTest()) return starsScreen();
    header("Sozlamalar", "#");
    app.innerHTML = accountCard() + `<div class="card">
      ${api.user ? "" : `<label class="set" style="display:block"><div style="margin-bottom:6px">Ismingiz</div>
        <input class="name" id="nm" value="${esc(S.name)}" placeholder="Masalan: Ali" maxlength="30"></label>`}
      <label class="set">Tovush effektlari <input type="checkbox" id="snd" ${S.sound ? "checked" : ""}></label>
      <label class="set"><span>Hamma mavzularni ochish<br><span class="muted">Ota-ona yoki oʻqituvchi uchun</span></span><input type="checkbox" id="ula" ${S.unlockAll ? "checked" : ""}></label>
      </div>
      <div class="card"><b>Ovozni tekshirish</b><p class="muted">Inglizcha talaffuz telefonning oʻzidagi ovoz bilan oʻqiladi. Eshitilmasa, telefon sozlamalarida «Matnni nutqqa aylantirish» boʻlimida ingliz tilini yuklab oling.</p>
        <button class="btn ghost" data-say="Hello! How are you? I am fine, thank you.">🔊 Hello! How are you?</button></div>
      <div class="card"><b>Natijalar</b><p class="muted">Jami yulduzlar: ${totalStars()}. ${api.user ? "Natijalar serverda ham saqlanadi." : "Natijalar shu telefonda saqlanadi."}</p>
        <button class="link" id="reset">Natijalarni oʻchirish</button></div>
      <p class="muted" style="text-align:center">Round-Up Grammar · New Round-Up 1–6 asosida<br><small>Rasmlar: OpenMoji — openmoji.org (CC BY-SA 4.0)</small></p>`;
    if ($("#nm")) $("#nm").oninput = (e) => { S.name = e.target.value.trim(); save(); };
    if ($("#logout")) $("#logout").onclick = () => {
      const p = api.pending();
      if (p && !confirm(`${p} ta natija hali serverga yuborilmagan. Chiqsangiz, ular yoʻqoladi. Baribir chiqasizmi?`)) return;
      api.logout();
    };
    $("#snd").onchange = (e) => { S.sound = e.target.checked; save(); };
    $("#ula").onchange = (e) => { S.unlockAll = e.target.checked; save(); };
    $("#reset").onclick = () => { if (confirm("Barcha yulduz va natijalar oʻchirilsinmi?")) { S.progress = {}; S.ex = {}; S.exw = {}; S.fin = {}; save(); settings(); toast("Natijalar oʻchirildi"); } };
  }

  // ── Bosishlar (bitta umumiy tinglovchi) ─────────────
  app.addEventListener("click", (e) => {
    const t = e.target.closest("button"); if (!t) return;
    const d = t.dataset;
    if (d.say) return speak(d.say);
    if (d.go !== undefined) return (location.hash = d.go);
    if (d.pay) return payWall();
    if (d.book) { const n = +d.book; if (!units(n)) toast("Bu kitob tez orada qoʻshiladi"); return (location.hash = "#b/" + n); }
    if (d.unit) { const [n, i] = d.unit.split("/").map(Number); if (!unitOpen(n, i)) return toast("Avval oldingi mavzuni oʻting 🔒"); return (location.hash = `#u/${n}/${i}`); }
    if (d.review) { const [n, f, to] = d.review.split("/").map(Number); if (!ochiqHammasi() && !done(n, to)) return toast("Avval shu mavzularni oʻting 🔒"); return (location.hash = `#r/${n}/${f}/${to}`); }
    if (d.final) { const n = +d.final; if (!finOpen(n)) return toast(`Avval barcha mavzularni oʻting — yana ${finLeft(n)} ta qoldi 🔒`); return (location.hash = "#f/" + n); }
    if (d.letter) { const n = location.hash.split("/")[1]; return location.replace(`#d/${n}/${d.letter}`); }
    if (d.qo !== undefined) return pickOpt(+d.qk, +d.qo);
    if (d.qc !== undefined) return pageChip(+d.qk, +d.qc);
    if (d.qb !== undefined) return pageBuilt(+d.qk, +d.qb);
    if (d.opt !== undefined) return checkChoice(+d.opt);
    if (d.chip !== undefined) return chipTap(+d.chip);
    if (d.built !== undefined) return builtTap(+d.built);
    if (d.retry) { redoNow = true; return route(); }
    if (d.redo) { redoNow = true; return route(); }
  });
  $("#stars").onclick = () => (location.hash = "#s");

  // ── Marshrutlar ──────────────────────────────────────
  function route() {
    if ("speechSynthesis" in window) speechSynthesis.cancel();
    savePartial();
    if (sess && sess.fin) { clearTimeout(sess.dt); sess = null; }
    const p = location.hash.replace(/^#/, "").split("/");
    const num = (k) => parseInt(p[k], 10);
    if (RU.routes[p[0]]) return RU.routes[p[0]](p.slice(1));
    switch (p[0]) {
      case "b": return bookScreen(num(1));
      case "u": return lessonScreen(num(1), num(2));
      case "d": return dictScreen(num(1), p[2] || null);
      case "p": return startPractice(num(1), num(2), p[3] == null ? null : num(3));
      case "r": return startReview(num(1), num(2), num(3));
      case "f": return startFinal(num(1));
      case "s": return settings();
      case "k": return home(true);
      default: return home();
    }
  }
  // Hisobsiz ishlagan natijalar oʻquvchi birinchi marta kirganda uning hisobiga koʻchiriladi
  // (client_id "import-…" — qayta kirilganda server takror yozmaydi).
  function importGuest() {
    const key = api.storageKey(), mark = key + ".imported";
    if (localStorage.getItem(mark)) return;
    localStorage.setItem(mark, "1");
    let guest; try { guest = JSON.parse(localStorage.getItem("roundup.v1") || "{}"); } catch (e) { return; }
    const gp = guest.progress || {};
    if (!Object.keys(gp).length) return;
    let mine = {}; try { mine = JSON.parse(localStorage.getItem(key) || "{}"); } catch (e) {}
    mine.progress = mine.progress || {};
    for (const [k, v] of Object.entries(gp)) {
      const o = mine.progress[k] || { stars: 0, best: 0 };
      mine.progress[k] = { stars: Math.max(o.stars, v.stars || 0), best: Math.max(o.best, v.best || 0) };
      const [b, rest] = k.split("-"), u = !rest.startsWith("r") && (RU.content[+b] || [])[+rest];
      const total = u && u.tasks ? u.tasks.length : 12;
      api.queue({ client_id: "import-" + k, unit: k, score: v.best || 0, stars: v.stars || 0,
        correct: Math.round(((v.best || 0) * total) / 100), total, seconds: 0, mistakes: [], at: new Date().toISOString() });
    }
    localStorage.setItem(key, JSON.stringify(mine));
  }

  // Boshqa fayllar (auth.js, staff.js) uchun umumiy yordamchilar.
  RU.ui = { app, $, esc, header, toast, starStr, book, units, route, items, prog, fmtDate, syncPaid, loadPaid, booksGrid };
  RU.routes.pay = () => {
    header("Obuna", "#");
    app.innerHTML = `<div class="card"><h3>🔑 Bu mavzu obuna bilan ochiladi</h3>
      <p>Har kitobning dastlabki ${api.freeUnits} ta mavzusi hammaga bepul. 6 kitobning 110 ta mavzusi toʻliq — <b>«Ingliz tili darslari» obunasi</b> bilan.</p>
      <p class="muted">Obuna <b>edukidsonline.uz</b> da ota-ona hisobidan olinadi («Hisob va toʻlov» → «Ingliz tili darslari», Click orqali). Keyin farzand edukidsonline.uz dagi «English → 📘 Round Up» boʻlimida barcha mavzularni ochadi, ota-ona esa natijalarni koʻradi.</p>
      <a class="btn" href="https://edukidsonline.uz" target="_blank" rel="noopener">edukidsonline.uz ni ochish</a></div>`;
  };
  api.on((ev, data) => {
    if (ev === "sso_error") route();
    if (ev === "login" && data.role === "student") importGuest();
    if (ev === "login" || ev === "logout") { loadState(); location.hash = "#"; route(); }
    if (ev === "login" || ev === "me") syncPaid().catch(() => {});
    if (ev === "logout") caches.delete(PAID).catch(() => {});
    if (ev === "me") { const h = location.hash; if (h === "" || h === "#" || h.startsWith("#b/") || h.startsWith("#u/")) route(); }
    if (ev === "synced") { mergeProgress(data.progress); save(); const h = location.hash; if (h === "" || h === "#" || h.startsWith("#b/")) route(); }
  });
  window.addEventListener("hashchange", route);
  window.addEventListener("DOMContentLoaded", route);
  // Internetsiz ochilganda ham saqlangan pullik mavzular darhol tiklansin.
  if (api.user && (api.paid || darslik())) setTimeout(() => syncPaid().catch(() => {}), 1200);

  // ── Oflayn ishlash ───────────────────────────────────
  // Lokal API serverida (ishlab chiqish) service worker yoqilmaydi — eski fayllar keshda qolib ketmasin.
  if ("serviceWorker" in navigator && /^https?:$/.test(location.protocol) && !(api.enabled && api.base === "")) {
    navigator.serviceWorker.register("sw.js").catch(() => {});
  }
})();
