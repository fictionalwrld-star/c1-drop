/* C1 Drop: the "+" button and the add-a-find sheet (same fields as the original C1).
   Saving writes posts.js and the screenshot back into this artifact, so every viewer sees it. */
(function () {
  const $ = (id) => document.getElementById(id);
  const btn = $("addBtn");
  let artifact = null, shot = null, busy = false, editing = null;

  const boards = () => {
    const seen = [];
    for (const p of window.C1_POSTS || []) if (p.board && !seen.includes(p.board)) seen.push(p.board);
    return seen;
  };

  // ---------- sheet ----------
  const scrim = document.createElement("div");
  scrim.className = "c1a-scrim";
  scrim.hidden = true;
  scrim.innerHTML = `
    <form class="c1a-card" id="c1aForm" autocomplete="off" novalidate>
      <div class="c1a-head">
        <span class="c1a-mono c1a-accent" id="c1aHeading">New find</span>
        <button class="c1a-x" type="button" id="c1aClose" aria-label="Close">✕</button>
      </div>
      <label class="c1a-field"><span class="c1a-mono">Link</span>
        <input id="c1aUrl" type="url" inputmode="url" placeholder="Paste an Instagram or website link"></label>
      <label class="c1a-field"><span class="c1a-mono">Title</span>
        <input id="c1aTitle" class="c1a-title" type="text" placeholder="Who or what it is"></label>
      <label class="c1a-field"><span class="c1a-mono">Note</span>
        <textarea id="c1aNote" rows="3" placeholder="Why it's worth a look (optional)"></textarea></label>
      <label class="c1a-field"><span class="c1a-mono">Topic</span>
        <input id="c1aWord" type="text" maxlength="24" placeholder="One or two words, e.g. Smart Glasses"></label>
      <div class="c1a-field"><span class="c1a-mono">Category</span>
        <div class="c1a-quick" id="c1aQuick"></div>
        <input id="c1aTopic" type="text" placeholder="Pick one above or type a new category"></div>
      <div class="c1a-field"><span class="c1a-mono">Screenshot</span>
        <div class="c1a-drop" id="c1aDrop" tabindex="0" role="button" aria-label="Add a screenshot">
          <strong>Drop, paste or tap to choose</strong>
          <span>The image people see on the card</span>
        </div>
        <input id="c1aFile" type="file" accept="image/*" hidden></div>
      <p class="c1a-msg" id="c1aMsg" role="status"></p>
      <div class="c1a-row">
        <button class="c1a-btn primary" type="submit" id="c1aSave">Add to C1</button>
      </div>
    </form>`;
  document.getElementById("app").appendChild(scrim);

  const f = {
    form: $("c1aForm"), url: $("c1aUrl"), title: $("c1aTitle"), note: $("c1aNote"),
    quick: $("c1aQuick"), topic: $("c1aTopic"), word: $("c1aWord"), drop: $("c1aDrop"), file: $("c1aFile"),
    msg: $("c1aMsg"), save: $("c1aSave"),
  };

  function renderQuick() {
    f.quick.textContent = "";
    for (const b of boards()) {
      const q = document.createElement("button");
      q.type = "button"; q.textContent = b;
      q.className = b === f.topic.value.trim() ? "on" : "";
      q.addEventListener("click", () => { f.topic.value = b; renderQuick(); });
      f.quick.appendChild(q);
    }
  }
  f.topic.addEventListener("input", renderQuick);

  function open(post) {
    f.form.reset(); shot = null; setShot(null); f.msg.textContent = "";
    editing = post || null;
    $("c1aHeading").textContent = editing ? "Edit find" : "New find";
    f.save.textContent = editing ? "Save changes" : "Add to C1";
    if (editing) {
      f.url.value = editing.url || ""; f.title.value = editing.title || "";
      f.note.value = editing.description || ""; f.topic.value = editing.board || ""; f.word.value = editing.topic || "";
      const src = editing._blob || editing.image;
      if (src) setShot({ url: src });
    }
    renderQuick();
    scrim.hidden = false;
    requestAnimationFrame(() => scrim.classList.add("in"));
    setTimeout(() => f.url.focus(), 60);
  }
  function close() {
    if (busy) return;
    scrim.classList.remove("in");
    setTimeout(() => (scrim.hidden = true), 200);
  }
  $("c1aClose").addEventListener("click", close);
  scrim.addEventListener("click", (e) => { if (e.target === scrim) close(); });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !scrim.hidden) close(); });

  // For a website link, start the title from its domain; Instagram titles are typed by hand.
  f.url.addEventListener("change", () => {
    const u = f.url.value.trim();
    if (!f.title.value.trim() && /^https?:\/\//.test(u) && !/instagram\.com/.test(u)) {
      try { f.title.value = new URL(u).hostname.replace(/^www\./, ""); } catch {}
    }
  });

  // ---------- screenshot ----------
  async function toJpeg(file) {
    const bm = await createImageBitmap(file);
    const W = Math.min(720, bm.width), H = Math.round(bm.height * W / bm.width);
    const c = document.createElement("canvas"); c.width = W; c.height = H;
    const x = c.getContext("2d"); x.fillStyle = "#fff"; x.fillRect(0, 0, W, H); x.drawImage(bm, 0, 0, W, H);
    const blob = await new Promise((r) => c.toBlob(r, "image/jpeg", 0.86));
    return { blob, w: W, h: H, url: URL.createObjectURL(blob) };
  }
  function setShot(s) {
    f.drop.querySelector("img")?.remove();
    f.drop.classList.toggle("has", !!s);
    if (s) { const im = document.createElement("img"); im.src = s.url; im.alt = "Screenshot preview"; f.drop.prepend(im); }
  }
  async function takeFile(file) {
    if (!file || !/^image\//.test(file.type)) return;
    try { shot = await toJpeg(file); setShot(shot); f.msg.textContent = ""; }
    catch { f.msg.textContent = "That image couldn't be read. Try a JPG or PNG screenshot."; }
  }
  f.drop.addEventListener("click", () => f.file.click());
  f.drop.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); f.file.click(); } });
  f.file.addEventListener("change", () => takeFile(f.file.files[0]));
  f.drop.addEventListener("dragover", (e) => { e.preventDefault(); f.drop.classList.add("over"); });
  f.drop.addEventListener("dragleave", () => f.drop.classList.remove("over"));
  f.drop.addEventListener("drop", (e) => { e.preventDefault(); f.drop.classList.remove("over"); takeFile(e.dataTransfer.files[0]); });
  document.addEventListener("paste", (e) => {
    if (scrim.hidden) return;
    const item = [...(e.clipboardData?.items || [])].find((i) => i.type.startsWith("image/"));
    if (item) { e.preventDefault(); takeFile(item.getAsFile()); }
  });

  // ---------- save ----------
  const clean = (u) => {
    try {
      const x = new URL(u);
      [...x.searchParams.keys()].forEach((k) => { if (/^(utm_|fbclid|igsh|srsltid|gclid|fqnt|img_index|ref$)/.test(k)) x.searchParams.delete(k); });
      return x.toString().replace(/\?$/, "");
    } catch { return u; }
  };
  const kindOf = (u) => {
    try {
      const x = new URL(u);
      if (/instagram\.com$/.test(x.hostname)) return /\/reel\//.test(x.pathname) ? "Instagram Reel" : "Instagram Post";
      return x.hostname.replace(/^www\./, "");
    } catch { return "Link"; }
  };
  const idFor = (u) => {
    const m = /instagram\.com\/(?:p|reel)\/([\w-]+)/.exec(u);
    const base = m ? m[1] : "m" + Date.now().toString(36);
    return (window.C1_POSTS || []).some((p) => p.id === base) ? base + "-" + Date.now().toString(36) : base;
  };
  const tidyWord = (w) => w.trim().replace(/\s+/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
  const serialize = (posts) =>
    "/* C1 Drop posts — one per line, newest at the bottom (sorted by addedAt). Added by Claude from pasted links. \"topic\" = the big orange word beside the card. */\n" +
    "window.C1_POSTS = [\n" +
    posts.map((p) => { const { _blob, ...rest } = p; return JSON.stringify(rest).replace(/</g, "\\u003c") + ","; }).join("\n") +
    "\n];\n";

  f.form.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (busy) return;
    const url = clean(f.url.value.trim()), title = f.title.value.trim(), board = f.topic.value.trim();
    if (!/^https:\/\//.test(url)) { f.msg.textContent = "Add the link (it should start with https://)."; f.url.focus(); return; }
    if (!title) { f.msg.textContent = "Give it a title."; f.title.focus(); return; }
    if (!board) { f.msg.textContent = "Pick a category or type a new one."; f.topic.focus(); return; }
    if ((window.C1_POSTS || []).some((p) => p.url === url && (!editing || p.id !== editing.id))) { f.msg.textContent = "That link is already on the board."; return; }
    if (!artifact) { f.msg.textContent = "Saving isn't available in this view."; return; }
    if (editing) return saveEdit(url, title, board);

    const id = idFor(url);
    const post = {
      id, title, description: f.note.value.trim(), board, url, kind: kindOf(url), topic: tidyWord(f.word.value),
      image: shot ? "img/" + id + ".jpg" : "", width: shot ? shot.w : 600, height: shot ? shot.h : 750,
      addedAt: Date.now(),
    };
    const next = (window.C1_POSTS || []).concat([post]);
    const files = { "posts.js": serialize(next) };
    if (shot) files["img/" + id + ".jpg"] = shot.blob;

    busy = true; f.save.disabled = true; f.save.textContent = "Saving…"; f.msg.textContent = "";
    try {
      await artifact.publish(files);
      if (shot) post._blob = shot.url;
      window.C1_POSTS = next;
      window.C1_BUILD();
      $("c1Count").textContent = "Drops · " + String(next.length).padStart(3, "0");
      window.StackviewRestart && window.StackviewRestart(true);
      busy = false; close(); say("Added to " + board);
    } catch (err) {
      const code = err && err.code;
      f.msg.textContent =
        code === "conflict" ? "The board changed while you were adding. It's reloading — add it again after." :
        code === "not_writer" || code === "not_granted" ? "Only the board's owner can add finds." :
        code === "capability_disabled" ? "Adding isn't available while the board is shared publicly. Make it private, add, then share it again." :
        code === "too_large" ? "That screenshot is too large. Try a smaller one." :
        code === "rate_limited" ? "Too many saves in a row. Wait a moment and try again." :
        "Couldn't save just now. Try again.";
    } finally {
      busy = false; f.save.disabled = false; f.save.textContent = "Add to C1";
    }
  });

  async function saveEdit(url, title, board) {
    const old = editing;
    const desc = f.note.value.trim();
    const upd = { ...old, title, description: desc, board, url, kind: kindOf(url), topic: tidyWord(f.word.value) };
    if (!upd.topic) delete upd.topic;
    delete upd._blob;
    if (desc !== (old.description || "")) delete upd.points;
    let imgPath = null;
    if (shot && shot.blob) {
      imgPath = "img/" + old.id + "-" + Date.now().toString(36) + ".jpg";
      upd.image = imgPath; upd.width = shot.w; upd.height = shot.h;
    }
    const next = (window.C1_POSTS || []).map((p) => (p.id === old.id ? upd : p));
    const files = { "posts.js": serialize(next) };
    if (imgPath) files[imgPath] = shot.blob;
    busy = true; f.save.disabled = true; f.save.textContent = "Saving…"; f.msg.textContent = "";
    try {
      await artifact.publish(files);
      if (imgPath) upd._blob = shot.url; else if (old._blob) upd._blob = old._blob;
      window.C1_POSTS = next;
      window.C1_BUILD();
      window.StackviewRestart && window.StackviewRestart(false, true);
      busy = false; close(); say("Changes saved");
    } catch (err) {
      f.msg.textContent = errText(err && err.code);
    } finally {
      busy = false; f.save.disabled = false; f.save.textContent = editing ? "Save changes" : "Add to C1";
    }
  }

  function errText(code) {
    return code === "conflict" ? "The board changed while you were editing. It's reloading — try again after." :
      code === "not_writer" || code === "not_granted" ? "Only the board's owner can change finds." :
      code === "capability_disabled" ? "Changes can't be saved while the board is shared publicly. Make it private, save, then share it again." :
      code === "too_large" ? "That screenshot is too large. Try a smaller one." :
      code === "rate_limited" ? "Too many saves in a row. Wait a moment and try again." :
      "Couldn't save just now. Try again.";
  }

  function say(t) {
    const el = $("toast"); if (!el) return;
    el.textContent = t; el.hidden = false;
    clearTimeout(say.t); say.t = setTimeout(() => (el.hidden = true), 2400);
  }

  btn.addEventListener("click", () => open(null));
  window.C1_EDIT = (id) => { const p = (window.C1_POSTS || []).find((x) => x.id === id); if (p) open(p); };

  // Show the "+" only where this view can save.
  (async () => {
    try { artifact = window.claude && (await window.claude.use("artifact")); } catch { artifact = null; }
    if (!artifact) return;
    let owner = true;
    try { const user = await window.claude.use("user"); owner = (await user?.isOwner()) ?? true; } catch {}
    if (owner) { btn.hidden = false; window.C1_CAN_EDIT = true; }
  })();
})();
