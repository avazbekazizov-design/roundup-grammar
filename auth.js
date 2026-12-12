/* Kirish, roʻyxatdan oʻtish va PIN/parolni oʻzgartirish ekranlari. */
(function () {
  "use strict";
  const { app, $, esc, header, toast } = RU.ui;
  const api = RU.api;

  // Formani yuborish: tugmani bloklab, server javobini kutish (Render uygʻonishi ~1 daqiqa).
  async function submit(form, fn) {
    const btn = form.querySelector("button[type=submit]"), err = form.querySelector(".err");
    const label = btn.textContent;
    btn.disabled = true; err.textContent = "";
    const slow = setTimeout(() => (btn.textContent = "Server uygʻonmoqda, kuting…"), 4000);
    btn.textContent = "Kuting…";
    try { await fn(new FormData(form)); }
    catch (e) { err.textContent = e.message; }
    finally { clearTimeout(slow); btn.disabled = false; btn.textContent = label; }
  }
  const field = (name, label, attrs = "") =>
    `<label class="fld"><span>${label}</span><input name="${name}" ${attrs} autocomplete="off" autocapitalize="off" spellcheck="false"></label>`;

  RU.routes.w = () => {
    header("Round-Up Grammar");
    app.innerHTML = `
      <div class="welcome">
        <img src="icons/icon-192.png" alt="" width="88" height="88">
        <h2>Ingliz tili grammatikasi</h2>
        <p class="muted">New Round-Up 1–6 asosida: darslar, avtomatik tekshiriladigan mashqlar, oʻqituvchi va ota-ona uchun natijalar.</p>
      </div>
      <button class="btn" data-go="#login">Kirish</button>
      <button class="btn ghost" data-go="#reg">Roʻyxatdan oʻtish</button>
      <button class="link" id="guest" style="display:block;margin:16px auto">Hisobsiz davom etish (natijalar faqat shu telefonda)</button>`;
    $("#guest").onclick = () => { api.setGuest(); location.hash = "#"; RU.ui.route(); };
  };

  RU.routes.login = () => {
    header("Kirish", "#");
    app.innerHTML = `<form class="card" id="f">
      ${field("login", "Login", 'required placeholder="masalan: ali.k"')}
      ${field("secret", "Parol yoki PIN", 'type="password" required')}
      <div class="err"></div>
      <button class="btn" type="submit">Kirish</button>
      <p class="muted" style="margin-top:14px">Oʻquvchi va ota-onalar bu yerda emas, <b>edukidsonline.uz</b> orqali kiradi («English → 📘 Round Up» boʻlimi). Bu sahifa — administrator va oldin yaratilgan hisoblar uchun.</p>
    </form>`;
    $("#f").onsubmit = (e) => { e.preventDefault(); submit(e.target, async (d) => {
      const u = await api.login(d.get("login").trim(), d.get("secret"));
      toast(`Xush kelibsiz, ${u.name.split(" ")[0]}!`);
    }); };
  };

  RU.routes.reg = (p) => {
    const kind = p[0];
    if (!kind) {
      header("Roʻyxatdan oʻtish", "#");
      app.innerHTML = `<p class="muted" style="margin:2px 2px 12px">Kim sifatida roʻyxatdan oʻtasiz?</p>
        <button class="role-btn" data-go="#reg/student"><span>🧒</span><b>Oʻquvchi</b><small>Oʻqituvchi bergan sinf kodi kerak</small></button>
        <button class="role-btn" data-go="#reg/teacher"><span>👩‍🏫</span><b>Oʻqituvchi</b><small>Sinf ochib, oʻquvchilar natijasini kuzatish</small></button>
        <button class="role-btn" data-go="#reg/parent"><span>👨‍👩‍👦</span><b>Ota-ona</b><small>Farzandingiz oʻzlashtirishini koʻrish</small></button>`;
      return;
    }
    const titles = { student: "Oʻquvchi", teacher: "Oʻqituvchi", parent: "Ota-ona" };
    if (!titles[kind]) return (location.hash = "#reg");
    header(titles[kind] + " — roʻyxatdan oʻtish", "#reg");
    const student = kind === "student";
    app.innerHTML = `<form class="card" id="f">
      ${student ? field("class_code", "Sinf kodi", 'required maxlength="10" style="text-transform:uppercase" placeholder="masalan: K7M2QX"') : ""}
      ${field("full_name", "Ism va familiya", 'required maxlength="80"')}
      ${field("login", "Login (lotin harflari, raqam, nuqta)", 'required pattern="[a-zA-Z0-9][a-zA-Z0-9._]{2,29}" placeholder="masalan: ali.karimov"')}
      ${student ? field("pin", "PIN — 4 ta raqam", 'required type="password" inputmode="numeric" pattern="\\d{4}" maxlength="4"')
                : field("password", "Parol (kamida 6 belgi)", 'required type="password" minlength="6"')}
      ${student ? field("pin2", "PIN ni takrorlang", 'required type="password" inputmode="numeric" maxlength="4"')
                : field("password2", "Parolni takrorlang", 'required type="password"')}
      <div class="err"></div>
      <button class="btn" type="submit">Roʻyxatdan oʻtish</button>
    </form>`;
    $("#f").onsubmit = (e) => { e.preventDefault(); submit(e.target, async (d) => {
      const body = { full_name: d.get("full_name").trim(), login: d.get("login").trim().toLowerCase() };
      if (student) {
        if (d.get("pin") !== d.get("pin2")) throw new Error("PIN lar bir xil emas");
        Object.assign(body, { pin: d.get("pin"), class_code: d.get("class_code").trim().toUpperCase() });
      } else {
        if (d.get("password") !== d.get("password2")) throw new Error("Parollar bir xil emas");
        body.password = d.get("password");
      }
      await api.register(kind, body);
      toast("Hisob yaratildi ✅");
    }); };
  };

  RU.routes.pin = () => {
    const u = api.user; if (!u) return (location.hash = "#login");
    const st = u.role === "student", w = st ? "PIN" : "Parol";
    header(`${w}ni oʻzgartirish`, "#s");
    const attrs = st ? 'type="password" inputmode="numeric" maxlength="4" required' : 'type="password" required';
    app.innerHTML = `<form class="card" id="f">
      ${field("old", `Hozirgi ${w}`, attrs)}${field("new", `Yangi ${w}`, attrs)}${field("new2", `Yangi ${w}ni takrorlang`, attrs)}
      <div class="err"></div><button class="btn" type="submit">Saqlash</button></form>`;
    $("#f").onsubmit = (e) => { e.preventDefault(); submit(e.target, async (d) => {
      if (d.get("new") !== d.get("new2")) throw new Error(`Yangi ${w} bir xil emas`);
      await api.request("POST", "/api/me/secret", { old: d.get("old"), new: d.get("new") });
      toast(`${w} oʻzgartirildi ✅`); location.hash = "#s";
    }); };
  };
})();
