"use client";
// Escape for the menus and dialogs of the fork's Base UI parts (the
// dropdown menu of modules/ui/ui/dropdown-menu.tsx, Modal and the confirm
// dialog), the way Radix handled it before (#232): one listener on the
// document in the capture phase, before any element sees the key, and only
// the layer opened last takes it. Base UI's own Escape runs later, on the
// document in the bubble phase, and per popup without knowing the others –
// a menu inside a dialog would close the dialog too – so those parts cancel
// it and register here instead.

import { useEffect, useLayoutEffect, useRef, type RefObject } from "react";

export type EscapeLayer = (event: KeyboardEvent) => void;

const layers: EscapeLayer[] = [];

function onKeyDown(event: KeyboardEvent) {
  if (event.key !== "Escape") return;
  layers[layers.length - 1]?.(event);
}

// Registers a layer while it is open; returns the function that removes it.
export function pushEscapeLayer(layer: EscapeLayer): () => void {
  if (!layers.length) document.addEventListener("keydown", onKeyDown, true);
  layers.push(layer);
  return () => {
    const i = layers.lastIndexOf(layer);
    if (i >= 0) layers.splice(i, 1);
    if (!layers.length) document.removeEventListener("keydown", onKeyDown, true);
  };
}

// Registers a layer while `open`; the handler may change between renders
// without re-registering.
export function useEscapeLayer(open: boolean, handler: EscapeLayer): void {
  const latest = useRef(handler);
  useLayoutEffect(() => {
    latest.current = handler;
  });
  useEffect(() => {
    if (!open) return;
    return pushEscapeLayer((event) => latest.current(event));
  }, [open]);
}

// Base UI's dialog stops arrow keys, Home and End at the dialog
// (stopPropagation); Radix let them reach the document, where dialogs such
// as the inbox sorting listen for them (inbox-sort.tsx: → skips).
export function keepKeysGoing(event: { preventBaseUIHandler?: () => void }) {
  event.preventBaseUIHandler?.();
}

// Base UI keeps a closed popup in the document until its exit animations
// end (a frame at least); Radix removed it at once when there were none, and
// the app has none. Ends the closing at once: a menu opened right after
// another one never finds the old one still there (offline-keep.spec.ts).
export function useUnmountOnClose(open: boolean): RefObject<{ unmount: () => void } | null> {
  const actions = useRef<{ unmount: () => void } | null>(null);
  useLayoutEffect(() => {
    if (!open) actions.current?.unmount();
  }, [open]);
  return actions;
}

// For tests: how many layers are open.
export function escapeLayerCount() {
  return layers.length;
}
