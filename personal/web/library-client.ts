import { request } from "./client";

export type Kind = "memory" | "skills" | "routines" | "artifacts";
export type Schedule = "manual" | "daily" | "weekly";
export type Entry = {
  id: string;
  kind: Kind;
  agentId: string;
  title: string;
  body: string;
  schedule?: Schedule;
  enabled: boolean;
  updatedAt: string;
  lastRun?: string;
};
export type EntryInput = Pick<Entry, "kind" | "agentId" | "title" | "body"> &
  Partial<Pick<Entry, "id" | "schedule" | "enabled">>;
export const listEntries = async (
  kind: Kind,
  signal: AbortSignal,
): Promise<Entry[]> =>
  (
    await (
      await request(
        "library?kind=" + encodeURIComponent(kind),
        undefined,
        signal,
      )
    ).json()
  ).items;
export const saveEntry = async ({
  id,
  kind,
  agentId,
  title,
  body,
  enabled = true,
  schedule,
}: EntryInput): Promise<Entry> =>
  (
    await request("library", {
      id,
      kind,
      agentId,
      title,
      body,
      enabled,
      schedule,
    })
  ).json();
export const removeEntry = async (id: string): Promise<{ ok: true }> =>
  (await request("library/remove", { id })).json();
export const runEntry = async (id: string): Promise<Entry> =>
  (await request("library/run", { id })).json();
