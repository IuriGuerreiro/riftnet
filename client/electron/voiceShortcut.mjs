import { loadNative } from "./native.mjs";

export const PUSH_TO_TALK_EVENT = "voice://push-to-talk";

export function voiceShortcutCommands(emit) {
  const onKey = (err, event) => {
    if (err || !Array.isArray(event)) return;
    const [key, pressed] = event;
    emit(PUSH_TO_TALK_EVENT, [String(key), Boolean(pressed)]);
  };
  function set(key) {
    const native = loadNative();
    if (!native) {
      if (key) throw new Error("Global shortcuts aren't available in this build");
      return;
    }
    native.voiceShortcutSet(key ?? null, onKey);
  }
  return {
    commands: {
      voice_shortcut: ({ key }) => {
        set(typeof key === "string" ? key : null);
        return null;
      },
    },
    release: () => {
      set(null);
    },
  };
}
