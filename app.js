/* Stackview: a vertical cover-flow for Pinterest boards.
   Up/down moves through pins in the current topic; left/right changes topic. */
(function () {
  const $ = (id) => document.getElementById(id);
  const stage = $("stage"), stageWrap = $("stageWrap");
  const track = $("topicsTrack");
  const els = {
    connect: $("connectBtn"), account: $("account"), chip: $("modeChip"),
    like: $("likeBtn"), prev: $("prevBtn"), next: $("nextBtn"), open: $("openBtn"),
    more: $("moreBtn"), menu: $("menu"), menuPin: $("menuOpenPin"), menuLink: $("menuOpenLink"), logout: $("menuLogout"),
    sheet: $("sheet"), sheetBoard: $("sheetBoard"), sheetTitle: $("sheetTitle"), sheetDesc: $("sheetDesc"),
    sheetPin: $("sheetPin"), sheetClose: $("sheetClose"),
    setup: $("setup"), setupClose: $("setupClose"), setupNote: $("setupNote"), redirect: $("redirectUri"),
    scrubTrack: $("scrubTrack"), scrubThumb: $("scrubThumb"), scrubCount: $("scrubCount"),
    hint: $("hint"), toast: $("toast"),
  };

  const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const WINDOW = 8; // cards rendered on each side of the focused one

  const state = {
    mode: "demo",           // "demo" | "live"
    status: { configured: false, connected: false },
    topics: [],
    t: 0,                   // current topic index
    pos: 0, target: 0,      // float position in the current topic
    cards: new Map(),       // pin index -> element
    raf: 0,
    switching: false,
    likes: loadLikes(),
  };

  // ---------- storage ----------
  function loadLikes() {
    try { return new Set(JSON.parse(localStorage.getItem("stackview-likes") || "[]")); }
    catch { return new Set(); }
  }
  function saveLikes() {
    try { localStorage.setItem("stackview-likes", JSON.stringify([...state.likes])); } catch {}
  }

  // ---------- helpers ----------
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const topic = () => state.topics[state.t];
  const pins = () => (topic() ? topic().pins : []);
  const focusIndex = () => clamp(Math.round(state.pos), 0, Math.max(0, pins().length - 1));
  const currentPin = () => pins()[focusIndex()];

  let toastTimer;
  function toast(msg) {
    els.toast.textContent = msg;
    els.toast.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => (els.toast.hidden = true), 2600);
  }

  function hideHint() { els.hint.classList.add("gone"); }

  // ---------- topic rail ----------
  function renderTopics() {
    track.innerHTML = "";
    let lastGroup = null;
    state.topics.forEach((tp, i) => {
      if (tp.group && tp.group !== lastGroup) {
        const lbl = document.createElement("span");
        lbl.className = "topic-group";
        lbl.textContent = tp.group;
        track.appendChild(lbl);
      }
      lastGroup = tp.group;
      const b = document.createElement("button");
      b.className = "topic";
      b.type = "button";
      b.textContent = tp.name;
      b.addEventListener("click", () => { if (i !== state.t) switchTopic(i - state.t); });
      track.appendChild(b);
    });
    updateTopicRail();
  }

  // ---------- board list dropdown ----------
  (function boardsMenu() {
    const btn = document.getElementById("boardsBtn"), menu = document.getElementById("boardsMenu");
    if (!btn || !menu) return;
    function close() { menu.hidden = true; btn.setAttribute("aria-expanded", "false"); }
    function open() {
      menu.innerHTML = "";
      state.topics.forEach((tp, i) => {
        const it = document.createElement("button");
        it.type = "button"; it.className = "c1-board-item" + (i === state.t ? " on" : "");
        it.setAttribute("role", "menuitem");
        const name = document.createElement("span"); name.textContent = tp.name;
        const n = document.createElement("b"); n.textContent = String((tp.pins || []).length).padStart(3, "0");
        it.append(name, n);
        it.addEventListener("click", (e) => { e.stopPropagation(); close(); if (i !== state.t) switchTopic(i - state.t); });
        menu.appendChild(it);
      });
      menu.hidden = false; btn.setAttribute("aria-expanded", "true");
      const cur = menu.querySelector(".on"); (cur || menu.firstChild) && (cur || menu.firstChild).focus({ preventScroll: true });
    }
    btn.addEventListener("click", (e) => { e.stopPropagation(); menu.hidden ? open() : close(); });
    btn.addEventListener("pointerdown", (e) => e.stopPropagation());
    menu.addEventListener("pointerdown", (e) => e.stopPropagation());
    document.addEventListener("click", (e) => { if (!menu.hidden && !menu.contains(e.target) && e.target !== btn) close(); });
    window.addEventListener("keydown", (e) => { if (e.key === "Escape" && !menu.hidden) { close(); btn.focus(); } }, true);
  })();

  function updateTopicRail() {
    const buttons = track.querySelectorAll(".topic");
    [...buttons].forEach((b, i) => {
      b.classList.toggle("active", i === state.t);
      b.setAttribute("aria-current", i === state.t ? "true" : "false");
    });
    const active = buttons[state.t];
    if (!active) return;
    const center = track.parentElement.clientWidth / 2;
    const x = center - (active.offsetLeft + active.offsetWidth / 2);
    track.style.transform = `translateX(${x}px)`;
  }

  // ---------- cards ----------
  // Pinterest images go through our own server (/img) so Safari treats them as same-site.
  const viaServer = location.protocol.startsWith("http");
  function proxied(url) {
    return viaServer && /^https:\/\/i\.pinimg\.com\//.test(url || "") ? "/img?u=" + encodeURIComponent(url) : url;
  }
  function imageFor(pin) {
    if (!pin.image && pin._paint) pin.image = pin._paint();
    return proxied(pin.image);
  }

  function makeCard(pin, i) {
    const el = document.createElement("div");
    el.className = "card";
    el.dataset.index = i;
    const img = document.createElement("img");
    img.alt = pin.title || "Find";
    img.decoding = "async";
    img.draggable = false;
    img.referrerPolicy = "no-referrer";
    img.src = imageFor(pin);
    img.onerror = () => { el.style.background = pin.color || "#e6e4df"; img.remove(); };
    el.appendChild(img);

    const shade = document.createElement("div");
    shade.className = "shade";
    el.appendChild(shade);

    const cap = document.createElement("div");
    cap.className = "caption";
    const title = pin.title || pin.description || "";
    if (!title) cap.hidden = true; // many saved pins have no title; show just the image
    cap.innerHTML = `<p class="caption-title"></p><p class="caption-board"></p>`;
    cap.firstChild.textContent = title;
    cap.lastChild.textContent = pin.board || topic().name;
    el.appendChild(cap);

    if (state.likes.has(pin.id)) addLikedDot(el);
    el._shade = shade;
    el._cap = cap;
    return el;
  }

  function addLikedDot(el) {
    if (el.querySelector(".liked-dot")) return;
    const d = document.createElement("span");
    d.className = "liked-dot";
    d.innerHTML = '<svg viewBox="0 0 24 24"><path d="M12 20.3s-7.6-4.6-9.3-9.4C1.6 7.6 3.7 4.4 7 4.4c2 0 3.6 1.1 5 2.9 1.4-1.8 3-2.9 5-2.9 3.3 0 5.4 3.2 4.3 6.5-1.7 4.8-9.3 9.4-9.3 9.4z"/></svg>';
    el.appendChild(d);
  }

  function clearCards() {
    state.cards.forEach((el) => el.remove());
    state.cards.clear();
    stage.querySelectorAll(".empty").forEach((n) => n.remove());
  }

  function layout() {
    const list = pins();
    if (!list.length) {
      if (!stage.querySelector(".empty")) {
        const e = document.createElement("div");
        e.className = "empty";
        const tp = topic();
        e.innerHTML = tp && tp.loading
          ? "<div><h3>Loading pins…</h3><p>Fetching this board from Pinterest.</p></div>"
          : "<div><h3>No finds here yet</h3><p>New finds show up here once they are added to C1.</p></div>";
        stage.appendChild(e);
      }
      updateScrubber();
      return;
    }
    stage.querySelectorAll(".empty").forEach((n) => n.remove());

    const S = stage.clientHeight, W = stage.clientWidth;
    // phones: a smaller focused card so the stack and the page around it keep their proportions
    const phone = W < 600;
    const Hc = S * (phone ? 0.6 : 0.6);
    const cw = Math.min(phone ? W * 0.72 : W - 96, Hc * 0.86, 560);
    const lo = Math.max(0, Math.floor(state.pos) - WINDOW);
    const hi = Math.min(list.length - 1, Math.ceil(state.pos) + WINDOW);

    // remove cards out of range
    state.cards.forEach((el, i) => {
      if (i < lo || i > hi) { el.remove(); state.cards.delete(i); }
    });

    for (let i = lo; i <= hi; i++) {
      const pin = list[i];
      let el = state.cards.get(i);
      if (!el) { el = makeCard(pin, i); state.cards.set(i, el); stage.appendChild(el); }

      const hw = clamp((pin.height || 800) / (pin.width || 600), 0.9, 1.4);
      const h = Math.min(cw * hw, Hc);
      const d = i - state.pos, a = Math.abs(d), s = Math.sign(d);
      const near = Math.min(a, 1), far = Math.max(a - 1, 0);

      // lift the whole stack a little: the strips below the focused card reach further than the ones above
      const y = S * 0.015 + s * (near * (Hc * 0.46) + far * Hc * 0.15 * (1 - Math.min(far, 10) * 0.05));
      const z = -near * 400 - far * 110;
      const rx = -s * near * 38;
      const sc = 1 - near * 0.04 - far * 0.025;
      const op = a > WINDOW - 2 ? clamp(1 - (a - (WINDOW - 2)) / 2, 0, 1) : 1;

      el.style.width = cw + "px";
      el.style.height = h + "px";
      el.style.transform =
        `translate(-50%, -50%) perspective(1500px) translate3d(0, ${y.toFixed(1)}px, ${z.toFixed(1)}px) rotateX(${rx.toFixed(2)}deg) scale(${sc.toFixed(3)})`;
      el.style.opacity = op * (1 - near * 0.11);
      // cards peeking above and below: a soft blur so the focused card stays the hero
      el.style.filter = a < 0.02 ? "" : `blur(${(near * 0.16 + far * 0.06).toFixed(2)}px)`;
      el.style.zIndex = String(1000 - Math.round(a * 20));
      el._shade.style.opacity = clamp(near * 0.18 + far * 0.1, 0, 0.75);
      el._cap.style.opacity = clamp(1 - a * 2.5, 0, 1);
      el.classList.toggle("focus", a < 0.5);
    }
    updateScrubber();
    updateSide(cw, S, W);
  }

  // ---------- side topic (the big orange word left of the card) ----------
  const sideEl = document.getElementById("sideTopic");
  function updateSide(cw, S, W) {
    if (!sideEl) return;
    const pin = currentPin();
    const txt = pin ? (pin.topic || (pin.board || "").replace(/[^\p{L}\p{N}\s&]/gu, "").trim()) : "";
    const gap = (W - cw) / 2;
    const vert = W < 600 || gap < 80;
    sideEl.classList.toggle("vert", vert);
    sideEl.style.top = (S / 2 + S * 0.015) + "px";
    if (vert) { sideEl.style.width = ""; sideEl.style.left = Math.max(6, gap / 2 - 7) + "px"; }
    else { sideEl.style.left = "18px"; sideEl.style.width = Math.max(60, gap - 30) + "px"; }
    if (txt !== sideEl.dataset.t) {
      sideEl.dataset.t = txt;
      sideEl.classList.remove("in");
      clearTimeout(sideEl._t);
      sideEl._t = setTimeout(() => { sideEl.textContent = txt; if (txt) sideEl.classList.add("in"); }, 160);
    }
  }

  // ---------- animation ----------
  function tick() {
    const diff = state.target - state.pos;
    if (reduceMotion || Math.abs(diff) < 0.0008) {
      state.pos = state.target;
      layout();
      state.raf = 0;
      afterSettle();
      return;
    }
    state.pos += diff * 0.16;
    layout();
    state.raf = requestAnimationFrame(tick);
  }
  function kick() { if (!state.raf) state.raf = requestAnimationFrame(tick); maybeLoadMore(); }

  function goTo(index) {
    const n = pins().length;
    if (!n) return;
    state.target = clamp(index, 0, n - 1);
    hideHint();
    closeSheet();
    kick();
  }

  let lastFocus = -1;
  function afterSettle() {
    const i = focusIndex();
    if (i === lastFocus) return;
    lastFocus = i;
    updateControls();
  }

  // ---------- scrubber ----------
  function updateScrubber() {
    const n = pins().length;
    const trackH = els.scrubTrack.clientHeight;
    const frac = n > 1 ? state.pos / (n - 1) : 0;
    els.scrubThumb.style.top = (14 + clamp(frac, 0, 1) * (trackH - 28)) + "px";
    const more = topic() && topic().bookmark ? "+" : "";
    els.scrubCount.textContent = n ? `${focusIndex() + 1} / ${n}${more}` : "0 / 0";
  }

  function scrubTo(clientY) {
    const r = els.scrubTrack.getBoundingClientRect();
    const frac = clamp((clientY - r.top - 14) / (r.height - 28), 0, 1);
    goTo(Math.round(frac * (pins().length - 1)));
  }
  els.scrubTrack.addEventListener("pointerdown", (e) => {
    e.stopPropagation();
    els.scrubTrack.setPointerCapture(e.pointerId);
    scrubTo(e.clientY);
    const move = (ev) => scrubTo(ev.clientY);
    const up = () => { els.scrubTrack.removeEventListener("pointermove", move); els.scrubTrack.removeEventListener("pointerup", up); };
    els.scrubTrack.addEventListener("pointermove", move);
    els.scrubTrack.addEventListener("pointerup", up);
  });

  // ---------- topic switching ----------
  function switchTopic(dir) {
    if (state.switching || state.topics.length < 2) return;
    const next = (state.t + dir + state.topics.length) % state.topics.length;
    state.switching = true;
    hideHint();
    closeSheet();
    topic().saved = state.target;

    const out = dir > 0 ? "leave-left" : "leave-right";
    const inn = dir > 0 ? "enter-right" : "enter-left";
    const finish = () => {
      stage.classList.remove(out);
      clearCards();
      state.t = next;
      recordView(topic());
      state.pos = state.target = topic().saved || 0;
      lastFocus = -1;
      updateTopicRail();
      ensureLoaded(topic());
      // lay the new board out while it's invisible and parked off to the side, then slide it in on the next frames
      stage.classList.add(inn);
      layout();
      afterSettle();
      void stage.offsetWidth;
      requestAnimationFrame(() => requestAnimationFrame(() => {
        stage.classList.remove(inn);
        setTimeout(() => (state.switching = false), 260);
      }));
    };
    if (reduceMotion) { finish(); return; }
    stage.classList.add(out);
    setTimeout(finish, 280);
  }

  // ---------- input: wheel / trackpad ----------
  let snapTimer, hAcc = 0, hLockUntil = 0, hLockStart = 0;
  stageWrap.addEventListener("wheel", (e) => {
    e.preventDefault();
    const now = performance.now();
    const ax = Math.abs(e.deltaX), ay = Math.abs(e.deltaY);

    if (ax > ay * 1.2) {
      if (now < hLockUntil && now - hLockStart < 1200) { hLockUntil = now + 220; return; }
      hAcc += e.deltaX;
      if (Math.abs(hAcc) > 70) {
        switchTopic(hAcc > 0 ? 1 : -1);
        hAcc = 0; hLockStart = now; hLockUntil = now + 450;
      }
      return;
    }
    hAcc = 0;
    if (!pins().length) return;
    const notch = e.deltaMode === 1 || (ay >= 60 && Number.isInteger(e.deltaY) && ax === 0);
    if (notch) {
      goTo(Math.round(state.target) + Math.sign(e.deltaY));
      return;
    }
    state.target = clamp(state.target + e.deltaY * 0.0042, 0, pins().length - 1);
    hideHint(); closeSheet(); kick();
    clearTimeout(snapTimer);
    snapTimer = setTimeout(() => goTo(Math.round(state.target)), 110);
  }, { passive: false });

  // ---------- input: pointer drag ----------
  let drag = null;
  stageWrap.addEventListener("pointerdown", (e) => {
    if (e.button !== 0) return;
    drag = {
      id: e.pointerId, x: e.clientX, y: e.clientY, axis: null,
      start: state.target, t: performance.now(), lastY: e.clientY, lastT: performance.now(), v: 0,
      card: e.target.closest(".card"),
    };
    stageWrap.setPointerCapture(e.pointerId);
  });
  stageWrap.addEventListener("pointermove", (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
    if (!drag.axis && Math.hypot(dx, dy) > 8) {
      drag.axis = Math.abs(dx) > Math.abs(dy) ? "x" : "y";
      stageWrap.classList.add("dragging");
      hideHint(); closeSheet();
    }
    const unit = stage.clientHeight * 0.62 * 0.36;
    if (drag.axis === "y" && pins().length) {
      state.target = clamp(drag.start - dy / unit, -0.4, pins().length - 0.6);
      state.pos = state.target;
      const now = performance.now();
      const dt = Math.max(1, now - drag.lastT);
      drag.v = 0.7 * drag.v + 0.3 * (-(e.clientY - drag.lastY) / unit / dt);
      drag.lastY = e.clientY; drag.lastT = now;
      layout();
    } else if (drag.axis === "x") {
      stage.style.transition = "none";
      stage.style.transform = `translate3d(${(dx * 0.35).toFixed(1)}px, 0, 0)`;
      stage.style.opacity = String(1 - Math.min(Math.abs(dx) / 600, 0.5));
    }
  });
  const endDrag = (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    const d = drag;
    drag = null;
    stageWrap.classList.remove("dragging");
    if (d.axis === "y") {
      goTo(Math.round(state.target + d.v * 220));
    } else if (d.axis === "x") {
      const dx = e.clientX - d.x;
      stage.style.transition = ""; stage.style.transform = ""; stage.style.opacity = "";
      if (Math.abs(dx) > 60) switchTopic(dx < 0 ? 1 : -1);
    } else if (d.card) {
      const i = Number(d.card.dataset.index);
      if (i === focusIndex()) openDetail(i); else goTo(i);
    }
  };
  stageWrap.addEventListener("pointerup", endDrag);
  stageWrap.addEventListener("pointercancel", endDrag);

  // ---------- input: keyboard ----------
  window.addEventListener("keydown", (e) => {
    if (e.target.closest && e.target.closest("input, textarea")) return;
    if (detailEl && !V.open) { if (e.key === "Escape") closeDetail(); return; }
    if (V.open) {
      const c = { x: innerWidth / 2, y: innerHeight / 2 };
      if (e.key === "Escape") closeViewer();
      else if (e.key === "+" || e.key === "=") zoomAt(c.x, c.y, V.s * 1.4);
      else if (e.key === "-") { zoomAt(c.x, c.y, V.s / 1.4); clearTimeout(wheelSettle); wheelSettle = setTimeout(settleZoom, 600); }
      e.preventDefault();
      return;
    }
    switch (e.key) {
      case "ArrowDown": case "j": e.preventDefault(); goTo(Math.round(state.target) + 1); break;
      case "ArrowUp": case "k": e.preventDefault(); goTo(Math.round(state.target) - 1); break;
      case "ArrowRight": e.preventDefault(); switchTopic(1); break;
      case "ArrowLeft": e.preventDefault(); switchTopic(-1); break;
      case "Enter": case " ": if (e.target === document.body) { e.preventDefault(); openFocused(); } break;
      case "i": toggleSheet(); break;
      case "l": toggleLike(); break;
      case "Escape": closeSheet(); closeMenu(); els.setup.hidden = true; break;
    }
  });

  // ---------- controls ----------
  function updateControls() {
    const pin = currentPin();
    const liked = pin && state.likes.has(pin.id);
    els.like.classList.toggle("liked", !!liked);
    els.like.setAttribute("aria-pressed", liked ? "true" : "false");
    setMenuLink(els.menuPin, pin && pin.url);
    if (pin) els.menuPin.textContent = openLabel(pin);
    setMenuLink(els.menuLink, pin && pin.link);
    els.logout.hidden = state.mode !== "live";
    if (!els.sheet.hidden) fillSheet();
  }
  function setMenuLink(a, href) {
    if (href) { a.href = href; a.removeAttribute("aria-disabled"); }
    else { a.href = "#"; a.setAttribute("aria-disabled", "true"); }
  }

  function toggleLike() {
    const pin = currentPin();
    if (!pin) return;
    if (state.likes.has(pin.id)) {
      state.likes.delete(pin.id);
      const el = state.cards.get(focusIndex());
      el && el.querySelector(".liked-dot") && el.querySelector(".liked-dot").remove();
    } else {
      state.likes.add(pin.id);
      const el = state.cards.get(focusIndex());
      el && addLikedDot(el);
      els.like.classList.remove("pop"); void els.like.offsetWidth; els.like.classList.add("pop");
    }
    saveLikes();
    lastFocus = -1; afterSettle();
  }

  els.like.addEventListener("click", toggleLike);
  els.prev.addEventListener("click", () => goTo(Math.round(state.target) - 1));
  els.next.addEventListener("click", () => goTo(Math.round(state.target) + 1));
  els.open.addEventListener("click", toggleSheet);

  function closeMenu() { els.menu.hidden = true; els.more.setAttribute("aria-expanded", "false"); }
  els.more.addEventListener("click", (e) => {
    e.stopPropagation();
    els.menu.hidden = !els.menu.hidden;
    els.more.setAttribute("aria-expanded", String(!els.menu.hidden));
  });
  document.addEventListener("click", (e) => { if (!e.target.closest(".more-wrap")) closeMenu(); });
  els.logout.addEventListener("click", () => { location.href = "/auth/logout"; });

  function openLabel(pin) {
    return /instagram\.com/.test(pin.url || "") ? "Open on Instagram" : "Open link";
  }
  const GO_ARROW = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4.5 11.5l7-7M6 4.5h5.5V10" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  function setGo(a, pin) { a.textContent = openLabel(pin); a.insertAdjacentHTML("beforeend", GO_ARROW); }

  // ---------- details sheet ----------
  function fillSheet() {
    const pin = currentPin();
    if (!pin) return;
    els.sheetBoard.textContent = pin.board || topic().name;
    els.sheetTitle.textContent = pin.title || "Untitled find";
    els.sheetDesc.textContent = pin.description || pin.kind || "No note on this find.";
    setGo(els.sheetPin, pin);
    if (pin.url) { els.sheetPin.href = pin.url; els.sheetPin.hidden = false; }
    else els.sheetPin.hidden = true;
  }
  function toggleSheet() {
    if (els.sheet.hidden) { fillSheet(); els.sheet.hidden = false; }
    else closeSheet();
  }
  function closeSheet() { els.sheet.hidden = true; }
  els.sheetClose.addEventListener("click", closeSheet);

  // ---------- zoom viewer ----------
  // Opens from the card's on-screen rectangle, fits the image to the window,
  // zooms around the pointer and pans; closing flies the image back to its card.
  const V = {
    root: $("viewer"), img: $("viewerImg"), backdrop: $("viewerBackdrop"),
    info: $("viewerInfo"), desc: $("viewerDesc"), pinLink: $("viewerPin"), srcLink: $("viewerSource"),
    zoom: $("viewerZoom"), close: $("viewerClose"),
    open: false, card: null, fit: null, s: 1, tx: 0, ty: 0, pointers: new Map(), gesture: null,
  };
  const MAX_ZOOM = 6;
  const MIN_ZOOM = 0.3;     // you can pinch below 100% ...
  const CLOSE_BELOW = 0.75; // ... and letting go under 75% sends the image back to the stack

  function fullSize(url) {
    return url && /i\.pinimg\.com\/\d+x\//.test(url) ? url.replace(/i\.pinimg\.com\/\d+x\//, "i.pinimg.com/originals/") : url;
  }

  function computeFit(ratioHW) {
    // leave room for the close bar above and the description + links below
    const W = V.root.clientWidth, H = V.root.clientHeight;
    const top = 64, below = 96;
    const maxW = W - 48, maxH = H - top - below;
    let w = maxW, h = w * ratioHW;
    if (h > maxH) { h = maxH; w = h / ratioHW; }
    return { x: (W - w) / 2, y: top + (maxH - h) / 2, w, h };
  }

  function placeInfo() {
    V.info.style.top = (V.fit.y + V.fit.h + 14) + "px";
  }

  function applyView() {
    V.img.style.transform = `translate(${V.tx}px, ${V.ty}px) scale(${V.s})`;
    V.zoom.textContent = Math.round(V.s * 100) + "%";
    V.img.classList.toggle("zoomed", V.s > 1.01);
    V.info.classList.toggle("away", V.s > 1.01 || V.s < 0.97); // keep text out of the way while zooming
    // the dark background fades as you pinch the image smaller
    V.backdrop.style.opacity = V.s < 1 ? String(clamp((V.s - MIN_ZOOM) / (1 - MIN_ZOOM), 0.15, 1)) : "";
  }

  // after a pinch or wheel-zoom ends: small enough -> back to the stack; slightly under 100% -> spring back
  function settleZoom() {
    if (!V.open) return;
    if (V.s < CLOSE_BELOW) { closeViewer(); return; }
    if (V.s < 1) {
      V.img.classList.add("animating");
      V.s = 1; clampPan(); applyView();
      setTimeout(() => V.img.classList.remove("animating"), 400);
    }
  }
  let wheelSettle;

  // transform that makes the fitted image sit exactly over a screen rectangle
  function transformTo(rect) {
    const root = V.root.getBoundingClientRect();
    const sx = rect.width / V.fit.w, sy = rect.height / V.fit.h;
    return `translate(${rect.left - root.left - V.fit.x}px, ${rect.top - root.top - V.fit.y}px) scale(${sx}, ${sy})`;
  }


  // ---------- detail card (C1 style, over a blurred page) ----------
  let detailEl = null;
  const pad3 = (n) => String(n).padStart(3, "0");
  const fmtDate = new Intl.DateTimeFormat("en-IN", { day: "2-digit", month: "short" });
  function postInfo(pin) {
    const url = pin.url || "";
    let host = "";
    try { host = new URL(url).hostname.replace(/^www\./, ""); } catch {}
    if (/instagram\.com/.test(host)) {
      const seg = new URL(url).pathname.split("/").filter(Boolean)[0];
      const fmt = seg === "p" ? "Post" : "Reel";
      const m = (pin.description || "").match(/@[\w.]+/);
      return { src: "Instagram", fmt, source: m ? m[0] : "Instagram" };
    }
    const first = (pin.description || "").split("\n")[0].split("·").map((s) => s.trim());
    return { src: host || "Link", fmt: first[1] || "Link", source: host || "—" };
  }
  function numberOf(pin) {
    const all = (window.C1_POSTS || []).slice().sort((x, y) => x.addedAt - y.addedAt);
    const i = all.findIndex((p) => p.id === pin.id);
    return i < 0 ? 0 : i + 1;
  }
  function h(tag, cls, text) { const el = document.createElement(tag); if (cls) el.className = cls; if (text != null) el.textContent = text; return el; }
  function openDetail(i) {
    const pin = pins()[i];
    if (!pin) return;
    closeDetail(true);
    hideHint();
    closeSheet();
    const info = postInfo(pin);
    const scrim = h("div", "c1d-scrim");
    const card = h("div", "c1d-card");
    card.setAttribute("role", "dialog"); card.setAttribute("aria-modal", "true"); card.setAttribute("aria-label", pin.title || "Find");
    const head = h("div", "c1d-head");
    head.append(h("span", "c1d-mono c1d-accent", info.src + " " + info.fmt + " · No. " + pad3(numberOf(pin))));
    const x = h("button", "c1d-x", "✕"); x.type = "button"; x.setAttribute("aria-label", "Close"); x.addEventListener("click", () => closeDetail());
    head.append(x);
    card.append(head);
    card.append(h("h2", "c1d-title", pin.title || "Untitled find"));
    const sub = [ (pin.board || "").trim(), pin.topic ].filter(Boolean).join(" · ");
    if (sub) card.append(h("div", "c1d-mono c1d-muted", sub));
    const src = imageFor(pin);
    if (src) {
      const img = h("img", "c1d-shot"); img.src = src; img.alt = pin.title || ""; img.referrerPolicy = "no-referrer";
      img.title = "Open full size";
      img.addEventListener("click", () => { const el = state.cards.get(i); if (el) openViewer(el); });
      card.append(img);
    }
    if (Array.isArray(pin.points) && pin.points.length) {
      const ul = h("ul", "c1d-points");
      pin.points.forEach((t) => ul.append(h("li", null, t)));
      card.append(ul);
    } else {
      const lines = (pin.description || "").split("\n");
      const note = lines.length > 1 ? lines.slice(1).join("\n").trim() : (pin.description || "");
      if (note) card.append(h("p", "c1d-note", note));
    }
    const stats = h("div", "c1d-stats");
    [["Added", pin.addedAt ? fmtDate.format(new Date(pin.addedAt)) : "—"], ["Format", info.fmt], ["Source", info.source]].forEach(([k, v]) => {
      const s = h("div", "c1d-stat"); s.append(h("span", "c1d-mono c1d-accent", k), h("b", "c1d-mono c1d-accent", v)); stats.append(s);
    });
    card.append(stats);
    const foot = h("div", "c1d-foot");
    if (pin.url) {
      const go = h("a", "go c1d-go"); go.href = pin.url; go.target = "_blank"; go.rel = "noopener"; setGo(go, pin);
      foot.append(go);
    }
    if (window.C1_CAN_EDIT && window.C1_EDIT) {
      const moreWrap = h("div", "c1d-more-wrap");
      const more = h("button", "c1d-more"); more.type = "button";
      more.setAttribute("aria-label", "More options"); more.setAttribute("aria-haspopup", "menu");
      more.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="5" cy="12" r="1.7"/><circle cx="12" cy="12" r="1.7"/><circle cx="19" cy="12" r="1.7"/></svg>';
      const pop = h("div", "c1d-pop"); pop.setAttribute("role", "menu"); pop.hidden = true;
      const edit = h("button", "c1d-pop-item", "Edit"); edit.type = "button"; edit.setAttribute("role", "menuitem");
      edit.addEventListener("click", () => { const id = pin.id; closeDetail(true); window.C1_EDIT(id); });
      pop.append(edit);
      more.addEventListener("click", (e) => { e.stopPropagation(); pop.hidden = !pop.hidden; more.setAttribute("aria-expanded", String(!pop.hidden)); if (!pop.hidden) edit.focus(); });
      card.addEventListener("click", (e) => { if (!moreWrap.contains(e.target)) pop.hidden = true; });
      moreWrap.append(pop, more);
      foot.append(moreWrap);
    }
    if (foot.childNodes.length) card.append(foot);
    scrim.append(card);
    scrim.addEventListener("click", (e) => { if (e.target === scrim) closeDetail(); });
    document.getElementById("app").append(scrim);
    detailEl = scrim;
    // size the image so the whole card (image + text + Open link) fits on one screen, with no empty bands around the picture
    const fitShot = () => {
      const img = card.querySelector(".c1d-shot");
      if (!img || !detailEl) return;
      const ratio = (pin.height || img.naturalHeight || 800) / (pin.width || img.naturalWidth || 600);
      img.style.height = "0px"; img.style.width = "0px";
      const cs = getComputedStyle(card), ss = getComputedStyle(scrim);
      const maxCard = scrim.clientHeight - parseFloat(ss.paddingTop) - parseFloat(ss.paddingBottom);
      const innerW = card.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
      const avail = Math.max(90, maxCard - card.scrollHeight - 2);
      let h = Math.min(avail, innerW * ratio), w = h / ratio;
      if (w > innerW) { w = innerW; h = w * ratio; }
      img.style.width = Math.floor(w) + "px"; img.style.height = Math.floor(h) + "px";
    };
    fitShot();
    const shotEl = card.querySelector(".c1d-shot");
    if (shotEl && !shotEl.complete) shotEl.addEventListener("load", fitShot, { once: true });
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(fitShot);
    const onResize = () => fitShot();
    window.addEventListener("resize", onResize);
    scrim._off = () => window.removeEventListener("resize", onResize);
    requestAnimationFrame(() => scrim.classList.add("in"));
    x.focus({ preventScroll: true });
  }
  function closeDetail(instant) {
    if (!detailEl) return;
    const el = detailEl; detailEl = null;
    el._off && el._off();
    if (instant) { el.remove(); return; }
    el.classList.remove("in");
    setTimeout(() => el.remove(), 220);
  }

  function openViewer(card) {
    const pin = pins()[Number(card.dataset.index)];
    if (!pin || V.open) return;
    closeSheet(); closeMenu(); hideHint();
    V.open = true; V.card = card; V.s = 1; V.tx = 0; V.ty = 0;
    V.root.hidden = false; // must be visible before measuring the window (same frame, so nothing flashes)

    const ratio = clamp((pin.height || 800) / (pin.width || 600), 0.3, 3);
    V.fit = computeFit(ratio);
    Object.assign(V.img.style, { left: V.fit.x + "px", top: V.fit.y + "px", width: V.fit.w + "px", height: V.fit.h + "px" });
    V.img.src = imageFor(pin);
    V.img.alt = pin.title || "Find";
    const text = pin.description || pin.title || "";
    V.desc.textContent = text;
    V.desc.hidden = !text;
    V.pinLink.hidden = !pin.url;
    if (pin.url) V.pinLink.href = pin.url;
    setGo(V.pinLink, pin);
    V.srcLink.hidden = !pin.link;
    if (pin.link) V.srcLink.href = pin.link;
    placeInfo();

    // upgrade to the original-size image for sharper zooming, if Pinterest has it
    const hi = proxied(fullSize(pin.image));
    if (hi && hi !== imageFor(pin)) {
      const pre = new Image();
      pre.referrerPolicy = "no-referrer";
      pre.onload = () => {
        if (V.open && V.card === card) {
          V.img.src = hi;
          const real = pre.naturalHeight / pre.naturalWidth;
          if (Math.abs(real - ratio) > 0.02 && V.s === 1) refit(real);
        }
      };
      pre.src = hi;
    }

    V.img.classList.remove("animating");
    V.img.style.transform = transformTo(card.getBoundingClientRect());
    card.style.visibility = "hidden";
    void V.img.offsetWidth;
    V.root.classList.add("open");
    V.img.classList.add("animating");
    applyView();
    setTimeout(() => V.img.classList.remove("animating"), 400);
  }

  function refit(ratio) {
    V.fit = computeFit(ratio);
    Object.assign(V.img.style, { left: V.fit.x + "px", top: V.fit.y + "px", width: V.fit.w + "px", height: V.fit.h + "px" });
    V.tx = V.ty = 0; V.s = 1; applyView(); placeInfo();
  }

  function closeViewer() {
    if (!V.open) return;
    V.open = false;
    const card = V.card;
    V.root.classList.remove("open");
    V.img.classList.add("animating");
    if (card && card.isConnected) {
      V.img.style.transform = transformTo(card.getBoundingClientRect());
    } else {
      V.img.style.transform = `translate(0, 40px) scale(.9)`;
      V.img.style.opacity = "0";
    }
    setTimeout(() => {
      V.root.hidden = true;
      V.img.classList.remove("animating");
      V.img.style.opacity = "";
      V.img.removeAttribute("src");
      if (card) card.style.visibility = "";
      V.card = null;
    }, 380);
  }

  function clampPan() {
    const w = V.fit.w * V.s, h = V.fit.h * V.s;
    const W = V.root.clientWidth, H = V.root.clientHeight;
    // when the zoomed image is larger than the window, keep it covering the window; otherwise keep it centred
    const minX = w > W ? W - w - V.fit.x : (V.fit.w - w) / 2, maxX = w > W ? -V.fit.x : (V.fit.w - w) / 2;
    const minY = h > H ? H - h - V.fit.y : (V.fit.h - h) / 2, maxY = h > H ? -V.fit.y : (V.fit.h - h) / 2;
    V.tx = clamp(V.tx, Math.min(minX, maxX), Math.max(minX, maxX));
    V.ty = clamp(V.ty, Math.min(minY, maxY), Math.max(minY, maxY));
  }

  function zoomAt(clientX, clientY, newScale) {
    const root = V.root.getBoundingClientRect();
    const px = clientX - root.left - V.fit.x, py = clientY - root.top - V.fit.y;
    const ns = clamp(newScale, MIN_ZOOM, MAX_ZOOM);
    const ux = (px - V.tx) / V.s, uy = (py - V.ty) / V.s;
    V.tx = px - ux * ns; V.ty = py - uy * ns; V.s = ns;
    clampPan(); applyView();
  }

  V.root.addEventListener("wheel", (e) => {
    e.preventDefault();
    if (!V.open) return;
    const mouseWheel = !e.ctrlKey && (e.deltaMode === 1 || (Math.abs(e.deltaY) >= 50 && Number.isInteger(e.deltaY) && e.deltaX === 0));
    if (e.ctrlKey || mouseWheel) {
      // trackpad pinch arrives as ctrl+wheel; a mouse wheel zooms too
      const k = e.ctrlKey ? 0.012 : 0.0022;
      zoomAt(e.clientX, e.clientY, V.s * Math.exp(-e.deltaY * k));
      clearTimeout(wheelSettle);
      wheelSettle = setTimeout(settleZoom, 220);
    } else if (V.s > 1) {
      V.tx -= e.deltaX; V.ty -= e.deltaY; clampPan(); applyView();
    }
  }, { passive: false });

  V.root.addEventListener("dblclick", (e) => {
    if (!V.open || e.target.closest(".viewer-bar, .viewer-info")) return;
    V.img.classList.add("animating");
    zoomAt(e.clientX, e.clientY, V.s > 1.01 ? 1 : 2.5);
    setTimeout(() => V.img.classList.remove("animating"), 400);
  });

  V.root.addEventListener("pointerdown", (e) => {
    if (!V.open || e.target.closest(".viewer-bar, .viewer-info")) return;
    V.root.setPointerCapture(e.pointerId);
    V.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (V.pointers.size === 1) {
      V.gesture = { type: "pan", x: e.clientX, y: e.clientY, tx: V.tx, ty: V.ty, moved: 0, onImage: e.target === V.img };
    } else if (V.pointers.size === 2) {
      const [a, b] = [...V.pointers.values()];
      V.gesture = { type: "pinch", d: Math.hypot(a.x - b.x, a.y - b.y), s: V.s, moved: 99 };
    }
  });
  V.root.addEventListener("pointermove", (e) => {
    if (!V.pointers.has(e.pointerId) || !V.gesture) return;
    V.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const g = V.gesture;
    if (g.type === "pinch" && V.pointers.size >= 2) {
      const [a, b] = [...V.pointers.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      zoomAt((a.x + b.x) / 2, (a.y + b.y) / 2, g.s * (d / g.d));
    } else if (g.type === "pan") {
      const dx = e.clientX - g.x, dy = e.clientY - g.y;
      g.moved = Math.max(g.moved, Math.hypot(dx, dy));
      if (V.s > 1.01) {
        V.img.classList.add("panning");
        V.tx = g.tx + dx; V.ty = g.ty + dy; clampPan(); applyView();
      } else if (g.moved > 6) {
        // at 100%, dragging slides the image; let go far enough to close
        V.tx = dx * 0.6; V.ty = dy; applyView();
        V.backdrop.style.opacity = String(1 - Math.min(Math.abs(dy) / 400, 0.6));
      }
    }
  });
  const endViewerPointer = (e) => {
    if (!V.pointers.has(e.pointerId)) return;
    V.pointers.delete(e.pointerId);
    const g = V.gesture;
    if (V.pointers.size > 0) {
      if (V.pointers.size === 1) {
        const [p] = [...V.pointers.values()];
        V.gesture = { type: "pan", x: p.x, y: p.y, tx: V.tx, ty: V.ty, moved: 99 };
      }
      return;
    }
    V.gesture = null;
    V.img.classList.remove("panning");
    V.backdrop.style.opacity = "";
    if (g && g.type === "pinch") { settleZoom(); return; }
    if (!g || g.type !== "pan") return;
    if (V.s < 1) { settleZoom(); return; }
    if (V.s <= 1.01) {
      if (Math.abs(V.ty) > 120) { closeViewer(); return; }
      if (g.moved > 6) { V.img.classList.add("animating"); V.tx = V.ty = 0; applyView(); setTimeout(() => V.img.classList.remove("animating"), 400); return; }
    }
    // a plain click on the dark area closes the viewer
    if (g.moved < 5 && !g.onImage) closeViewer();
  };
  V.root.addEventListener("pointerup", endViewerPointer);
  V.root.addEventListener("pointercancel", endViewerPointer);
  V.close.addEventListener("click", closeViewer);
  window.addEventListener("resize", () => {
    if (!V.open) return;
    const pin = pins()[Number(V.card.dataset.index)];
    refit(V.img.naturalWidth ? V.img.naturalHeight / V.img.naturalWidth : (pin.height / pin.width));
  });

  function openFocused() {
    if (pins().length) openDetail(focusIndex());
  }

  // ---------- account ----------
  els.connect.addEventListener("click", () => {
    if (state.status.offline) {
      els.setupNote.textContent = "This page was opened as a file. Start it with ruby server.rb and open http://localhost:8787 to connect.";
      els.setup.hidden = false;
    } else if (state.status.configured) {
      location.href = "/auth/login";
    } else {
      els.redirect.textContent = `${location.origin}/auth/callback`;
      els.setup.hidden = false;
    }
  });
  els.setupClose.addEventListener("click", () => (els.setup.hidden = true));

  function showAccount(me) {
    els.account.innerHTML = "";
    if (me && me.image) {
      const img = document.createElement("img");
      img.className = "avatar"; img.src = me.image; img.alt = ""; img.referrerPolicy = "no-referrer";
      els.account.appendChild(img);
    }
    const name = document.createElement("span");
    name.className = "username";
    name.textContent = me && me.username ? "@" + me.username : "Connected";
    els.account.appendChild(name);
  }

  // ---------- data loading ----------
  // Snapshot mode (the iPhone link): everything comes from a bundled data.json instead of the server.
  const STATIC = !!window.STACKVIEW_STATIC;
  let staticData = null;
  async function staticApi(path) {
    staticData = staticData || (await fetch("data.json").then((r) => r.json()));
    const u = new URL(path, "https://x.invalid");
    if (u.pathname === "/api/status") return { configured: false, connected: false, rss: true, username: staticData.username };
    if (u.pathname === "/api/rss/boards") return { username: staticData.username, boards: staticData.boards };
    if (u.pathname === "/api/rss/pins") return { pins: staticData.pins[u.searchParams.get("slug") || ""] || [], bookmark: null };
    const err = new Error("Not available in the phone version"); err.status = 404; throw err;
  }

  async function api(path) {
    if (STATIC) return staticApi(path);
    const res = await fetch(path, { headers: { Accept: "application/json" } });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) { const err = new Error(body.error || res.statusText); err.status = res.status; throw err; }
    return body;
  }

  function ensureLoaded(tp) {
    if (state.mode !== "demo" && !tp.loadedOnce && !tp.loading) loadMore(tp);
  }

  function maybeLoadMore() {
    const tp = topic();
    if (state.mode !== "demo" && tp && tp.bookmark && !tp.loading && state.target > tp.pins.length - 12) loadMore(tp);
  }

  async function loadMore(tp) {
    tp.loading = true;
    if (tp === topic() && !tp.pins.length) layout();
    try {
      const q = new URLSearchParams();
      if (tp.bookmark) q.set("bookmark", tp.bookmark);
      let data;
      if (tp.rss) { q.set("slug", tp.slug); q.set("name", tp.name); data = await api(`/api/rss/pins?${q}`); }
      else if (tp.id === "__all") data = await api(`/api/pins?${q}`);
      else { q.set("name", tp.name); data = await api(`/api/boards/${encodeURIComponent(tp.id)}/pins?${q}`); }
      tp.pins.push(...data.pins);
      tp.bookmark = data.bookmark || null;
      tp.loadedOnce = true;
    } catch (err) {
      if (err.status === 401) { toast("Pinterest sign-in expired. Connect again."); return startDemo(); }
      toast(`Couldn't load ${tp.name}: ${err.message}`);
      tp.loadedOnce = true;
    } finally {
      tp.loading = false;
    }
    if (tp === topic()) { layout(); afterSettle(); }
  }

  window.StackviewRestart = function (first, keep) {
    const t = state.t, pos = Math.round(state.target);
    startDemo();
    if (keep) {
      state.t = clamp(t, 0, state.topics.length - 1);
      state.pos = state.target = clamp(pos, 0, Math.max(0, pins().length - 1));
      clearCards(); renderTopics(); layout(); lastFocus = -1; afterSettle();
    } else if (first) { state.pos = state.target = 0; layout(); lastFocus = -1; afterSettle(); }
  };
  function startDemo() {
    state.mode = "demo";
    els.chip.hidden = true;
    els.connect.hidden = true;
    state.topics = window.StackviewDemo.topics.map((t) => ({ ...t, saved: 0 }));
    state.t = 0; state.pos = state.target = 1;
    clearCards();
    renderTopics();
    layout();
    lastFocus = -1; afterSettle();
  }

  async function startLive() {
    const [me, boards] = await Promise.all([api("/api/me").catch(() => null), api("/api/boards")]);
    state.mode = "live";
    els.chip.hidden = true;
    showAccount(me);
    state.topics = [
      { id: "__all", name: "All pins", pins: [], bookmark: null },
      ...boards.boards.map((b) => ({ id: b.id, name: b.name, pins: [], bookmark: null })),
    ];
    state.t = 0; state.pos = state.target = 0;
    clearCards();
    renderTopics();
    await loadMore(topic());
    // warm the neighbouring boards so the first swipe is instant
    state.topics.slice(1, 3).forEach(ensureLoaded);
  }

  // ---------- board views (counted on this Mac; Pinterest doesn't share view counts) ----------
  const RECENT_BOARDS = 6, VIEWED_BOARDS = 4;
  function loadViews() {
    try { return JSON.parse(localStorage.getItem("stackview-board-views") || "{}"); } catch { return {}; }
  }
  function recordView(tp) {
    if (!tp || !tp.rss || !tp.slug) return;
    const v = loadViews();
    v[tp.slug] = (v[tp.slug] || 0) + 1;
    try { localStorage.setItem("stackview-board-views", JSON.stringify(v)); } catch {}
  }

  // Public-feed mode: reads your profile's public RSS feeds, no Pinterest app needed.
  // Topics: your latest saves, the boards you saved to most recently, then the boards you open most.
  async function startRss() {
    els.hint.textContent = "Finding your most recent boards…";
    els.chip.hidden = true;
    els.connect.hidden = true;
    const data = await api("/api/rss/boards");
    els.hint.textContent = "Scroll up or down to browse · swipe sideways to change board";
    state.mode = "rss";
    els.chip.hidden = true;
    showAccount({ username: data.username });

    const views = loadViews();
    const recent = data.boards.slice(0, RECENT_BOARDS);
    const rest = data.boards.slice(RECENT_BOARDS);
    let viewed = rest.filter((b) => views[b.slug] > 0).sort((a, b) => views[b.slug] - views[a.slug]).slice(0, VIEWED_BOARDS);
    // until you've opened enough boards, fill "most viewed" with the next most recent ones
    for (const b of rest) { if (viewed.length >= VIEWED_BOARDS) break; if (!viewed.includes(b)) viewed.push(b); }

    const mk = (b, group) => ({ id: "rss:" + b.slug, slug: b.slug, name: b.name, group, rss: true, pins: [], bookmark: null });
    state.topics = [
      { ...mk({ slug: "", name: "Latest saves" }, "Recent") },
      ...recent.map((b) => mk(b, "Recent")),
      ...viewed.map((b) => mk(b, "Most viewed")),
    ];
    state.t = 0; state.pos = state.target = 0;
    clearCards();
    renderTopics();
    await loadMore(topic());
    state.topics.slice(1, 3).forEach(ensureLoaded);
  }

  async function init() {
    const params = new URLSearchParams(location.search);
    if (params.has("auth")) {
      if (params.get("auth") === "ok") toast("Connected to Pinterest");
      if (params.get("auth") === "denied") toast("Pinterest sign-in was cancelled");
      history.replaceState(null, "", location.pathname);
    }

    if (window.C1_TOPICS) { startDemo(); return; }
    try { state.status = await api("/api/status"); }
    catch { state.status = { configured: false, connected: false, offline: true }; }

    if (state.status.connected) {
      try { await startLive(); return; }
      catch (err) { toast(`Couldn't load your boards: ${err.message}`); }
    }
    if (state.status.rss) {
      try { await startRss(); return; }
      catch (err) { toast(`Couldn't load your public boards: ${err.message}`); }
    }
    startDemo();
  }

  window.addEventListener("resize", () => { updateTopicRail(); layout(); });


  document.fonts && document.fonts.ready.then(updateTopicRail);
  init();
})();
