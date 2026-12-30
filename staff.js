/* Oʻqituvchi, ota-ona va administrator panellari. Maʼlumotlar serverdan olinadi. */
(function () {
  "use strict";
  const { app, $, esc, header, toast, book, fmtDate } = RU.ui;
  const api = RU.api;

  // ── Umumiy yordamchilar ──
  const LV = (s) => s == null ? "none" : s >= 90 ? "excellent" : s >= 75 ? "good" : s >= 70 ? "fair" : "weak";
  const LV_NAME = { excellent: "Aʼlo", good: "Yaxshi", fair: "Qoniqarli", weak: "Oʻzlashtirilmagan", none: "Boshlanmagan" };
  const unitTitle = (key) => {
    const [b, rest] = key.split("-"), bk = book(+b);
    if (rest.startsWith("r") && bk && +rest.slice(1) === bk.units.length - 1) return `Kitob ${b} · 🏆 yakuniy sinov`;
    if (rest.startsWith("r")) return `Kitob ${b} · takrorlash ${+rest.slice(1) + 1}-dan`;
    return `${b}.${+rest + 1} ${bk ? bk.units[+rest] : ""}`;
  };
  const ago = (iso) => {
    if (!iso) return "hali kirmagan";
    const m = Math.round((Date.now() - new Date(iso + (iso.endsWith("Z") ? "" : "Z")).getTime()) / 60000);
    if (m < 2) return "hozirgina"; if (m < 60) return `${m} daq. oldin`;
    const h = Math.round(m / 60); if (h < 24) return `${h} soat oldin`;
    const d = Math.round(h / 24); return d < 30 ? `${d} kun oldin` : fmtDate(iso);
  };
  const pct = (n, d) => (d ? Math.round((n / d) * 100) : 0);
  const bar = (p, cls = "") => `<div class="mbar ${cls}"><i style="width:${Math.max(0, Math.min(100, p))}%"></i></div>`;
  const legend = () => `<div class="legend">${["excellent", "good", "fair", "weak", "none"].map((l) => `<span><i class="lv-${l}"></i>${LV_NAME[l]}</span>`).join("")}</div>`;

  function loading(title, back) { header(title, back); app.innerHTML = `<div class="card muted" id="ld">Yuklanmoqda…</div>`;
    setTimeout(() => { const l = $("#ld"); if (l) l.textContent = "Server uygʻonmoqda — bu bir daqiqagacha choʻzilishi mumkin…"; }, 4000); }
  async function load(path, title, back) {
    loading(title, back);
    try { return await api.request("GET", path); }
    catch (e) { app.innerHTML = `<div class="card"><b>Maʼlumot olinmadi</b><p class="muted">${esc(e.message)}</p><button class="btn ghost" id="again">Qayta urinish</button></div>`;
      $("#again").onclick = () => RU.ui.route(); return null; }
  }
  function guard(...roles) {
    const u = api.user;
    if (!u) { location.hash = "#login"; return false; }
    if (!roles.includes(u.role)) { location.hash = "#"; return false; }
    return true;
  }
  // EduTest'dan kelgan sinf (kodi "ET" bilan boshlanadi): oʻquvchilar EduTest'da boshqariladi.
  const isEt = (c) => String(c.join_code || "").startsWith("ET");
  const topBar = () => api.embed ? "" : `<div class="who"><span>👤 ${esc(api.user.name)}</span><button class="link" data-go="#s">Sozlamalar</button></div>`;

  // Bir oʻquvchi xulosasi (oʻqituvchi va ota-ona sahifalarida bir xil)
  function studentReport(d, opts = {}) {
    const books = (d.books || []).map((b) => `<div class="bk"><div class="bk-h"><b>Kitob ${b.book}</b><span>${b.passed}/${b.total} mavzu · oʻzlashtirish ${b.mastery ?? 0}%</span></div>${bar(pct(b.passed, b.total))}</div>`).join("")
      || `<p class="muted">Hali birorta mashq bajarilmagan.</p>`;
    const days = d.activity || [];
    const maxM = Math.max(10, ...days.map((x) => x.minutes));
    const last14 = [...Array(14)].map((_, i) => { const dt = new Date(Date.now() - (13 - i) * 864e5).toISOString().slice(0, 10); return days.find((x) => x.date === dt) || { date: dt, minutes: 0, sessions: 0 }; });
    const weak = (d.weak || []).map((k) => `<li><span class="dot lv-${LV((d.units[k] || {}).best ?? d.units[k])}"></span>${esc(unitTitle(k))} <b>${(d.units[k] || {}).best ?? d.units[k]}%</b></li>`).join("");
    const recent = (d.recent || []).slice(0, opts.recent || 10).map((r) => `<details class="att"><summary><span class="dot lv-${LV(r.score)}"></span><span class="att-t">${esc(unitTitle(r.unit))}</span><b>${r.score}%</b><small>${ago(r.at)}</small></summary>
      <p class="muted">${r.correct}/${r.total} toʻgʻri · ${Math.max(1, Math.round(r.seconds / 60))} daqiqa</p>
      ${r.mistakes.length ? `<p class="muted" style="margin-bottom:4px">Xato qilingan savollar:</p><ul class="mist">${r.mistakes.map((m) => `<li>${esc(m)}</li>`).join("")}</ul>` : `<p class="muted">Xatosiz ✅</p>`}</details>`).join("");
    return `
      <div class="kpis">
        <div><b>${d.passed}</b><span>oʻtilgan mavzu</span></div>
        <div><b>${d.avg}%</b><span>oʻrtacha natija</span></div>
        <div><b>${d.minutes}</b><span>daqiqa mashq</span></div>
        <div><b>⭐ ${d.stars}</b><span>yulduz</span></div>
      </div>
      <div class="card"><h3>Kitoblar boʻyicha oʻzlashtirish</h3>${books}</div>
      <div class="card"><h3>Soʻnggi 14 kun faolligi</h3>
        <div class="spark">${last14.map((x) => `<i title="${x.date}: ${x.minutes} daq., ${x.sessions} mashq" style="height:${x.sessions ? Math.max(8, pct(x.minutes, maxM)) : 3}%" class="${x.sessions ? "" : "z"}"></i>`).join("")}</div>
        <p class="muted">Oxirgi faollik: ${ago(d.last)}</p></div>
      ${weak ? `<div class="card"><h3>Qayta ishlash kerak boʻlgan mavzular</h3><ul class="weak">${weak}</ul></div>` : ""}
      ${recent ? `<div class="card"><h3>Soʻnggi mashqlar</h3>${recent}</div>` : ""}`;
  }

  // ═════════════ OʻQITUVCHI ═════════════
  // Oʻqituvchi Round Up'ga kirganda — kitoblar. Tepada uch boʻlim: Kitoblar · Oʻquvchilar · Vazifalar.
  // Natijalar faqat sinf kitobi boʻyicha koʻrsatiladi: oʻquvchi boshqa kitoblarda ham ishlashi mumkin,
  // lekin oʻqituvchiga oʻzi oʻtayotgan kitob muhim. Kitob «Oʻquvchilar» boʻlimida almashtiriladi va saqlanadi.
  // EduTest ustozida «Oʻquvchilar» bu yerda yoʻq: natijalar EduTest'ning oʻzidagi «Oʻquvchilarim»
  // oynasida («Round Up» yoʻnalishi) — oʻquvchilar oynasi bitta boʻlishi kerak.
  const etTeacher = () => !!(api.user && api.user.role === "teacher" && api.user.edutest);
  const tNav = (on) => {
    const items = [["k", "📚", "Kitoblar", "#"], ["s", "👥", "Oʻquvchilar", "#t"], ["a", "📌", "Vazifalar", "#t/a"]]
      .filter(([k]) => !(k === "s" && etTeacher()));
    return `<div class="tnav" style="grid-template-columns:repeat(${items.length},1fr)">${items
      .map(([k, i, n, h]) => `<button class="${k === on ? "on" : ""}" data-go="${h}"><span>${i}</span>${n}</button>`).join("")}</div>`;
  };
  // Oʻquvchi sahifasi: EduTest ichida — EduTest'dagi «Oʻquvchilarim»da, aks holda shu yerda.
  function openStudent(s, cid, bn) {
    if (api.embed && etTeacher() && s.edutest_id) return api.toParent("open_student", { id: s.edutest_id });
    location.hash = `#ts/${s.id}/${cid}/${bn}`;
  }
  const PASS = 70;
  const T_CLASS = "roundup.t.class", T_SORT = "roundup.t.sort", T_VIEW = "roundup.t.view";
  const daysSince = (iso) => iso ? Math.floor((Date.now() - new Date(iso + (iso.endsWith("Z") ? "" : "Z")).getTime()) / 864e5) : null;

  RU.ui.teacherHome = () => {
    header("Round Up");
    const until = api.user.paid_until ? " — " + fmtDate(api.user.paid_until) + " gacha" : "";
    app.innerHTML = `${topBar()}${tNav("k")}
      ${api.paid ? `<div class="card okcard">✅ Grammatika obunasi faol${until}. Barcha 110 mavzu sizga ochiq — istalganini tartibsiz ochishingiz mumkin.</div>`
        : `<div class="card paynote">🔑 Har kitobning dastlabki ${api.freeUnits} ta mavzusi bepul. Barcha 110 mavzuni ochish uchun grammatika obunasi kerak. <button class="link" data-pay="1">Obuna olish</button></div>`}
      ${RU.ui.booksGrid(false)}`;
  };

  // Bitta oʻquvchining tanlangan kitobdagi koʻrsatkichlari (s.units: {"3-4": 85, ...}).
  function bookStats(s, bn) {
    const total = book(bn).units.length;
    const ks = Object.keys(s.units || {}).filter((k) => k.startsWith(bn + "-") && !k.includes("-r"));
    const vals = ks.map((k) => s.units[k]);
    let weak = null;
    ks.forEach((k) => { const v = s.units[k]; if (v < PASS && (!weak || v < weak.v)) weak = { i: +k.split("-")[1], v }; });
    return { total, started: vals.length, passed: vals.filter((v) => v >= PASS).length,
      avg: vals.length ? Math.round(vals.reduce((a, b) => a + b, 0) / vals.length) : null, weak };
  }

  // Sinfni tanlash (oʻqituvchida bir nechta sinf boʻlsa) va uning maʼlumotlari.
  async function teacherClass(title, nav) {
    const list = await load("/api/teacher/classes", title);
    if (!list) return null;
    if (!list.length) {
      header(title);
      app.innerHTML = `${topBar()}${tNav(nav)}<div class="card muted">${api.user.edutest
        ? "EduTest'da tasdiqlangan oʻquvchilaringiz hali yoʻq. Oʻquvchi qoʻshish — EduTest'dagi «Oʻquvchilarim» boʻlimida; ota-onasi tasdiqlagach, shu yerda paydo boʻladi."
        : "Hali sinf yoʻq."}</div>${api.user.edutest ? "" : newClassForm()}`;
      bindNewClass();
      return null;
    }
    const saved = +localStorage.getItem(T_CLASS);
    const c0 = list.find((c) => c.id === saved) || list[0];
    const d = await load(`/api/teacher/classes/${c0.id}`, title);
    if (!d) return null;
    const chips = list.length > 1 ? `<div class="chips">${list.map((c) => `<button class="${c.id === c0.id ? "on" : ""}" data-cls="${c.id}">${esc(c.name)} <small>${c.students}</small></button>`).join("")}</div>` : "";
    return { list, d, chips };
  }
  function bindClassChips() {
    app.querySelectorAll("[data-cls]").forEach((b) => (b.onclick = () => { localStorage.setItem(T_CLASS, b.dataset.cls); RU.ui.route(); }));
  }
  const newClassForm = () => `<form class="card" id="nc"><h3>Yangi sinf</h3>
    <label class="fld"><span>Nomi</span><input name="name" required maxlength="60" placeholder="masalan: 3-A yoki Juma guruhi"></label>
    <label class="fld"><span>Kitob</span><select name="book">${RU.books.map((b) => `<option value="${b.n}">Kitob ${b.n} — ${b.level}</option>`).join("")}</select></label>
    <div class="err"></div><button class="btn" type="submit">Sinf ochish</button></form>`;
  function bindNewClass() {
    const f = $("#nc"); if (!f) return;
    f.onsubmit = async (e) => {
      e.preventDefault(); const d = new FormData(f), err = f.querySelector(".err");
      try { const c = await api.request("POST", "/api/teacher/classes", { name: d.get("name").trim(), book: +d.get("book") });
        localStorage.setItem(T_CLASS, c.id); location.hash = `#tc/${c.id}`; }
      catch (x) { err.textContent = x.message; }
    };
  }

  RU.routes.t = async (p) => {
    if (!guard("teacher", "admin")) return;
    if (p[0] === "a" || etTeacher()) return teacherAssignments();
    const r = await teacherClass("Oʻquvchilar", "s");
    if (!r) return;
    const { d, chips } = r, c = d.class, bn = c.book, bk = book(bn), S = d.students;
    const sort = localStorage.getItem(T_SORT) || "name", view = localStorage.getItem(T_VIEW) || "list";
    const rows = S.map((s) => ({ s, b: bookStats(s, bn), last: s.last || s.last_seen }));
    if (sort === "low") rows.sort((x, y) => (x.b.avg ?? -1) - (y.b.avg ?? -1));
    else if (sort === "active") rows.sort((x, y) => String(y.last || "").localeCompare(String(x.last || "")));
    const started = rows.filter((x) => x.b.started), active = rows.filter((x) => { const n = daysSince(x.s.last); return n != null && n < 7; });
    const avg = started.length ? Math.round(started.reduce((a, x) => a + x.b.avg, 0) / started.length) : null;
    const passedAvg = rows.length ? Math.round(rows.reduce((a, x) => a + x.b.passed, 0) / rows.length * 10) / 10 : 0;
    header("Oʻquvchilar");
    const list = rows.map(({ s, b, last }) => {
      const idle = daysSince(s.last);
      return `<button class="stu" data-go="#ts/${s.id}/${c.id}/${bn}">
        <div class="stu-h"><b>${esc(s.name)}</b><span class="pill lv-${LV(b.avg)}">${b.avg == null ? "—" : b.avg + "%"}</span></div>
        <div class="stu-bar">${bar(pct(b.passed, b.total))}<small>${b.passed}/${b.total} mavzu</small></div>
        <div class="stu-f"><small>🕒 ${ago(last)}</small>
          ${b.weak ? `<small class="warn">Qiyin: ${b.weak.i + 1}. ${esc(bk.units[b.weak.i])} — ${b.weak.v}%</small>` : ""}
          ${!b.started ? `<small class="warn">Kitob ${bn} boʻyicha hali mashq qilmagan</small>` : idle != null && idle >= 7 ? `<small class="warn">⏰ ${idle} kundan beri mashq yoʻq</small>` : ""}</div>
      </button>`;
    }).join("");
    const keys = bk.units.map((_, i) => `${bn}-${i}`);
    const matrix = `<div class="card tight">${legend()}
      <div class="mx-wrap"><table class="mx"><thead><tr><th class="st">Oʻquvchi</th>${keys.map((k, i) => `<th title="${esc(bk.units[i])}">${i + 1}</th>`).join("")}</tr></thead>
      <tbody>${rows.map(({ s }) => `<tr><td class="st" data-go="#ts/${s.id}/${c.id}/${bn}">${esc(s.name)}</td>${keys.map((k, i) => { const v = s.units[k];
        return `<td class="lv-${LV(v)}" title="${esc(s.name)} — ${esc(bk.units[i])}: ${v == null ? "boshlanmagan" : v + "%"}">${v == null ? "" : v}</td>`; }).join("")}</tr>`).join("")}
      <tr class="avg"><td class="st">Oʻrtacha</td>${keys.map((k) => { const vs = S.map((s) => s.units[k]).filter((v) => v != null);
        const a = vs.length ? Math.round(vs.reduce((x, y) => x + y, 0) / vs.length) : null; return `<td class="lv-${LV(a)}">${a ?? ""}</td>`; }).join("")}</tr></tbody></table></div>
      <p class="muted" style="margin:6px 4px 0">Raqam ustiga bosib turing — mavzu nomi chiqadi.</p></div>`;
    const hard = keys.map((k, i) => { const vs = S.map((s) => s.units[k]).filter((v) => v != null); return { i, n: vs.length, a: vs.length ? vs.reduce((x, y) => x + y, 0) / vs.length : null }; })
      .filter((x) => x.n && x.a < 75).sort((x, y) => x.a - y.a).slice(0, 5);
    app.innerHTML = `${topBar()}${tNav("s")}${chips}
      <div class="card bookpick"><div class="muted">Natijalar shu kitob boʻyicha:</div>
        <div class="chips">${RU.books.map((b) => `<button class="${b.n === bn ? "on" : ""}" data-bk="${b.n}" style="${b.n === bn ? `background:${b.color};border-color:${b.color}` : ""}">Kitob ${b.n}</button>`).join("")}</div></div>
      ${S.length ? `<div class="kpis">
        <div><b>${S.length}</b><span>oʻquvchi</span></div>
        <div><b>${active.length}</b><span>shu hafta faol</span></div>
        <div><b>${avg == null ? "—" : avg + "%"}</b><span>oʻrtacha natija</span></div>
        <div><b>${passedAvg}</b><span>oʻrtacha oʻtilgan mavzu (${bk.units.length} tadan)</span></div></div>
      <div class="tools"><div class="chips sm">${[["name", "Ism"], ["low", "Past natija"], ["active", "Oxirgi faollik"]].map(([k, n]) => `<button class="${k === sort ? "on" : ""}" data-sort="${k}">${n}</button>`).join("")}</div>
        <div class="chips sm">${[["list", "Roʻyxat"], ["mx", "Jadval"]].map(([k, n]) => `<button class="${k === view ? "on" : ""}" data-view="${k}">${n}</button>`).join("")}</div></div>
      ${view === "mx" ? matrix : `<div class="stus">${list}</div>`}
      ${hard.length ? `<div class="card"><h3>Sinf uchun qiyin mavzular</h3><ul class="weak">${hard.map((x) => `<li><span class="dot lv-${LV(x.a)}"></span>${x.i + 1}. ${esc(bk.units[x.i])} <b>${Math.round(x.a)}%</b> <small>(${x.n} oʻquvchi)</small></li>`).join("")}</ul></div>` : ""}`
      : `<div class="card muted">Sinfda hali oʻquvchi yoʻq.</div>`}
      ${isEt(c) ? `<p class="muted" style="margin:10px 4px">Oʻquvchilar roʻyxati EduTest'dagi «Oʻquvchilarim» boʻlimidan olinadi (ota-onasi tasdiqlaganlar).</p>`
        : `<button class="btn ghost" data-go="#tc/${c.id}/s">⚙️ Sinfni boshqarish: oʻquvchi qoʻshish, kod, PIN</button>`}`;
    bindClassChips();
    app.querySelectorAll("[data-sort]").forEach((b) => (b.onclick = () => { localStorage.setItem(T_SORT, b.dataset.sort); RU.ui.route(); }));
    app.querySelectorAll("[data-view]").forEach((b) => (b.onclick = () => { localStorage.setItem(T_VIEW, b.dataset.view); RU.ui.route(); }));
    app.querySelectorAll("td[data-go]").forEach((el) => (el.onclick = () => (location.hash = el.dataset.go)));
    app.querySelectorAll("[data-bk]").forEach((b) => (b.onclick = async () => {
      if (+b.dataset.bk === bn) return;
      try { await api.request("PATCH", `/api/teacher/classes/${c.id}`, { name: c.name, book: +b.dataset.bk }); RU.ui.route(); }
      catch (x) { toast(x.message); }
    }));
  };

  async function teacherAssignments() {
    const r = await teacherClass("Vazifalar", "a");
    if (!r) return;
    const { d, chips } = r, c = d.class, S = d.students;
    header("Vazifalar");
    app.innerHTML = `${topBar()}${tNav("a")}${chips}
      ${etTeacher() ? `<div class="card paynote">👥 Oʻquvchilar natijalari — asosiy menyudagi <b>«Oʻquvchilarim»</b> boʻlimida, <b>Round Up</b> yoʻnalishida.${api.embed ? ` <button class="link" id="toStu">Ochish</button>` : ""}</div>` : ""}
      <button class="btn" data-go="#ta/${c.id}">➕ Yangi vazifa</button>
      ${d.assignments.length ? d.assignments.map((a) => {
        const st = Object.values(a.status), full = st.filter((x) => x.complete).length;
        const late = a.due && new Date(a.due) < new Date();
        return `<details class="card asg-card"><summary><div><b>${esc(a.title)}</b><small>${a.units.length} mavzu · oʻtish ${a.min_score}%${a.due ? ` · muddat ${fmtDate(a.due)}${late ? " (tugagan)" : ""}` : ""}</small></div>
          <span class="pill ${full === S.length && S.length ? "lv-excellent" : ""}">${full}/${S.length}</span></summary>
          <p class="muted">${a.units.map((k) => esc(unitTitle(k))).join(" · ")}</p>
          <table class="tbl"><tbody>${S.map((s) => { const x = a.status[s.id] || { done: 0, total: a.units.length };
            return `<tr data-stu="${s.id}" data-bn="${a.units[0].split("-")[0]}"><td>${esc(s.name)}</td><td style="width:45%">${x.done}/${x.total}${bar(pct(x.done, x.total), x.complete ? "ok" : "")}</td></tr>`; }).join("")}</tbody></table>
          <button class="link danger" data-del-asg="${a.id}">Vazifani oʻchirish</button></details>`; }).join("")
        : `<div class="card muted">Hali vazifa berilmagan. Mavzularni tanlab, muddat bilan vazifa bering — oʻquvchi uni Round Up boʻlimida koʻradi.</div>`}`;
    bindClassChips();
    if ($("#toStu")) $("#toStu").onclick = () => api.toParent("open_children");
    app.querySelectorAll("tr[data-stu]").forEach((el) => (el.onclick = () =>
      openStudent(S.find((x) => x.id === +el.dataset.stu), c.id, +el.dataset.bn)));
    app.querySelectorAll("[data-del-asg]").forEach((b) => (b.onclick = async () => {
      if (!confirm("Vazifa oʻchirilsinmi?")) return;
      await api.request("DELETE", `/api/teacher/assignments/${b.dataset.delAsg}`); toast("Vazifa oʻchirildi"); RU.ui.route();
    }));
  }

  RU.routes.tc = async (p) => {
    if (!guard("teacher", "admin")) return;
    const cid = +p[0], tab = p[1] || "s";
    const d = await load(`/api/teacher/classes/${cid}`, "Sinf", "#t");
    if (!d) return;
    const c = d.class, bk = book(c.book), S = d.students;
    header(c.name, "#t");
    const tabs = [["s", "Oʻquvchilar"], ["m", "Natijalar jadvali"], ["a", "Vazifalar"], ["x", "Sozlamalar"]];
    let body = "";
    if (tab === "s") {
      body = `${isEt(c) ? `<div class="card paynote">Bu sinf EduTest bilan bogʻlangan: oʻquvchi qoʻshish yoki chiqarish EduTest'dagi «Oʻquvchilarim» boʻlimida. Roʻyxat har safar shu boʻlim ochilganda yangilanadi.</div>`
        : `<div class="card codecard"><div><span class="muted">Sinf kodi</span><b>${esc(c.join_code)}</b></div><p class="muted">Oʻquvchi «Roʻyxatdan oʻtish → Oʻquvchi» boʻlimida shu kodni kiritadi.</p></div>`}
        ${S.length ? `<div class="card tight"><table class="tbl"><thead><tr><th>Oʻquvchi</th><th>Kitob ${c.book}</th><th>Oʻrtacha</th><th>Faollik</th></tr></thead><tbody>
          ${S.map((s) => { const b = (s.books || []).find((x) => x.book === c.book) || { passed: 0, total: bk.units.length };
            return `<tr data-go="#ts/${s.id}/${cid}/${c.book}"><td><b>${esc(s.name)}</b><small>${s.login.startsWith("et.") ? "EduTest" : esc(s.login)}</small></td>
              <td>${b.passed}/${b.total}${bar(pct(b.passed, b.total))}</td><td><span class="pill lv-${LV(s.started ? s.avg : null)}">${s.started ? s.avg + "%" : "—"}</span></td>
              <td><small>${ago(s.last || s.last_seen)}</small></td></tr>`; }).join("")}</tbody></table></div>`
          : `<div class="card muted">Sinfda hali oʻquvchi yoʻq.</div>`}
        ${isEt(c) ? "" : `<form class="card" id="ns"><h3>Oʻquvchilarni qoʻshish</h3>
          <label class="fld"><span>Har bir qatorga bitta ism-familiya</span><textarea name="names" rows="5" placeholder="Ali Karimov&#10;Madina Rustamova"></textarea></label>
          <div class="err"></div><button class="btn" type="submit">Login va PIN yaratish</button></form>`}`;
    } else if (tab === "m") {
      const keys = bk.units.map((_, i) => `${c.book}-${i}`);
      body = `<div class="card tight"><p class="muted" style="margin:4px 4px 8px">Kitob ${c.book}: har bir katakda oʻquvchining shu mavzudagi eng yaxshi natijasi. Ustun ustiga bosib mavzu nomini koʻring.</p>
        ${legend()}
        <div class="mx-wrap"><table class="mx"><thead><tr><th class="st">Oʻquvchi</th>${keys.map((k, i) => `<th title="${esc(bk.units[i])}">${i + 1}</th>`).join("")}<th>%</th></tr></thead>
        <tbody>${S.map((s) => `<tr><td class="st" data-go="#ts/${s.id}/${cid}/${c.book}">${esc(s.name)}</td>${keys.map((k, i) => { const v = s.units[k];
          return `<td class="lv-${LV(v)}" title="${esc(s.name)} — ${esc(bk.units[i])}: ${v == null ? "boshlanmagan" : v + "%"}">${v == null ? "" : v}</td>`; }).join("")}
          <td><b>${(s.books.find((x) => x.book === c.book) || {}).mastery ?? 0}</b></td></tr>`).join("")}
        <tr class="avg"><td class="st">Sinf oʻrtachasi</td>${keys.map((k) => { const vs = S.map((s) => s.units[k]).filter((v) => v != null);
          const a = vs.length ? Math.round(vs.reduce((x, y) => x + y, 0) / vs.length) : null; return `<td class="lv-${LV(a)}">${a ?? ""}</td>`; }).join("")}<td></td></tr></tbody></table></div></div>
        <div class="card"><h3>Sinf uchun eng qiyin mavzular</h3>${(() => {
          const rows = keys.map((k, i) => { const vs = S.map((s) => s.units[k]).filter((v) => v != null); return { i, n: vs.length, a: vs.length ? vs.reduce((x, y) => x + y, 0) / vs.length : null }; })
            .filter((r) => r.n).sort((x, y) => x.a - y.a).slice(0, 5);
          return rows.length ? `<ul class="weak">${rows.map((r) => `<li><span class="dot lv-${LV(r.a)}"></span>${r.i + 1}. ${esc(bk.units[r.i])} <b>${Math.round(r.a)}%</b> <small>(${r.n} oʻquvchi)</small></li>`).join("")}</ul>` : `<p class="muted">Hali natija yoʻq.</p>`;
        })()}</div>`;
    } else if (tab === "a") {
      body = `<button class="btn" data-go="#ta/${cid}">➕ Yangi vazifa</button>
        ${d.assignments.length ? d.assignments.map((a) => {
          const st = Object.values(a.status), full = st.filter((x) => x.complete).length;
          return `<details class="card asg-card"><summary><div><b>${esc(a.title)}</b><small>${a.units.length} mavzu · min ${a.min_score}%${a.due ? " · muddat " + fmtDate(a.due) : ""}</small></div>
            <span class="pill ${full === S.length && S.length ? "lv-excellent" : ""}">${full}/${S.length}</span></summary>
            <p class="muted">${a.units.map((k) => esc(unitTitle(k))).join(" · ")}</p>
            <table class="tbl"><tbody>${S.map((s) => { const x = a.status[s.id] || { done: 0, total: a.units.length };
              return `<tr><td>${esc(s.name)}</td><td style="width:45%">${x.done}/${x.total}${bar(pct(x.done, x.total), x.complete ? "ok" : "")}</td></tr>`; }).join("")}</tbody></table>
            <button class="link danger" data-del-asg="${a.id}">Vazifani oʻchirish</button></details>`; }).join("")
          : `<div class="card muted">Hali vazifa berilmagan.</div>`}`;
    } else {
      body = `<form class="card" id="ec"><h3>Sinf maʼlumotlari</h3>
        <label class="fld"><span>Nomi</span><input name="name" value="${esc(c.name)}" required maxlength="60"></label>
        <label class="fld"><span>Asosiy kitob</span><select name="book">${RU.books.map((b) => `<option value="${b.n}" ${b.n === c.book ? "selected" : ""}>Kitob ${b.n} — ${b.level}</option>`).join("")}</select></label>
        <div class="err"></div><button class="btn" type="submit">Saqlash</button></form>
        ${isEt(c) ? "" : `<div class="card"><h3>Sinfni oʻchirish</h3><p class="muted">Sinf va uning vazifalari oʻchiriladi. Oʻquvchi hisoblari va natijalari saqlanib qoladi.</p>
        <button class="btn ghost danger" id="dc">Sinfni oʻchirish</button></div>`}`;
    }
    app.innerHTML = `<div class="tabs">${tabs.map(([k, n]) => `<button class="${k === tab ? "on" : ""}" data-go="#tc/${cid}/${k}">${n}</button>`).join("")}</div>${body}`;
    app.querySelectorAll("tr[data-go], td[data-go]").forEach((el) => (el.onclick = () => (location.hash = el.dataset.go)));
    const ns = $("#ns");
    if (ns) ns.onsubmit = async (e) => {
      e.preventDefault(); const err = ns.querySelector(".err");
      const names = ns.names.value.split("\n").map((x) => x.trim()).filter(Boolean);
      if (!names.length) return (err.textContent = "Kamida bitta ism kiriting");
      try { const r = await api.request("POST", `/api/teacher/classes/${cid}/students`, { names }); showCredentials(c, r.created, cid); }
      catch (x) { err.textContent = x.message; }
    };
    const ec = $("#ec");
    if (ec) ec.onsubmit = async (e) => { e.preventDefault(); const err = ec.querySelector(".err");
      try { await api.request("PATCH", `/api/teacher/classes/${cid}`, { name: ec.name.value.trim(), book: +ec.book.value }); toast("Saqlandi ✅"); location.hash = `#tc/${cid}`; }
      catch (x) { err.textContent = x.message; } };
    const dc = $("#dc");
    if (dc) dc.onclick = async () => { if (!confirm(`«${c.name}» sinfi oʻchirilsinmi?`)) return;
      await api.request("DELETE", `/api/teacher/classes/${cid}`); toast("Sinf oʻchirildi"); location.hash = "#t"; };
    app.querySelectorAll("[data-del-asg]").forEach((b) => (b.onclick = async () => {
      if (!confirm("Vazifa oʻchirilsinmi?")) return;
      await api.request("DELETE", `/api/teacher/assignments/${b.dataset.delAsg}`); toast("Vazifa oʻchirildi"); RU.ui.route();
    }));
  };

  // Yangi oʻquvchilar login/PIN lari — bir marta koʻrsatiladi, chop etish mumkin.
  function showCredentials(c, list, cid) {
    header("Login va PIN lar", `#tc/${cid}`);
    app.innerHTML = `<div class="card"><b>✅ ${list.length} ta oʻquvchi qoʻshildi</b>
      <p class="muted">Bu maʼlumotlar <b>faqat hozir</b> koʻrsatiladi. Chop eting yoki yozib oling. PIN unutilsa, oʻquvchi sahifasida yangisini berasiz.</p>
      <button class="btn ghost" onclick="window.print()">🖨️ Chop etish</button></div>
      <div class="cards-print">${list.map((s) => `<div class="cred"><div class="cred-h">Round-Up Grammar · ${esc(c.name)}</div><b>${esc(s.name)}</b>
        <div>Login: <code>${esc(s.login)}</code></div><div>PIN: <code>${esc(s.pin)}</code></div>
        <div class="muted">Ota-ona kodi: <code>${esc(s.parent_code)}</code></div><div class="muted">${esc(location.origin + location.pathname)}</div></div>`).join("")}</div>
      <button class="btn" data-go="#tc/${cid}">Sinfga qaytish</button>`;
  }

  // Bitta oʻquvchi — oʻqituvchi kuzatayotgan kitob boʻyicha: har mavzu natijasi, shu kitobdagi soʻnggi mashqlar.
  RU.routes.ts = async (p) => {
    if (!guard("teacher", "admin")) return;
    const sid = +p[0], cid = p[1] ? +p[1] : null;
    let bn = +p[2] || null;
    const back = "#t";
    const d = await load(`/api/teacher/students/${sid}${bn ? `?book=${bn}` : ""}`, "Oʻquvchi", back);
    if (!d) return;
    bn = bn || ((d.books || [])[0] || {}).book || 1;
    const bk = book(bn), keys = bk.units.map((_, i) => `${bn}-${i}`);
    const U = (k) => d.units[k] || null;
    const done = keys.filter((k) => U(k)), passed = done.filter((k) => U(k).best >= PASS);
    const avg = done.length ? Math.round(done.reduce((a, k) => a + U(k).best, 0) / done.length) : null;
    const tries = done.reduce((a, k) => a + U(k).tries, 0), mins = done.reduce((a, k) => a + (U(k).minutes || 0), 0);
    header(d.name, back);
    const days = d.activity || [], maxM = Math.max(10, ...days.map((x) => x.minutes));
    const last14 = [...Array(14)].map((_, i) => { const dt = new Date(Date.now() - (13 - i) * 864e5).toISOString().slice(0, 10); return days.find((x) => x.date === dt) || { date: dt, minutes: 0, sessions: 0 }; });
    const others = (d.books || []).filter((b) => b.book !== bn);
    const recent = (d.recent || []).slice(0, 15).map((r) => `<details class="att"><summary><span class="dot lv-${LV(r.score)}"></span><span class="att-t">${esc(unitTitle(r.unit))}</span><b>${r.score}%</b><small>${ago(r.at)}</small></summary>
      <p class="muted">${r.correct}/${r.total} toʻgʻri · ${Math.max(1, Math.round(r.seconds / 60))} daqiqa</p>
      ${r.mistakes.length ? `<p class="muted" style="margin-bottom:4px">Xato qilingan savollar:</p><ul class="mist">${r.mistakes.map((m) => `<li>${esc(m)}</li>`).join("")}</ul>` : `<p class="muted">Xatosiz ✅</p>`}</details>`).join("");
    app.innerHTML = `<div class="card who2"><div><b>${esc(d.name)}</b><small>${d.login.startsWith("et.") ? "EduTest oʻquvchisi" : `login: ${esc(d.login)} · ota-ona kodi: <code>${esc(d.parent_code || "")}</code>`} · oxirgi faollik: ${ago(d.last || d.last_seen)}</small></div></div>
      <div class="chips bkchips">${RU.books.map((b) => `<button class="${b.n === bn ? "on" : ""}" data-go="#ts/${sid}/${cid || ""}/${b.n}" style="${b.n === bn ? `background:${b.color};border-color:${b.color}` : ""}">Kitob ${b.n}</button>`).join("")}</div>
      <div class="kpis">
        <div><b>${passed.length}/${keys.length}</b><span>oʻtilgan mavzu</span></div>
        <div><b>${avg == null ? "—" : avg + "%"}</b><span>oʻrtacha natija</span></div>
        <div><b>${tries}</b><span>urinish</span></div>
        <div><b>${mins}</b><span>daqiqa mashq</span></div></div>
      <div class="card tight"><h3 style="margin:6px 6px 8px">Kitob ${bn} mavzulari</h3>
        <div class="ulines">${keys.map((k, i) => { const u = U(k);
          return `<div class="uline ${u ? "" : "none"}"><span class="dot lv-${LV(u ? u.best : null)}"></span><span class="t">${i + 1}. ${esc(bk.units[i])}</span>
            ${u ? `<small>${u.tries} marta</small><b>${u.best}%</b>` : `<small>boshlanmagan</small>`}</div>`; }).join("")}</div>${legend()}</div>
      ${recent ? `<div class="card"><h3>Kitob ${bn}: soʻnggi mashqlar</h3>${recent}</div>` : `<div class="card muted">Kitob ${bn} boʻyicha hali mashq qilmagan.</div>`}
      <div class="card"><h3>Soʻnggi 14 kun faolligi</h3>
        <div class="spark">${last14.map((x) => `<i title="${x.date}: ${x.minutes} daq., ${x.sessions} mashq" style="height:${x.sessions ? Math.max(8, pct(x.minutes, maxM)) : 3}%" class="${x.sessions ? "" : "z"}"></i>`).join("")}</div>
        <p class="muted">Barcha kitoblar boʻyicha.</p></div>
      ${others.length ? `<details class="card"><summary><b>Boshqa kitoblar</b> <small class="muted">(${others.length} ta)</small></summary>
        ${others.map((b) => `<div class="bk"><div class="bk-h"><b>Kitob ${b.book}</b><span>${b.passed}/${b.total} mavzu · oʻrtacha ${b.avg}%</span></div>${bar(pct(b.passed, b.total))}</div>`).join("")}</details>` : ""}
      ${d.login.startsWith("et.") ? "" : `<div class="card"><h3>Hisob</h3><button class="btn ghost" id="rp">🔑 Yangi PIN berish</button>
      ${cid ? `<button class="link danger" id="rm">Sinfdan chiqarish</button>` : ""}</div>`}`;
    if ($("#rp")) $("#rp").onclick = async () => { if (!confirm(`${d.name} uchun yangi PIN yaratilsinmi? Eskisi ishlamay qoladi.`)) return;
      const r = await api.request("POST", `/api/teacher/students/${sid}/reset-pin`); alert(`${d.name}\nLogin: ${r.login}\nYangi PIN: ${r.pin}`); };
    if ($("#rm")) $("#rm").onclick = async () => { if (!confirm(`${d.name} sinfdan chiqarilsinmi?`)) return;
      await api.request("DELETE", `/api/teacher/classes/${cid}/students/${sid}`); toast("Chiqarildi"); location.hash = back; };
  };

  RU.routes.ta = async (p) => {
    if (!guard("teacher", "admin")) return;
    const cid = +p[0];
    const d = await load(`/api/teacher/classes/${cid}`, "Yangi vazifa", "#t/a");
    if (!d) return;
    header("Yangi vazifa", "#t/a");
    let bn = d.class.book;
    const draw = () => {
      const bk = book(bn), us = RU.content[bn] || [];
      $("#ul").innerHTML = bk.units.map((t, i) => `<label class="chk"><input type="checkbox" name="u" value="${bn}-${i}"><span><b>${i + 1}. ${esc(t)}</b><small>${esc((us[i] || {}).uz || "")}${i >= api.freeUnits ? " · 🔑 obuna bilan" : " · bepul"}</small></span></label>`).join("");
    };
    const due = new Date(Date.now() + 7 * 864e5).toISOString().slice(0, 10);
    app.innerHTML = `<form class="card" id="fa">
      <label class="fld"><span>Vazifa nomi</span><input name="title" required maxlength="100" placeholder="masalan: 1-hafta: artikllar va koʻplik"></label>
      <div class="row"><label class="fld"><span>Muddat</span><input type="date" name="due" value="${due}"></label>
      <label class="fld"><span>Oʻtish bali</span><select name="min">${[70, 75, 80, 90].map((v) => `<option ${v === 70 ? "selected" : ""}>${v}</option>`).join("")}</select></label></div>
      <label class="fld"><span>Kitob</span><select id="bk">${RU.books.map((b) => `<option value="${b.n}" ${b.n === bn ? "selected" : ""}>Kitob ${b.n}</option>`).join("")}</select></label>
      <div class="muted" style="margin:6px 0">Mavzularni belgilang:</div><div id="ul" class="ulist"></div>
      <div class="err"></div><button class="btn" type="submit">Vazifa berish</button></form>`;
    draw();
    $("#bk").onchange = (e) => { bn = +e.target.value; draw(); };
    $("#fa").onsubmit = async (e) => {
      e.preventDefault(); const f = e.target, err = f.querySelector(".err");
      const units = [...f.querySelectorAll("input[name=u]:checked")].map((x) => x.value);
      if (!units.length) return (err.textContent = "Kamida bitta mavzuni belgilang");
      try {
        await api.request("POST", `/api/teacher/classes/${cid}/assignments`, { title: f.title.value.trim(), units,
          due: f.due.value ? f.due.value + "T23:59:00" : null, min_score: +f.min.value });
        toast("Vazifa berildi ✅"); location.hash = "#t/a";
      } catch (x) { err.textContent = x.message; }
    };
  };

  // ═════════════ OTA-ONA ═════════════
  RU.routes.pa = async (p) => {
    if (!guard("parent")) return;
    const kids = await load("/api/parent/children", "Ota-ona paneli");
    if (!kids) return;
    header("Ota-ona paneli");
    const sel = kids.find((k) => k.id === +p[0]) || kids[0];
    const addForm = `<form class="card" id="lk"><h3>${kids.length ? "Yana farzand qoʻshish" : "Farzandingizni ulang"}</h3>
      <p class="muted">Farzandingiz ilovasida: ⚙️ Sozlamalar → «Ota-ona kodi» (8 belgi). Kodni oʻqituvchidan ham olsangiz boʻladi.</p>
      <label class="fld"><span>Ota-ona kodi</span><input name="code" required maxlength="12" style="text-transform:uppercase"></label>
      <div class="err"></div><button class="btn" type="submit">Ulash</button></form>`;
    const viaEdutest = !!api.user.edutest;
    if (!sel) {
      if (viaEdutest) { app.innerHTML = `<div class="card"><b>Farzand topilmadi</b><p class="muted">EduTest'dagi «Farzandlarim» boʻlimida farzand qoʻshing — u bu yerda oʻzi paydo boʻladi.</p>
        <button class="btn" id="kids">Farzandlarim boʻlimiga oʻtish</button></div>`; $("#kids").onclick = () => api.toParent("open_children"); return; }
      app.innerHTML = topBar() + addForm; return bindLink();
    }
    const payCard = api.paid ? `<div class="card paynote" style="background:#effaf4;border-color:var(--ok)">✅ Grammatika obunasi faol${api.user.paid_until ? " — " + fmtDate(api.user.paid_until) + " gacha" : ""}. Barcha 110 mavzu ochiq.</div>`
      : `<div class="card paynote"><b>🔑 Hozir har kitobning ${api.freeUnits} ta mavzusi bepul.</b><br>6 kitob, 110 mavzuning hammasini ochish uchun grammatika obunasi kerak.
         ${api.embed ? `<button class="btn" id="buy" style="margin-top:10px">Obunani ochish</button>` : `<a class="btn" href="https://edukidsonline.uz" target="_blank" rel="noopener" style="margin-top:10px">edukidsonline.uz da ochish</a>`}</div>`;
    const asg = (sel.assignments || []);
    app.innerHTML = `${topBar()}
      ${kids.length > 1 ? `<div class="tabs">${kids.map((k) => `<button class="${k.id === sel.id ? "on" : ""}" data-go="#pa/${k.id}">${esc(k.name.split(" ")[0])}</button>`).join("")}</div>` : ""}
      <div class="card who2"><div><b>${esc(sel.name)}</b><small>Oxirgi faollik: ${ago(sel.last || sel.last_seen)}</small></div></div>
      ${payCard}
      <div class="card verdict lv-${LV(sel.started ? sel.avg : null)}-soft"><b>Umumiy oʻzlashtirish darajasi: ${LV_NAME[LV(sel.started ? sel.avg : null)]}</b>
        <p>${sel.started ? `${sel.passed} ta mavzu oʻtilgan, oʻrtacha natija ${sel.avg}%. ${sel.weak.length ? `${sel.weak.length} ta mavzuni takrorlash tavsiya etiladi.` : "Qiynalgan mavzu yoʻq."}` : "Farzandingiz hali mashq bajarmagan."}</p></div>
      ${asg.length ? `<div class="card"><h3>Oʻqituvchi bergan vazifalar</h3>${asg.map((a) => `<div class="bk"><div class="bk-h"><b>${esc(a.title)}</b><span>${a.done}/${a.total}${a.due ? " · " + fmtDate(a.due) : ""}</span></div>${bar(pct(a.done, a.total), a.complete ? "ok" : "")}</div>`).join("")}</div>` : ""}
      ${studentReport(sel)}
      ${viaEdutest ? "" : addForm + `<button class="link danger" id="ul" style="display:block;margin:10px auto">${esc(sel.name.split(" ")[0])} ni roʻyxatdan olib tashlash</button>`}`;
    if ($("#buy")) $("#buy").onclick = () => api.toParent("open_billing");
    if (viaEdutest) return;
    bindLink();
    $("#ul").onclick = async () => { if (!confirm("Farzand roʻyxatdan olib tashlansinmi? Natijalari oʻchmaydi.")) return;
      await api.request("DELETE", `/api/parent/children/${sel.id}`); location.hash = "#pa"; RU.ui.route(); };
  };
  function bindLink() {
    $("#lk").onsubmit = async (e) => { e.preventDefault(); const err = e.target.querySelector(".err");
      try { const r = await api.request("POST", "/api/parent/children", { parent_code: e.target.code.value.trim().toUpperCase() });
        toast(`${r.child.name} ulandi ✅`); location.hash = `#pa/${r.child.id}`; RU.ui.route(); }
      catch (x) { err.textContent = x.message; } };
  }

  // ═════════════ ADMINISTRATOR ═════════════
  // Kontent statistikasi — bevosita ilovadagi materiallardan (content/bookN.js) hisoblanadi.
  function contentStats() {
    return RU.books.map((b) => {
      const us = RU.content[b.n] || [];
      const st = { book: b, units: us.length, tasks: 0, c: 0, w: 0, o: 0, blocks: 0, tables: 0, examples: 0, tips: 0, words: 0, list: [] };
      us.forEach((u, i) => {
        const t = { c: 0, w: 0, o: 0 };
        const T = u.tasks || [];
        T.forEach((x) => { t[x[0]] = (t[x[0]] || 0) + 1; });
        const L = u.lesson || [];
        const ex = L.filter((x) => x.ex).reduce((a, x) => a + (Array.isArray(x.ex) ? x.ex.length : 1), 0);
        st.tasks += T.length; st.c += t.c; st.w += t.w; st.o += t.o; st.blocks += L.length;
        st.tables += L.filter((x) => x.table).length; st.tips += L.filter((x) => x.tip).length; st.examples += ex;
        st.words += (u.words || []).length;
        st.list.push({ i, title: b.units[i], uz: u.uz, tasks: T.length, t, blocks: L.length, ex, words: (u.words || []).length });
      });
      return st;
    });
  }

  RU.routes.ad = async (p) => {
    if (!guard("admin")) return;
    const tab = p[0] || "o";
    const d = await load("/api/admin/overview", "Administrator");
    if (!d) return;
    await RU.ui.syncPaid().catch(() => {});   // kontent statistikasi pullik mavzularni ham hisoblasin
    header("Administrator");
    const n = (r) => d.counts[r] || 0;
    const tabs = [["o", "Umumiy"], ["c", "Kontent"], ["t", "Oʻqituvchilar"]];
    const cs = contentStats();
    const tot = cs.reduce((a, x) => ({ units: a.units + x.units, tasks: a.tasks + x.tasks, words: a.words + x.words, examples: a.examples + x.examples }), { units: 0, tasks: 0, words: 0, examples: 0 });
    let body = "";
    if (tab === "o") {
      const last30 = [...Array(30)].map((_, i) => { const dt = new Date(Date.now() - (29 - i) * 864e5).toISOString().slice(0, 10);
        return (d.daily || []).find((x) => x.date === dt) || { date: dt, attempts: 0, students: 0 }; });
      const maxA = Math.max(5, ...last30.map((x) => x.attempts));
      body = `
        <div class="kpis">
          <div><b>${n("student")}</b><span>oʻquvchi</span></div>
          <div><b>${d.paid_students}</b><span>obunachi oʻquvchi</span></div>
          <div><b>${n("parent")}</b><span>ota-ona</span></div>
          <div><b>${d.active_students_week}</b><span>faol (7 kun)</span></div>
          <div><b>${d.attempts}</b><span>jami mashq</span></div>
          <div><b>${d.attempts_month}</b><span>mashq (30 kun)</span></div>
          <div><b>${d.minutes}</b><span>daqiqa mashq</span></div>
          <div><b>${d.via_edutest}</b><span>EduTest orqali kirgan</span></div>
        </div>
        <div class="card"><h3>Soʻnggi 30 kun: kunlik mashqlar</h3>
          <div class="spark tall">${last30.map((x) => `<i title="${x.date}: ${x.attempts} mashq, ${x.students} oʻquvchi" style="height:${x.attempts ? Math.max(6, pct(x.attempts, maxA)) : 3}%" class="${x.attempts ? "" : "z"}"></i>`).join("")}</div>
          <p class="muted">Ustun ustiga bosing/olib boring — sana, mashq va oʻquvchilar soni.</p></div>
        <div class="card tight"><h3 style="margin:6px">Kitoblar boʻyicha</h3><table class="tbl"><thead><tr><th>Kitob</th><th>Oʻquvchi</th><th>Oʻtilgan mavzu</th><th>Oʻrtacha</th></tr></thead><tbody>
          ${RU.books.map((b) => { const x = (d.by_book || []).find((y) => y.book === b.n) || { students: 0, passed: 0, avg: null };
            return `<tr><td><b>Kitob ${b.n}</b><small>${b.level}</small></td><td>${x.students}</td><td>${x.passed}</td><td><span class="pill lv-${LV(x.avg)}">${x.avg == null ? "—" : x.avg + "%"}</span></td></tr>`; }).join("")}
        </tbody></table></div>
        <div class="card"><h3>Eng qiyin mavzular (barcha oʻquvchilar)</h3>${(d.hardest || []).length
          ? `<ul class="weak">${d.hardest.map((h) => `<li><span class="dot lv-${LV(h.avg)}"></span>${esc(unitTitle(h.unit))} <b>${h.avg}%</b> <small>(${h.students})</small></li>`).join("")}</ul>`
          : `<p class="muted">Kamida 2 oʻquvchi ishlagan mavzular paydo boʻlganda koʻrinadi.</p>`}</div>
        <div class="card"><h3>Soʻnggi mashqlar</h3>${(d.recent || []).length
          ? `<ul class="weak">${d.recent.map((r) => `<li><span class="dot lv-${LV(r.score)}"></span><span class="att-t">${esc(r.name)} — ${esc(unitTitle(r.unit))}</span><b>${r.score}%</b><small style="margin-left:8px">${ago(r.at)}</small></li>`).join("")}</ul>`
          : `<p class="muted">Hali mashq bajarilmagan.</p>`}</div>`;
    } else if (tab === "c") {
      const open = +p[1] || 0;
      body = `
        <div class="kpis">
          <div><b>6</b><span>kitob</span></div><div><b>${tot.units}</b><span>mavzu (dars)</span></div>
          <div><b>${tot.tasks}</b><span>mashq</span></div><div><b>${tot.examples}</b><span>misol</span></div>
        </div>
        <div class="card tight"><table class="tbl"><thead><tr><th>Kitob</th><th>Mavzu</th><th>Mashq</th><th>Turlari</th></tr></thead><tbody>
          ${cs.map((x) => `<tr data-go="#ad/c/${x.book.n}"><td><b>Kitob ${x.book.n}</b><small>${x.book.level}</small></td><td>${x.units}</td><td>${x.tasks}</td>
            <td><small>tanlash ${x.c} · yozish ${x.w} · tartib ${x.o}</small></td></tr>`).join("")}
        </tbody></table></div>
        <p class="muted" style="margin:0 4px 10px">Bepul: har kitobning dastlabki ${api.freeUnits} ta mavzusi (${6 * api.freeUnits} ta). Qolgan ${tot.units - 6 * api.freeUnits} ta — grammatika obunasi bilan.</p>
        ${open ? (() => { const x = cs[open - 1];
          return `<div class="card tight"><h3 style="margin:6px">Kitob ${open} — ${x.units} mavzu</h3><table class="tbl"><thead><tr><th>Mavzu</th><th>Mashq</th><th>Dars</th><th></th></tr></thead><tbody>
            ${x.list.map((u) => `<tr><td><b>${u.i + 1}. ${esc(u.title)}</b><small>${esc(u.uz)}${u.i < api.freeUnits ? " · <b>bepul</b>" : ""}</small></td>
              <td>${u.tasks}<small>${u.t.c}/${u.t.w}/${u.t.o}</small></td><td>${u.blocks}<small>${u.ex} misol</small></td>
              <td><button class="link" data-go="#u/${open}/${u.i}">Koʻrish</button></td></tr>`).join("")}
          </tbody></table><p class="muted" style="margin:6px">Mashq ustunida: tanlash / yozish / soʻz tartibi.</p></div>`; })()
          : `<p class="muted" style="margin:0 4px">Mavzular roʻyxati va har darsni koʻrish uchun kitob qatoriga bosing.</p>`}`;
    } else {
      body = `<div class="card tight"><table class="tbl"><thead><tr><th>Oʻqituvchi</th><th>Sinf</th><th>Oʻquvchi</th><th></th></tr></thead><tbody>
      ${d.teachers.map((t) => `<tr><td><b>${esc(t.name)}</b><small>${esc(t.login)} · ${ago(t.last_seen)}</small></td><td>${t.classes}</td><td>${t.students}</td>
        <td><button class="link ${t.active ? "danger" : ""}" data-act="${t.id}" data-on="${t.active ? 0 : 1}">${t.active ? "Bloklash" : "Faollashtirish"}</button></td></tr>`).join("") || `<tr><td colspan="4" class="muted">Hali oʻqituvchi yoʻq</td></tr>`}
      </tbody></table></div>
      <button class="btn ghost" data-go="#t">Oʻqituvchi paneli (oʻz sinflarim)</button>`;
    }
    app.innerHTML = `${api.embed ? "" : topBar()}<div class="tabs">${tabs.map(([k, nm]) => `<button class="${k === tab ? "on" : ""}" data-go="#ad/${k}">${nm}</button>`).join("")}</div>
      <button class="btn" style="margin:0 0 14px" data-go="#k">📖 Darslarni ochish — 6 kitob, oʻquvchi koʻrinishida</button>${body}`;
    app.querySelectorAll("tr[data-go]").forEach((el) => (el.onclick = () => (location.hash = el.dataset.go)));
    app.querySelectorAll("[data-act]").forEach((b) => (b.onclick = async () => {
      await api.request("PATCH", `/api/admin/users/${b.dataset.act}`, { is_active: b.dataset.on === "1" }); RU.ui.route();
    }));
  };
})();
