export const qualityNames = ["1080p60", "1080p120", "1440p60", "1440p120"] as const;
export type Quality = (typeof qualityNames)[number];

// INVARIANT: H.264 levels 4.2, 5.1 and 5.2 cover the macroblocks per second of these modes.
export const qualities = {
  "1080p60": { width: 1920, height: 1080, framerate: 60, bitrate: 8_000_000, level: "2a" },
  "1080p120": { width: 1920, height: 1080, framerate: 120, bitrate: 16_000_000, level: "33" },
  "1440p60": { width: 2560, height: 1440, framerate: 60, bitrate: 14_000_000, level: "33" },
  "1440p120": { width: 2560, height: 1440, framerate: 120, bitrate: 28_000_000, level: "34" },
};

export const exceeds = (wanted: Quality, current: Quality) =>
  qualities[wanted].height > qualities[current].height ||
  qualities[wanted].framerate > qualities[current].framerate;

export function captureConstraints(quality: Quality): MediaTrackConstraints {
  const { width, height, framerate } = qualities[quality];
  return {
    width: { ideal: width, max: width },
    height: { ideal: height, max: height },
    frameRate: { ideal: framerate, max: framerate },
  };
}

// WARN: Before the first frame, getSettings() may describe the requested maximum.
export async function captureSize(track: MediaStreamTrack): Promise<MediaTrackSettings> {
  const video = document.createElement("video");
  video.muted = true;
  video.srcObject = new MediaStream([track]);
  let timer = 0;
  try {
    await new Promise<void>((resolve) => {
      timer = window.setTimeout(resolve, 1500);
      video.onloadedmetadata = () => resolve();
      void video.play().catch(() => resolve());
    });
    return video.videoWidth && video.videoHeight
      ? { width: video.videoWidth, height: video.videoHeight }
      : track.getSettings();
  } finally {
    window.clearTimeout(timer);
    video.onloadedmetadata = null;
    video.srcObject = null;
  }
}
