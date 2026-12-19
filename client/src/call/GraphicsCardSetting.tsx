import { useEffect, useState } from "react";

import { Button, ErrorText, fieldClass } from "@/components/form";

import { invoke } from "../platform/desktop";

interface Graphics {
  dedicated: boolean;
  atStart: boolean;
}

export function GraphicsCardSetting() {
  const [graphics, setGraphics] = useState<Graphics | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    invoke("graphics_get").then(
      (value) => setGraphics(value as Graphics),
      () => setError("Could not read the graphics card setting."),
    );
  }, []);

  if (!graphics) return <ErrorText error={error} />;

  const choose = (dedicated: boolean) => {
    setError(null);
    invoke("graphics_set", { dedicated }).then(
      () => setGraphics({ ...graphics, dedicated }),
      () => setError("Could not save the graphics card setting."),
    );
  };

  return (
    <div className="space-y-1 text-sm">
      <label className="block space-y-1">
        <span>Graphics card</span>
        <select
          className={`${fieldClass} h-9 py-1`}
          value={graphics.dedicated ? "dedicated" : "automatic"}
          onChange={(event) => choose(event.currentTarget.value === "dedicated")}
        >
          <option value="dedicated">Dedicated (best for streaming)</option>
          <option value="automatic">Automatic (Windows decides)</option>
        </select>
      </label>
      <span className="block text-xs text-muted-foreground">
        Used by the whole app. On a computer with one graphics card, both do the same.
      </span>
      {graphics.dedicated !== graphics.atStart && (
        <div className="flex items-center gap-2">
          <span role="status" className="text-xs">
            Restart Riftnet to apply. This leaves any call.
          </span>
          <Button type="button" onClick={() => void invoke("graphics_restart")}>
            Restart now
          </Button>
        </div>
      )}
      <ErrorText error={error} />
    </div>
  );
}
