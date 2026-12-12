import { beforeEach, describe, expect, it } from "vitest";

import {
  EQ_LIMIT_DB,
  eqBands,
  flatEq,
  isFlatEq,
  normalizeEq,
  restoreVoiceEq,
  useVoiceEq,
  VoiceEq,
  voiceEqFor,
} from "./voiceEq";

const alice = 11n;
const bob = 22n;

beforeEach(() => {
  useVoiceEq.setState({ people: {} });
});

describe("voice EQ settings", () => {
  it("defaults every friend to flat", () => {
    expect(voiceEqFor(useVoiceEq.getState().people, alice)).toEqual(flatEq);
    expect(voiceEqFor({}, undefined)).toEqual(flatEq);
    expect(isFlatEq(undefined)).toBe(true);
  });

  it("stores bands per friend without touching others", () => {
    useVoiceEq.getState().setBand(alice, 0, 6);
    useVoiceEq.getState().setBand(alice, 4, -3);
    const { people } = useVoiceEq.getState();
    expect(voiceEqFor(people, alice)).toEqual([6, 0, 0, 0, -3]);
    expect(voiceEqFor(people, bob)).toEqual(flatEq);
  });

  it("clamps and rounds gains and ignores unknown bands", () => {
    const { setBand } = useVoiceEq.getState();
    setBand(alice, 1, 99);
    setBand(alice, 2, -4.6);
    setBand(alice, eqBands.length, 5);
    setBand(alice, -1, 5);
    expect(voiceEqFor(useVoiceEq.getState().people, alice)).toEqual([0, EQ_LIMIT_DB, -5, 0, 0]);
  });

  it("resets to flat and drops flat entries from storage", () => {
    const { setBand, reset } = useVoiceEq.getState();
    setBand(alice, 0, 4);
    setBand(bob, 3, 2);
    reset(alice);
    expect(useVoiceEq.getState().people).toEqual({ "22": [0, 0, 0, 2, 0] });
    setBand(bob, 3, 0);
    expect(useVoiceEq.getState().people).toEqual({});
  });

  it("sanitizes saved settings when restoring", () => {
    expect(restoreVoiceEq(undefined)).toEqual({ people: {} });
    expect(restoreVoiceEq({ people: "bad" })).toEqual({ people: {} });
    expect(restoreVoiceEq({ people: { "11": [3, "x"] } })).toEqual({ people: {} });
    expect(restoreVoiceEq({ people: { "11": [3, 50, -2.4], "22": [0, 0] } })).toEqual({
      people: { "11": [3, EQ_LIMIT_DB, -2, 0, 0] },
    });
  });

  it("normalizes short or invalid gain lists", () => {
    expect(normalizeEq([1])).toEqual([1, 0, 0, 0, 0]);
    expect(normalizeEq([Infinity, -Infinity])).toEqual(flatEq);
  });
});

class FakeParam {
  value = 0;
  scheduled: number[] = [];
  cancelled = 0;
  cancelScheduledValues() {
    this.cancelled++;
  }
  setTargetAtTime(value: number) {
    this.scheduled.push(value);
  }
}

class FakeFilter {
  type = "";
  frequency = new FakeParam();
  Q = new FakeParam();
  gain = new FakeParam();
  next: FakeFilter | null = null;
  context = { currentTime: 0 };
  connect(node: FakeFilter) {
    this.next = node;
    return node;
  }
}

describe("VoiceEq node chain", () => {
  it("builds one chained filter per band with the given gains", () => {
    const filters: FakeFilter[] = [];
    const context = {
      createBiquadFilter: () => {
        const filter = new FakeFilter();
        filters.push(filter);
        return filter;
      },
    } as unknown as BaseAudioContext;
    const eq = new VoiceEq(context, [2, 0, 0, 0, -4]);
    expect(filters.map((f) => f.type)).toEqual(eqBands.map((b) => b.type));
    expect(filters.map((f) => f.frequency.value)).toEqual(eqBands.map((b) => b.frequency));
    expect(filters.map((f) => f.gain.value)).toEqual([2, 0, 0, 0, -4]);
    expect(eq.input).toBe(filters[0]);
    expect(eq.output).toBe(filters.at(-1));
    expect(filters.slice(0, -1).map((f) => f.next)).toEqual(filters.slice(1));

    eq.apply([0, 0, 30, 0, 0]);
    expect(filters.map((f) => f.gain.scheduled.at(-1))).toEqual([0, 0, EQ_LIMIT_DB, 0, 0]);
  });
});
