import "./personal.css";
import { createRoot } from "react-dom/client";
import { useEffect, useRef, useState } from "react";
import {
  QueryClient,
  QueryClientProvider,
  useQuery,
  useMutation,
} from "@tanstack/react-query";
import { BotOrb } from "@/components/agents/bot-orb";
import { IconPlus } from "@/components/icons";
import {
  PageHeader,
  PageColumn,
  PageCard,
} from "@/components/layout/page-parts";
import { SidebarShell } from "@/components/layout/sidebar-shell";
import { INSET_BESIDE_PANEL } from "@/components/layout/section-panel";
import { SidebarToggleBar } from "@/components/layout/sidebar-toggle";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { TooltipProvider } from "@/components/ui/tooltip";
import { SidebarInset } from "@/components/ui/sidebar";
import { cn } from "@/lib/utils";
import { Navigation } from "./navigation";
import { ChatPane } from "./chat";
import {
  workspace,
  thread,
  createBot,
  chat,
  type Thread,
  type Bot,
  type Workspace,
} from "./client";

const cache = new QueryClient({ defaultOptions: { queries: { retry: 1 } } });
const prefs = localStorage.getItem("personal.theme");
document.documentElement.classList.toggle(
  "dark",
  prefs ? prefs === "dark" : matchMedia("(prefers-color-scheme:dark)").matches,
);

function NewBot({
  cancel,
  choose,
}: {
  cancel: () => void;
  choose: (bot: Bot) => void;
}) {
  const [name, setName] = useState("");
  const [instructions, setInstructions] = useState("");
  const submit = useMutation({ mutationFn: createBot, onSuccess: choose });
  return (
    <>
      <SidebarToggleBar />
      <PageColumn bar>
        <PageHeader
          title="New Bot"
          description="Give your Bot a name and tell it how to help."
        />
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (name.trim() && !submit.isPending)
              submit.mutate({
                name: name.trim(),
                instructions: instructions.trim(),
              });
          }}
        >
          <PageCard
            className="flex flex-col gap-4"
            footer={
              <>
                <Button
                  type="button"
                  variant="ghost"
                  disabled={submit.isPending}
                  onClick={cancel}
                >
                  Cancel
                </Button>
                <Button
                  type="submit"
                  disabled={!name.trim() || submit.isPending}
                >
                  Create Bot
                </Button>
              </>
            }
          >
            <label className="grid gap-2 text-sm font-medium">
              Name
              <Input
                autoFocus
                required
                maxLength={60}
                value={name}
                placeholder="Researcher"
                onChange={(e) => setName(e.target.value)}
              />
            </label>
            <label className="grid gap-2 text-sm font-medium">
              Instructions
              <Textarea
                className="min-h-40"
                maxLength={8000}
                value={instructions}
                placeholder="Compare sources and flag anything you can't confirm."
                onChange={(e) => setInstructions(e.target.value)}
              />
            </label>
            {submit.isError && (
              <p className="text-sm text-destructive" role="alert">
                {submit.error.message}
              </p>
            )}
          </PageCard>
        </form>
      </PageColumn>
    </>
  );
}

function App() {
  const state = useQuery({ queryKey: ["workspace"], queryFn: workspace });
  const [id, setId] = useState(() => location.hash.slice(1));
  const [selected, setSelected] = useState<string>();
  const [creating, setCreating] = useState(false);
  const [draft, setDraft] = useState("");
  const [error, setError] = useState("");
  const [pending, setPending] = useState<{ prompt: string; answer: string }>();
  const controller = useRef<AbortController | null>(null);
  const loaded = useQuery({
    queryKey: ["thread", id],
    queryFn: ({ signal }) => thread(id, signal),
    enabled: !!id && !pending,
    refetchOnWindowFocus: false,
  });
  const data = state.data;
  const active =
    data?.agents.find((a) => a.id === (loaded.data?.agentId ?? selected)) ??
    data?.agents[0];

  function select(botId?: string, nextId = "") {
    history.replaceState(null, "", nextId ? "#" + nextId : location.pathname);
    setId(nextId);
    setSelected(botId);
    setCreating(false);
    setError("");
    if (nextId || id || !botId) setDraft("");
  }
  function choose(bot: Bot) {
    cache.setQueryData<Workspace>(
      ["workspace"],
      (old) => old && { ...old, agents: [...old.agents, bot] },
    );
    select(bot.id);
  }

  async function send() {
    const message = draft.trim();
    if (!active || !message || controller.current || !data?.authenticated)
      return;
    const run = new AbortController();
    controller.current = run;
    setDraft("");
    setError("");
    setPending({ prompt: message, answer: "" });
    try {
      const { conversationId, content } = await chat(
        { agentId: active.id, conversationId: id || undefined, message },
        run.signal,
        (answer) => setPending({ prompt: message, answer }),
      );
      cache.setQueryData<Thread>(["thread", conversationId], {
        id: conversationId,
        title: loaded.data?.title ?? message,
        agentId: active.id,
        messages: [
          ...(loaded.data?.messages ?? []),
          { role: "user", content: message },
          { role: "assistant", content },
        ],
      });
      select(active.id, conversationId);
    } catch (cause) {
      setDraft(message);
      setError(
        run.signal.aborted
          ? "Reply stopped. Edit or resend your message."
          : cause instanceof Error
            ? cause.message
            : "Couldn't send your message. Try again.",
      );
    } finally {
      controller.current = null;
      setPending(undefined);
      void state.refetch();
    }
  }

  useEffect(() => {
    document.title =
      (loaded.data?.title || (creating ? "New Bot" : "Personal")) +
      " · OpenBot";
  }, [loaded.data?.title, creating]);

  if (!data)
    return (
      <div className="grid min-h-dvh place-items-center">
        {state.isError ? (
          <div className="text-center" role="alert">
            <p>Couldn't open your workspace.</p>
            <Button className="mt-4" onClick={() => state.refetch()}>
              Try again
            </Button>
          </div>
        ) : (
          <p role="status">Opening OpenBot…</p>
        )}
      </div>
    );

  return (
    <SidebarShell className="h-svh overflow-hidden">
      <Navigation
        state={data}
        active={creating ? "" : id || active?.id || ""}
        disabled={!!pending}
        onCreate={() => setCreating(true)}
        onSelect={select}
      />
      <SidebarInset
        className={cn("min-h-0 min-w-0 overflow-hidden", INSET_BESIDE_PANEL)}
      >
        {creating ? (
          <NewBot cancel={() => setCreating(false)} choose={choose} />
        ) : id && !loaded.data ? (
          <>
            <SidebarToggleBar />
            <div className="m-auto text-center">
              {loaded.isError ? (
                <>
                  <p role="alert">{loaded.error.message}</p>
                  <Button className="mt-4" onClick={() => select()}>
                    Back to conversations
                  </Button>
                </>
              ) : (
                <p role="status">Opening conversation…</p>
              )}
            </div>
          </>
        ) : !active ? (
          <Button className="m-auto" onClick={() => setCreating(true)}>
            <IconPlus />
            New Bot
          </Button>
        ) : (
          <ChatPane
            bot={active}
            thread={loaded.data}
            draft={draft}
            setDraft={setDraft}
            pending={pending}
            send={send}
            stop={() => controller.current?.abort()}
            error={error}
            state={data}
            retry={() => state.refetch()}
            onCreate={() => setCreating(true)}
            onSelect={select}
          />
        )}
      </SidebarInset>
    </SidebarShell>
  );
}

createRoot(document.getElementById("root")!).render(
  <QueryClientProvider client={cache}>
    <TooltipProvider>
      <App />
    </TooltipProvider>
  </QueryClientProvider>,
);
