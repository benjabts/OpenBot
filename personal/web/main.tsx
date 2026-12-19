import "./personal.css";
import { createRoot } from "react-dom/client";
import { useEffect, useRef, useState } from "react";
import {
  QueryClient,
  QueryClientProvider,
  useQuery,
  useMutation,
} from "@tanstack/react-query";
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
import { Navigation, librarySections, type Section } from "./navigation";
import { Approval } from "./approvals";
import { Library } from "./library";
import { Apps } from "./apps";
import { Settings, notifyReply } from "./settings";
import { ChatPane } from "./chat";
import {
  workspace,
  thread,
  createBot,
  updateBot,
  chat,
  type Thread,
  type Bot,
  type Workspace,
} from "./client";

const cache = new QueryClient({ defaultOptions: { queries: { retry: 1 } } });

function BotForm({
  bot,
  cancel,
  choose,
}: {
  bot?: Bot;
  cancel: () => void;
  choose: (bot: Bot) => void;
}) {
  const [name, setName] = useState(bot?.name ?? "");
  const [instructions, setInstructions] = useState(bot?.instructions ?? "");
  const submit = useMutation({
    mutationFn: (input: Omit<Bot, "id">) =>
      bot ? updateBot({ id: bot.id, ...input }) : createBot(input),
    onSuccess: choose,
  });
  return (
    <>
      <SidebarToggleBar />
      <PageColumn bar>
        <PageHeader
          title={bot ? "Edit Bot" : "New Bot"}
          description={
            bot
              ? "Changes apply to future replies on all your devices."
              : "Give your Bot a name and tell it how to help."
          }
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
                  {bot ? "Save changes" : "Create Bot"}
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

type Screen = "chat" | "settings" | "new" | Section | Bot;
function readLocation(): { id: string; screen: Screen } {
  const hash = location.hash.slice(1).replace(/^\//, "");
  const page = librarySections.find((s) => s.id === hash)?.id;
  if (page || hash === "apps" || hash === "settings")
    return { id: "", screen: page ?? (hash === "apps" ? "apps" : "settings") };
  return { id: /^[a-f0-9-]{36}$/.test(hash) ? hash : "", screen: "chat" };
}

function App() {
  const [id, setId] = useState(() => readLocation().id);
  const [selected, setSelected] = useState<string>();
  const [screen, setScreen] = useState<Screen>(() => readLocation().screen);
  const library = librarySections.find((s) => s.id === screen);
  const editing = typeof screen === "object" ? screen : undefined;
  const [draft, setDraft] = useState("");
  const [error, setError] = useState("");
  const [pending, setPending] = useState<{ prompt: string; answer: string }>();
  const controller = useRef<AbortController | null>(null);
  // Resume from another device without refreshing the page or losing a draft.
  // TanStack pauses interval refetches on hidden tabs. Never poll local Codex.
  const state = useQuery({
    queryKey: ["workspace"],
    queryFn: workspace,
    refetchOnWindowFocus: !pending,
    refetchInterval: (query) =>
      !pending && query.state.data?.provider === "plan" ? 20000 : false,
  });
  const loaded = useQuery({
    queryKey: ["thread", id],
    queryFn: ({ signal }) => thread(id, signal),
    enabled: !!id && !pending,
    refetchOnWindowFocus: true,
    refetchInterval: state.data?.provider === "plan" ? 20000 : false,
  });
  const data = state.data;
  const active =
    data?.agents.find((a) => a.id === (loaded.data?.agentId ?? selected)) ??
    data?.agents[0];

  function select(botId?: string, nextId = "") {
    setId(nextId);
    setSelected(botId);
    setScreen("chat");
    setError("");
    if (nextId || id || !botId) setDraft("");
  }
  function choose(bot: Bot) {
    cache.setQueryData<Workspace>(
      ["workspace"],
      (old) =>
        old && {
          ...old,
          agents: old.agents.some((a) => a.id === bot.id)
            ? old.agents.map((a) => (a.id === bot.id ? bot : a))
            : [...old.agents, bot],
        },
    );
    select(bot.id);
    void state.refetch();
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
      notifyReply();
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
    // Safari keeps the layout viewport tall when the keyboard slides up.
    const viewport = window.visualViewport;
    if (!viewport || !matchMedia("(pointer: coarse)").matches) return;
    const fit = () => {
      if (viewport.scale !== 1) return;
      document.documentElement.style.setProperty(
        "--visible-height",
        viewport.height + "px",
      );
    };
    fit();
    viewport.addEventListener("resize", fit);
    return () => viewport.removeEventListener("resize", fit);
  }, []);

  useEffect(() => {
    const change = () => {
      if (controller.current) return;
      const next = readLocation();
      setScreen(next.screen);
      if (next.screen === "chat") {
        setId(next.id);
        setSelected(undefined);
        setError("");
        setDraft("");
      }
    };
    window.addEventListener("hashchange", change);
    return () => window.removeEventListener("hashchange", change);
  }, []);
  useEffect(() => {
    const route =
      library?.id ??
      (screen === "settings" || screen === "apps" ? screen : undefined);
    const hash = route ? "#/" + route : id ? "#" + id : "";
    if (location.hash !== hash)
      history.replaceState(
        null,
        "",
        location.pathname + location.search + hash,
      );
  }, [id, library, screen]);
  useEffect(() => {
    document.title =
      (library
        ? library.label
        : screen === "settings"
          ? "Settings"
          : screen === "apps"
            ? "Apps"
            : screen === "new"
              ? "New Bot"
              : editing
                ? "Edit Bot"
                : loaded.data?.title || "Personal") + " · OpenBot";
  }, [loaded.data?.title, screen, editing, library]);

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
      {screen === "settings" ? (
        <Settings
          state={data}
          close={() => setScreen("chat")}
          select={select}
          apps={() => setScreen("apps")}
        />
      ) : (
        <>
          <Navigation
            state={data}
            active={
              screen === "chat" ? id || active?.id || "" : (editing?.id ?? "")
            }
            page={library?.id ?? (screen === "apps" ? "apps" : undefined)}
            onPage={(page) => setScreen(page ?? "chat")}
            onSettings={() => setScreen("settings")}
            onEdit={(botId) =>
              setScreen(data.agents.find((a) => a.id === botId) ?? "chat")
            }
            disabled={!!pending}
            onCreate={() => setScreen("new")}
            onSelect={select}
          />
          <SidebarInset
            className={cn(
              "min-h-0 min-w-0 overflow-hidden",
              INSET_BESIDE_PANEL,
            )}
          >
            {library ? (
              <Library
                key={library.id}
                kind={library.id}
                bots={data.agents}
                close={() => setScreen("chat")}
                onRun={(agentId: string, prompt: string) => {
                  select(agentId);
                  setDraft(prompt);
                }}
              />
            ) : screen === "apps" && data.provider === "plan" ? (
              <Apps
                bots={data.agents}
                initial={active?.id ?? "personal"}
                close={() => setScreen("chat")}
              />
            ) : screen === "new" || editing ? (
              <BotForm
                key={editing?.id ?? "new"}
                bot={editing}
                cancel={() => setScreen("chat")}
                choose={choose}
              />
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
              <Button className="m-auto" onClick={() => setScreen("new")}>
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
                onCreate={() => setScreen("new")}
                onSelect={select}
              />
            )}
          </SidebarInset>
        </>
      )}
    </SidebarShell>
  );
}

createRoot(document.getElementById("root")!).render(
  <QueryClientProvider client={cache}>
    <TooltipProvider>
      <Approval />
      <App />
    </TooltipProvider>
  </QueryClientProvider>,
);
