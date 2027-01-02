import { hashId } from "@riftnet/client-shared/tone";

export { toneFor } from "@riftnet/client-shared/tone";

const PEOPLE = ["#0084d1", "#009966", "#7f22fe", "#c65f00", "#ec003f"] as const;

export const personTone = (id: string) => ({
  bg: PEOPLE[hashId(id) % PEOPLE.length] ?? PEOPLE[0],
  fg: "#ffffff",
});
