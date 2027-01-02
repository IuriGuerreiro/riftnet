interface Unit {
  start: number;
  end: number;
  rank: number;
}

const RANKS: Record<number, number> = { 9: 0, 7: 1, 8: 2 };
const PICTURE_RANK = 3;

function splitUnits(data: Uint8Array): Unit[] {
  const units: Unit[] = [];
  for (let i = 0; i + 3 < data.length; i++) {
    if (data[i] !== 0 || data[i + 1] !== 0 || data[i + 2] !== 1) continue;
    const start = i > 0 && data[i - 1] === 0 ? i - 1 : i;
    const previous = units.at(-1);
    if (previous) previous.end = start;
    const type = (data[i + 3] ?? 0) & 31;
    units.push({ start, end: data.length, rank: RANKS[type] ?? PICTURE_RANK });
    i += 3;
  }
  return units;
}

// WARN: some Linux graphics drivers put a keyframe's picture before the SPS and PPS headers needed to decode it. Graphics card decoders then show a black screen.
export function headersFirst(data: Uint8Array): Uint8Array<ArrayBuffer> | null {
  const units = splitUnits(data);
  if (units[0]?.start !== 0) return null;
  const ordered = units.toSorted((a, b) => a.rank - b.rank);
  if (ordered.every((unit, i) => unit === units[i])) return null;
  const out = new Uint8Array(data.length);
  let at = 0;
  for (const { start, end } of ordered) {
    out.set(data.subarray(start, end), at);
    at += end - start;
  }
  return out;
}
