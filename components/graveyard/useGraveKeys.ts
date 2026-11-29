"use client";

import { useEffect, type Dispatch, type RefObject, type SetStateAction } from "react";
import type { LinkResult } from "@/lib/scan/types";
import { graveId } from "./GraveCard";
import { walkKey } from "./GraveList";
import { RESURRECTABLE } from "./spirits";

type Keys = {
  inputRef: RefObject<HTMLElement | null>;
  listRef: RefObject<HTMLOListElement | null>;
  sorted: LinkResult[];
  setOpenGrave: Dispatch<SetStateAction<string | null>>;
  setSeance: (url: string) => void;
};

  // Keyboard: "/" focuses the input, j/k walk the graves, Enter opens evidence, s opens the séance, Esc closes.
export function useGraveKeys({ inputRef, listRef, sorted, setOpenGrave, setSeance }: Keys) {
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      const t = e.target as HTMLElement;
      const typing = t.closest("input, textarea, select, [contenteditable=true]");
      if (e.key === "/" && !typing) {
        e.preventDefault();
        inputRef.current?.focus();
        return;
      }
      if (typing || e.metaKey || e.ctrlKey || e.altKey) return;
      const grave = t.classList.contains("grave") ? sorted.find((r) => graveId(r.url) === t.id) : undefined;
      if (e.key === "j" || e.key === "k") {
        const items = Array.from(listRef.current?.querySelectorAll<HTMLElement>(":scope > .grave") ?? []);
        if (!items.length) return;
        const cur = items.findIndex((el) => el.contains(document.activeElement));
        const next = walkKey(cur, items.length, e.key);
        if (next === null) return;
        e.preventDefault();
        items[next].focus();
        items[next].scrollIntoView({ block: "nearest" });
      } else if (e.key === "Enter" && grave) setOpenGrave((o) => (o === grave.url ? null : grave.url));
      else if (e.key === "s" && grave && (grave.snapshot || RESURRECTABLE.has(grave.cls))) {
        e.preventDefault();
        setSeance(grave.url);
      } else if (e.key === "Escape") setOpenGrave(null);
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [sorted, inputRef, listRef, setOpenGrave, setSeance]);
}
