import {
  Select,
  SelectTrigger,
  SelectValue,
  SelectContent,
  SelectItem,
} from "@/components/ui/select";
import { QRCodeSVG } from "qrcode.react";
import { useQuery } from "@tanstack/react-query";
import { request } from "./client";
import { Fragment, useState } from "react";
import {
  IconShieldLock,
  IconArrowLeft,
  IconBell,
  IconBrain,
  IconChartBar,
  IconHistory,
  IconListCheck,
  IconSettings,
  IconRobot,
  IconCopy,
  IconDevices,
  IconExternalLink,
  IconPlug,
  IconSunMoon,
  type Icon,
} from "@/components/icons";
import {
  PageColumn,
  PageHeader,
  PageSection,
  PageRows,
  PageCard,
  PageEmpty,
  WHOLE_ROWS,
} from "@/components/layout/page-parts";
import { SidebarToggleBar } from "@/components/layout/sidebar-toggle";
import { Button } from "@/components/ui/button";
import {
  Item,
  ItemContent,
  ItemDescription,
  ItemMedia,
  ItemTitle,
} from "@/components/ui/item";
import { Separator } from "@/components/ui/separator";
import { saveInstructions, type Workspace } from "./client";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
  CARD_BESIDE_PAGE,
  INSET_BESIDE_PANEL,
} from "@/components/layout/section-panel";
import {
  Sidebar,
  SidebarContent,
  SidebarGroup,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarRail,
  SidebarInset,
  useSidebar,
} from "@/components/ui/sidebar";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { cn } from "@/lib/utils";

type Theme = "light" | "dark" | "system";
const system = matchMedia("(prefers-color-scheme:dark)");
function preference(): Theme {
  const value = localStorage.getItem("personal.theme");
  return value === "light" || value === "dark" ? value : "system";
}
function applyTheme() {
  const value = preference();
  document.documentElement.classList.toggle(
    "dark",
    value === "system" ? system.matches : value === "dark",
  );
}
applyTheme();
system.addEventListener("change", applyTheme);
window.addEventListener("storage", applyTheme);

function Appearance() {
  const [theme, setTheme] = useState(preference);
  return (
    <div
      className="flex flex-wrap items-center gap-1"
      role="group"
      aria-label="Theme"
    >
      {(["system", "light", "dark"] as const).map((value) => (
        <Button
          size="sm"
          key={value}
          aria-pressed={value === theme}
          variant={value === theme ? "secondary" : "ghost"}
          onClick={() => {
            localStorage.setItem("personal.theme", value);
            setTheme(value);
            applyTheme();
          }}
        >
          {value[0].toUpperCase() + value.slice(1)}
        </Button>
      ))}
    </div>
  );
}

function Setting({
  icon: Glyph,
  title,
  description,
  children,
}: {
  icon: Icon;
  title: string;
  description: React.ReactNode;
  children?: React.ReactNode;
}) {
  return (
    <Item size="sm">
      <ItemMedia variant="icon">
        <Glyph />
      </ItemMedia>
      <ItemContent className="basis-40">
        <ItemTitle>{title}</ItemTitle>
        <ItemDescription className="wrap-anywhere">
          {description}
        </ItemDescription>
      </ItemContent>
      {children}
    </Item>
  );
}

function Devices({ address }: { address?: string }) {
  const [copy, setCopy] = useState("Copy address");
  const privateUrl =
    location.protocol === "https:" && location.hostname.endsWith(".ts.net")
      ? location.origin
      : address;
  return (
    <PageSection title="Your devices">
      <PageRows>
        <Setting
          icon={IconDevices}
          title={privateUrl ? "Private address" : "Private connection"}
          description={
            privateUrl ??
            "This address works only on this device. Use the private Tailscale address on other devices."
          }
        >
          {privateUrl && (
            <Button
              variant="outline"
              size="sm"
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(privateUrl);
                  setCopy("Copied");
                } catch {
                  setCopy("Select the address to copy it");
                }
                setTimeout(() => setCopy("Copy address"), 3000);
              }}
            >
              <IconCopy />
              {copy}
            </Button>
          )}
        </Setting>
      </PageRows>
      <p className="mt-3 text-sm leading-relaxed text-muted-foreground">
        Sign in to{" "}
        <a
          className="underline underline-offset-2"
          href="https://tailscale.com/download"
          target="_blank"
          rel="noopener noreferrer"
        >
          Tailscale
        </a>{" "}
        with your own account on each device. Open your private address to use
        the same Bots and chats.
      </p>
      {privateUrl && (
        <div className="mt-6 flex flex-wrap items-center gap-6">
          <QRCodeSVG
            value={privateUrl}
            title="Scan to open this private workspace"
            size={144}
            level="M"
            marginSize={4}
          />
          <div className="grid flex-1 basis-64 gap-2 text-sm">
            <p className="font-medium">Install OpenBot</p>
            <p>
              On iPhone, scan the code and open it in Safari. Choose Share → Add
              to Home Screen.
            </p>
            <p>
              On Windows, open the address in Edge and choose Apps → Install
              this site as an app.
            </p>
            <p>
              On Mac, open the address in Safari and choose File → Add to Dock.
            </p>
            <p className="text-muted-foreground">
              The code contains only your private address. It cannot sign anyone
              in.
            </p>
          </div>
        </div>
      )}
    </PageSection>
  );
}

function Instructions({ saved }: { saved: string }) {
  const [draft, setDraft] = useState<string>();
  const cache = useQueryClient();
  const update = useMutation({
    mutationFn: saveInstructions,
    onSuccess: ({ instructions }) => {
      cache.setQueryData<Workspace>(
        ["workspace"],
        (prev) => prev && { ...prev, instructions },
      );
      setDraft(undefined);
      void cache.invalidateQueries({ queryKey: ["workspace"] });
    },
  });
  return (
    <PageSection title="About you">
      <form
        className="mt-2"
        onSubmit={(event) => {
          event.preventDefault();
          if (draft !== undefined && !update.isPending)
            update.mutate(draft.trim());
        }}
      >
        <PageCard
          footer={
            <>
              {update.isSuccess && draft === undefined && (
                <span
                  role="status"
                  className="mr-auto text-sm text-muted-foreground"
                >
                  Saved
                </span>
              )}
              <Button
                size="sm"
                disabled={update.isPending || (draft ?? saved) === saved}
                type="submit"
              >
                {update.isPending ? "Saving…" : "Save changes"}
              </Button>
            </>
          }
        >
          <label className="grid gap-2 text-sm font-medium">
            Standing instructions
            <Textarea
              aria-label="Standing instructions"
              maxLength={8000}
              value={draft ?? saved}
              disabled={update.isPending}
              onChange={(event) => setDraft(event.target.value)}
              placeholder="Tell every Bot how you work and how you like answers."
              className="min-h-24"
            />
          </label>
          {update.isError && (
            <p role="alert" className="mt-2 text-sm text-destructive">
              {update.error.message}
            </p>
          )}
        </PageCard>
      </form>
    </PageSection>
  );
}

const alertsKey = "personal.replyAlerts";
function enabled() {
  return (
    "Notification" in window &&
    Notification.permission === "granted" &&
    localStorage.getItem(alertsKey) === "on"
  );
}
export function notifyReply() {
  try {
    if (document.hidden && enabled())
      new Notification("OpenBot", {
        body: "Your reply is ready.",
        tag: "openbot-reply",
      });
  } catch {
    // Unsupported notifications must not turn a saved reply into a failed turn.
  }
}
function Notifications() {
  const [allowed, setAllowed] = useState(enabled);
  const [issue, setIssue] = useState("");
  const capable =
    "Notification" in window && !matchMedia("(pointer: coarse)").matches;
  async function toggle(next: boolean) {
    setIssue("");
    try {
      if (
        next &&
        Notification.permission !== "granted" &&
        (await Notification.requestPermission()) !== "granted"
      ) {
        setIssue(
          "Allow notifications for OpenBot in your browser settings to turn this on.",
        );
        return;
      }
      localStorage.setItem(alertsKey, next ? "on" : "off");
      setAllowed(next);
    } catch {
      setIssue("This browser couldn’t enable notifications.");
    }
  }
  return (
    <PageSection>
      <PageRows>
        <Setting
          icon={IconBell}
          title="Replies"
          description={
            capable
              ? "Get an alert when a reply finishes while this tab is open in the background. Message text stays private."
              : "Reply alerts work in supported desktop browsers. Keep this app open to see new replies."
          }
        >
          {capable && (
            <Switch
              aria-label="Reply alerts"
              checked={allowed}
              onCheckedChange={(next) => void toggle(next)}
            />
          )}
        </Setting>
      </PageRows>
      {issue && (
        <p role="status" className="mt-3 text-sm text-muted-foreground">
          {issue}
        </p>
      )}
    </PageSection>
  );
}

const pages = [
  { group: "You", title: "General", icon: IconSettings },
  { group: "You", title: "Notifications", icon: IconBell },
  { group: "You", title: "Usage", icon: IconChartBar },
  { group: "You", title: "Devices", icon: IconDevices },
  { group: "Every Bot", title: "AI providers", icon: IconBrain },
  { group: "Every Bot", title: "Apps", icon: IconPlug },
  { group: "Every Bot", title: "Approvals", icon: IconShieldLock },
  { group: "Every Bot", title: "Activity", icon: IconHistory },
  { group: "OpenBot", title: "Setup", icon: IconListCheck },
] as const;
type Page = (typeof pages)[number]["title"];

function Provider({ state }: { state: Workspace }) {
  const plan = state.provider === "plan";
  return (
    <Setting
      icon={IconBrain}
      title={plan ? "ChatGPT plan" : "ChatGPT via Codex"}
      description={
        state.authenticated
          ? "Connected. Replies use your ChatGPT plan."
          : plan
            ? "Open Connect ChatGPT.command on your setup Mac to sign in."
            : "Open a chat to sign in."
      }
    >
      {state.authenticated && plan && (
        <Button
          size="sm"
          variant="outline"
          render={
            <a
              href="https://chatgpt.com/settings/usage"
              target="_blank"
              rel="noopener noreferrer"
            />
          }
        >
          Manage usage <IconExternalLink />
        </Button>
      )}
    </Setting>
  );
}

function Shortcuts() {
  if (!matchMedia("(pointer:fine)").matches) return null;
  return (
    <PageSection title="Keyboard shortcuts">
      <PageRows>
        {[
          [
            "Toggle sidebar",
            /Mac|iPhone|iPad|iPod/.test(navigator.userAgent) ? "⌘ B" : "Ctrl B",
          ],
          ["Send a message", "Enter"],
          ["Start a new line", "Shift Enter"],
        ].map(([title, keys], i) => (
          <Fragment key={title}>
            {i > 0 && <Separator />}
            <Item size="sm">
              <ItemContent>
                <ItemTitle>{title}</ItemTitle>
              </ItemContent>
              <span className="flex gap-1">
                {keys.split(" ").map((key) => (
                  <kbd
                    key={key}
                    className="rounded-md border bg-muted px-1.5 py-0.5 font-sans text-xs text-muted-foreground"
                  >
                    {key}
                  </kbd>
                ))}
              </span>
            </Item>
          </Fragment>
        ))}
      </PageRows>
    </PageSection>
  );
}

export function Settings({
  state,
  close,
  select,
  apps,
}: {
  state: Workspace;
  close: () => void;
  select: (bot: string, id: string) => void;
  apps: () => void;
}) {
  const [page, setPage] = useState<Page>("General");
  const { setOpenMobile, isMobile } = useSidebar();
  const plan = state.provider === "plan";
  function open(next?: Page) {
    setOpenMobile(false);
    if (!next) close();
    else if (next === "Apps") apps();
    else setPage(next);
  }
  return (
    <>
      <Sidebar variant="inset">
        <div className={cn("flex min-h-0 flex-1 flex-col", CARD_BESIDE_PAGE)}>
          <SidebarHeader className="h-12 p-2">
            <SidebarMenu>
              <SidebarMenuItem>
                <SidebarMenuButton onClick={() => open()}>
                  <IconArrowLeft className="mr-2 h-4 w-4" />
                  Back to app
                </SidebarMenuButton>
              </SidebarMenuItem>
            </SidebarMenu>
          </SidebarHeader>
          <SidebarContent>
            {["You", "Every Bot", "OpenBot"].map((group) => (
              <SidebarGroup key={group}>
                <SidebarGroupLabel>{group}</SidebarGroupLabel>
                <SidebarMenu className="gap-px">
                  {pages
                    .filter(
                      (item) =>
                        item.group === group &&
                        (plan ||
                          (item.title !== "Devices" &&
                            item.title !== "Apps" &&
                            item.title !== "Approvals")),
                    )
                    .map((item) => (
                      <SidebarMenuItem key={item.title}>
                        <SidebarMenuButton
                          size="page"
                          isActive={page === item.title}
                          onClick={() => open(item.title)}
                        >
                          <item.icon className="mr-2 h-4 w-4" />
                          <span className="min-w-0 truncate">{item.title}</span>
                        </SidebarMenuButton>
                      </SidebarMenuItem>
                    ))}
                </SidebarMenu>
              </SidebarGroup>
            ))}
          </SidebarContent>
        </div>
        <SidebarRail />
      </Sidebar>
      <SidebarInset
        className={cn("min-h-0 min-w-0 overflow-hidden", INSET_BESIDE_PANEL)}
      >
        <SidebarToggleBar>
          {isMobile && <span className="text-sm font-medium">Settings</span>}
        </SidebarToggleBar>
        <PageColumn bar page={page} className={WHOLE_ROWS}>
          <PageHeader
            title={page}
            description={
              page === "General"
                ? "Set how OpenBot looks and the instructions every Bot follows."
                : page === "Activity"
                  ? "Open a saved conversation to continue where you left off."
                  : undefined
            }
            action={
              isMobile ? (
                <Button variant="outline" size="sm" onClick={close}>
                  Done
                </Button>
              ) : undefined
            }
          />
          {page === "General" && (
            <>
              {typeof state.instructions === "string" && (
                <Instructions saved={state.instructions} />
              )}
              <PageSection title="Appearance">
                <PageRows>
                  <Setting
                    title="Theme"
                    icon={IconSunMoon}
                    description="This setting applies to this device."
                  >
                    <Appearance />
                  </Setting>
                </PageRows>
              </PageSection>
              <Shortcuts />
            </>
          )}
          {page === "Approvals" && (
            <ApprovalHistory apps={apps} state={state} />
          )}
          {page === "Notifications" && <Notifications />}
          {page === "Devices" && <Devices address={state.privateUrl} />}
          {page === "AI providers" && (
            <PageSection>
              <PageRows>
                <Provider state={state} />
                {plan && state.authenticated && (
                  <>
                    <Separator />
                    <ModelPicker />
                  </>
                )}
              </PageRows>
            </PageSection>
          )}
          {page === "Usage" && (
            <PageSection>
              <PageRows>
                <Provider state={state} />
                <Separator />
                <Setting
                  title="Bots"
                  icon={IconRobot}
                  description={String(state.agents.length)}
                />
                <Separator />
                <Setting
                  title="Saved conversations"
                  icon={IconHistory}
                  description={String(state.conversations.length)}
                />
              </PageRows>
            </PageSection>
          )}
          {page === "Activity" && (
            <PageSection>
              {state.conversations.length ? (
                <PageRows>
                  {state.conversations.map((c, i) => (
                    <Fragment key={c.id}>
                      {i > 0 && <Separator />}
                      <Item
                        size="sm"
                        render={
                          <button
                            type="button"
                            className="text-left"
                            onClick={() => select(c.agentId, c.id)}
                          />
                        }
                      >
                        <ItemContent>
                          <ItemTitle className="wrap-anywhere">
                            {c.title}
                          </ItemTitle>
                          <ItemDescription>
                            {state.agents.find((a) => a.id === c.agentId)?.name}
                          </ItemDescription>
                        </ItemContent>
                      </Item>
                    </Fragment>
                  ))}
                </PageRows>
              ) : (
                <PageEmpty title="No activity yet" icon={IconHistory}>
                  Your conversations appear here after the first reply.
                </PageEmpty>
              )}
            </PageSection>
          )}
          {page === "Setup" && (
            <PageSection>
              <PageRows>
                <Provider state={state} />
                {plan && (
                  <>
                    <Separator />
                    <Setting
                      title="Apps"
                      icon={IconPlug}
                      description="Connect your accounts and choose which Bots can use them."
                    >
                      <Button size="sm" variant="outline" onClick={apps}>
                        Browse apps
                      </Button>
                    </Setting>
                    <Separator />
                    <Setting
                      title="Your devices"
                      icon={IconDevices}
                      description="Use the same Bots and chats on another device."
                    >
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => open("Devices")}
                      >
                        Set up devices
                      </Button>
                    </Setting>
                  </>
                )}
              </PageRows>
            </PageSection>
          )}
        </PageColumn>
      </SidebarInset>
    </>
  );
}

type Decision = {
  id: string;
  actions: string;
  agentId: string;
  outcome: string;
  at: string;
};
function ApprovalHistory({
  state,
  apps,
}: {
  state: Workspace;
  apps: () => void;
}) {
  const events = useQuery({
    queryKey: ["approvals"],
    queryFn: async ({ signal }): Promise<Decision[]> =>
      (await (await request("approvals", undefined, signal)).json()).items,
  });
  return (
    <>
      <PageSection title="App access">
        <PageRows>
          <Setting
            icon={IconShieldLock}
            title="Ask before every read"
            description="Only apps you allow for a Bot can run. Review the exact search before any data leaves OpenBot for Composio. Declining or waiting 90 seconds cancels the request."
          >
            <Button size="sm" variant="outline" onClick={apps}>
              Manage apps
            </Button>
          </Setting>
          <Separator />
          <Setting
            icon={IconPlug}
            title="Read only"
            description="Bots cannot send mail, change events, modify files, run commands or control your computer."
          />
        </PageRows>
      </PageSection>
      <PageSection title="Recent decisions">
        {events.isError ? (
          <p role="alert">Could not load approvals.</p>
        ) : events.data?.length ? (
          <PageRows>
            {events.data.map((event, i) => (
              <Fragment key={event.id}>
                {i > 0 && <Separator />}
                <Item size="sm">
                  <ItemContent>
                    <ItemTitle>
                      {event.outcome} ·{" "}
                      {
                        state.agents.find((bot) => bot.id === event.agentId)
                          ?.name
                      }{" "}
                    </ItemTitle>
                    <ItemDescription className="wrap-anywhere">
                      {event.actions.replaceAll("_", " ")} ·{" "}
                      {new Date(event.at).toLocaleString()}
                    </ItemDescription>
                  </ItemContent>
                </Item>
              </Fragment>
            ))}
          </PageRows>
        ) : (
          <PageEmpty
            icon={IconShieldLock}
            title={events.isLoading ? "Loading…" : "No decisions yet"}
          >
            Your last 100 app access decisions appear here. Search text and
            results stay out of this log.
          </PageEmpty>
        )}
      </PageSection>
    </>
  );
}

type Catalog = { models: { name: string; slug: string }[]; selected: string };
function ModelPicker() {
  const client = useQueryClient();
  const query = useQuery<Catalog>({
    queryKey: ["models"],
    queryFn: async ({ signal }) =>
      (await request("models", undefined, signal)).json(),
  });
  const save = useMutation({
    mutationFn: async (slug: string) =>
      (await request("models", { slug })).json(),
    onSuccess: (data) => {
      client.setQueryData(["models"], data);
    },
  });
  const items = query.data
    ? [
        { label: "Default · " + query.data.models[0].name, value: "auto" },
        ...query.data.models.map((m) => ({ label: m.name, value: m.slug })),
      ]
    : [];
  return (
    <Setting
      icon={IconRobot}
      title="Model"
      description={
        query.isError
          ? "Could not load your ChatGPT models."
          : save.isError
            ? "Could not save. Try again."
            : "Choose a model from your ChatGPT plan. The setting applies to every Bot and device."
      }
    >
      {query.data ? (
        <Select
          value={query.data.selected || "auto"}
          items={items}
          disabled={save.isPending}
          onValueChange={(value) => {
            if (value) save.mutate(value === "auto" ? "" : value);
          }}
        >
          <SelectTrigger
            aria-label="ChatGPT model"
            className="max-w-full sm:max-w-64"
          >
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {items.map((m) => (
              <SelectItem key={m.value} value={m.value}>
                {m.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      ) : query.isError ? (
        <Button onClick={() => void query.refetch()} variant="outline">
          Retry
        </Button>
      ) : (
        <span>Loading…</span>
      )}
    </Setting>
  );
}
