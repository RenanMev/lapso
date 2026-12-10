import { useEffect, useRef, type RefObject } from "react";

const STEP = 6;
const BAR = 3;
const SAMPLE_MS = 80;
const SWEEP_MS = 1400;
const SWEEP_WIDTH = 70;
const FADE_MS = 300;

export function Wave({ levels, reading }: { levels: RefObject<number[]>; reading: boolean }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const isReading = useRef(reading);
  isReading.current = reading;

  useEffect(() => {
    const el = canvas.current!;
    const ctx = el.getContext("2d")!;
    const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const { clientWidth: width, clientHeight: height } = el;
    el.width = width * devicePixelRatio;
    el.height = height * devicePixelRatio;
    ctx.scale(devicePixelRatio, devicePixelRatio);
    ctx.fillStyle = "#ececef";

    let frame = 0;
    let last = performance.now();
    let head = 0;
    let read = 0;

    const draw = (now: number) => {
      const passed = now - last;
      last = now;
      const heard = levels.current.length;
      head = still || isReading.current ? heard : Math.min(heard, head + (passed / SAMPLE_MS) * Math.max(1, (heard - head) / 2));
      read = isReading.current ? Math.min(1, read + passed / FADE_MS) : 0;
      const light = ((now % SWEEP_MS) / SWEEP_MS) * (width + SWEEP_WIDTH * 4) - SWEEP_WIDTH * 2;

      ctx.clearRect(0, 0, width, height);
      for (let k = Math.floor(head) - Math.ceil(width / STEP); k < head; k++) {
        const x = width - (head - k) * STEP;
        const tall = 3 + (height - 3) * Math.min(1, 1.3 * (levels.current[k] ?? 0) ** 0.6) * Math.min(1, head - k);
        const alive = k < 0 ? 0.14 : 0.3 + 0.7 * (x / width);
        const lit = still ? 0.35 : 0.18 + 0.82 * Math.exp(-(((x - light) / SWEEP_WIDTH) ** 2));
        ctx.globalAlpha = Math.max(0, alive + (lit - alive) * read);
        ctx.beginPath();
        ctx.roundRect(x, (height - tall) / 2, BAR, tall, BAR / 2);
        ctx.fill();
      }
      frame = requestAnimationFrame(draw);
    };
    frame = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(frame);
  }, [levels]);

  return <canvas ref={canvas} className="wave" aria-hidden />;
}
