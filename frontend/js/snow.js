// Falling snow behind the page. Pure canvas, no libraries. Turns itself off for
// people who ask their system for reduced motion (only a still layer of flakes is drawn).
(() => {
  const c = document.createElement("canvas");
  c.id = "snow";
  c.setAttribute("aria-hidden", "true");
  document.body.prepend(c);
  const ctx = c.getContext("2d");
  const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  let w, h, flakes;

  function make() {
    return {
      x: Math.random() * w, y: Math.random() * h,
      r: Math.random() * 2.6 + 0.6,
      s: Math.random() * 0.8 + 0.3,          // fall speed
      d: Math.random() * Math.PI * 2,         // sway phase
      o: Math.random() * 0.5 + 0.45,          // opacity
    };
  }
  function resize() {
    w = c.width = window.innerWidth;
    h = c.height = window.innerHeight;
    const count = Math.min(220, Math.round((w * h) / 9000));
    flakes = Array.from({ length: count }, make);
  }
  function draw() {
    ctx.clearRect(0, 0, w, h);
    for (const f of flakes) {
      ctx.beginPath();
      ctx.fillStyle = `rgba(255,255,255,${f.o})`;
      ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  function step() {
    for (const f of flakes) {
      f.d += 0.01;
      f.y += f.s + f.r * 0.15;
      f.x += Math.sin(f.d) * 0.4;
      if (f.y > h + 5) { f.y = -5; f.x = Math.random() * w; }
      if (f.x > w + 5) f.x = -5; else if (f.x < -5) f.x = w + 5;
    }
    draw();
    requestAnimationFrame(step);
  }
  window.addEventListener("resize", () => { resize(); if (still) draw(); });
  resize();
  if (still) draw(); else requestAnimationFrame(step);
})();
