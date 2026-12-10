import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { Command } from "cmdk";
import { Icon } from "./Icon";

export interface PickerOption {
  value: string;
  label: string;
  recommended?: boolean;
}

export interface PickerGroup {
  heading?: string;
  options: PickerOption[];
}

interface Props {
  id: string;
  labelId: string;
  value: string;
  groups: PickerGroup[];
  icon: (value: string) => ReactNode;
  placeholder: string;
  empty: string;
  allowCustom?: boolean;
  describedBy?: string;
  invalid?: boolean;
  onChange: (value: string) => void;
}

const MAX_HEIGHT = 330;
const GAP = 6;
const TITLEBAR = 38;

const Recommended = () => (
  <span className="recommended">
    <Icon name="star" /> Recomendado
  </span>
);

export function Picker({ id, labelId, value, groups, icon, placeholder, empty, allowCustom, describedBy, invalid, onChange }: Props) {
  const popId = useId();
  const button = useRef<HTMLButtonElement>(null);
  const pop = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");

  const options = groups.flatMap((g) => g.options);
  const selected = options.find((o) => o.value === value);
  const current = selected?.label ?? value;
  const typed = query.trim();

  useEffect(() => {
    const el = pop.current!;
    const stop = (e: MouseEvent) => e.stopPropagation();
    el.addEventListener("mousedown", stop);
    return () => el.removeEventListener("mousedown", stop);
  }, []);

  const place = () => {
    const el = pop.current!;
    const r = button.current!.getBoundingClientRect();
    const below = window.innerHeight - r.bottom - GAP * 2;
    const above = r.top - TITLEBAR - GAP * 2;
    const up = below < Math.min(MAX_HEIGHT, 220) && above > below;
    el.style.left = `${r.left}px`;
    el.style.width = `${r.width}px`;
    el.style.top = up ? "auto" : `${r.bottom + GAP}px`;
    el.style.bottom = up ? `${window.innerHeight - r.top + GAP}px` : "auto";
    el.style.maxHeight = `${Math.min(MAX_HEIGHT, up ? above : below)}px`;
  };

  const pick = (v: string) => {
    onChange(v);
    pop.current?.hidePopover();
  };

  return (
    <>
      <button
        ref={button}
        id={id}
        type="button"
        className={`picker-btn${current ? "" : " empty"}`}
        popoverTarget={popId}
        aria-haspopup="listbox"
        aria-labelledby={`${labelId} ${id}`}
        aria-describedby={describedBy}
        aria-invalid={invalid}
      >
        {icon(value)}
        <span className="ti">{current || placeholder}</span>
        {selected?.recommended && <Recommended />}
        <Icon name="chevron" />
      </button>
      <div
        ref={pop}
        id={popId}
        popover="auto"
        className="picker"
        onBeforeToggle={(e) => {
          if (e.newState === "open") place();
        }}
        onToggle={(e) => {
          setQuery("");
          setOpen(e.newState === "open");
        }}
        onKeyDown={(e) => {
          if (e.key !== "Escape" && e.key !== "Tab") return;
          if (e.key === "Escape") e.stopPropagation();
          pop.current?.hidePopover();
        }}
      >
        {open && (
          <Command label={placeholder} defaultValue={value} loop>
            <Command.Input autoFocus value={query} onValueChange={setQuery} placeholder="Buscar" />
            <Command.List>
              <Command.Empty>{empty}</Command.Empty>
              {groups.map((g, i) =>
                g.options.length ? (
                  <Command.Group key={g.heading ?? i} heading={g.heading}>
                    {g.options.map((o) => (
                      <Command.Item key={o.value} value={o.value || o.label} keywords={[o.label]} onSelect={() => pick(o.value)}>
                        {icon(o.value)}
                        <span className="ti">{o.label}</span>
                        {o.recommended && <Recommended />}
                        {o.value === value && <Icon name="check" />}
                      </Command.Item>
                    ))}
                  </Command.Group>
                ) : null,
              )}
              {allowCustom && typed && !options.some((o) => o.value === typed) && (
                <Command.Group heading="Outro">
                  <Command.Item value={`outro ${typed}`} onSelect={() => pick(typed)}>
                    {icon(typed)}
                    <span className="ti">Usar “{typed}”</span>
                  </Command.Item>
                </Command.Group>
              )}
            </Command.List>
          </Command>
        )}
      </div>
    </>
  );
}
