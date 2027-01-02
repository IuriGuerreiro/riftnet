import { EventEmitter } from "node:events";
import { createReadStream } from "node:fs";
import { addAbortSignal, Readable } from "node:stream";
import { setTimeout as sleep } from "node:timers/promises";

import type { Outgoing, Payload } from "./connection.js";
import { RiftnetError } from "./error.js";
import type { Call as CallState } from "./gen/v1/calls_pb.js";
import { opusPackets, sampleCount } from "./ogg.js";
import { type AudioPacket, Voice } from "./voice.js";

export type { AudioPacket } from "./voice.js";
export type AudioSource = string | AsyncIterable<Uint8Array>;

const SAMPLES_PER_MS = 48;
const JOIN_ATTEMPTS = 6;
const CATCH_UP_MS = 100;
const GONE = new Set(["call_not_found", "stopped"]);

export interface CallEvents {
  audio: [packet: AudioPacket];
  update: [];
  end: [];
}

export interface Call extends EventEmitter<CallEvents> {
  readonly id: string;
  readonly userIds: string[];
  join: () => Promise<void>;
  leave: () => Promise<void>;
  play: (source: AudioSource) => Promise<void>;
  stopPlaying: () => void;
}

interface CallHooks {
  request: (payload: Outgoing) => Promise<Payload>;
  notify: (callback: () => unknown) => void;
  ended: () => void;
}

export class CallSession extends EventEmitter<CallEvents> implements Call {
  readonly id: string;
  private voice: Voice | undefined;
  private joining: Promise<void> | undefined;
  private readonly over = new AbortController();
  private playing: AbortController | undefined;
  private wanted = false;
  private nextAt = 0;
  private timestamp = Math.floor(Math.random() * 0x7fffffff);

  constructor(
    private state: CallState,
    private readonly myId: string,
    private readonly hooks: CallHooks,
  ) {
    super({ captureRejections: true });
    this.id = state.id.toString();
  }

  get userIds(): string[] {
    return this.state.participantIds.map(String).filter((id) => id !== this.myId);
  }

  async join(): Promise<void> {
    if (this.over.signal.aborted) throw callEnded();
    this.wanted = true;
    try {
      await this.connect();
    } catch (error) {
      this.wanted = false;
      throw error;
    }
  }

  async leave(): Promise<void> {
    if (this.over.signal.aborted) return;
    this.end();
    await this.hooks
      .request({ case: "callLeave", value: { callId: this.state.id } })
      .catch((error: unknown) => {
        if (!(error instanceof RiftnetError && GONE.has(error.code))) throw error;
      });
  }

  async play(source: AudioSource): Promise<void> {
    if (this.over.signal.aborted) throw callEnded();
    if (!this.wanted) throw new RiftnetError("not_joined", "Join the call before you play sound");
    this.stopPlaying();
    const playing = new AbortController();
    this.playing = playing;
    const signal = AbortSignal.any([playing.signal, this.over.signal]);
    const stream = typeof source === "string" ? createReadStream(source) : Readable.from(source);
    addAbortSignal(signal, stream);
    try {
      for await (const packet of opusPackets(stream)) {
        await this.speak(packet, signal);
      }
      await sleep(Math.max(0, this.nextAt - performance.now()), undefined, { signal });
    } catch (error) {
      if (!signal.aborted) throw error;
    }
  }

  stopPlaying(): void {
    this.playing?.abort();
  }

  update(state: CallState): void {
    if (state.revision < this.state.revision) return;
    this.state = state;
    this.hooks.notify(() => this.emit("update"));
    if (this.voice && !state.participantIds.map(String).includes(this.myId)) this.reconnect();
  }

  reconnect(): void {
    if (!this.voice || this.over.signal.aborted) return;
    this.closeVoice();
    this.connect().catch(() => {
      this.end();
    });
  }

  end(): void {
    if (this.over.signal.aborted) return;
    this.over.abort();
    this.closeVoice();
    this.hooks.ended();
    this.hooks.notify(() => this.emit("end"));
  }

  private closeVoice() {
    const { voice } = this;
    this.voice = undefined;
    voice?.close();
  }

  private connect(): Promise<void> {
    if (this.voice) return Promise.resolve();
    this.joining ??= this.openVoice().finally(() => (this.joining = undefined));
    return this.joining;
  }

  private async openVoice() {
    const { signal } = this.over;
    for (let attempt = 1; ; attempt++) {
      let voice: Voice | undefined;
      try {
        voice = await Voice.open({
          join: (offer) => this.requestJoin(offer),
          onAudio: (packet) => {
            this.hooks.notify(() => this.emit("audio", packet));
          },
          onLost: () => {
            if (this.voice === voice) this.reconnect();
          },
        });
        if (signal.aborted) {
          voice.close();
          throw callEnded();
        }
        this.voice = voice;
        return;
      } catch (error) {
        if (signal.aborted) throw callEnded();
        const gone = error instanceof RiftnetError && GONE.has(error.code);
        if (gone || attempt === JOIN_ATTEMPTS) throw error;
        await sleep(Math.min(8000, 500 * 2 ** attempt), undefined, { signal }).catch(() => {
          throw callEnded();
        });
      }
    }
  }

  private async requestJoin(sdpOffer: string): Promise<string> {
    const callId = this.state.id;
    const reply = await this.hooks.request({ case: "callJoin", value: { callId, sdpOffer } });
    if (reply.case !== "callJoined") {
      throw new RiftnetError("bad_reply", "Riftnet sent an unexpected answer");
    }
    if (reply.value.call) this.update(reply.value.call);
    return reply.value.sdpAnswer;
  }

  private async speak(packet: Buffer, signal: AbortSignal) {
    const now = performance.now();
    const late = now - this.nextAt;
    if (late > CATCH_UP_MS) {
      this.timestamp += Math.round(late * SAMPLES_PER_MS);
      this.nextAt = now;
    } else if (late < 0) {
      await sleep(-late, undefined, { signal });
    }
    this.voice?.write(packet, this.timestamp, late > CATCH_UP_MS);
    const samples = sampleCount(packet);
    this.timestamp += samples;
    this.nextAt += samples / SAMPLES_PER_MS;
  }
}

function callEnded() {
  return new RiftnetError("call_ended", "The call is over");
}
