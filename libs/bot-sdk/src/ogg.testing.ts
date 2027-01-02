export function oggFile(packets: Buffer[]): Buffer {
  const pages = [Buffer.from("OpusHead"), Buffer.from("OpusTags"), ...packets].map((packet) => {
    const sizes: number[] = [];
    for (let left = packet.length; ; left -= 255) {
      sizes.push(Math.min(left, 255));
      if (left < 255) break;
    }
    const header = Buffer.alloc(27);
    header.write("OggS");
    header.writeUInt8(sizes.length, 26);
    return Buffer.concat([header, Buffer.from(sizes), packet]);
  });
  return Buffer.concat(pages);
}
