import Markdown from "react-markdown";
import gfm from "remark-gfm";
import { Fragment, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  IconBrain,
  IconClock,
  IconDownload,
  IconFileText,
  IconPencil,
  IconPlayerPlay,
  IconPlus,
  IconSearch,
  IconSparkles,
  IconTrash,
} from "@/components/icons";
import {
  PageColumn,
  PageHeader,
  PageCard,
  PageEmpty,
  PageRows,
  WHOLE_ROWS,
} from "@/components/layout/page-parts";
import { SidebarToggleBar } from "@/components/layout/sidebar-toggle";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { SearchInput } from "@/components/ui/search-input";
import { InputGroupAddon } from "@/components/ui/input-group";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Item,
  ItemMedia,
  ItemContent,
  ItemTitle,
  ItemDescription,
} from "@/components/ui/item";
import { Separator } from "@/components/ui/separator";
import type { Bot } from "./client";
import {
  listEntries,
  removeEntry,
  saveEntry,
  runEntry,
  type Entry,
  type EntryInput,
  type Kind,
  type Schedule,
} from "./library-client";

const sections = {
  memory: {
    title: "Memory",
    name: "memory",
    field: "Note",
    icon: IconBrain,
    introduction: "Give a Bot context to use in future replies.",
    example:
      "For travel plans, use my home time zone and include a buffer between meetings.",
    hint: "Enabled notes go to the model with each message to the selected Bot.",
  },
  routines: {
    title: "Routines",
    name: "routine",
    field: "Prompt",
    icon: IconClock,
    introduction: "Run a saved prompt or see when it’s due here.",
    example:
      "Help me plan the day. Ask about deadlines, then suggest my top three priorities.",
    hint: "Run opens a draft in chat. Reminders appear here and never send a message for you.",
  },
  skills: {
    title: "Skills",
    name: "skill",
    field: "Instructions",
    icon: IconSparkles,
    introduction: "Reuse instructions for tasks you do often.",
    example:
      "Turn the notes I provide into a short brief with decisions, owners and deadlines.",
    hint: "Use opens these instructions as a draft. You can review and change them before sending.",
  },
  artifacts: {
    title: "Artifacts",
    name: "artifact",
    field: "Content",
    icon: IconFileText,
    introduction:
      "Save replies, notes and code to edit and download on any device.",
    example: "Write a note, paste code or save an answer from chat.",
    hint: "Keep notes, Markdown and code here. OpenBot stores the text without executing it.",
  },
};
const schedules = [
  { label: "Manual", value: "manual" },
  { label: "Daily", value: "daily" },
  { label: "Weekly", value: "weekly" },
] as const;

type Props = {
  kind: Kind;
  bots: Bot[];
  onRun: (agentId: string, prompt: string) => void;
  close: () => void;
};
function Picker({
  label,
  value,
  items,
  change,
}: {
  label: string;
  value: string;
  items: readonly { label: string; value: string }[];
  change: (id: string) => void;
}) {
  return (
    <Select
      items={[...items]}
      value={value}
      onValueChange={(id) => {
        if (id !== null) change(id);
      }}
    >
      <SelectTrigger aria-label={label} className="max-w-full">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {items.map((item) => (
          <SelectItem key={item.value} value={item.value}>
            {item.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

function dueAt(entry: Entry) {
  if (
    entry.kind !== "routines" ||
    !entry.enabled ||
    !entry.schedule ||
    entry.schedule === "manual"
  )
    return undefined;
  return new Date(
    Date.parse(entry.lastRun || entry.updatedAt) +
      (entry.schedule === "daily" ? 1 : 7) * 86400000,
  );
}
function timing(entry: Entry) {
  if (!entry.enabled) return "Off";
  if (entry.kind !== "routines")
    return new Date(entry.updatedAt).toLocaleDateString();
  const due = dueAt(entry);
  const interval =
    schedules.find((item) => item.value === entry.schedule)?.label || "Manual";
  if (!due) return interval;
  return (
    interval +
    " · " +
    (due.getTime() <= Date.now()
      ? "Due now"
      : "Due " +
        due.toLocaleString(undefined, {
          dateStyle: "short",
          timeStyle: "short",
        }))
  );
}

function download(entry: EntryInput) {
  const filename =
    entry.title
      .replace(/[^\p{L}\p{N} ._-]/gu, "")
      .trim()
      .replace(/^\.+/, "") || "OpenBot";
  const url = URL.createObjectURL(
    new Blob([entry.body], { type: "text/markdown;charset=utf-8" }),
  );
  const link = document.createElement("a");
  link.href = url;
  link.download = filename + ".md";
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}

function Editor({
  entry,
  bots,
  finish,
  refresh,
}: {
  entry: EntryInput;
  bots: Bot[];
  finish: () => void;
  refresh: () => Promise<void>;
}) {
  const [draft, setDraft] = useState(entry);
  const [confirming, setConfirming] = useState(false);
  const [preview, setPreview] = useState(false);
  const { kind } = entry;
  const section = sections[kind];
  const items = bots.map(({ id, name }) => ({ value: id, label: name }));
  if (kind === "memory" || kind === "skills")
    items.unshift({ value: "", label: "Every Bot" });
  const save = useMutation({
    mutationFn: saveEntry,
    onSuccess: async () => {
      await refresh();
      finish();
    },
  });
  const remove = useMutation({
    mutationFn: removeEntry,
    onSuccess: async () => {
      await refresh();
      finish();
    },
  });
  const busy = save.isPending || remove.isPending;
  const limit = kind === "memory" ? 8000 : 24000;
  const invalid =
    !draft.title.trim() || !draft.body.trim() || draft.body.length > limit;
  return (
    <>
      <SidebarToggleBar />
      <PageColumn bar page={entry.id || "new"}>
        <PageHeader
          title={(entry.id ? "Edit " : "New ") + section.name}
          description={section.hint}
          action={
            (kind === "artifacts" || kind === "skills") && (
              <Button
                variant="outline"
                size="sm"
                disabled={!draft.body}
                onClick={() => download(draft)}
              >
                <IconDownload />
                Export
              </Button>
            )
          }
        />
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!busy && !invalid && !confirming)
              save.mutate({ ...draft, title: draft.title.trim() });
          }}
        >
          <PageCard
            className="flex flex-col gap-4"
            footer={
              <>
                <Button
                  type="button"
                  variant="ghost"
                  disabled={busy}
                  onClick={finish}
                >
                  Cancel
                </Button>
                <Button type="submit" disabled={invalid || busy || confirming}>
                  {entry.id ? "Save changes" : "Create " + section.name}
                </Button>
              </>
            }
          >
            <label className="grid gap-2 text-sm font-medium">
              Title
              <Input
                required
                autoFocus
                maxLength={100}
                value={draft.title}
                onChange={(e) => setDraft({ ...draft, title: e.target.value })}
              />
            </label>
            <div className="flex flex-wrap gap-4">
              <div className="grid min-w-0 gap-2 text-sm font-medium">
                Bot
                <Picker
                  label="Bot"
                  value={draft.agentId}
                  items={items}
                  change={(agentId) => setDraft({ ...draft, agentId })}
                />
              </div>
              {kind === "routines" && (
                <div className="grid gap-2 text-sm font-medium">
                  Reminder
                  <Picker
                    label="Reminder"
                    value={draft.schedule || "manual"}
                    items={schedules}
                    change={(value) =>
                      setDraft({ ...draft, schedule: value as Schedule })
                    }
                  />
                </div>
              )}
            </div>
            {kind === "artifacts" && (
              <div
                className="flex items-center gap-1"
                role="group"
                aria-label="Artifact view"
              >
                <Button
                  type="button"
                  size="sm"
                  aria-pressed={!preview}
                  variant={!preview ? "secondary" : "ghost"}
                  onClick={() => setPreview(false)}
                >
                  Edit
                </Button>
                <Button
                  type="button"
                  size="sm"
                  aria-pressed={preview}
                  variant={preview ? "secondary" : "ghost"}
                  onClick={() => setPreview(true)}
                >
                  Preview
                </Button>
              </div>
            )}
            {preview ? (
              <div className="typeset typeset-reply min-h-64 overflow-x-auto wrap-anywhere">
                <Markdown
                  remarkPlugins={[gfm]}
                  skipHtml
                  components={{
                    img: ({ alt }) => <span>{alt}</span>,
                    a: ({ children }) => <span>{children}</span>,
                  }}
                >
                  {draft.body || "Nothing to preview yet."}
                </Markdown>
              </div>
            ) : (
              <label className="grid gap-2 text-sm font-medium">
                {section.field}
                <Textarea
                  className={
                    kind === "artifacts"
                      ? "min-h-64 font-mono font-normal"
                      : "min-h-40 font-normal"
                  }
                  placeholder={section.example}
                  required
                  maxLength={limit}
                  value={draft.body}
                  onChange={(e) => setDraft({ ...draft, body: e.target.value })}
                />
              </label>
            )}
            <div className="flex items-center justify-between gap-2 text-sm">
              <label className="flex items-center gap-2">
                <Switch
                  checked={draft.enabled !== false}
                  onCheckedChange={(enabled) => setDraft({ ...draft, enabled })}
                />
                Enabled
              </label>
              <span className="text-xs text-muted-foreground">
                {draft.body.length.toLocaleString()} / {limit.toLocaleString()}
              </span>
            </div>
            {save.error && (
              <p role="alert" className="text-sm text-destructive">
                {save.error.message}
              </p>
            )}
          </PageCard>
        </form>
        {entry.id && (
          <div className="mt-6">
            {confirming ? (
              <div
                className="flex flex-wrap items-center gap-3 text-sm"
                role="alert"
              >
                <span>Delete this {section.name} from all your devices?</span>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={busy}
                  onClick={() => setConfirming(false)}
                >
                  Keep
                </Button>
                <Button
                  size="sm"
                  variant="destructive"
                  disabled={busy}
                  onClick={() => remove.mutate(entry.id!)}
                >
                  Delete permanently
                </Button>
              </div>
            ) : (
              <Button
                size="sm"
                disabled={busy}
                variant="ghost"
                className="text-destructive"
                onClick={() => setConfirming(true)}
              >
                <IconTrash />
                Delete {section.name}
              </Button>
            )}
            {remove.error && (
              <p role="alert" className="mt-2 text-sm text-destructive">
                {remove.error.message}
              </p>
            )}
          </div>
        )}
      </PageColumn>
    </>
  );
}

export function Library(props: Props) {
  return <LibraryPage key={props.kind} {...props} />;
}

function LibraryPage({ kind, bots, onRun, close }: Props) {
  const { title, name, introduction, icon: Glyph, example } = sections[kind];
  const [search, setSearch] = useState("");
  const [edit, setEdit] = useState<EntryInput>();
  const [target, setTarget] = useState(bots[0]?.id || "");
  const cache = useQueryClient();
  const queryKey = ["library", kind];
  const list = useQuery({
    queryKey,
    queryFn: ({ signal }) => listEntries(kind, signal),
    refetchInterval: edit ? false : 20000,
  });
  const refresh = () => cache.invalidateQueries({ queryKey });
  const run = useMutation({
    mutationFn: runEntry,
    onSuccess: (item) => {
      void refresh();
      onRun(item.agentId, item.body);
    },
  });
  const botName = (entry: Entry) =>
    entry.agentId
      ? bots.find((b) => b.id === entry.agentId)?.name || "Unknown Bot"
      : "Every Bot";
  const term = search.trim().toLowerCase();
  const rows = (list.data || []).filter((item) =>
    [item.title, item.body, botName(item)].some((text) =>
      text.toLowerCase().includes(term),
    ),
  );
  if (kind === "routines")
    rows.sort(
      (a, b) =>
        (dueAt(a)?.getTime() ?? Infinity) - (dueAt(b)?.getTime() ?? Infinity),
    );
  if (edit)
    return (
      <Editor
        entry={edit}
        bots={bots}
        finish={() => {
          setSearch("");
          setEdit(undefined);
        }}
        refresh={refresh}
      />
    );
  const add = (
    <Button
      size="sm"
      onClick={() =>
        setEdit({
          kind,
          title: "",
          body: "",
          agentId: bots[0]?.id || "",
          enabled: true,
          ...(kind === "routines" ? { schedule: "manual" } : {}),
        })
      }
    >
      <IconPlus />
      New {name}
    </Button>
  );
  return (
    <>
      <SidebarToggleBar />
      <PageColumn bar className={WHOLE_ROWS} page={kind}>
        <PageHeader
          title={title}
          description={introduction}
          action={
            <Button variant="outline" size="sm" onClick={close}>
              Done
            </Button>
          }
        />
        <div className="flex flex-wrap items-center gap-2">
          <SearchInput
            className="min-w-0 flex-1"
            aria-label={"Search " + title}
            value={search}
            placeholder={"Search " + title.toLowerCase()}
            onChange={(e) => setSearch(e.target.value)}
          >
            <InputGroupAddon>
              <IconSearch />
            </InputGroupAddon>
          </SearchInput>
          {add}
        </div>
        {kind === "skills" && rows.some((r) => !r.agentId) && (
          <div className="mt-3 flex flex-wrap items-center gap-2 text-sm">
            Use shared skills with
            <Picker
              label="Bot for shared skills"
              items={bots.map((b) => ({ label: b.name, value: b.id }))}
              value={target}
              change={setTarget}
            />
          </div>
        )}
        {run.error && (
          <p className="mt-3 text-sm text-destructive" role="alert">
            {run.error.message}
          </p>
        )}
        {list.isPending ? (
          <p className="mt-4 text-sm" role="status">
            Loading…
          </p>
        ) : list.isError ? (
          <PageEmpty
            title="Couldn’t load this page"
            action={
              <Button
                variant="outline"
                size="sm"
                onClick={() => list.refetch()}
              >
                Try again
              </Button>
            }
          >
            {list.error.message}
          </PageEmpty>
        ) : rows.length ? (
          <PageRows>
            {rows.map((item, i) => (
              <Fragment key={item.id}>
                {i > 0 && <Separator />}
                <Item size="sm">
                  <ItemMedia variant="icon">
                    <Glyph />
                  </ItemMedia>
                  <ItemContent className="basis-40">
                    <ItemTitle>
                      <button
                        type="button"
                        className="truncate hover:underline"
                        onClick={() => setEdit(item)}
                      >
                        {item.title}
                      </button>
                    </ItemTitle>
                    <ItemDescription className="wrap-anywhere">
                      {item.body}
                    </ItemDescription>
                    <span className="wrap-anywhere text-xs text-muted-foreground">
                      {botName(item)} · {timing(item)}
                    </span>
                  </ItemContent>
                  <div className="flex items-center gap-1">
                    {kind === "artifacts" && (
                      <Button
                        size="icon-sm"
                        variant="ghost"
                        aria-label={"Export " + item.title}
                        onClick={() => download(item)}
                      >
                        <IconDownload />
                      </Button>
                    )}
                    {(kind === "skills" || kind === "routines") && (
                      <Button
                        variant="outline"
                        size="sm"
                        disabled={!item.enabled || run.isPending}
                        onClick={() =>
                          kind === "routines"
                            ? run.mutate(item.id)
                            : onRun(item.agentId || target, item.body)
                        }
                      >
                        <IconPlayerPlay />
                        {kind === "routines" ? "Run" : "Use"}
                      </Button>
                    )}
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      aria-label={"Edit " + item.title}
                      onClick={() => setEdit(item)}
                    >
                      <IconPencil />
                    </Button>
                  </div>
                </Item>
              </Fragment>
            ))}
          </PageRows>
        ) : term ? (
          <PageEmpty title="No matches" icon={IconSearch}>
            Try a different title, Bot or phrase.
          </PageEmpty>
        ) : (
          <PageEmpty
            icon={Glyph}
            title={
              "No " +
              (kind === "memory" ? "memories" : title.toLowerCase()) +
              " yet"
            }
          >
            Example · {example}
          </PageEmpty>
        )}
        {kind === "routines" && (
          <p className="mt-3 text-sm text-muted-foreground">
            {sections.routines.hint}
          </p>
        )}
      </PageColumn>
    </>
  );
}
