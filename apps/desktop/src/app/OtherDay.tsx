import { useId, useRef } from "react";
import { addDays, fromISODate, toISODate } from "@lapso/core";
import { dayHeading } from "../lib/views";

const GAP = 6;

export function OtherDay({ today, onPick }: { today: string; onPick: (date: string) => void }) {
  const id = useId();
  const button = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);

  const place = () => {
    const el = menu.current!;
    const r = button.current!.getBoundingClientRect();
    const up = window.innerHeight - r.bottom < el.offsetHeight + GAP * 2;
    el.style.left = `${r.left}px`;
    el.style.top = up ? "auto" : `${r.bottom + GAP}px`;
    el.style.bottom = up ? `${window.innerHeight - r.top + GAP}px` : "auto";
    el.querySelector("button")!.focus();
  };

  return (
    <>
      <button ref={button} className="btn" popoverTarget={id}>
        Outro dia
      </button>
      <div
        ref={menu}
        id={id}
        popover="auto"
        className="picker days"
        onToggle={(e) => e.newState === "open" && place()}
        onKeyDown={(e) => e.stopPropagation()}
      >
        {Array.from({ length: 7 }, (_, i) => toISODate(addDays(fromISODate(today), i + 1))).map((date) => (
          <button
            key={date}
            onClick={() => {
              menu.current!.hidePopover();
              onPick(date);
            }}
          >
            {dayHeading(date, today)}
          </button>
        ))}
      </div>
    </>
  );
}
