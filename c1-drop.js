/* C1 Drop: builds the stack's topics from window.C1_POSTS (newest first). */
window.C1_BUILD = function () {
  const posts = (window.C1_POSTS || []).map((p) => (p._blob ? { ...p, image: p._blob } : p)).sort((a, b) => b.addedAt - a.addedAt);
  const order = [];
  for (const p of posts) if (!order.includes(p.board)) order.push(p.board);
  window.C1_TOPICS = [{ id: "c1-latest", name: "Latest", pins: posts.map((p) => ({ ...p })) }]
    .concat(order.map((b, i) => ({ id: "c1-" + i, name: b, pins: posts.filter((p) => p.board === b).map((p) => ({ ...p })) })));
  window.C1_PAINT && window.C1_PAINT();
};
window.C1_BUILD();
(function () {
  // Finds with no screenshot get a typographic card in C1's colours.
  function wrap(ctx, text, maxW) {
    const words = text.split(/\s+/), lines = []; let line = "";
    for (const w of words) { const t = line ? line + " " + w : w; if (ctx.measureText(t).width > maxW && line) { lines.push(line); line = w; } else line = t; }
    if (line) lines.push(line); return lines;
  }
  function paint(pin) {
    const w = 600, h = 750, c = document.createElement("canvas"); c.width = w; c.height = h;
    const ctx = c.getContext("2d");
    ctx.fillStyle = "#F5F4F0"; ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = "#D2D0C9"; ctx.lineWidth = 2; ctx.strokeRect(24, 24, w - 48, h - 48);
    ctx.fillStyle = "#DD7430"; ctx.font = "500 22px ui-monospace, Menlo, monospace";
    ctx.fillText((pin.kind || "Link").toUpperCase(), 56, 84);
    ctx.fillStyle = "#111110"; ctx.font = "400 56px -apple-system, Helvetica, sans-serif";
    const lines = wrap(ctx, pin.title || "Untitled", w - 112).slice(0, 7);
    lines.forEach((l, i) => ctx.fillText(l, 56, 180 + i * 64));
    ctx.fillStyle = "#86847D"; ctx.font = "500 20px ui-monospace, Menlo, monospace";
    ctx.fillText((pin.board || "").replace(/[^\x20-\x7E]/g, "").trim().toUpperCase() + "  ·  NO SCREENSHOT", 56, h - 64);
    return c.toDataURL("image/jpeg", 0.9);
  }
  window.C1_PAINT = function () {
    for (const t of window.C1_TOPICS) for (const p of t.pins) {
      if (!p.image) { p.image = null; p._paint = () => paint(p); }
      p.link = "";
    }
    window.StackviewDemo = { topics: window.C1_TOPICS };
  };
  window.C1_PAINT();
})();
