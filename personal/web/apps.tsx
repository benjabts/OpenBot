import {
  Dialog,
  DialogContent,
  DialogBody,
  DialogTitle,
  DialogDescription,
  DialogHeader,
  DialogFooter,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { request, type Connector } from "./client";
import { Fragment, useEffect, useState } from "react";
import {
  useInfiniteQuery,
  useMutation,
  useQueryClient,
} from "@tanstack/react-query";
import {
  IconPlug,
  IconBrandGithub,
  IconBrandGoogleDrive,
  IconBrandNotion,
  IconBrandSlack,
  IconMail,
  IconCalendarTime,
  IconSearch,
  IconBrandGoogle,
  IconUsers,
  IconTable,
  IconFolders,
  IconChecklist,
  IconListCheck,
  IconChartBar,
  IconListSquare,
  IconListDetails,
  type Icon,
} from "@/components/icons";
import {
  PageHeader,
  PageColumn,
  PageRows,
  PageSection,
  PageEmpty,
  WHOLE_ROWS,
} from "@/components/layout/page-parts";
import { SidebarToggleBar } from "@/components/layout/sidebar-toggle";
import { Button } from "@/components/ui/button";
import { InputGroupAddon } from "@/components/ui/input-group";
import { SearchInput } from "@/components/ui/search-input";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Item,
  ItemTitle,
  ItemDescription,
  ItemMedia,
  ItemContent,
} from "@/components/ui/item";
import { Separator } from "@/components/ui/separator";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { listApps, connectApp, setAppAccess, type Bot } from "./client";

const logos = new Map<string, Icon>([
  ["gmail", IconMail],
  ["outlook", IconMail],
  ["googlecontacts", IconUsers],
  ["linear", IconListCheck],
  ["dropbox", IconFolders],
  ["jira", IconChecklist],
  ["trello", IconListSquare],
  ["hubspot", IconChartBar],
  ["asana", IconListDetails],
  ["airtable", IconTable],
  ["googlecalendar", IconCalendarTime],
  ["googledrive", IconBrandGoogleDrive],
  ["github", IconBrandGithub],
  ["notion", IconBrandNotion],
  ["slack", IconBrandSlack],
  ["googledocs", IconBrandGoogle],
  ["googlesheets", IconBrandGoogle],
]);

export function Apps({
  bots,
  initial,
  close,
}: {
  bots: Bot[];
  initial: string;
  close: () => void;
}) {
  const [setup, setSetup] = useState<Connector>();
  const [saving, setSaving] = useState(false);
  const [setupError, setError] = useState("");
  async function configure(form: HTMLFormElement) {
    if (!setup || saving) return;
    const input = form.elements.namedItem("project") as HTMLInputElement;
    const key = input.value.trim();
    input.value = "";
    setSaving(true);
    setError("");
    try {
      await request("connectors/setup", { key });
      await invalidate();
      link.mutate({ agentId, slug: setup.slug });
      setSetup(undefined);
    } catch (e) {
      setError(
        e instanceof Error ? e.message : "Could not validate the project.",
      );
    } finally {
      setSaving(false);
    }
  }
  const [agentId, setAgentId] = useState(initial);
  const [view, setView] = useState("browse");
  const [search, setSearch] = useState("");
  const [term, setTerm] = useState("");
  const cache = useQueryClient();
  const connectedOnly = view === "yours";
  useEffect(() => {
    const delay = setTimeout(() => setTerm(search.trim()), 300);
    return () => clearTimeout(delay);
  }, [search]);
  const directory = useInfiniteQuery({
    queryKey: ["connectors", agentId, connectedOnly, term],
    queryFn: ({ signal, pageParam }) =>
      listApps(
        {
          agentId,
          connectedOnly,
          search: term || undefined,
          cursor: pageParam,
        },
        signal,
      ),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (page) => page.next || undefined,
    retry: false,
    gcTime: 0,
  });
  const configured = directory.data?.pages[0].configured;
  const rows = directory.data?.pages.flatMap((page) => page.items) ?? [];
  const invalidate = () =>
    cache.invalidateQueries({ queryKey: ["connectors"] });
  const grant = useMutation({
    mutationFn: setAppAccess,
    onSuccess: invalidate,
    gcTime: 0,
  });
  const link = useMutation({ mutationFn: connectApp, gcTime: 0, retry: false });
  const busy = grant.isPending || link.isPending;
  const linked =
    link.variables && rows.find((app) => app.slug === link.variables.slug);
  function clear() {
    grant.reset();
    link.reset();
  }

  return (
    <>
      <Dialog
        open={!!setup}
        onOpenChange={(v) => {
          if (!v && !saving) setSetup(undefined);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Connect {setup?.name}</DialogTitle>
            <DialogDescription>
              One-time setup for your private app directory. You’ll approve{" "}
              {setup?.name} separately before any Bot can read it.
            </DialogDescription>
          </DialogHeader>
          <DialogBody>
            <form
              id="connect-project"
              onSubmit={(e) => {
                e.preventDefault();
                void configure(e.currentTarget);
              }}
              className="grid gap-4"
            >
              <p>
                Open a dedicated project in{" "}
                <a
                  className="font-medium underline"
                  target="_blank"
                  rel="noreferrer"
                  href="https://dashboard.composio.dev/"
                >
                  Composio
                </a>
                . Review its pricing and terms, then go to Settings → Project
                settings → API keys.
              </p>
              <label className="grid gap-2 font-medium">
                Composio project key
                <Input
                  type="password"
                  name="project"
                  autoComplete="off"
                  spellCheck={false}
                  required
                  minLength={16}
                  maxLength={2048}
                  placeholder="Paste your project key here"
                />
              </label>
              <p className="text-muted-foreground">
                Your private server verifies and stores this key. Never paste it
                into chat. This is separate from your ChatGPT plan.
              </p>
              {setupError && (
                <p role="alert" className="text-destructive">
                  {setupError}
                </p>
              )}
            </form>
          </DialogBody>
          <DialogFooter>
            <Button
              disabled={saving}
              variant="outline"
              onClick={() => setSetup(undefined)}
            >
              Cancel
            </Button>
            <Button disabled={saving} type="submit" form="connect-project">
              {saving ? "Checking…" : "Save and continue"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <SidebarToggleBar />
      <PageColumn bar className={WHOLE_ROWS}>
        <PageHeader
          title="Apps"
          description="Manage the accounts your Bots can use."
          action={
            <Button variant="outline" size="sm" onClick={close}>
              Done
            </Button>
          }
        />
        <nav
          aria-label="App pages"
          className="flex flex-wrap items-center justify-between gap-3"
        >
          <Tabs
            value={view}
            onValueChange={(value) => {
              setView(String(value));
              setTerm("");
              setSearch("");
              clear();
            }}
          >
            <TabsList variant="line">
              <TabsTrigger value="yours">Your apps</TabsTrigger>
              <TabsTrigger value="browse">Browse apps</TabsTrigger>
            </TabsList>
          </Tabs>
          <Select
            value={agentId}
            items={bots.map((bot) => ({ label: bot.name, value: bot.id }))}
            onValueChange={(value) => {
              if (value) {
                setAgentId(value);
                clear();
              }
            }}
            disabled={busy}
          >
            <SelectTrigger
              aria-label="Choose a Bot"
              className="max-w-full sm:max-w-64"
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {bots.map((bot) => (
                <SelectItem key={bot.id} value={bot.id}>
                  {bot.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </nav>
        <div className="sticky top-0 z-10 flex items-center gap-2 border-b bg-background py-2">
          <SearchInput
            aria-label="Search apps"
            className="min-w-0 flex-1"
            placeholder={
              connectedOnly
                ? "Search your connections"
                : "Search available apps"
            }
            value={search}
            onChange={(event) => {
              setSearch(event.target.value);
              clear();
            }}
          >
            <InputGroupAddon>
              <IconSearch />
            </InputGroupAddon>
          </SearchInput>
          <Button
            size="sm"
            variant="outline"
            disabled={directory.isFetching}
            onClick={() => {
              clear();
              void directory.refetch();
            }}
          >
            Refresh
          </Button>
        </div>
        <PageSection className="mt-4">
          {directory.isError ? (
            <p role="alert" className="text-sm text-destructive">
              {directory.error.message} Use Refresh to try again.
            </p>
          ) : directory.isLoading ? (
            <p role="status" className="text-sm">
              Loading apps…
            </p>
          ) : (
            <>
              {configured === false && (
                <p className="mb-2 text-sm font-medium">
                  Choose Connect to set up your personal Composio project once,
                  then link each app.
                </p>
              )}
              <p className="mb-4 text-sm text-muted-foreground">
                Bots have read-only tools. Review each app’s sign-in
                permissions, which may be broader. When you allow a Bot to use
                an app, Composio and OpenAI receive the data it retrieves to
                answer your request.
              </p>
              {(grant.error || link.error) && (
                <p role="alert" className="mb-4 text-sm text-destructive">
                  {(grant.error || link.error)?.message}
                </p>
              )}
              {rows.length ? (
                <PageRows>
                  {rows.map((app, i) => {
                    const Logo = logos.get(app.slug) ?? IconPlug;
                    return (
                      <Fragment key={app.slug}>
                        {i > 0 && <Separator />}
                        <Item size="sm">
                          <ItemMedia variant="icon">
                            <Logo />
                          </ItemMedia>
                          <ItemContent className="basis-40">
                            <ItemTitle>{app.name}</ItemTitle>
                            <ItemDescription className="wrap-anywhere">
                              {app.description}
                            </ItemDescription>
                            {app.connected && (
                              <span className="text-xs text-success">
                                Connected
                              </span>
                            )}
                            {!app.supported && (
                              <span className="text-xs text-muted-foreground">
                                No read tools available for Bots.
                              </span>
                            )}
                          </ItemContent>
                          {app.connected && (app.supported || app.enabled) && (
                            <label className="flex items-center gap-3 text-sm">
                              {app.enabled ? "Allowed" : "Allow for Bot"}
                              <Switch
                                aria-label={
                                  "Allow " + app.name + " for this Bot"
                                }
                                checked={app.enabled}
                                disabled={busy}
                                onCheckedChange={(enabled) => {
                                  clear();
                                  grant.mutate({
                                    agentId,
                                    slug: app.slug,
                                    enabled,
                                  });
                                }}
                              />
                            </label>
                          )}
                          {link.data &&
                          linked?.slug === app.slug &&
                          !app.connected ? (
                            <div className="text-sm">
                              <a
                                href={link.data}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="font-medium underline underline-offset-2"
                              >
                                Sign in to {app.name}
                              </a>
                              <p className="mt-1 text-xs text-muted-foreground">
                                Then return and choose Refresh.
                              </p>
                            </div>
                          ) : (
                            !app.connected &&
                            app.supported && (
                              <Button
                                variant="outline"
                                size="sm"
                                disabled={busy}
                                onClick={() => {
                                  clear();
                                  if (!configured) {
                                    setError("");
                                    setSetup(app);
                                  } else
                                    link.mutate({ agentId, slug: app.slug });
                                }}
                              >
                                {link.isPending &&
                                link.variables.slug === app.slug
                                  ? "Connecting…"
                                  : "Connect"}
                              </Button>
                            )
                          )}
                        </Item>
                      </Fragment>
                    );
                  })}
                </PageRows>
              ) : (
                <PageEmpty
                  icon={term ? IconSearch : IconPlug}
                  title={
                    term
                      ? "No matches"
                      : connectedOnly
                        ? "No connections yet"
                        : "No apps available"
                  }
                >
                  {term
                    ? "Try another app name."
                    : connectedOnly
                      ? "Choose Browse apps to find an app."
                      : "Use Refresh to try again."}
                </PageEmpty>
              )}
              {directory.hasNextPage && (
                <Button
                  size="sm"
                  variant="outline"
                  className="mt-4"
                  disabled={directory.isFetching}
                  onClick={() => void directory.fetchNextPage()}
                >
                  Load more
                </Button>
              )}
            </>
          )}
        </PageSection>
      </PageColumn>
    </>
  );
}
