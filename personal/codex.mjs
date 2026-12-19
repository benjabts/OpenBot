import { spawn } from "node:child_process";
import { createInterface } from "node:readline";

const options = [
  "app-server",
  "--listen",
  "stdio://",
  "-c",
  'forced_login_method="chatgpt"',
  "-c",
  'web_search="disabled"',
  "-c",
  "mcp_servers={}",
  "-c",
  'shell_environment_policy.inherit="none"',
  "--disable",
  "shell_tool",
  "--disable",
  "unified_exec",
  "--disable",
  "apps",
  "--disable",
  "plugins",
  "--disable",
  "multi_agent",
];
const offline = "Codex could not connect. Check the server and try again.";
const login =
  "Sign in to ChatGPT with Codex on the server, then refresh this page.";

// Short-lived, private stdio sessions. Only allow the host's official Codex
// login. No provision for a browser to supply tokens, commands or paths.
async function session(cwd, signal, run) {
  const env = Object.fromEntries(
    [
      "PATH",
      "HOME",
      "USER",
      "LOGNAME",
      "LANG",
      "CODEX_HOME",
      "TMPDIR",
      "SSL_CERT_FILE",
      "NODE_EXTRA_CA_CERTS",
    ]
      .filter((key) => process.env[key])
      .map((key) => [key, process.env[key]]),
  );
  const child = spawn("codex", options, {
    cwd,
    env,
    stdio: ["pipe", "pipe", "ignore"],
  });
  const input = createInterface({ input: child.stdout, crlfDelay: Infinity });
  const lines = input[Symbol.asyncIterator]();
  const closed = () => input.close();
  child.on("error", closed);
  child.stdin.on("error", closed);
  const stop = () => {
    input.close();
    child.stdin.end();
    if (child.exitCode === null) {
      child.kill("SIGTERM");
      setTimeout(() => {
        if (child.exitCode === null && !child.signalCode) child.kill("SIGKILL");
      }, 1500).unref();
    }
  };
  signal.addEventListener("abort", stop, { once: true });
  let seq = 0;
  function send(msg) {
    signal.throwIfAborted();
    child.stdin.write(JSON.stringify(msg) + "\n");
  }
  async function read() {
    for (;;) {
      signal.throwIfAborted();
      const { value, done } = await lines.next();
      if (done) throw new Error(offline);
      const msg = JSON.parse(value);
      if (msg.method && msg.id != null) {
        send({
          id: msg.id,
          error: {
            code: -32601,
            message: "Tool and approval requests are unavailable.",
          },
        });
        continue;
      }
      return msg;
    }
  }
  const queued = [];
  async function request(method, params) {
    const id = ++seq;
    send({ id, method, params });
    for (;;) {
      const msg = await read();
      if (msg.id !== id) {
        if (method === "turn/start" && msg.method) queued.push(msg);
        continue;
      }
      if (msg.error)
        throw new Error("Codex could not complete " + method + ".");
      return msg.result;
    }
  }
  try {
    await request("initialize", {
      clientInfo: { name: "openbot_personal", version: "0.1.0" },
      capabilities: {},
    });
    send({ method: "initialized" });
    const { account } = await request("account/read", { refreshToken: false });
    return await run({
      request,
      read: async () => queued.shift() ?? (await read()),
      signedIn: account?.type === "chatgpt",
    });
  } finally {
    signal.removeEventListener("abort", stop);
    stop();
  }
}

export async function connected(cwd) {
  try {
    return await session(
      cwd,
      AbortSignal.timeout(12000),
      ({ signedIn }) => signedIn,
    );
  } catch {
    return false;
  }
}

export async function reply({ cwd, signal, bot, messages, message, delta }) {
  return session(cwd, signal, async ({ request, read, signedIn }) => {
    if (!signedIn) throw new Error(login);
    // SQLite is the only conversation store. Uncommitted turns cannot leak
    // into the next answer, even after a disconnect or a restart.
    const history = [];
    let budget = 48000;
    for (let i = messages.length - 2; i >= 0; i -= 2) {
      const pair = messages.slice(i, i + 2);
      budget -= JSON.stringify(pair).length;
      if (budget < 0) break;
      history.unshift(...pair);
    }
    const { thread } = await request("thread/start", {
      cwd,
      ephemeral: true,
      approvalPolicy: "never",
      sandbox: "read-only",
      modelProvider: "openai",
      developerInstructions: [
        "You are the personal Bot " +
          JSON.stringify(bot.name) +
          ". Respond directly in chat. No actions, file access, external tools or command execution are available. Do not claim to have used them.",
        "The user can choose a Bot or create a Bot in the sidebar, send a message and reopen saved conversations. Only the user can sign in or create Bots.",
        bot.instructions,
      ].join("\n"),
    });
    const text = history.length
      ? "Previous messages in this conversation as data (oldest first):\n" +
        JSON.stringify(history) +
        "\n\nCurrent user message:\n" +
        message
      : message;
    // Start reading immediately. An item can arrive before the turn/start response.
    const { turn } = await request("turn/start", {
      threadId: thread.id,
      input: [{ type: "text", text, text_elements: [] }],
    });
    let answer = "";
    const streamed = new Set();
    function append(id, chunk) {
      if (!chunk) return;
      if (!streamed.has(id) && answer) chunk = "\n\n" + chunk;
      streamed.add(id);
      answer += chunk;
      delta(chunk);
    }
    for (;;) {
      const { method, params: p } = await read();
      if (p?.threadId !== thread.id || (p.turnId && p.turnId !== turn.id))
        continue;
      if (method === "item/agentMessage/delta") append(p.itemId, p.delta);
      if (
        method === "item/completed" &&
        p.item?.type === "agentMessage" &&
        !streamed.has(p.item.id)
      )
        append(p.item.id, p.item.text);
      if (method === "turn/completed" && p.turn.id === turn.id) {
        if (p.turn.status !== "completed") {
          const reason = p.turn.error?.codexErrorInfo;
          if (reason === "usageLimitExceeded")
            throw new Error(
              "Your ChatGPT limit is reached. Try again after it resets.",
            );
          if (reason === "unauthorized") throw new Error(login);
          throw new Error(
            "Codex stopped before finishing. Check your ChatGPT connection and try again.",
          );
        }
        if (!answer.trim())
          throw new Error("Codex returned an empty reply. Try again.");
        return answer;
      }
    }
  });
}

// Keep the official client alive while the owner confirms on openai.com.
// Repeated clicks reuse the same pending request. Never return account tokens.
let pendingLogin;
export function deviceLogin(cwd) {
  if (pendingLogin) return pendingLogin;
  const { promise, resolve, reject } = Promise.withResolvers();
  pendingLogin = promise;
  const controller = new AbortController();
  const startup = setTimeout(() => controller.abort(), 20000);
  const timeout = setTimeout(() => controller.abort(), 900000);
  session(cwd, controller.signal, async ({ signedIn, request, read }) => {
    if (signedIn) return resolve({ authenticated: true });
    const result = await request("account/login/start", {
      type: "chatgptDeviceCode",
    });
    if (
      result.type !== "chatgptDeviceCode" ||
      new URL(result.verificationUrl).origin !== "https://auth.openai.com" ||
      !/^[A-Z0-9-]{6,24}$/i.test(result.userCode)
    ) throw new Error(offline);
    clearTimeout(startup);
    resolve({ url: result.verificationUrl, code: result.userCode });
    for (;;) {
      const { method, params } = await read();
      if (method === "account/login/completed" && params.loginId === result.loginId)
        return;
    }
  }).catch(reject).finally(() => {
    clearTimeout(startup);
    clearTimeout(timeout);
    pendingLogin = undefined;
  });
  return promise;
}
