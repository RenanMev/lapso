import { useLayoutEffect, type RefObject } from "react";

const FOCUSABLE = 'button, input, select, textarea, summary, [href], [tabindex]:not([tabindex="-1"])';

export function useDialogFocus(ref: RefObject<HTMLElement | null>) {
  useLayoutEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;

    const trigger = document.activeElement;
    const getFocusable = () =>
      Array.from(dialog.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(
        (element) =>
          element.tabIndex >= 0 &&
          !element.matches(":disabled") &&
          element.getClientRects().length > 0 &&
          getComputedStyle(element).visibility === "visible",
      );

    (getFocusable()[0] ?? dialog).focus();

    const handleTab = (event: KeyboardEvent) => {
      if (event.key !== "Tab") return;

      // Num grupo de opções, o Tab só para na marcada.
      const focusable = getFocusable().filter((element) => !element.matches('[type="radio"]:not(:checked)'));
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      const active = document.activeElement;
      const outsideControls = active === dialog || !dialog.contains(active);
      if (outsideControls || active === (event.shiftKey ? first : last)) {
        event.preventDefault();
        (event.shiftKey ? last : first)?.focus();
      }
    };

    const handleMouseDown = (event: MouseEvent) => {
      const target = event.target;
      if (!(target instanceof Element)) return;

      const control = target.closest(FOCUSABLE) ?? target.closest("label")?.control;
      if (getFocusable().some((element) => element === control)) return;

      event.preventDefault();
      dialog.focus();
    };

    const keepFocusInside = (event: FocusEvent) => {
      if (event.target instanceof Node && !dialog.contains(event.target)) dialog.focus();
    };

    dialog.addEventListener("keydown", handleTab);
    dialog.addEventListener("mousedown", handleMouseDown);
    document.addEventListener("focusin", keepFocusInside);
    return () => {
      dialog.removeEventListener("keydown", handleTab);
      dialog.removeEventListener("mousedown", handleMouseDown);
      document.removeEventListener("focusin", keepFocusInside);
      if (trigger instanceof HTMLElement && trigger.isConnected) trigger.focus();
    };
  }, [ref]);
}
