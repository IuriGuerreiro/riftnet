import { useMutation, useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { z } from "zod";

import { Button, ErrorText, Modal } from "@/components/form";

import { invoke } from "../platform/desktop";
import { useCalls } from "../stores/calls";
import { padState } from "./padState";

const statusSchema = z.object({
  supported: z.boolean(),
  driver: z.boolean(),
});
const installSchema = z.enum(["ready", "declined", "restart_needed"]);
const reportSchema = z.object({
  slots: z.array(z.number()),
  medianMs: z.number(),
  worstMs: z.number(),
});

export function ControllerSetup() {
  const [asking, setAsking] = useState(false);
  const inCall = useCalls((s) => s.current !== null || s.incoming !== null);
  const status = useQuery({
    queryKey: ["controllers"],
    queryFn: async () => statusSchema.parse(await invoke("controllers_status")),
  });
  const install = useMutation({
    mutationFn: async () => installSchema.parse(await invoke("controllers_install")),
    onSuccess: async (result) => {
      await status.refetch();
      if (result !== "restart_needed") setAsking(false);
    },
  });
  const test = useMutation({
    mutationFn: async () => reportSchema.parse(await invoke("controllers_test")),
  });

  const state = padState(status.data);
  if (state === "unsupported") return null;
  const close = () => {
    if (!install.isPending) setAsking(false);
  };

  return (
    <section className="space-y-3 border-t border-border pt-4">
      <h3 className="font-semibold">Controllers</h3>
      <div className="flex flex-wrap items-center gap-2">
        {state === "missing" ? (
          <Button
            variant="secondary"
            size="sm"
            onClick={() => {
              install.reset();
              setAsking(true);
            }}
          >
            Set up controllers
          </Button>
        ) : (
          <Button
            variant="secondary"
            size="sm"
            disabled={test.isPending || inCall}
            onClick={() => test.mutate()}
          >
            {test.isPending ? "Testing…" : "Test controllers"}
          </Button>
        )}
        <span role="status" className="text-xs text-muted-foreground">
          {state === "ready" && inCall && "Leave your call to test controllers."}
          {test.data &&
            `Works: slots ${test.data.slots.map((s) => s + 1).join(" and ")}, ${test.data.medianMs.toFixed(1)} ms typical, ${test.data.worstMs.toFixed(1)} ms worst.`}
        </span>
      </div>
      <ErrorText error={status.error ?? test.error} />

      <Modal
        open={asking}
        title="Install controller support?"
        onClose={close}
        footer={
          install.data === "restart_needed" ? (
            <Button size="sm" onClick={close}>
              OK
            </Button>
          ) : (
            <>
              <Button variant="ghost" size="sm" disabled={install.isPending} onClick={close}>
                Don’t install
              </Button>
              <Button
                size="sm"
                disabled={install.isPending || inCall}
                onClick={() => install.mutate()}
              >
                {install.isPending ? "Installing…" : install.error ? "Try again" : "Install"}
              </Button>
            </>
          )
        }
      >
        {install.data === "restart_needed" ? (
          <p className="text-sm">Restart Windows to finish setting up controllers.</p>
        ) : (
          <div className="space-y-3 text-sm">
            <p>
              To give friends virtual controllers, Riftnet needs <b>ViGEmBus</b>, a free, open
              source driver. It’s retired, so it won’t get updates.
            </p>
            <p>Windows will ask for permission. Only the driver is installed, nothing else.</p>
            <p className="flex gap-3">
              <GitHubLink repo="nefarius/ViGEmBus" />
            </p>
            {inCall && <p className="text-warning">Leave your call before installing.</p>}
            <ErrorText error={install.error} />
          </div>
        )}
      </Modal>
    </section>
  );
}

function GitHubLink({ repo }: { repo: string }) {
  return (
    <a
      className="underline"
      href={`https://github.com/${repo}`}
      target="_blank"
      rel="noreferrer noopener"
    >
      {repo} on GitHub
    </a>
  );
}
