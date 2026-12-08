"use client";
// Escape for the menus and dialogs of the fork's Base UI parts (the
// dropdown menu of modules/ui/ui/dropdown-menu.tsx, Modal and the confirm
// dialog), the way Radix handled it before (#232): one listener on the
// document in the capture phase, before any element sees the key, and only
// the layer opened last takes it. Base UI's own Escape runs later, on the
// document in the bubble phase, and per popup without knowing the others –
// a menu inside a dialog would close the dialog too – so those parts cancel
// it and register here instead.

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

// For tests: how many layers are open.
export function escapeLayerCount() {
  return layers.length;
}
