export interface PickSource {
  id: string;
  name: string;
  kind: "screen" | "window";
  thumbnail: string | null;
  icon: string | null;
}

export interface PickRequest {
  requestId: string;
  audio: boolean;
  sources: PickSource[];
}

export interface ThumbnailUpdate {
  requestId: string;
  sources: { id: string; thumbnail: string | null; icon: string | null }[];
}

export function withThumbnails(request: PickRequest, update: ThumbnailUpdate): PickRequest {
  if (update.requestId !== request.requestId) return request;
  const byId = new Map(update.sources.map((s) => [s.id, s]));
  return {
    ...request,
    sources: request.sources.map((s) => {
      const u = byId.get(s.id);
      return u ? { ...s, thumbnail: u.thumbnail ?? s.thumbnail, icon: u.icon ?? s.icon } : s;
    }),
  };
}
