import { headersFirst } from "./headersFirst";

interface TransformEvent extends Event {
  transformer: {
    readable: ReadableStream<RTCEncodedVideoFrame>;
    writable: WritableStream<RTCEncodedVideoFrame>;
  };
}

const isH264 = (frame: RTCEncodedVideoFrame) =>
  (frame.getMetadata() as { mimeType?: string }).mimeType?.toLowerCase() === "video/h264";

self.addEventListener("rtctransform", (event) => {
  const { readable, writable } = (event as TransformEvent).transformer;
  const reorder = new TransformStream<RTCEncodedVideoFrame, RTCEncodedVideoFrame>({
    transform(frame, controller) {
      if (frame.type === "key" && isH264(frame)) {
        const fixed = headersFirst(new Uint8Array(frame.data));
        if (fixed) frame.data = fixed.buffer;
      }
      controller.enqueue(frame);
    },
  });
  void readable
    .pipeThrough(reorder)
    .pipeTo(writable)
    .catch(() => {});
});
