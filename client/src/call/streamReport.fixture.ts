export const report = (encoded: number, bitrate: number) =>
  new Map<string, object>([
    ["S", { type: "media-source", frames: encoded * 2 }],
    ["C1", { type: "codec", mimeType: "video/VP8" }],
    ["C2", { type: "codec", mimeType: "video/rtx" }],
    ["O", { type: "outbound-rtp", framesEncoded: encoded, qpSum: encoded * 100, codecId: "C1" }],
    ["P1", { type: "candidate-pair", availableOutgoingBitrate: bitrate }],
    ["P2", { type: "candidate-pair" }],
  ]);
