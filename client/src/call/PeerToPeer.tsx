import { Server, ShieldAlert, Zap } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import type { WsClient } from "@/api/ws";
import { Button, Modal } from "@/components/form";
import { cn } from "@/lib/utils";
import { invoke, isDesktop } from "@/platform/desktop";
import { CallP2pAction, myId, sendP2p, useCalls } from "@/stores/calls";

import { isTrusted, p2pView, useP2pTrust } from "./p2pTrust";

type NameFor = (id: bigint) => string;

function useP2p() {
  const call = useCalls((s) => s.current);
  const joined = useCalls((s) => s.joined);
  const trustedList = useP2pTrust((s) => s.trusted);
  const me = myId();
  const friend = call?.participantIds.find((id) => id !== me);
  return {
    call: joined ? call : null,
    me,
    friend,
    trusted: isTrusted(trustedList, me, friend),
    view: p2pView(call, me),
  };
}

function Warning({ name }: { name: string }) {
  return (
    <p className="text-sm text-muted-foreground">
      This call will be peer-to-peer. <b className="text-foreground">{name}</b> may see your IP
      address. If you don’t trust them, stay on server calls.
    </p>
  );
}

function AlwaysAllow({
  name,
  checked,
  onChange,
}: {
  name: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <label className="flex items-center gap-2 text-sm">
      <input
        type="checkbox"
        className="accent-[var(--rift-violet)]"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
      />
      Always allow peer-to-peer with {name}
    </label>
  );
}

export function PeerTrustToggle({ friend, name }: { friend: bigint; name: string }) {
  const me = myId();
  const { trusted, setTrusted } = useP2pTrust();
  if (me === undefined) return null;
  return (
    <AlwaysAllow
      name={name}
      checked={isTrusted(trusted, me, friend)}
      onChange={(on) => setTrusted(me, friend, on)}
    />
  );
}

function AskDialog({
  name,
  onConfirm,
  onClose,
}: {
  name: string;
  onConfirm: (always: boolean) => void;
  onClose: () => void;
}) {
  const [always, setAlways] = useState(false);
  return (
    <Modal
      open
      title="Use peer-to-peer?"
      onClose={onClose}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Stay on server
          </Button>
          <Button onClick={() => onConfirm(always)}>Use peer-to-peer</Button>
        </>
      }
    >
      <Warning name={name} />
      <AlwaysAllow name={name} checked={always} onChange={setAlways} />
    </Modal>
  );
}

const LABEL = {
  server: "Go peer-to-peer",
  asking: "Waiting for an answer",
  asked: "Peer-to-peer request",
  off: "Connecting directly…",
  connecting: "Connecting directly…",
  live: "Peer-to-peer",
  failed: "Couldn’t connect directly",
} as const;

const HINT = {
  server: "This call goes through the server",
  asking: "Click to cancel the request",
  asked: "Answer the request first",
  off: "Using the server until the direct link is ready. Click to stop",
  connecting: "Using the server until the direct link is ready. Click to stop",
  live: "This call goes straight to the other person. Click to go back to the server",
  failed: "This call still goes through the server. Click to dismiss",
} as const;

export function PeerButton({ ws, nameFor }: { ws: WsClient | null; nameFor: NameFor }) {
  const { call, me, friend, trusted, view } = useP2p();
  const direct = useCalls((s) => s.direct);
  const setTrusted = useP2pTrust((s) => s.setTrusted);
  const [confirming, setConfirming] = useState(false);
  if (!call || me === undefined || friend === undefined || call.participantIds.length !== 2)
    return null;

  const request = () => ws && void sendP2p(ws, call.id, CallP2pAction.REQUEST);
  const click = () => {
    if (view.state === "server") {
      if (trusted) request();
      else setConfirming(true);
    } else if (ws) void sendP2p(ws, call.id, CallP2pAction.STOP, view.requestId);
  };
  const shown = view.state === "agreed" ? direct : view.state;
  const Icon = shown === "server" || shown === "failed" ? Server : Zap;

  return (
    <>
      <button
        type="button"
        title={HINT[shown]}
        disabled={!ws || view.state === "asked"}
        onClick={click}
        className={cn(
          "flex h-8 shrink-0 items-center gap-1.5 rounded-lg bg-white/5 px-3 text-xs font-medium hover:bg-white/10 disabled:opacity-50",
          shown === "live"
            ? "text-success"
            : shown === "failed"
              ? "text-warning"
              : "text-foreground",
        )}
      >
        <Icon className="size-3.5" /> {LABEL[shown]}
      </button>
      {confirming && view.state === "server" && (
        <AskDialog
          name={nameFor(friend)}
          onClose={() => setConfirming(false)}
          onConfirm={(always) => {
            if (always) setTrusted(me, friend, true);
            setConfirming(false);
            request();
          }}
        />
      )}
    </>
  );
}

export function PeerRequest({ ws, nameFor }: { ws: WsClient | null; nameFor: NameFor }) {
  const { call, me, friend, trusted, view } = useP2p();
  const callId = call?.id;
  const requestId = view.state === "asked" ? view.requestId : undefined;
  useEffect(() => {
    if (ws && trusted && callId !== undefined && requestId !== undefined)
      void sendP2p(ws, callId, CallP2pAction.ACCEPT, requestId);
  }, [ws, trusted, callId, requestId]);
  if (!ws || trusted || me === undefined || friend === undefined) return null;
  if (callId === undefined || requestId === undefined) return null;
  return (
    <RequestCard
      key={requestId.toString()}
      name={nameFor(friend)}
      onAnswer={(accept, always) => {
        // INVARIANT: trusting them makes the effect above accept, so don't also send it here.
        if (accept && always) useP2pTrust.getState().setTrusted(me, friend, true);
        else
          void sendP2p(
            ws,
            callId,
            accept ? CallP2pAction.ACCEPT : CallP2pAction.DECLINE,
            requestId,
          );
      }}
    />
  );
}

function RequestCard({
  name,
  onAnswer,
}: {
  name: string;
  onAnswer: (accept: boolean, always: boolean) => void;
}) {
  const [always, setAlways] = useState(false);
  return (
    <div
      role="alertdialog"
      aria-label={`${name} wants a peer-to-peer call`}
      className="flex w-full items-start gap-3 rounded-2xl border border-border bg-popover p-4 shadow-2xl"
    >
      <ShieldAlert className="size-5 shrink-0 text-warning" />
      <div className="flex min-w-0 flex-1 flex-col gap-3">
        <p className="text-sm font-semibold">{name} wants a peer-to-peer call</p>
        <Warning name={name} />
        <AlwaysAllow name={name} checked={always} onChange={setAlways} />
        <div className="flex flex-wrap justify-end gap-2">
          <Button size="sm" variant="ghost" onClick={() => onAnswer(false, false)}>
            Stay on server
          </Button>
          <Button size="sm" onClick={() => onAnswer(true, always)}>
            Use peer-to-peer
          </Button>
        </div>
      </div>
    </div>
  );
}

type Fix = "idle" | "fixing" | "failed";

export function FirewallHelp({ ws }: { ws: WsClient | null }) {
  const { call, view } = useP2p();
  const direct = useCalls((s) => s.direct);
  const callId = call?.id;
  const requestId = view.state === "agreed" && direct === "failed" ? view.requestId : undefined;
  if (!isDesktop || !ws || callId === undefined || requestId === undefined) return null;
  return (
    <FirewallCard
      key={requestId.toString()}
      onFixed={async () => {
        await sendP2p(ws, callId, CallP2pAction.STOP, requestId);
        await sendP2p(ws, callId, CallP2pAction.REQUEST);
      }}
    />
  );
}

function FirewallCard({ onFixed }: { onFixed: () => Promise<void> }) {
  const [blocked, setBlocked] = useState(false);
  const [fix, setFix] = useState<Fix>("idle");
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    invoke("direct_calls_blocked").then(
      (found) => mounted.current && setBlocked(found === true),
      (e: unknown) => console.warn("firewall check", e),
    );
    return () => {
      mounted.current = false;
    };
  }, []);
  if (!blocked) return null;

  const start = async () => {
    setFix("fixing");
    const fixed = await invoke("direct_calls_allow").catch(() => false);
    // INVARIANT: the card closes when this attempt ends, so a late answer must not restart another call.
    if (!mounted.current) return;
    if (fixed === true) await onFixed();
    else setFix("failed");
  };

  return (
    <div
      role="alertdialog"
      aria-label="Windows is blocking direct calls"
      className="flex w-full items-start gap-3 rounded-2xl border border-border bg-popover p-4 shadow-2xl"
    >
      <ShieldAlert className="size-5 shrink-0 text-warning" />
      <div className="flex min-w-0 flex-1 flex-col gap-3">
        <p className="text-sm font-semibold">Windows is blocking direct calls</p>
        <p className="text-sm text-muted-foreground">
          {fix === "failed"
            ? "That didn’t work. Your call still goes through the server."
            : "This may be why you couldn’t connect directly. Riftnet can fix it: Windows will ask for permission to change its firewall, for Riftnet only."}
        </p>
        <div className="flex flex-wrap justify-end gap-2">
          <Button size="sm" variant="ghost" onClick={() => setBlocked(false)}>
            Stay on server
          </Button>
          <Button size="sm" disabled={fix === "fixing"} onClick={() => void start()}>
            {fix === "fixing" ? "Waiting for Windows…" : fix === "failed" ? "Try again" : "Fix it"}
          </Button>
        </div>
      </div>
    </div>
  );
}
