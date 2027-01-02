import { Activity, X } from "lucide-react";
import { type ReactNode, useState } from "react";

import { Button } from "@/components/form";
import { cn } from "@/lib/utils";
import { testNetwork, useCalls } from "@/stores/calls";

import type { VideoStats } from "./callStats";
import { type Direction, MAX_MBPS, type NetworkResult, rate, type Rating } from "./networkTest";
import { useCallStats } from "./useCallStats";

const RATING: Record<Rating, { label: string; tone: string; hint: string }> = {
  good: { label: "Good", tone: "text-success", hint: "Ready for 1080p at 60 FPS." },
  risky: { label: "Risky", tone: "text-warning", hint: "The stream may lose quality at times." },
  weak: { label: "Too weak", tone: "text-destructive", hint: "The stream may freeze or blur." },
};

const percent = (value: number | null) => (value === null ? "–" : `${value.toFixed(1)}%`);
const megabits = (value: number) => `${value.toFixed(value < 10 ? 1 : 0)} Mbps`;

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <dt className="shrink-0 text-muted-foreground">{label}</dt>
      <dd className="min-w-0 text-right font-medium tabular-nums">{children}</dd>
    </div>
  );
}

function VideoRows({ video }: { video: VideoStats }) {
  const { sending, captureFps, mbps, codec, coder, hardware, limit } = video;
  return (
    <>
      <Row label={sending ? "Sending" : "Receiving"}>
        {video.width}×{video.height}
      </Row>
      <Row label="FPS">
        {video.fps}
        {captureFps !== null && ` of ${captureFps} captured`}
      </Row>
      <Row label="Bitrate">{mbps === null ? "–" : megabits(mbps)}</Row>
      <Row label={sending ? "Encoded by" : "Decoded by"}>
        <span title={coder ?? undefined}>
          {hardware === null ? "Unknown" : hardware ? "Graphics card" : "Processor"}
          {codec && ` · ${codec}`}
        </span>
      </Row>
      {limit && (
        <Row label="Held back by">
          <span className="text-warning">{limit === "cpu" ? "This computer" : "The network"}</span>
        </Row>
      )}
    </>
  );
}

function DirectionResult({ label, way, rtt }: { label: string; way: Direction; rtt: number }) {
  const rating = RATING[rate(way, rtt)];
  const speed = way.mbps >= MAX_MBPS * 0.95 ? `${MAX_MBPS}+ Mbps` : megabits(way.mbps);
  return (
    <div className="rounded-lg bg-white/5 px-2.5 py-2">
      <div className="flex justify-between gap-2 font-medium">
        <span className="truncate">{label}</span>
        <span className={cn("shrink-0", rating.tone)}>{rating.label}</span>
      </div>
      <p className="text-muted-foreground tabular-nums">
        {speed} · {percent(way.lost)} lost
      </p>
      <p className="text-muted-foreground">{rating.hint}</p>
    </div>
  );
}

function Result({ result, friend }: { result: NetworkResult; friend: string }) {
  return (
    <div className="flex flex-col gap-1.5">
      <DirectionResult label={`You → ${friend}`} way={result.up} rtt={result.rtt} />
      <DirectionResult label={`${friend} → you`} way={result.down} rtt={result.rtt} />
      <p className="text-muted-foreground">Delay there and back: {Math.round(result.rtt)} ms</p>
    </div>
  );
}

function NetworkCheck({ friend }: { friend: string }) {
  const live = useCalls((s) => s.direct === "live");
  const test = useCalls((s) => s.networkTest);
  const streaming = useCalls((s) => Boolean(s.current?.sharingUserIds.length));
  const running = test.step === "running";
  return (
    <section className="flex flex-col gap-2 border-t border-white/10 pt-3">
      <h4 className="font-semibold">Network test</h4>
      {test.step === "done" && <Result result={test.result} friend={friend} />}
      {test.step === "failed" && (
        <p role="status" className="text-warning">
          The test didn’t finish. Try again.
        </p>
      )}
      <p role={running ? "status" : undefined} className="text-muted-foreground">
        {running
          ? "Testing both ways. Voices may stutter…"
          : !live
            ? "Go peer-to-peer to test the link between you."
            : streaming
              ? "Stop the stream to run a test."
              : "Takes about 10 seconds and up to 40 MB. Voices may stutter."}
      </p>
      <Button
        size="sm"
        variant="secondary"
        disabled={!live || streaming || running}
        onClick={testNetwork}
      >
        {running ? "Testing…" : test.step === "done" ? "Test again" : "Test network"}
      </Button>
    </section>
  );
}

export function ConnectionButton({ friend }: { friend?: string }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="relative">
      <button
        type="button"
        aria-label="Connection details"
        title="Connection details"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        className="grid size-8 place-items-center rounded-lg bg-white/5 text-foreground hover:bg-white/10"
      >
        <Activity className="size-3.5" />
      </button>
      {open && <ConnectionPanel friend={friend} onClose={() => setOpen(false)} />}
    </div>
  );
}

function ConnectionPanel({ friend, onClose }: { friend?: string; onClose: () => void }) {
  const joined = useCalls((s) => s.joined);
  const direct = useCalls((s) => s.direct === "live");
  const stats = useCallStats(joined);
  const rtt = stats?.rtt ?? null;
  return (
    <section
      aria-label="Connection"
      className="absolute top-10 right-0 z-30 flex w-72 flex-col gap-3 rounded-2xl border border-border bg-popover p-4 text-xs shadow-2xl"
    >
      <div className="flex items-center justify-between">
        <h3 className="text-sm font-semibold">Connection</h3>
        <button
          type="button"
          aria-label="Close connection details"
          onClick={onClose}
          className="grid size-6 place-items-center rounded-md text-muted-foreground hover:bg-white/10 hover:text-foreground"
        >
          <X className="size-3.5" />
        </button>
      </div>
      <dl className="flex flex-col gap-1.5">
        <Row label="Route">{direct ? "Peer-to-peer" : "Server"}</Row>
        <Row label={direct ? `Delay to ${friend ?? "them"}` : "Delay to server"}>
          {rtt === null ? "–" : `${rtt} ms`}
        </Row>
        <Row label="Lost, received">{percent(stats?.lostIn ?? null)}</Row>
        <Row label="Lost, sent">{percent(stats?.lostOut ?? null)}</Row>
        {stats?.video && <VideoRows video={stats.video} />}
      </dl>
      {friend !== undefined && <NetworkCheck friend={friend} />}
    </section>
  );
}
