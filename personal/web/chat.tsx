import { useLayoutEffect, useRef, useState } from "react";
import Markdown from "react-markdown";
import gfm from "remark-gfm";
import { HomeField, useHomeIntro } from "@/components/home/home-field";
import { BotOrb } from "@/components/agents/bot-orb";
import {
  IconPlus,
  IconArrowUp,
  IconCheck,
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
} from "@/components/ui/message";
import { Bubble, BubbleContent } from "@/components/ui/bubble";
import { Button } from "@/components/ui/button";
import { MESSAGE_BOX_FRAME } from "@/components/channels/composer/frame";
import { cn } from "@/lib/utils";
import { deviceLogin } from "./client";
import type { Thread, Workspace, Bot, Message as Line } from "./client";

function Copy({ content }: { content: string }) {
  const [label, setLabel] = useState("Copy reply");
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
        setTimeout(() => setLabel("Copy reply"), 2000);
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
                  <Copy content={content} />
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
  const home = !pending && !thread;
  const lines: Line[] = thread?.messages ?? [];
  useLayoutEffect(() => {
    if (!pending && matchMedia("(pointer: fine)").matches)
      field.current?.focus({ preventScroll: true });
  }, [bot.id, thread?.id, !!pending]);

  const composer = (
    <div ref={area} className="mx-auto flex w-full max-w-3xl flex-col">
      {!state.authenticated && <ConnectChatGPT retry={retry} />}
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
          send();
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
          disabled={!state.authenticated || !!pending}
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
            <span className="text-xs text-muted-foreground">Codex</span>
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
                disabled={!state.authenticated || !draft.trim()}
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
              className="mt-6 flex max-w-3xl flex-wrap items-center justify-center gap-2"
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
          <div className="px-4 pt-3 pb-5">{composer}</div>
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
            <a className="underline" href={device.url} target="_blank" rel="noreferrer">
              Sign in at OpenAI
            </a>{" "}
            and enter <code className="select-all font-bold">{device.code}</code>.
            Keep this code private. Then check the connection here.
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
