// INVARIANT: same tones and hash as the desktop client (client/src/lib/tone.ts), so colors match.
const TONES = [
  { bg: "#232038", fg: "#c7c0ff" },
  { bg: "#1b2736", fg: "#9ec5f5" },
  { bg: "#182b27", fg: "#89d6be" },
  { bg: "#2d241a", fg: "#e6bf8c" },
  { bg: "#2c1f27", fg: "#e4a9c0" },
  { bg: "#22252e", fg: "#bec3d0" },
] as const;

function hashId(s: string) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i += 1) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return Math.abs(h);
}

const PEOPLE = ["#0084d1", "#009966", "#7f22fe", "#c65f00", "#ec003f"] as const;

export const toneFor = (id: string) => TONES[hashId(id) % TONES.length] ?? TONES[0];

export const personTone = (id: string) => ({
  bg: PEOPLE[hashId(id) % PEOPLE.length] ?? PEOPLE[0],
  fg: "#ffffff",
});
