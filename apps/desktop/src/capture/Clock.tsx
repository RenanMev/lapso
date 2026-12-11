import { useEffect, useState } from "react";

const WARN_AT = 105;

const clock = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;

export function Clock() {
  const [seconds, setSeconds] = useState(0);

  useEffect(() => {
    const start = Date.now();
    const timer = setInterval(() => setSeconds(Math.floor((Date.now() - start) / 1000)), 250);
    return () => clearInterval(timer);
  }, []);

  return (
    <span className="clock" aria-hidden>
      {clock(seconds)}
      {seconds >= WARN_AT && " de 2:00"}
    </span>
  );
}
