import { loadNative } from "./native.mjs";

export const PUSH_TO_TALK_EVENT = "voice://push-to-talk";

export function voiceShortcutCommands(emit) {
  const onKey = (err, key, pressed) => {
    if (!err) emit(PUSH_TO_TALK_EVENT, [key, pressed]);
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
