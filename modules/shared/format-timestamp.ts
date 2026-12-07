// 75 → "01:15", 3725 → "1:02:05".
export function formatTimestamp(total: number) {
  const s = Math.max(0, Math.floor(total));
  const h = Math.floor(s / 3600),
    m = Math.floor((s % 3600) / 60),
    sec = s % 60;
  const two = (n: number) => String(n).padStart(2, "0");
  return h ? `${h}:${two(m)}:${two(sec)}` : `${two(m)}:${two(sec)}`;
}
