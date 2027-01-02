import { useEffect, useRef, useState } from "react";

import { AVATAR_TYPES, avatarFileProblem } from "@/schemas/profile";

export function useImagePick(label: string) {
  const input = useRef<HTMLInputElement>(null);
  const [preview, setPreview] = useState<{ file: File; url: string } | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(
    () => () => {
      if (preview) URL.revokeObjectURL(preview.url);
    },
    [preview],
  );

  const fileInput = (
    <input
      aria-label={label}
      ref={input}
      type="file"
      accept={AVATAR_TYPES.join(",")}
      className="hidden"
      onChange={(e) => {
        const file = e.target.files?.[0];
        e.target.value = "";
        if (!file) return;
        const problem = avatarFileProblem(file);
        setError(problem);
        if (!problem) setPreview({ file, url: URL.createObjectURL(file) });
      }}
    />
  );
  return {
    preview,
    error,
    fileInput,
    browse: () => input.current?.click(),
    clear: () => {
      setPreview(null);
      setError(null);
    },
  };
}
