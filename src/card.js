// Keeping score. A hole's entry is { score, putts, auto }: putts may be null when not kept,
// and auto means the score was counted from tracked shots, so more putts mean a higher score.
export const start = (tracked, putts) => ({ score: tracked + putts, putts, auto: true });

// One tap up or down. A blank score starts at par, and blank putts start at two.
export function nudgeScore(e, d, par) {
  if (!e) return { score: par || 4, putts: null, auto: false };
  return { ...e, score: Math.min(20, Math.max(e.putts ? e.putts + (e.auto ? 0 : 1) : 1, e.score + d)), auto: false };
}
export function nudgePutts(e, d, par) {
  e ||= { score: par || 4, putts: null, auto: false };
  const putts = e.putts === null ? Math.min(2, e.score - 1) : Math.max(0, e.putts + d);
  if (e.auto) return { ...e, putts, score: e.score + putts - (e.putts ?? putts) };
  return { ...e, putts: Math.min(putts, e.score - 1) };
}

export const toPar = (n) => (n === 0 ? 'E' : n > 0 ? `+${n}` : `−${-n}`);
export function called(score, par) {
  if (score === 1) return 'Hole in one';
  if (!par) return `${score} strokes`;
  return { '-3': 'Albatross', '-2': 'Eagle', '-1': 'Birdie', 0: 'Par', 1: 'Bogey', 2: 'Double bogey', 3: 'Triple bogey' }[score - par] || `${toPar(score - par)}`;
}

// Totals over the holes that have a score. A green counts as hit when it was reached with two putts left for par.
export function totals(holes, entries) {
  const t = { holes: 0, score: 0, par: 0, putts: 0, putted: 0, greens: 0, known: true };
  for (const h of holes) {
    const e = entries[h.ref];
    if (!e) continue;
    t.holes++; t.score += e.score;
    if (h.par) t.par += h.par; else t.known = false;
    if (e.putts !== null) { t.putts += e.putts; t.putted++; if (h.par && e.score - e.putts <= h.par - 2) t.greens++; }
  }
  return { ...t, over: t.known && t.holes ? t.score - t.par : null };
}
