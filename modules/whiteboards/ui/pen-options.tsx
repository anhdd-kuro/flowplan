"use client";
// The pen's options on the board (#455): the colour (palette and colour
// wheel), three widths and the opacity of the pen or the highlighter – which
// of the two is a segment of the drawing switch above. Each kind keeps
// its own colour, width and opacity; the last used setting is remembered on
// this device (modules/whiteboards/whiteboard-pen.ts).
import { Highlighter } from "@phosphor-icons/react";
import { useT } from "@/modules/i18n/ui/i18n";
import { strokeColors } from "@/modules/whiteboards/whiteboard-model";
import { HIGHLIGHTER_COLORS, HIGHLIGHTER_OPACITY, HIGHLIGHTER_WIDTHS, MIN_OPACITY, OPACITY_STEP, PEN_WIDTHS, cleanOpacity, strokeLook, type PenSettings, type PenStyle } from "@/modules/whiteboards/whiteboard-pen";
import type { WhiteboardItem } from "@/modules/whiteboards/whiteboard-model";
import { Select } from "@/modules/ui/ui/select";
import { BoardColorPicker } from "./board-color-picker";

const PEN_PREVIEWS = ["h-0.5", "h-0.75", "h-1.5"];
const HIGHLIGHTER_PREVIEWS = ["h-1.5", "h-2.5", "h-3.5"];

export function PenOptions({ settings, onChange }: { settings: PenSettings; onChange: (next: PenSettings) => void }) {
  const t = useT();
  const mode = settings.mode;
  const style = settings[mode];
  const highlighter = mode === "highlighter";
  const palette = highlighter ? HIGHLIGHTER_COLORS : strokeColors;
  const widths: readonly number[] = highlighter ? HIGHLIGHTER_WIDTHS : PEN_WIDTHS;
  const set = (patch: Partial<PenStyle>) => onChange({ ...settings, [mode]: { ...style, ...patch } });
  const percent = Math.round(style.opacity * 100);
  return (
    <>
      {/* Pen or highlighter are segments of the drawing tool's switch
          (whiteboard.tsx); here the colours in one even row, then the
          width, then the opacity. */}
      <div className="display-grid grid-cols-[repeat(9,1.5rem)] justify-between justify-items-center gap-0.5 px-0.5 pt-1 pb-1.5 pointer-coarse:grid-cols-[repeat(9,1.875rem)]" role="group" aria-label={highlighter ? t("Textmarkerfarbe", "Highlighter colour") : t("Stiftfarbe", "Pen colour")}>
        {palette.map((c) => (
          <button
            key={c}
            className={`wb-swatch line place-self-center pointer-coarse:size-6.5 ${style.color === c ? "active" : ""}`}
            style={{ borderColor: c }}
            aria-label={highlighter ? t(`Textmarkerfarbe ${c}`, `Highlighter colour ${c}`) : t(`Stiftfarbe ${c}`, `Pen colour ${c}`)}
            aria-pressed={style.color === c}
            onClick={() => set({ color: c })}
          />
        ))}
        <BoardColorPicker inline label={t("Eigene Farbe", "Custom colour")} value={style.color} presets={palette} onPick={(color) => set({ color })} />
      </div>
      <div className="flex gap-1 border-0 border-t border-solid border-border px-0.5 py-1.5" role="group" aria-label={t("Strichstärke", "Line width")}>
        {widths.map((w, i) => {
          const name = i === 0 ? t("Fein", "Fine||pen width") : i === 1 ? t("Mittel", "Medium") : t("Breit", "Bold||pen width");
          return (
            <button key={w} className={`flex h-7.5 flex-1 items-center justify-center px-2 py-0 pointer-coarse:h-10 ${style.width === w ? "active" : ""}`} aria-pressed={style.width === w} aria-label={name} title={name} onClick={() => set({ width: w })}>
              <span className={`block w-6.5 rounded-full bg-current ${highlighter ? HIGHLIGHTER_PREVIEWS[i] : PEN_PREVIEWS[i]} ${highlighter ? "opacity-45" : ""}`} aria-hidden="true" />
            </button>
          );
        })}
      </div>
      <label className="wb-pen-opacity m-0 display-grid grid-cols-[auto_minmax(0,1fr)_3.2em] items-center gap-2 border-0 border-t border-solid border-border px-0.5 py-1.5 text-[0.75rem] text-secondary-text">
        <span>{t("Deckkraft", "Opacity")}</span>
        <input
          className="w-full min-w-0 accent-primary"
          type="range"
          min={MIN_OPACITY * 100}
          max={100}
          step={OPACITY_STEP * 100}
          value={percent}
          aria-valuetext={`${percent} %`}
          onChange={(e) => set({ opacity: cleanOpacity(Number(e.target.value) / 100) })}
        />
        <output className="text-right tabular-nums">{percent} %</output>
      </label>
    </>
  );
}

// Selected strokes in the style bar: their opacity and whether they are
// highlighter strokes.
const OPACITY_CHOICES = [100, 75, 50, Math.round(HIGHLIGHTER_OPACITY * 100), 25];
export function PenLookControls({ selected, onSet }: { selected: WhiteboardItem[]; onSet: (props: Partial<WhiteboardItem>) => void }) {
  const t = useT();
  const first = selected.find((i) => i.type === "pen");
  if (!first) return null;
  const look = strokeLook(first);
  const percent = Math.round((look.opacity ?? 1) * 100);
  const choices = [...new Set([...OPACITY_CHOICES, percent])].sort((a, b) => b - a);
  return (
    <>
      <Select aria-label={t("Deckkraft", "Opacity")} value={percent} onChange={(e) => onSet({ opacity: Number(e.target.value) >= 100 ? undefined : cleanOpacity(Number(e.target.value) / 100) })}>
        {choices.map((p) => (
          <option key={p} value={p}>
            {p} %
          </option>
        ))}
      </Select>
      <button
        className={look.highlight ? "active" : ""}
        aria-pressed={look.highlight}
        aria-label={t("Textmarker", "Highlighter")}
        title={t("Als Textmarker über Bildern (multipliziert)", "As a highlighter over pictures (multiplied)")}
        onClick={() => onSet({ highlight: look.highlight ? undefined : true })}
      >
        <Highlighter size={16} />
      </button>
    </>
  );
}
