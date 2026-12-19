import { app, screen, sharedTexture } from "electron";

import { loadNative } from "./native.mjs";

export const ENDED_EVENT = "display-media://ended";
const COLOR = { primaries: "bt709", transfer: "srgb", matrix: "rgb", range: "full" };

let session = 0;

export function stopCapture() {
  session++;
  if (process.platform === "win32") loadNative()?.captureStop();
}

function target(source) {
  const [kind, id] = source.id.split(":");
  if (kind === "window") return { window: id };
  const displays = screen.getAllDisplays();
  // INVARIANT: with several monitors and no id, do not guess; the wrong screen could be shared.
  const unnamed = !source.display_id && displays.length === 1;
  const display = unnamed ? displays[0] : displays.find((d) => String(d.id) === source.display_id);
  return display ? { monitor: screen.dipToScreenRect(null, display.bounds) } : null;
}

function send(native, frame, texture) {
  const { slot, handle, width, height, timestamp } = texture;
  let imported;
  try {
    imported = sharedTexture.importSharedTexture({
      textureInfo: {
        pixelFormat: "bgra",
        codedSize: { width, height },
        colorSpace: COLOR,
        timestamp,
        handle: { ntHandle: handle },
      },
      allReferencesReleased: () => native.captureRelease(slot),
    });
  } catch (e) {
    console.warn("screen capture import failed", e);
    native.captureRelease(slot);
    return;
  }
  void sharedTexture
    .sendSharedTexture({ frame, importedSharedTexture: imported })
    .catch((e) => console.warn("screen capture send failed", e))
    .finally(() => imported.release());
}

export async function startCapture(source, fps, frame) {
  if (process.platform !== "win32" || !sharedTexture || !source || !frame) return false;
  const native = loadNative();
  const where = native && target(source);
  if (!where) return false;
  stopCapture();
  const current = session;
  // WARN: "basic" never marks a card as active, and a texture from the wrong card freezes the share.
  const { gpuDevice } = await app.getGPUInfo("complete");
  const gpu = gpuDevice.find((d) => d.active) ?? gpuDevice[0];
  if (current !== session || !gpu) return false;
  try {
    native.captureStart(
      { ...where, vendorId: gpu.vendorId, deviceId: gpu.deviceId, fps: Number(fps) || 60 },
      (err, texture) => {
        if (err || current !== session) return;
        if (frame.isDestroyed()) stopCapture();
        else if (texture.ended) frame.send(ENDED_EVENT);
        else send(native, frame, texture);
      },
    );
  } catch (e) {
    console.warn("native screen capture unavailable", e);
    return false;
  }
  return true;
}
