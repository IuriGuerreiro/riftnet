import { RiftnetError } from "./error.js";

const PAGE_HEADER_BYTES = 27;
const FRAME_SAMPLES = {
  silk: [480, 960, 1920, 2880],
  hybrid: [480, 960],
  celt: [120, 240, 480, 960],
};

export async function* opusPackets(source: AsyncIterable<Uint8Array>): AsyncGenerator<Buffer> {
  let buffer = Buffer.alloc(0);
  let parts: Buffer[] = [];
  let started = false;
  for await (const chunk of source) {
    buffer = Buffer.concat([buffer, chunk]);
    for (let page = readPage(buffer); page; page = readPage(buffer)) {
      buffer = buffer.subarray(page.bytes);
      for (const { data, complete } of page.segments) {
        parts.push(data);
        if (!complete) continue;
        const packet = Buffer.concat(parts);
        parts = [];
        if (isHeader(packet, "OpusHead")) started = true;
        else if (!started) throw badAudio();
        else if (packet.length > 0 && !isHeader(packet, "OpusTags")) yield packet;
      }
    }
  }
  if (!started) throw badAudio();
}

export function sampleCount(packet: Buffer): number {
  const toc = packet[0] ?? 0;
  const config = toc >> 3;
  const sizes =
    config < 12 ? FRAME_SAMPLES.silk : config < 16 ? FRAME_SAMPLES.hybrid : FRAME_SAMPLES.celt;
  const frames = [1, 2, 2, (packet[1] ?? 0) & 0x3f][toc & 3] ?? 1;
  return (sizes[config % sizes.length] ?? 960) * frames;
}

function readPage(buffer: Buffer) {
  if (buffer.length < PAGE_HEADER_BYTES) return;
  if (!isHeader(buffer, "OggS")) throw badAudio();
  const bodyAt = PAGE_HEADER_BYTES + buffer.readUInt8(PAGE_HEADER_BYTES - 1);
  if (buffer.length < bodyAt) return;
  const lengths = [...buffer.subarray(PAGE_HEADER_BYTES, bodyAt)];
  const bytes = bodyAt + lengths.reduce((sum, length) => sum + length, 0);
  if (buffer.length < bytes) return;
  let at = bodyAt;
  const segments = lengths.map((length) => {
    const data = buffer.subarray(at, at + length);
    at += length;
    return { data, complete: length < 255 };
  });
  return { bytes, segments };
}

function isHeader(packet: Buffer, name: string) {
  return packet.subarray(0, name.length).toString("latin1") === name;
}

function badAudio() {
  return new RiftnetError("bad_audio", "The sound must be an Ogg Opus file or stream");
}
