import { Readable } from "node:stream";

import { expect, test } from "vitest";

import { opusPackets, sampleCount } from "./ogg.js";
import { oggFile } from "./ogg.testing.js";

function* inChunks(bytes: Buffer, size: number) {
  for (let at = 0; at < bytes.length; at += size) yield bytes.subarray(at, at + size);
}

async function read(bytes: Buffer, size: number) {
  const packets: Buffer[] = [];
  for await (const packet of opusPackets(Readable.from(inChunks(bytes, size))))
    packets.push(packet);
  return packets;
}

test("reads the same packets however the file is split", async () => {
  const packets = [Buffer.alloc(10, 1), Buffer.alloc(255, 2), Buffer.alloc(600, 3)];
  const file = oggFile(packets);
  for (const size of [1, 7, 4096]) expect(await read(file, size)).toEqual(packets);
});

test("refuses anything that is not Ogg Opus", async () => {
  await expect(read(Buffer.alloc(100, 7), 50)).rejects.toMatchObject({ code: "bad_audio" });
  await expect(read(Buffer.alloc(0), 50)).rejects.toMatchObject({ code: "bad_audio" });
});

test("knows how long a packet lasts", () => {
  expect(sampleCount(Buffer.from([0xfc]))).toBe(960);
  expect(sampleCount(Buffer.from([0x08]))).toBe(960);
  expect(sampleCount(Buffer.from([0x18]))).toBe(2880);
  expect(sampleCount(Buffer.from([0x68]))).toBe(960);
  expect(sampleCount(Buffer.from([0xff, 3]))).toBe(2880);
});
