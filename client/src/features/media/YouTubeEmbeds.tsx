import { Play } from "lucide-react";
import { useMemo, useState } from "react";

import { parseMarkdown } from "@/lib/markdown/parse";

import { embedUrl, findYouTubeVideos, thumbnailUrl, type YouTubeVideo } from "./youtube";

function YouTubeEmbed({ video }: { video: YouTubeVideo }) {
  const [playing, setPlaying] = useState(false);
  return (
    <div className="group/yt relative aspect-video w-[480px] max-w-full overflow-hidden rounded-xl border border-white/5 bg-black">
      {playing ? (
        <iframe
          src={embedUrl(video)}
          title="YouTube video player"
          allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
          referrerPolicy="strict-origin-when-cross-origin"
          className="absolute inset-0 size-full border-0"
        />
      ) : (
        <button
          type="button"
          aria-label="Play YouTube video"
          onClick={() => setPlaying(true)}
          className="absolute inset-0 outline-none focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-inset"
        >
          <img
            src={thumbnailUrl(video.id)}
            alt=""
            loading="lazy"
            draggable={false}
            className="size-full object-cover transition-[filter] duration-300 group-hover/yt:brightness-110"
          />
          <span className="absolute inset-0 grid place-items-center bg-gradient-to-t from-black/50 via-transparent to-black/30">
            <span className="grid size-14 place-items-center rounded-full bg-black/55 text-white shadow-xl ring-1 ring-white/15 backdrop-blur-md transition-transform group-hover/yt:scale-110">
              <Play className="ml-0.5 size-6 fill-white" />
            </span>
          </span>
          <span className="pointer-events-none absolute top-0 left-0 p-3 text-xs font-semibold text-white/90">
            YouTube
          </span>
        </button>
      )}
    </div>
  );
}

export function YouTubeEmbeds({ text }: { text: string }) {
  const videos = useMemo(() => findYouTubeVideos(parseMarkdown(text)), [text]);
  if (videos.length === 0) return null;
  return (
    <div className="mt-2 flex flex-col items-start gap-2">
      {videos.map((v) => (
        <YouTubeEmbed key={v.id} video={v} />
      ))}
    </div>
  );
}
