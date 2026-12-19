import { useState } from "react";
import AgentOrb from "@/components/agents/orb/agent-orb";
import { BotOrb } from "@/components/agents/bot-orb";
import {
  IconMessagePlus,
  IconMessages,
  IconPlus,
  IconRobot,
  IconSearch,
  IconSunMoon,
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
  SidebarRail,
  useSidebar,
} from "@/components/ui/sidebar";
import { InputGroupAddon } from "@/components/ui/input-group";
import { SearchInput } from "@/components/ui/search-input";
import type { Workspace } from "./client";

export function Navigation({
  state,
  active,
  onSelect,
  onCreate,
  disabled,
}: {
  state: Workspace;
  active: string;
  onSelect: (botId?: string, id?: string) => void;
  onCreate: () => void;
  disabled: boolean;
}) {
  const [bots, setBots] = useState(false);
  const [term, setTerm] = useState("");
  const { isMobile, setOpenMobile, setOpen, open } = useSidebar();
  function section(next: boolean) {
    if (!isMobile) setOpen(next !== bots || !open);
    setTerm("");
    setBots(next);
  }
  function navigate(bot?: string, id?: string) {
    setOpenMobile(false);
    setTerm("");
    onSelect(bot, id);
  }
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
            <Button
              variant="ghost"
              size="icon-lg"
              aria-label="Toggle dark mode"
              title="Toggle dark mode"
              onClick={() => {
                const dark = document.documentElement.classList.toggle("dark");
                localStorage.setItem("personal.theme", dark ? "dark" : "light");
              }}
            >
              <IconSunMoon className="size-5" />
            </Button>
          }
        >
          <StripItem
            label="Chats"
            icon={IconMessages}
            active={!bots}
            onClick={() => section(false)}
          />
          <StripItem
            label="Bots"
            icon={IconRobot}
            active={bots}
            onClick={() => section(true)}
          />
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
