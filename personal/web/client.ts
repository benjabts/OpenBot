export type Bot = { id: string; name: string; instructions: string };
export type Message = { role: "assistant" | "user"; content: string };
export type Chat = { id: string; title: string; agentId: string };
export type Thread = Chat & { messages: Message[] };
export type Workspace = {
  authenticated: boolean;
  provider?: "plan";
  privateUrl?: string;
  instructions?: string;
  agents: Bot[];
  conversations: Chat[];
};

export async function request(
  path: string,
  body?: object,
  signal?: AbortSignal,
) {
  const response = await fetch("/api/" + path, {
    signal,
    cache: "no-store",
    credentials: "same-origin",
    ...(body && {
      method: "POST",
      headers: { "X-OpenBot": "personal", "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }),
  });
  if (!response.ok) {
    const problem = await response.json().catch(() => null);
    throw new Error(
      problem?.error || "OpenBot couldn't complete this request. Try again.",
    );
  }
  return response;
}

export const workspace = async (): Promise<Workspace> =>
  (await request("state")).json();
export const thread = async (
  id: string,
  signal: AbortSignal,
): Promise<Thread> =>
  (
    await request("conversations/" + encodeURIComponent(id), undefined, signal)
  ).json();
export const createBot = async (body: Omit<Bot, "id">): Promise<Bot> =>
  (await request("agents", body)).json();

type Turn = { agentId: string; conversationId?: string; message: string };

export async function chat(
  body: Turn,
  signal: AbortSignal,
  show: (content: string) => void,
) {
  const response = await request("chat", body, signal);
  if (!response.body) throw new Error("No reply came back. Try again.");
  const stream = response.body.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = "",
    conversationId = "",
    content = "";
  try {
    while (true) {
      const { value, done } = await stream.read();
      const lines = (buffer + (value ?? "")).split("\n");
      buffer = done ? "" : lines.pop()!;
      for (const line of lines) {
        if (!line.trim()) continue;
        const event = JSON.parse(line);
        if (event.type === "start") conversationId = event.conversationId;
        if (event.type === "approval")
          window.dispatchEvent(
            new CustomEvent("openbot-approval", { detail: event }),
          );
        if (event.type === "delta") {
          content += event.text;
          show(content);
        }
        if (event.type === "error")
          throw new Error(event.error || "The Bot couldn't reply. Try again.");
        if (event.type === "done" && conversationId)
          return { conversationId, content };
      }
      if (done)
        throw new Error(
          "The connection closed before the reply finished. Check the conversation before retrying.",
        );
    }
  } finally {
    await stream.cancel().catch(() => {});
  }
}

export const deviceLogin = async (): Promise<
  { authenticated: true } | { url: string; code: string }
> => (await request("device", {})).json();

export const updateBot = async (body: Bot): Promise<Bot> =>
  (await request("agents/update", body)).json();

export const saveInstructions = async (
  instructions: string,
): Promise<{ instructions: string }> =>
  (await request("preferences", { instructions })).json();

export type Connector = {
  slug: string;
  name: string;
  description: string;
  connected: boolean;
  enabled: boolean;
  supported: boolean;
};
type Directory = { configured: boolean; items: Connector[]; next?: string };
export const listApps = async (
  params: {
    agentId: string;
    search?: string;
    cursor?: string;
    connectedOnly?: boolean;
  },
  signal?: AbortSignal,
): Promise<Directory> =>
  (await request("connectors", { action: "list", ...params }, signal)).json();

export async function connectApp({
  agentId,
  slug,
}: {
  agentId: string;
  slug: string;
}) {
  const { url } = await (
    await request("connectors", { action: "connect", agentId, slug })
  ).json();
  const link = new URL(url);
  if (
    !["https://connect.composio.dev", "https://app.composio.dev"].includes(
      link.origin,
    ) ||
    !link.pathname.startsWith("/link/") ||
    link.username ||
    link.password
  )
    throw new Error("Couldn’t verify the app’s sign-in address. Try again.");
  return link.href;
}

export const setAppAccess = async (params: {
  agentId: string;
  slug: string;
  enabled: boolean;
}): Promise<{ enabled: boolean }> =>
  (await request("connectors", { action: "set", ...params })).json();
