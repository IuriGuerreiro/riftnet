export type Presence = "online" | "idle" | "offline";

export interface Person {
  id: string;
  name: string;
  username: string;
  presence: Presence;
  activity?: { kind: "game" | "screen" | "voice"; title: string; text: string };
}

export interface Conversation {
  id: string;
  name: string;
  memberIds: string[];
  group: boolean;
  preview: string;
  time: string;
  unread: number;
}

export interface Channel {
  id: string;
  name: string;
  kind: "announcement" | "text" | "voice";
  unread?: number | "dot";
  memberIds?: string[];
}

export interface Server {
  id: string;
  name: string;
  unread?: number | "dot";
  channels: Channel[];
}

export interface Message {
  id: string;
  authorId: string;
  time: string;
  text: string;
  isNew?: boolean;
  replyTo?: { authorId: string; text: string };
  file?: { name: string; size: string };
}

export const me: Person = { id: "kai", name: "Kai", username: "kai.fps", presence: "online" };

export const friends: Person[] = [
  {
    id: "eli",
    name: "Eli",
    username: "eli",
    presence: "online",
    activity: { kind: "game", title: "Rocket League", text: "Playing Rocket League" },
  },
  {
    id: "jules",
    name: "Jules",
    username: "jules",
    presence: "online",
    activity: { kind: "screen", title: "Sharing screen", text: "Sharing a screen" },
  },
  {
    id: "mira",
    name: "Mira",
    username: "mira",
    presence: "online",
    activity: { kind: "voice", title: "Review room", text: "In voice · Review room" },
  },
  { id: "noor", name: "Noor", username: "noor", presence: "online" },
  { id: "ren", name: "Ren", username: "ren", presence: "online" },
  {
    id: "sam",
    name: "Sam",
    username: "sam",
    presence: "online",
    activity: { kind: "game", title: "Counter-Strike 2", text: "Playing Counter-Strike 2" },
  },
  { id: "tess", name: "Tess", username: "tess", presence: "idle" },
  { id: "sora", name: "Sora", username: "sora", presence: "offline" },
];

export const received: Person[] = [
  { id: "ada", name: "Ada", username: "ada", presence: "offline" },
  { id: "remy", name: "Remy", username: "remy.w", presence: "offline" },
];

export const sent: Person[] = [{ id: "lin", name: "Lin", username: "lin", presence: "offline" }];

const people = new Map([me, ...friends, ...received, ...sent].map((p) => [p.id, p]));
export const personById = (id: string) => people.get(id) ?? me;

function dm(id: string, preview: string, time: string, unread = 0): Conversation {
  return { id, name: personById(id).name, memberIds: [id], group: false, preview, time, unread };
}

export const conversations: Conversation[] = [
  dm("mira", "Can you share your screen?", "18:42", 2),
  {
    id: "trio",
    name: "Northline trio",
    memberIds: ["jules", "sam"],
    group: true,
    preview: "Jules: I’ll take the first round.",
    time: "18:37",
    unread: 4,
  },
  dm("noor", "You: Let’s start at 19:00.", "18:09"),
  dm("tess", "The replay is in review.", "17:50"),
  dm("eli", "You: I’ll send the invite.", "16:14"),
  {
    id: "weekend",
    name: "Weekend queue",
    memberIds: ["ren", "eli"],
    group: true,
    preview: "Ren: Saturday works for me.",
    time: "Yesterday",
    unread: 0,
  },
  dm("sam", "Back in ten.", "Yesterday"),
  dm("sora", "Thanks for the notes!", "Mon"),
];

export const servers: Server[] = [
  {
    id: "northline",
    name: "Northline",
    channels: [
      { id: "announcements", name: "announcements", kind: "announcement" },
      { id: "general", name: "general", kind: "text", unread: 5 },
      { id: "match-review", name: "match-review", kind: "text" },
      { id: "practice-times", name: "practice-times", kind: "text" },
      { id: "clips", name: "clips", kind: "text", unread: "dot" },
      {
        id: "review-room",
        name: "Review room",
        kind: "voice",
        memberIds: ["mira", "jules", "kai"],
      },
      { id: "warmup", name: "Warmup", kind: "voice" },
    ],
  },
  {
    id: "west-coast",
    name: "West Coast League",
    unread: 3,
    channels: [
      { id: "wcl-general", name: "general", kind: "text", unread: 3 },
      { id: "wcl-schedule", name: "schedule", kind: "text" },
      { id: "wcl-lobby", name: "Lobby", kind: "voice" },
    ],
  },
  {
    id: "undertow",
    name: "Undertow",
    unread: "dot",
    channels: [{ id: "ut-general", name: "general", kind: "text", unread: "dot" }],
  },
  {
    id: "observatory",
    name: "The Observatory",
    channels: [{ id: "ob-general", name: "general", kind: "text" }],
  },
];

export const channelMessages: Message[] = [
  {
    id: "1",
    authorId: "jules",
    time: "18:17",
    text: "I keep getting caught on the rotate. Can we go over round six?",
  },
  {
    id: "2",
    authorId: "mira",
    time: "18:20",
    text: "Try the lower route. You can get to A before they cross mid.",
  },
  { id: "3", authorId: "kai", time: "18:22", text: "Where do you want me to hold?" },
  {
    id: "4",
    authorId: "mira",
    time: "18:25",
    text: "Stay by the stairs until Jules calls it. Then swing together.",
    isNew: true,
  },
  {
    id: "5",
    authorId: "jules",
    time: "18:26",
    text: "Got it. I’ll call the cross.",
    replyTo: { authorId: "mira", text: "Stay by the stairs until Jules calls it." },
  },
];

export function dmMessages(otherId: string): Message[] {
  return [
    { id: "1", authorId: otherId, time: "18:04", text: "Did you save the last match?" },
    {
      id: "2",
      authorId: "kai",
      time: "18:05",
      text: "Yeah, I’ve got the whole thing. I can trim it down to the last few rounds.",
    },
    {
      id: "3",
      authorId: otherId,
      time: "18:08",
      text: "Keep the first half too. I want to check our setup before the switch.",
    },
    {
      id: "4",
      authorId: "kai",
      time: "18:15",
      text: "I’ll leave it uncut.",
      file: { name: "round-six-notes.txt", size: "2.84 KB" },
    },
    {
      id: "5",
      authorId: otherId,
      time: "18:41",
      text: "I’m in the review room now.",
      isNew: true,
    },
    { id: "6", authorId: otherId, time: "18:41", text: "Can you share your screen?" },
  ];
}
