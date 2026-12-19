import { useState } from "react";
import AgentOrb from "@/components/agents/orb/agent-orb";
import { BotOrb } from "@/components/agents/bot-orb";
import {
  IconMessagePlus,
  IconMessages,
  IconPlus,
  IconBolt,
  IconClock,
  IconBrain,
  IconBook,
  IconLayoutCollage,
  IconCompass,
  IconSearch,
  IconSettings,
  IconPencil,
  IconPlug,
} from "@/components/icons";
import { SectionPanel } from "@/components/layout/section-panel";
import { Strip, StripItem } from "@/components/layout/strip";
import { Button } from "@/components/ui/button";
import {
  Sidebar,
  SidebarContent,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarMenuAction,
  SidebarRail,
  useSidebar,
} from "@/components/ui/sidebar";
import { InputGroupAddon } from "@/components/ui/input-group";
import { SearchInput } from "@/components/ui/search-input";
import type { Workspace } from "./client";

export const librarySections = [
  { id: "routines", label: "Routines", icon: IconClock },
  { id: "memory", label: "Memory", icon: IconBrain },
  { id: "skills", label: "Skills", icon: IconBook },
  { id: "artifacts", label: "Artifacts", icon: IconLayoutCollage },
] as const;

export type Section = (typeof librarySections)[number]["id"] | "apps";

export function Navigation({
  state,
  active,
  onSelect,
  onCreate,
  onEdit,
  page,
  onPage,
  onSettings,
  disabled,
}: {
  state: Workspace;
  active: string;
  onSelect: (botId?: string, id?: string) => void;
  onCreate: () => void;
  onEdit: (id: string) => void;
  page?: Section;
  onPage: (page?: Section) => void;
  onSettings: () => void;
  disabled: boolean;
}) {
  const [bots, setBots] = useState(false);
  const [term, setTerm] = useState("");
  const { isMobile, setOpenMobile, setOpen, open } = useSidebar();
  function section(next: boolean) {
    if (page) onPage();
    if (!isMobile) setOpen(!!page || next !== bots || !open);
    setTerm("");
    setBots(next);
  }
  function navigate(bot?: string, id?: string) {
    setOpenMobile(false);
    setTerm("");
    onSelect(bot, id);
  }
  const chief = state.agents.find(
    (bot) => bot.name.trim().toLowerCase() === "chief of staff",
  );
  const onChief = !!chief && active === chief.id && !bots && !page;
  const items = (
    bots
      ? state.agents.map((a) => ({
          bot: a.id,
          key: a.id,
          name: a.name,
          description: a.instructions,
          id: undefined,
        }))
      : state.conversations.map((c) => ({
          bot: c.agentId,
          key: c.id,
          name: c.title,
          description: state.agents.find((a) => a.id === c.agentId)?.name,
          id: c.id,
        }))
  ).filter((item) =>
    [item.name, item.description]
      .join(" ")
      .toLowerCase()
      .includes(term.trim().toLowerCase()),
  );
  const action = bots ? "New Bot" : "New conversation";
  const search = bots ? "Search Bots" : "Search conversations";
  return (
    <Sidebar className="overflow-hidden" collapsible="icon" variant="inset">
      <div className="flex h-full min-h-0 flex-row">
        <Strip
          header={
            <button
              type="button"
              aria-label="OpenBot home"
              disabled={disabled}
              className="grid size-9 place-items-center rounded-full"
              onClick={() => navigate()}
            >
              <AgentOrb size="28px" />
            </button>
          }
          footer={
            <StripItem
              label="Settings"
              icon={IconSettings}
              disabled={disabled}
              onClick={() => {
                setOpenMobile(false);
                if (!isMobile) setOpen(true);
                onSettings();
              }}
            />
          }
        >
          <StripItem
            label="Chats"
            icon={IconMessages}
            active={!page && !bots && !onChief}
            onClick={() => section(false)}
          />
          {chief && (
            <StripItem
              label="Chief of Staff"
              icon={IconCompass}
              active={onChief}
              disabled={disabled}
              onClick={() => {
                setBots(false);
                navigate(chief.id);
              }}
            />
          )}
          <StripItem
            label="Bots"
            icon={IconBolt}
            active={!page && bots}
            onClick={() => section(true)}
          />
          {librarySections.map(({ id, label, icon }) => (
            <StripItem
              key={id}
              label={label}
              icon={icon}
              active={page === id}
              disabled={disabled}
              onClick={() => {
                setOpenMobile(false);
                onPage(page === id ? undefined : id);
              }}
            />
          ))}
          {state.provider === "plan" && (
            <StripItem
              label="Apps"
              icon={IconPlug}
              active={page === "apps"}
              disabled={disabled}
              onClick={() => {
                setOpenMobile(false);
                onPage(page === "apps" ? undefined : "apps");
              }}
            />
          )}
        </Strip>
        <SectionPanel
          title={bots ? "Bots" : "Conversations"}
          actions={
            <Button
              size="icon"
              variant="ghost"
              title={action}
              aria-label={action}
              disabled={disabled}
              onClick={() => {
                if (!bots) return navigate();
                setOpenMobile(false);
                setTerm("");
                onCreate();
              }}
            >
              {bots ? <IconPlus /> : <IconMessagePlus />}
            </Button>
          }
        >
          <SidebarContent className="p-2 pt-0">
            <SearchInput
              aria-label={search}
              placeholder={search + "…"}
              value={term}
              onChange={(e) => setTerm(e.currentTarget.value)}
            >
              <InputGroupAddon>
                <IconSearch />
              </InputGroupAddon>
            </SearchInput>
            <SidebarMenu>
              {items.map((item) => (
                <SidebarMenuItem key={item.key}>
                  <SidebarMenuButton
                    className="h-auto min-h-12 gap-3"
                    disabled={disabled}
                    title={item.name}
                    isActive={active === item.key}
                    onClick={() => navigate(item.bot, item.id)}
                  >
                    <BotOrb seed={item.bot} name="" size={28} />
                    <span className="flex min-w-0 flex-1 flex-col text-left">
                      <span className="truncate font-medium">{item.name}</span>
                      {item.description && (
                        <span className="truncate text-xs text-muted-foreground">
                          {item.description}
                        </span>
                      )}
                    </span>
                  </SidebarMenuButton>
                  {bots && (
                    <SidebarMenuAction
                      className="size-7 peer-data-[size=default]/menu-button:top-2.5"
                      aria-label={"Edit " + item.name}
                      title="Edit Bot"
                      disabled={disabled}
                      onClick={() => {
                        setOpenMobile(false);
                        onEdit(item.bot);
                      }}
                    >
                      <IconPencil />
                    </SidebarMenuAction>
                  )}
                </SidebarMenuItem>
              ))}
            </SidebarMenu>
            {!items.length && (
              <p className="p-4 text-sm text-muted-foreground">
                {term
                  ? "No matches."
                  : bots
                    ? "Create a Bot with the plus button."
                    : "Your conversations appear here after the first reply."}
              </p>
            )}
          </SidebarContent>
        </SectionPanel>
      </div>
      <SidebarRail />
    </Sidebar>
  );
}
