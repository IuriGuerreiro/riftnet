import { http } from "@/api/http";
import { nameOf, useProfiles } from "@/stores/profiles";

const SIZE = 128;
const LOAD_MS = 1500;
const MAX_CACHED = 50;
const COLORS = ["#0284c7", "#059669", "#7c3aed", "#d97706", "#e11d48"];

const cache = new Map<string, Promise<string | null>>();

function withTimeout<T>(work: Promise<T>): Promise<T> {
  return Promise.race([
    work,
    new Promise<T>((_, reject) => setTimeout(() => reject(new Error("timeout")), LOAD_MS)),
  ]);
}

async function loadAvatar(userId: string, hash: string): Promise<ImageBitmap> {
  const { url } = await http<{ url: string }>(`/users/${userId}/avatar/${hash}?size=${SIZE}`);
  const res = await fetch(url);
  if (!res.ok) throw new Error(`avatar ${res.status}`);
  return createImageBitmap(await res.blob());
}

async function draw(userId: string, hash: string | null, name: string, onMiss: () => void) {
  const canvas = document.createElement("canvas");
  canvas.width = SIZE;
  canvas.height = SIZE;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  ctx.beginPath();
  ctx.arc(SIZE / 2, SIZE / 2, SIZE / 2, 0, Math.PI * 2);
  ctx.clip();
  const image = hash ? await withTimeout(loadAvatar(userId, hash)).catch(() => null) : null;
  if (image) {
    ctx.drawImage(image, 0, 0, SIZE, SIZE);
    image.close();
  } else {
    if (hash) onMiss();
    ctx.fillStyle = COLORS[Number(BigInt(userId || "0") % BigInt(COLORS.length))] ?? "#0284c7";
    ctx.fillRect(0, 0, SIZE, SIZE);
    ctx.fillStyle = "#fff";
    ctx.font = `bold ${SIZE / 2}px system-ui, sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText((name.replace(/^@/, "").charAt(0) || "?").toUpperCase(), SIZE / 2, SIZE / 2 + 4);
  }
  return canvas.toDataURL("image/png");
}

export function notificationIcon(userId: string): Promise<string | null> {
  const profile = useProfiles.getState().byId[userId];
  const hash = profile?.avatarHash ?? null;
  const name = profile ? nameOf(profile) : "";
  const key = `${userId}:${hash ?? ""}:${name}`;
  let icon = cache.get(key);
  if (!icon) {
    icon = draw(userId, hash, name, () => cache.delete(key)).catch(() => null);
    cache.set(key, icon);
    for (const oldest of cache.keys()) {
      if (cache.size <= MAX_CACHED) break;
      cache.delete(oldest);
    }
  }
  return icon;
}
