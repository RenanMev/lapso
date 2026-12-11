import type { KeyboardEvent } from "react";

const KEY_NAMES: Record<string, string> = { Space: "Space", Enter: "Enter", Backquote: "`", Slash: "/", Period: ".", Comma: "," };

/** Converte um keydown em acelerador do Tauri, ex.: "Ctrl+Alt+N". */
export function toAccelerator(e: KeyboardEvent): string | null {
  const code = e.nativeEvent.code;
  let key: string | undefined;
  if (/^Key[A-Z]$/.test(code)) key = code.slice(3);
  else if (/^Digit\d$/.test(code)) key = code.slice(5);
  else if (/^F\d{1,2}$/.test(code)) key = code;
  else key = KEY_NAMES[code];
  if (!key) return null;
  const mods = [e.ctrlKey && "Ctrl", e.altKey && "Alt", e.shiftKey && "Shift", e.metaKey && "Super"].filter(Boolean);
  if (mods.length === 0) return null; // atalho global sem modificador atrapalharia a digitação
  return [...mods, key].join("+");
}

const USED_WHEN_TYPING = /^(Ctrl\+(Shift\+)?[ACVXYZ]|Ctrl\+Enter|Shift\+[^F].*|Shift\+F|Alt\+F4)$/;

export const conflictsWithTyping = (accelerator: string) => USED_WHEN_TYPING.test(accelerator);
