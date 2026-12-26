export const WATCH = "watch";
const HIDDEN_MS = 3_000;

let channel: RTCDataChannel | null = null;
let videos = 0;
const elements = new Set<Element>();
let said = "";
let hiding = 0;
let listeners: AbortController | null = null;

const inPip = () => {
  const pip = document.pictureInPictureElement;
  return pip !== null && (elements.size === 0 || elements.has(pip));
};

const watching = () => videos > 0 && (document.visibilityState === "visible" || inPip());

function say(message: "0" | "1") {
  if (channel?.readyState !== "open" || said === message) return;
  said = message;
  channel.send(message);
}

function sync() {
  window.clearTimeout(hiding);
  if (watching()) say("1");
  else hiding = window.setTimeout(() => say("0"), HIDDEN_MS);
}

export function showStream(element?: Element | null) {
  videos++;
  if (element) elements.add(element);
  sync();
  return () => {
    videos--;
    if (element) elements.delete(element);
    sync();
  };
}

// INVARIANT: an older server never answers, so a stream counts as watched until told otherwise.
export function attachWatch(ch: RTCDataChannel, watched: (watched: boolean) => void) {
  detachWatch();
  channel = ch;
  listeners = new AbortController();
  const { signal } = listeners;
  for (const event of ["visibilitychange", "enterpictureinpicture", "leavepictureinpicture"])
    document.addEventListener(event, sync, { signal });
  ch.onopen = sync;
  ch.onmessage = (e: MessageEvent<unknown>) => {
    if (channel === ch && (e.data === "0" || e.data === "1")) watched(e.data === "1");
  };
  ch.onclose = () => {
    if (channel === ch) watched(true);
  };
}

export function detachWatch() {
  listeners?.abort();
  window.clearTimeout(hiding);
  channel = listeners = null;
  said = "";
}
