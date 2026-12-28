// The light switch: a bulb hanging from the top of the page. Pull it, or tap it, and light pours
// out of it across the page. Pull again and the dark closes back in. Until first used it says so.
const N = 10, X = 40, PULL = 26;

export function hangCord(button, flip) {
  const LINK = innerWidth <= 700 ? 5.6 : 8;
  let hint = null;
  try { if (!localStorage.getItem("sheaf-lamp")) { hint = document.createElement("span"); hint.textContent = "Pull me"; button.append(hint); } } catch {}
  const onToggle = (x, y) => {
    hint?.remove(); hint = null;
    try { localStorage.setItem("sheaf-lamp", "1"); } catch {}
    navigator.vibrate?.(12);
    flip(x, y);
  };
  const path = button.querySelector("path"), bead = button.querySelector("g");
  const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const pts = Array.from({ length: N }, (_, i) => ({ x: X, y: i * LINK, px: X, py: i * LINK }));
  let held = null, raf = 0, quiet = 0;

  function draw() {
    let d = `M${X} -4`;
    for (let i = 1; i < N - 1; i++) d += `Q${pts[i].x.toFixed(1)} ${pts[i].y.toFixed(1)} ${((pts[i].x + pts[i + 1].x) / 2).toFixed(1)} ${((pts[i].y + pts[i + 1].y) / 2).toFixed(1)}`;
    const e = pts[N - 1], b = pts[N - 3];
    path.setAttribute("d", d + `L${e.x.toFixed(1)} ${e.y.toFixed(1)}`);
    bead.setAttribute("transform", `translate(${e.x.toFixed(1)} ${e.y.toFixed(1)}) rotate(${(-Math.atan2(e.x - b.x, e.y - b.y) * 57.3).toFixed(1)})`);
  }
  function step() {
    let moved = 0;
    for (let i = 1; i < N; i++) {
      const p = pts[i], vx = (p.x - p.px) * 0.965, vy = (p.y - p.py) * 0.965;
      p.px = p.x; p.py = p.y;
      p.x += vx; p.y += vy + 0.45;
      moved += Math.abs(vx) + Math.abs(vy);
    }
    const slack = held ? 1 + Math.max(0, held.y - (N - 1) * LINK) / ((N - 1) * LINK) : 1; // it gives a little when pulled
    for (let k = 0; k < 14; k++) {
      pts[0].x = X; pts[0].y = 0;
      if (held) { pts[N - 1].x = held.x; pts[N - 1].y = held.y; }
      for (let i = 1; i < N; i++) {
        const a = pts[i - 1], b = pts[i], dx = b.x - a.x, dy = b.y - a.y, len = Math.hypot(dx, dy) || 1, off = (len - LINK * slack) / len / 2;
        a.x += dx * off; a.y += dy * off; b.x -= dx * off; b.y -= dy * off;
      }
    }
    pts[0].x = X; pts[0].y = 0;
    draw();
    quiet = held || moved > 0.6 ? 0 : quiet + 1;
    raf = quiet > 40 ? 0 : requestAnimationFrame(step);
  }
  const wake = () => { quiet = 0; if (!raf && !calm) raf = requestAnimationFrame(step); };
  const beadAt = () => { const r = bead.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; };

  let start = null, dragged = false;
  button.addEventListener("pointerdown", (ev) => {
    start = { x: ev.clientX - pts[N - 1].x, y: ev.clientY - pts[N - 1].y };
    dragged = false;
    button.setPointerCapture(ev.pointerId);
  });
  button.addEventListener("pointermove", (ev) => {
    if (!start || calm) return;
    const x = ev.clientX - start.x, y = ev.clientY - start.y, rest = (N - 1) * LINK;
    if (!dragged && Math.hypot(x - pts[N - 1].x, y - pts[N - 1].y) < 5) return;
    dragged = true;
    held = { x: Math.max(4, Math.min(76, x)), y: Math.max(rest * 0.6, Math.min(rest + 52, y)) };
    wake();
  });
  const release = () => {
    const pulled = held && held.y - (N - 1) * LINK > PULL;
    start = held = null;
    if (pulled) onToggle(...beadAt());
    wake();
  };
  button.addEventListener("pointerup", release);
  button.addEventListener("pointercancel", () => { start = held = null; wake(); });
  button.addEventListener("click", () => {
    if (dragged) { dragged = false; return; }
    const at = beadAt();
    pts[N - 1].py -= 16; pts[N - 1].px += 3; // a tug
    wake();
    onToggle(...at);
  });
  draw();
  pts[N - 1].px -= 7; // sway in on arrival
  wake();
  if (hint) setTimeout(() => { if (hint && !held) { pts[N - 1].py -= 12; pts[N - 1].px += 6; wake(); } }, 3200);
}
