import { Clapperboard, Loader2, Scissors } from "lucide-react";
import { useState } from "react";

import { Button, Modal } from "@/components/form";
import { cn } from "@/lib/utils";
import { localScreenTrack, myId } from "@/stores/calls";
import { useChat } from "@/stores/chat";
import { useConnection } from "@/stores/connection";

import { useAudioSettings } from "./audioPreferences";
import { useClips } from "./clips";

export function ClipControls({ conversationId }: { conversationId: bigint }) {
  const { enabled, capturing, preview, enable, disable, capture } = useClips();
  const clipSeconds = useAudioSettings((s) => s.clipSeconds);
  return (
    <>
      <button
        type="button"
        aria-pressed={enabled}
        title={
          enabled
            ? "Stop keeping recent footage"
            : `Keep at least the last ${clipSeconds} seconds of your screen on this device so you can clip it. Video only, no voice.`
        }
        onClick={() => (enabled ? disable() : enable(localScreenTrack()))}
        className={cn(
          "flex h-5 shrink-0 items-center gap-1 rounded px-1.5 text-[10px] font-semibold",
          enabled ? "bg-brand/25 text-brand-text" : "text-muted-foreground hover:bg-surface-3",
        )}
      >
        <Clapperboard className="size-3" />
        {enabled ? "Clips on" : "Clips"}
      </button>
      {enabled && (
        <button
          type="button"
          aria-label="Clip recent moment"
          title="Clip recent moment"
          disabled={capturing}
          onClick={() => void capture()}
          className="grid size-5 shrink-0 place-items-center rounded text-brand-text hover:bg-brand/25 disabled:opacity-50"
        >
          {capturing ? (
            <Loader2 className="size-3 animate-spin motion-reduce:animate-none" />
          ) : (
            <Scissors className="size-3" />
          )}
        </button>
      )}
      {preview && <ClipDialog key={preview.url} conversationId={conversationId} />}
    </>
  );
}

export function ClipStatus() {
  const error = useClips((s) => s.error);
  const preview = useClips((s) => s.preview);
  if (!error || preview) return null;
  return (
    <p role="status" className="mt-1 text-[11px] text-warning">
      {error}
    </p>
  );
}

function ClipDialog({ conversationId }: { conversationId: bigint }) {
  const { preview, uploading, error, discard, share } = useClips();
  const ws = useConnection((s) => s.ws);
  const [seconds, setSeconds] = useState<number | null>(null);
  if (!preview) return null;
  const busy = uploading !== null;
  const shown = seconds ?? Math.round(preview.durationMs / 1000);

  const send = async () => {
    const me = myId();
    if (!ws || me === undefined) return;
    await share(conversationId, (id) => useChat.getState().send(ws, me, "", [id], conversationId));
  };

  return (
    <Modal
      open
      wide
      title="Share a clip"
      onClose={() => !busy && discard()}
      footer={
        <>
          <Button variant="ghost" disabled={busy} onClick={discard}>
            Discard
          </Button>
          <Button disabled={busy || !ws} onClick={() => void send()}>
            {uploading ?? "Share to call chat"}
          </Button>
        </>
      }
    >
      <video
        src={preview.url}
        controls
        muted
        playsInline
        className="aspect-video w-full rounded-lg bg-black"
        onLoadedMetadata={(e) => {
          const d = e.currentTarget.duration;
          if (Number.isFinite(d)) setSeconds(Math.round(d));
        }}
      />
      <p className="text-xs text-muted-foreground">
        About {shown}s of your screen, video only. It stays on this device until you share it.
      </p>
      {error && <p className="text-xs text-warning">{error}</p>}
    </Modal>
  );
}
