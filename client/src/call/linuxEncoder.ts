import { linuxDesktop } from "../platform/desktop";

let worker: Worker | null = null;

// INVARIANT: call this before the sender's first frame, as the first keyframe already needs the fix.
export function sendHeadersFirst(sender: RTCRtpSender) {
  if (!linuxDesktop) return;
  worker ??= new Worker(new URL("headersFirstWorker.ts", import.meta.url), { type: "module" });
  sender.transform = new RTCRtpScriptTransform(worker);
}
