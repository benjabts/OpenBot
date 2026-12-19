import { useLayoutEffect, useRef, useState } from "react";
import Markdown, { type Components } from "react-markdown";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { saveEntry } from "./library-client";
import gfm from "remark-gfm";
import { HomeField, useHomeIntro } from "@/components/home/home-field";
import { BotOrb } from "@/components/agents/bot-orb";
import {
  IconPlus,
  IconArrowUp,
  IconCheck,
  IconDownload,
  IconFilePlus,
  IconLayoutCollage,
  IconCopy,
  IconLoader,
  IconMessagePlus,
  IconPlayerStopFilled,
} from "@/components/icons";
import { SidebarToggle } from "@/components/layout/sidebar-toggle";
import {
  Message,
  MessageContent,
  MessageHeader,
  MessageFooter,
} from "@/components/ui/message";
import { Bubble, BubbleContent } from "@/components/ui/bubble";
import { Button } from "@/components/ui/button";
import { MESSAGE_BOX_FRAME } from "@/components/channels/composer/frame";
import { cn } from "@/lib/utils";
import { deviceLogin } from "./client";
import type { Thread, Workspace, Bot, Message as Line } from "./client";

function Copy({
  content,
  title = "Copy reply",
}: {
  content: string;
  title?: string;
}) {
  const [label, setLabel] = useState(title);
  return (
    <Button
      aria-label={label}
      title={label}
      size="icon-sm"
      variant="ghost"
      className="self-start text-muted-foreground"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(content);
          setLabel("Copied");
        } catch {
          setLabel("Copy failed. Select the text and copy it.");
        }
        setTimeout(() => setLabel(title), 2000);
      }}
    >
      {label === "Copied" ? <IconCheck /> : <IconCopy />}
      {label.startsWith("Copy failed") && (
        <span className="text-xs" role="alert">
          Copy failed
        </span>
      )}
    </Button>
  );
}

function download(content: string, name: string) {
  const url = URL.createObjectURL(
    new Blob([content], { type: "text/plain;charset=utf-8" }),
  );
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}

// Treat model text as inert data. Never preview code as HTML or execute it.
const sourceTypes = new Map([
  ["python", "py"],
  ["py", "py"],
  ["javascript", "js"],
  ["js", "js"],
  ["typescript", "ts"],
  ["ts", "ts"],
  ["json", "json"],
  ["css", "css"],
  ["sql", "sql"],
  ["yaml", "yaml"],
  ["markdown", "md"],
  ["java", "java"],
  ["cpp", "cpp"],
  ["rust", "rs"],
  ["go", "go"],
  ["swift", "swift"],
  ["c", "c"],
]);
const CodeBlock: NonNullable<Components["pre"]> = ({ node, children }) => {
  const code = node?.children[0];
  const text =
    code?.type === "element" && code.tagName === "code"
      ? code.children
          .filter((c) => c.type === "text")
          .map((c) => c.value)
          .join("")
      : "";
  const language =
    code?.type === "element"
      ? String(code.properties.className ?? "")
          .match(/language-([a-z0-9]+)/i)?.[1]
          ?.toLowerCase()
      : "";
  return (
    <div className="min-w-0 overflow-hidden rounded-lg border bg-muted/50">
      {text && (
        <div className="flex items-center gap-1 px-2 py-1 text-muted-foreground">
          <span className="mr-auto truncate pl-1 font-mono text-xs">
            {language || "code"}
          </span>
          <Copy content={text} title="Copy code" />
          <Button
            size="icon-sm"
            variant="ghost"
            aria-label="Download code"
            title="Download code"
            onClick={() =>
              download(
                text,
                "openbot-code." + (sourceTypes.get(language ?? "") ?? "txt"),
              )
            }
          >
            <IconDownload />
          </Button>
        </div>
      )}
      <pre className="m-0! rounded-none!">{children}</pre>
    </div>
  );
};

function ReplyActions({
  content,
  agentId,
  prompt,
}: {
  content: string;
  agentId: string;
  prompt: string;
}) {
  const cache = useQueryClient();
  const save = useMutation({
    mutationFn: () =>
      saveEntry({
        kind: "artifacts",
        title:
          Array.from((prompt || content).replace(/\s+/g, " ").trim())
            .slice(0, 50)
            .join("") || "Saved reply",
        agentId,
        body: content,
      }),
    onSuccess: () =>
      cache.invalidateQueries({ queryKey: ["library", "artifacts"] }),
  });
  return (
    <MessageFooter className="flex-wrap gap-1 px-0">
      <Copy content={content} />
      <Button
        variant="ghost"
        size="icon-sm"
        className="text-muted-foreground"
        aria-label="Download Markdown"
        title="Download Markdown"
        onClick={() => download(content, "openbot-reply.md")}
      >
        <IconDownload />
      </Button>
      <Button
        variant="ghost"
        size="sm"
        className="text-xs text-muted-foreground"
        disabled={save.isPending || save.isSuccess}
        onClick={() => save.mutate()}
      >
        {save.isSuccess ? <IconCheck /> : <IconLayoutCollage />}
        {save.isSuccess
          ? "Saved to Artifacts"
          : save.isPending
            ? "Saving…"
            : "Save as artifact"}
      </Button>
      {save.isError && (
        <span role="alert" className="basis-full text-destructive">
          {save.error.message}
        </span>
      )}
    </MessageFooter>
  );
}

function Transcript({
  bot,
  messages,
  streaming,
}: {
  bot: Bot;
  messages: Line[];
  streaming: boolean;
}) {
  const pane = useRef<HTMLDivElement>(null);
  const follow = useRef(true);
  useLayoutEffect(() => {
    if (pane.current && follow.current)
      pane.current.scrollTop = pane.current.scrollHeight;
  }, [messages]);
  return (
    <div
      ref={pane}
      className="min-h-0 flex-1 overflow-y-auto px-4"
      onScroll={(e) => {
        const { scrollHeight, clientHeight, scrollTop } = e.currentTarget;
        follow.current = scrollHeight - clientHeight - scrollTop < 72;
      }}
    >
      <div
        role="log"
        aria-label="Conversation"
        aria-busy={streaming}
        className="mx-auto flex w-full max-w-3xl flex-col gap-7 py-8"
      >
        {messages.map(({ role, content }, index) =>
          role === "user" ? (
            <Message key={index} align="end">
              <Bubble variant="muted" align="end">
                <BubbleContent className="whitespace-pre-wrap text-conversation [overflow-wrap:anywhere]">
                  {content}
                </BubbleContent>
              </Bubble>
            </Message>
          ) : (
            <Message key={index}>
              <MessageContent>
                <MessageHeader className="gap-2 px-0 font-medium text-foreground">
                  <BotOrb name="" seed={bot.id} size={20} />
                  {bot.name}
                </MessageHeader>
                {content ? (
                  <div className="typeset typeset-reply">
                    <Markdown
                      remarkPlugins={[gfm]}
                      skipHtml
                      components={{
                        pre: CodeBlock,
                        img: ({ alt }) => <span>{alt}</span>,
                        a: ({ href, children }) =>
                          href && /^https?:\/\//i.test(href) ? (
                            <a
                              href={href}
                              target="_blank"
                              rel="noopener noreferrer"
                            >
                              {children}
                            </a>
                          ) : (
                            <span>{children}</span>
                          ),
                      }}
                    >
                      {content}
                    </Markdown>
                  </div>
                ) : (
                  <p
                    className="flex items-center gap-2 text-muted-foreground"
                    role="status"
                  >
                    <IconLoader className="size-4 motion-safe:animate-spin" />
                    Working…
                  </p>
                )}
                {content && (!streaming || index < messages.length - 1) && (
                  <ReplyActions
                    agentId={bot.id}
                    content={content}
                    prompt={messages[index - 1]?.content ?? ""}
                  />
                )}
              </MessageContent>
            </Message>
          ),
        )}
      </div>
    </div>
  );
}

type Props = {
  bot: Bot;
  state: Workspace;
  thread?: Thread;
  pending?: { prompt: string; answer: string };
  draft: string;
  error: string;
  setDraft: (draft: string) => void;
  send: () => void;
  stop: () => void;
  retry: () => void;
  onCreate: () => void;
  onSelect: (bot?: string) => void;
};

export function ChatPane({
  bot,
  thread,
  draft,
  setDraft,
  error,
  pending,
  state,
  send,
  stop,
  retry,
  onCreate,
  onSelect,
}: Props) {
  const intro = useHomeIntro();
  const area = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLTextAreaElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const [fileNote, setFileNote] = useState("");
  const [reading, setReading] = useState(false);
  useLayoutEffect(() => setFileNote(""), [bot.id, thread?.id, !!pending]);
  async function insertFile(file: File) {
    if (file.size > 24000) {
      setFileNote("Choose a text file up to 24 KB.");
      return;
    }
    const target = field.current;
    setReading(true);
    try {
      const text = new TextDecoder("utf-8", { fatal: true }).decode(
        await file.arrayBuffer(),
      );
      if (!text.trim() || /[\x00-\x08\x0e-\x1f]/.test(text)) throw new Error();
      if (!target || target !== field.current) return;
      const result = [draft, file.name + "\n" + text]
        .filter(Boolean)
        .join("\n\n");
      if (result.length > 24000) {
        setFileNote(
          "Shorten your draft and file to 24,000 characters in total.",
        );
        return;
      }
      setDraft(result);
      setFileNote(
        "Review the file text above and remove anything private before sending.",
      );
      target.focus();
    } catch {
      setFileNote("Choose a nonempty UTF-8 text file.");
    } finally {
      setReading(false);
    }
  }
  const home = !pending && !thread;
  const lines: Line[] = thread?.messages ?? [];
  useLayoutEffect(() => {
    if (!pending && matchMedia("(pointer: fine)").matches)
      field.current?.focus({ preventScroll: true });
  }, [bot.id, thread?.id, !!pending]);

  const composer = (
    <div ref={area} className="mx-auto flex w-full max-w-3xl flex-col">
      {!state.authenticated &&
        (state.provider === "plan" ? (
          <div className="mb-4 text-sm" role="status">
            <p className="font-medium">Connect your ChatGPT plan</p>
            <p>
              On the Mac you used for setup, open{" "}
              <strong>Connect ChatGPT.command</strong>. After you sign in, check
              the connection here.
            </p>
            <Button
              variant="outline"
              size="sm"
              className="mt-2"
              onClick={retry}
            >
              Check connection
            </Button>
          </div>
        ) : (
          <ConnectChatGPT retry={retry} />
        ))}
      {error && (
        <p className="mb-3 wrap-anywhere text-sm text-destructive" role="alert">
          {error}
        </p>
      )}
      <form
        className={cn(MESSAGE_BOX_FRAME, "p-3")}
        data-slot="composer"
        data-typing={draft ? "" : undefined}
        onSubmit={(e) => {
          e.preventDefault();
          if (!reading) send();
        }}
      >
        <textarea
          ref={field}
          rows={2}
          maxLength={24000}
          aria-label="Message"
          placeholder={"Message " + bot.name + "…"}
          className="block max-h-[35dvh] min-h-12 w-full resize-none field-sizing-content bg-transparent p-1 text-base outline-none placeholder:text-muted-foreground md:text-conversation"
          value={draft}
          disabled={!state.authenticated || !!pending || reading}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (
              e.key === "Enter" &&
              !e.shiftKey &&
              !e.nativeEvent.isComposing &&
              matchMedia("(pointer: fine)").matches
            ) {
              e.preventDefault();
              send();
            }
          }}
        />
        {fileNote && (
          <p role="status" className="mt-1 text-xs text-muted-foreground">
            {fileNote}
          </p>
        )}
        <div className="mt-2 flex items-center justify-between gap-2">
          <span className="flex min-w-0 items-center gap-2 pl-1 text-sm">
            <BotOrb
              seed={bot.id}
              name=""
              state={pending ? "working" : "idle"}
              size={20}
            />
            <span className="truncate font-medium">{bot.name}</span>
          </span>
          <div className="flex shrink-0 items-center gap-3">
            {!pending && state.authenticated && (
              <>
                <input
                  type="file"
                  ref={picker}
                  hidden
                  accept="text/*,.md,.json,.csv,.yaml,.yml,.js,.ts,.py"
                  onChange={(event) => {
                    const file = event.currentTarget.files?.[0];
                    event.currentTarget.value = "";
                    if (file) void insertFile(file);
                  }}
                />
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  aria-label="Insert text file"
                  title="Insert text file (up to 24 KB)"
                  disabled={reading}
                  onClick={() => picker.current?.click()}
                >
                  <IconFilePlus />
                </Button>
              </>
            )}
            {state.provider !== "plan" && (
              <span className="text-xs text-muted-foreground">Codex</span>
            )}
            {pending ? (
              <Button
                key="stop"
                type="button"
                className="rounded-full"
                size="icon"
                aria-label="Stop the Bot"
                title="Stop the Bot"
                onClick={stop}
              >
                <IconPlayerStopFilled className="size-3" />
              </Button>
            ) : (
              <Button
                key="send"
                type="submit"
                className="rounded-full"
                disabled={!state.authenticated || !draft.trim() || reading}
                size="icon"
                aria-label="Send message"
                title="Send message"
              >
                <IconArrowUp />
              </Button>
            )}
          </div>
        </div>
      </form>
      {state.provider === "plan" && state.authenticated && (
        <div className="mt-2 flex flex-wrap justify-center gap-x-2 text-xs text-muted-foreground">
          <span>Using ChatGPT plan</span>
          <a
            className="underline underline-offset-2"
            href="https://chatgpt.com/settings/usage"
            target="_blank"
            rel="noopener noreferrer"
          >
            Manage usage
          </a>
        </div>
      )}
    </div>
  );

  return (
    <>
      <div
        className={cn(
          "flex h-12 shrink-0 items-center gap-3 px-3",
          home && "absolute inset-x-0 top-0 z-10",
        )}
      >
        <SidebarToggle />
        {!home && (
          <span className="truncate text-sm font-medium">
            {thread?.title ?? pending?.prompt}
          </span>
        )}
        <div className="ml-auto flex shrink-0 items-center gap-2 text-xs text-muted-foreground">
          <span
            className={cn(
              "size-2 rounded-full",
              state.authenticated ? "bg-success" : "bg-warning",
            )}
          />
          {state.authenticated ? "ChatGPT" : "Sign-in required"}
          {!home && (
            <Button
              variant="ghost"
              size="icon"
              aria-label="Start another conversation"
              title="New conversation"
              disabled={!!pending}
              onClick={() => onSelect(bot.id)}
            >
              <IconMessagePlus />
            </Button>
          )}
        </div>
      </div>
      {home ? (
        <div
          className={cn(
            "relative isolate flex min-h-0 w-full flex-1 flex-col items-center overflow-y-auto px-4 pt-20 pb-20 md:pb-32",
            intro && "home-intro",
          )}
        >
          <HomeField area={area} intro={intro} />
          <div className="relative my-auto flex w-full flex-col items-center">
            <h1
              className="text-center text-2xl font-semibold tracking-tight"
              data-intro="heading"
            >
              Start a conversation
            </h1>
            <div
              className="mt-2 flex w-full max-w-3xl flex-col"
              data-intro="box"
            >
              <p className="mb-10 truncate text-center text-sm font-light text-muted-foreground">
                {bot.name} answers.
              </p>
              {composer}
            </div>
            <div
              className="mt-6 flex w-full max-w-3xl flex-wrap items-center justify-center gap-2"
              data-intro="explore"
            >
              {state.agents.map((a) => (
                <Button
                  key={a.id}
                  variant={bot.id === a.id ? "secondary" : "ghost"}
                  aria-pressed={bot.id === a.id}
                  className="max-w-full"
                  onClick={() => onSelect(a.id)}
                >
                  <BotOrb name="" seed={a.id} size={20} />
                  <span className="truncate">{a.name}</span>
                </Button>
              ))}
              <Button variant="ghost" onClick={onCreate}>
                <IconPlus />
                New Bot
              </Button>
            </div>
          </div>
        </div>
      ) : (
        <>
          <Transcript
            key={thread?.id ?? "new"}
            bot={bot}
            streaming={!!pending}
            messages={
              pending
                ? [
                    ...lines,
                    { role: "user", content: pending.prompt },
                    { role: "assistant", content: pending.answer },
                  ]
                : lines
            }
          />
          <div className="shrink-0 px-4 pt-3 pb-5">{composer}</div>
        </>
      )}
    </>
  );
}

function ConnectChatGPT({ retry }: { retry: () => void }) {
  const [device, setDevice] = useState<{ url: string; code: string }>();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  async function connect() {
    setBusy(true);
    setProblem("");
    try {
      const result = await deviceLogin();
      if ("code" in result) setDevice(result);
      else retry();
    } catch {
      setProblem("Could not start sign-in. Try again.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="mb-4 text-sm" role="status">
      <p className="font-medium">Connect your ChatGPT plan</p>
      {device ? (
        <>
          <p className="my-2">
            <a
              className="underline"
              href={device.url}
              target="_blank"
              rel="noreferrer"
            >
              Sign in at OpenAI
            </a>{" "}
            and enter{" "}
            <code className="select-all font-bold">{device.code}</code>. Keep
            this code private. Then check the connection here.
          </p>
        </>
      ) : (
        <p>Sign in with Codex to use your subscription on this server.</p>
      )}
      {problem && <p role="alert">{problem}</p>}
      <div className="mt-2 flex flex-wrap gap-2">
        <Button size="sm" disabled={busy} onClick={connect}>
          {busy ? "Connecting…" : device ? "Refresh code" : "Connect ChatGPT"}
        </Button>
        <Button variant="outline" size="sm" onClick={retry}>
          Check connection
        </Button>
      </div>
    </div>
  );
}
