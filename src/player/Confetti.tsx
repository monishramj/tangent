import { useEffect, useRef } from "react";

export const CONFETTI_KEY = "tangent.confetti";
const COLORS = ["#f3f2ee", "#ff7a3d", "#f0c04b", "#7fb77e", "#9cc3ea"];
const SECONDS = 2.6;

/** One burst of chalk bits from both lower corners, then nothing is left running. */
export default function Confetti() {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    let off = false;
    try { off = localStorage.getItem(CONFETTI_KEY) === "off"; } catch { /* on by default */ }
    const canvas = ref.current!, ctx = off || matchMedia("(prefers-reduced-motion: reduce)").matches ? null : canvas.getContext("2d");
    if (!ctx) return;
    const { clientWidth: w, clientHeight: h } = canvas;
    canvas.width = w; canvas.height = h;
    const bits = Array.from({ length: 110 }, (_, i) => {
      const left = i % 2 === 0, up = Math.random();
      return { x: left ? 0 : w, y: h, vx: (left ? 1 : -1) * w * (.12 + Math.random() * .55), vy: -h * (.95 + up * .75), size: 5 + Math.random() * 6,
        turn: Math.random() * 6, spin: (Math.random() - .5) * 12, color: COLORS[i % COLORS.length] };
    });
    let frame = 0;
    const start = performance.now();
    const draw = (now: number) => {
      const t = (now - start) / 1000;
      ctx.clearRect(0, 0, w, h);
      if (t > SECONDS) return;
      for (const b of bits) {
        const drag = (1 - Math.exp(-1.6 * t)) / 1.6;
        ctx.save();
        ctx.globalAlpha = Math.min(1, (SECONDS - t) * 1.6);
        ctx.translate(b.x + b.vx * drag, b.y + b.vy * drag + h * .42 * t * t);
        ctx.rotate(b.turn + b.spin * t);
        ctx.scale(1, Math.cos(b.turn + b.spin * t * 1.4));
        ctx.fillStyle = b.color;
        ctx.fillRect(-b.size / 2, -b.size / 4, b.size, b.size / 2);
        ctx.restore();
      }
      frame = requestAnimationFrame(draw);
    };
    frame = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(frame);
  }, []);
  return <canvas ref={ref} aria-hidden data-testid="confetti" className="pointer-events-none absolute inset-0 z-30 size-full" />;
}
