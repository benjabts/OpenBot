import { useState, useEffect } from "react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
  DialogBody,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { request } from "./client";

type Check = {
  id: string;
  bot: string;
  actions: { name: string; args: string }[];
  expires: number;
};
export function Approval() {
  const [pending, set] = useState<Check>();
  const [busy, waiting] = useState(false);
  const [error, message] = useState("");
  useEffect(() => {
    const incoming = (e: Event) => {
      message("");
      set((e as CustomEvent<Check>).detail);
    };
    window.addEventListener("openbot-approval", incoming);
    return () => window.removeEventListener("openbot-approval", incoming);
  }, []);
  useEffect(() => {
    if (!pending) return;
    const timer = setTimeout(
      () => set(undefined),
      Math.max(0, pending.expires - Date.now()),
    );
    return () => clearTimeout(timer);
  }, [pending]);
  async function decide(allow: boolean) {
    if (!pending || busy) return;
    waiting(true);
    try {
      await request("approval", { id: pending.id, allow });
      set(undefined);
    } catch {
      message("Could not confirm this request. It will expire automatically.");
    } finally {
      waiting(false);
    }
  }
  return (
    <Dialog
      open={!!pending}
      onOpenChange={(open) => {
        if (!open) void decide(false);
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Allow {pending?.bot} to read these records?</DialogTitle>
          <DialogDescription>
            Composio will run the searches below. OpenAI receives the results
            for this reply. This permission expires in 90 seconds.
          </DialogDescription>
        </DialogHeader>
        <DialogBody>
          {pending?.actions.map((action, i) => (
            <div key={i} className="my-2 rounded-lg border p-3 text-sm">
              <strong>{action.name.replaceAll("_", " ")}</strong>
              <pre className="mt-1 whitespace-pre-wrap wrap-anywhere">
                {action.args}
              </pre>
            </div>
          ))}
          {error && <p role="alert">{error}</p>}
        </DialogBody>
        <DialogFooter>
          <Button
            variant="outline"
            disabled={busy}
            onClick={() => void decide(false)}
          >
            Decline
          </Button>
          <Button disabled={busy} onClick={() => void decide(true)}>
            Allow once
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
