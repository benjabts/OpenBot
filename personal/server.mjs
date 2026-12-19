import { library } from "./library.mjs";
import { connectors } from "./connectors.mjs";
import { renameSync } from "node:fs";
import { plan } from "./plan.mjs";
import { unlinkSync } from "node:fs";
import { execFile } from "node:child_process";
import { createServer } from "node:http";
import { DatabaseSync } from "node:sqlite";
import { randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join, resolve, extname } from "node:path";
import { connected, deviceLogin, reply } from "./codex.mjs";

process.umask(0o077);
const port = Number(process.env.PORT || 4816);
const data = resolve(
  process.env.OPENBOT_DATA ||
    fileURLToPath(new URL("./.data", import.meta.url)),
);
const web = fileURLToPath(new URL("./web/dist/", import.meta.url));
const cwd = join(data, "empty");
mkdirSync(cwd, { recursive: true });
const subscription =
  process.env.OPENBOT_PROVIDER === "plan" ? plan(data) : null;
const apps = subscription ? connectors(data) : null;
const preferences = join(data, "instructions");
let instructions = existsSync(preferences)
  ? readFileSync(preferences, "utf8")
  : "";
function put(file, text) {
  const next = file + "." + randomUUID();
  writeFileSync(next, text, { flag: "wx", mode: 0o600 });
  renameSync(next, file);
}
const privateHost = process.env.OPENBOT_TS_HOST;
const owner = process.env.OPENBOT_TS_OWNER;
const passwordFile = join(data, "password");
if (!existsSync(passwordFile))
  writeFileSync(passwordFile, randomBytes(32).toString("base64url") + "\n", {
    flag: "wx",
  });
const password = readFileSync(passwordFile, "utf8").trim();
if (password.length < 24)
  throw new Error(
    "Set a random password of at least 24 characters in the password file.",
  );
const expected = Buffer.from(
  "Basic " + Buffer.from("openbot:" + password).toString("base64"),
);
const db = new DatabaseSync(join(data, "chat.sqlite"));
db.exec(`
 PRAGMA journal_mode=WAL;
 PRAGMA foreign_keys=ON;
 CREATE TABLE IF NOT EXISTS agents(id TEXT PRIMARY KEY, name TEXT NOT NULL, instructions TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS conversations(id TEXT PRIMARY KEY, agentId TEXT NOT NULL REFERENCES agents(id),
   title TEXT NOT NULL, updatedAt TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS messages(seq INTEGER PRIMARY KEY, conversation TEXT NOT NULL REFERENCES conversations(id),
   role TEXT NOT NULL CHECK(role IN ('user','assistant')), content TEXT NOT NULL);
 CREATE INDEX IF NOT EXISTS by_thread ON messages(conversation,seq);
 INSERT OR IGNORE INTO agents VALUES ('personal','Personal Assistant','Be helpful, concise and practical.');
`);
const shelf = library(db);
const agentById = db.prepare("SELECT * FROM agents WHERE id=?");
const byId = db.prepare("SELECT * FROM conversations WHERE id=?");
const history = db.prepare(
  "SELECT role,content FROM messages WHERE conversation=? ORDER BY seq",
);
const addMessage = db.prepare(
  "INSERT INTO messages(conversation,role,content) VALUES(?,?,?)",
);
const save = db.prepare(`INSERT INTO conversations VALUES(?,?,?,?)
 ON CONFLICT(id) DO UPDATE SET updatedAt=excluded.updatedAt`);
function store(id, botId, prompt, answer) {
  db.exec("BEGIN IMMEDIATE");
  try {
    save.run(
      id,
      botId,
      Array.from(prompt.replace(/\s+/gu, " ")).slice(0, 72).join(""),
      new Date().toISOString(),
    );
    addMessage.run(id, "user", prompt);
    addMessage.run(id, "assistant", answer);
    db.exec("COMMIT");
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
}
function json(res, status, payload) {
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8" });
  res.end(JSON.stringify(payload));
}
function reject(res, status, error) {
  json(res, status, { error });
}
function valid(value, max) {
  return typeof value === "string" && value.trim() && value.length <= max;
}
let active = null;
let decision;
db.exec(
  "CREATE TABLE IF NOT EXISTS approvals(id TEXT PRIMARY KEY, agentId TEXT, actions TEXT, outcome TEXT, at TEXT)",
);
function ask(bot, calls, emit, signal) {
  signal.throwIfAborted();
  const id = randomUUID();
  const actions = calls.map((c) => ({ name: c.name, args: c.arguments }));
  const expires = Date.now() + 90000;
  return new Promise((resolve, reject) => {
    const cancel = () => settle("Cancelled");
    function settle(outcome) {
      if (decision?.id !== id) return;
      decision = undefined;
      clearTimeout(timer);
      signal.removeEventListener("abort", cancel);
      try {
        db.prepare("INSERT INTO approvals VALUES (?,?,?,?,?)").run(
          id,
          bot.id,
          actions.map((x) => x.name).join(", "),
          outcome,
          new Date().toISOString(),
        );
        resolve(outcome === "Allowed");
      } catch (e) {
        reject(e);
      }
    }
    const timer = setTimeout(() => settle("Expired"), 90000);
    decision = { id, settle };
    signal.addEventListener("abort", cancel, { once: true });
    emit("approval", { id, bot: bot.name, actions, expires });
  });
}

// Double-click on macOS. Only the process launched from the local desktop
// creates a one-use ticket. Neither the password nor Codex credentials go in URLs.
let ticket;
let localSession;
const openLocally =
  process.platform === "darwin" && process.argv.includes("--open");
const types = {
  ".webmanifest": "application/manifest+json",
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript",
  ".css": "text/css",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".woff2": "font/woff2",
  ".ico": "image/x-icon",
  ".webp": "image/webp",
};
async function handle(req, res, tailnet) {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Referrer-Policy", "no-referrer");
  res.setHeader(
    "Content-Security-Policy",
    "default-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'; object-src 'none'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self' data:",
  );
  try {
    const host = tailnet ? req.headers["x-forwarded-host"] : req.headers.host;
    // Only tailscaled can reach the private Unix socket. Never trust identity
    // headers from the TCP listener, including an SSH client.
    if (
      tailnet &&
      (!owner ||
        req.headers["tailscale-user-login"] !== owner ||
        host !== privateHost)
    )
      return reject(res, 403, "Only the owner can access this workspace.");
    if (
      (!tailnet && !/^(localhost|127\.0\.0\.1)(:\d{1,5})?$/.test(host)) ||
      (req.headers.origin &&
        req.headers.origin !== (tailnet ? "https://" : "http://") + host) ||
      (req.headers["sec-fetch-site"] === "cross-site" &&
        !(
          tailnet &&
          req.method === "GET" &&
          req.url === "/" &&
          req.headers["sec-fetch-dest"] === "document"
        ))
    )
      return reject(res, 403, "Open the app through the private connection.");
    if (
      !tailnet &&
      ticket &&
      req.method === "GET" &&
      req.url === "/open/" + ticket
    ) {
      ticket = undefined;
      localSession = randomBytes(32).toString("base64url");
      res.writeHead(303, {
        "Set-Cookie":
          "openbot_local=" +
          localSession +
          "; Path=/; HttpOnly; SameSite=Strict",
        Location: "/",
      });
      return res.end();
    }
    const local =
      localSession &&
      req.headers.cookie
        ?.split(/; */)
        .includes("openbot_local=" + localSession);
    const auth = Buffer.from(req.headers.authorization || "");
    if (
      !tailnet &&
      !local &&
      (auth.length !== expected.length || !timingSafeEqual(auth, expected))
    ) {
      res.setHeader(
        "WWW-Authenticate",
        'Basic realm="OpenBot Personal", charset="UTF-8"',
      );
      return reject(res, 401, "Sign in to OpenBot.");
    }
    const path = new URL(req.url, "http://localhost").pathname;
    if (req.method === "GET") {
      if (path === "/api/models" && subscription) {
        try {
          return json(
            res,
            200,
            await subscription.catalog(AbortSignal.timeout(15000)),
          );
        } catch {
          return reject(
            res,
            503,
            "Could not load your models. Check your ChatGPT connection.",
          );
        }
      }
      if (path === "/api/approvals")
        return json(res, 200, {
          items: db
            .prepare("SELECT * FROM approvals ORDER BY at DESC LIMIT 100")
            .all(),
        });
      if (path === "/api/library") {
        const kind = new URL(req.url, "http://localhost").searchParams.get(
          "kind",
        );
        try {
          return json(res, 200, shelf.list(kind));
        } catch (e) {
          return reject(res, 400, "Choose a library section.");
        }
      }
      if (path === "/api/state")
        return json(res, 200, {
          instructions,
          authenticated: subscription
            ? subscription.connected()
            : await connected(cwd),
          ...(privateHost ? { privateUrl: "https://" + privateHost } : {}),
          ...(subscription ? { provider: "plan" } : {}),
          agents: db.prepare("SELECT * FROM agents ORDER BY rowid").all(),
          conversations: db
            .prepare("SELECT * FROM conversations ORDER BY updatedAt DESC")
            .all(),
        });
      const found = path.match(/^\/api\/conversations\/([a-f0-9-]{36})$/);
      if (found) {
        const row = byId.get(found[1]);
        if (!row) return reject(res, 404, "Conversation not found.");
        return json(res, 200, { ...row, messages: history.all(row.id) });
      }
      const file = path === "/" ? "index.html" : path.slice(1);
      const type = types[extname(file)];
      if (
        !type ||
        !/^(assets\/)?[a-zA-Z0-9_.-]+$/.test(file) ||
        !existsSync(join(web, file))
      )
        return reject(res, 404, "Page not found.");
      res.setHeader("Content-Type", type);
      return res.end(readFileSync(join(web, file)));
    }
    if (
      req.method !== "POST" ||
      ![
        "/api/chat",
        "/api/approval",
        "/api/agents",
        "/api/agents/update",
        "/api/device",
        "/api/plan/registration",
        "/api/plan/install",
        "/api/plan/apps",
        "/api/connectors",
        "/api/connectors/setup",
        "/api/preferences",
        "/api/models",
        "/api/library",
        "/api/library/run",
        "/api/library/remove",
      ].includes(path)
    )
      return reject(res, 404, "Page not found.");
    if (
      req.headers["x-openbot"] !== "personal" ||
      req.headers["content-type"]?.split(";")[0] !== "application/json"
    )
      return reject(res, 403, "Reload OpenBot and try again.");
    let size = 0;
    const chunks = [];
    for await (const chunk of req) {
      if ((size += chunk.length) > 160000)
        return reject(res, 413, "Message too long.");
      chunks.push(chunk);
    }
    let body;
    try {
      body = JSON.parse(Buffer.concat(chunks).toString());
    } catch {
      return reject(res, 400, "Check the message and try again.");
    }
    if (!body || typeof body !== "object")
      return reject(res, 400, "Invalid request.");
    if (path === "/api/approval") {
      if (
        !decision ||
        body.id !== decision.id ||
        typeof body.allow !== "boolean"
      )
        return reject(res, 409, "This request is no longer active.");
      decision.settle(body.allow ? "Allowed" : "Declined");
      return json(res, 200, { ok: true });
    }
    if (path.startsWith("/api/library")) {
      try {
        return json(res, 200, shelf.change(path, body));
      } catch (e) {
        if ([400, 404].includes(e.status))
          return reject(res, e.status, e.message);
        throw e;
      }
    }
    if (path === "/api/models" && subscription) {
      try {
        return json(res, 200, await subscription.select(body.slug));
      } catch {
        return reject(res, 400, "Choose an available ChatGPT model.");
      }
    }
    if (path === "/api/preferences") {
      if (
        typeof body.instructions !== "string" ||
        body.instructions.length > 8000
      )
        return reject(res, 400, "Use up to 8,000 characters.");
      put(preferences, body.instructions.trim());
      instructions = body.instructions.trim();
      return json(res, 200, { instructions });
    }
    if (path === "/api/connectors") {
      if (!apps || !valid(body.agentId, 64) || !agentById.get(body.agentId))
        return reject(res, 404, "Bot not found.");
      try {
        return json(res, 200, await apps.handle(body));
      } catch (e) {
        return Number.isInteger(e.status) && e.status >= 400 && e.status < 600
          ? reject(res, e.status, e.message)
          : reject(res, 503, "Connector unavailable.");
      }
    }
    if (path === "/api/connectors/setup" || path === "/api/plan/apps") {
      if (!apps) return reject(res, 404, "App connections are unavailable.");
      if (
        path === "/api/connectors/setup" &&
        (!req.headers.origin || existsSync(join(data, "composio-key")))
      )
        return reject(
          res,
          403,
          "Refresh Apps. To replace a configured key use the private setup utility.",
        );
      if (
        path === "/api/plan/apps" &&
        (tailnet ||
          local ||
          req.headers.origin ||
          req.headers["x-openbot-setup"] !== "ssh")
      )
        return reject(res, 403, "Use the private setup utility.");
      if (typeof body.key !== "string" || !/^\S{16,2048}$/.test(body.key))
        return reject(res, 400, "Invalid key format.");
      const result = await fetch(
        "https://backend.composio.dev/api/v3.1/toolkits?limit=1",
        {
          headers: { "x-api-key": body.key },
          redirect: "error",
          signal: AbortSignal.timeout(15000),
        },
      );
      if (!result.ok || !Array.isArray((await result.json()).items))
        return reject(res, 400, "Could not verify this Composio project.");
      put(join(data, "composio-key"), body.key);
      return json(res, 200, { configured: true });
    }
    if (path.startsWith("/api/plan/")) {
      if (
        tailnet ||
        local ||
        !subscription ||
        req.headers.origin ||
        req.headers["x-openbot-setup"] !== "ssh"
      )
        return reject(res, 403, "Use the private setup utility.");
      if (path === "/api/plan/registration")
        return json(res, 200, subscription.registration());
      if (active)
        return reject(res, 409, "Wait until the current reply completes.");
      try {
        subscription.install(body);
        return json(res, 200, { connected: true });
      } catch {
        return reject(
          res,
          400,
          "Cannot replace this account or use this authorization.",
        );
      }
    }
    if (path === "/api/device") {
      if (subscription || tailnet)
        return reject(res, 403, "Use Sign in with ChatGPT on the setup Mac.");
      try {
        return json(res, 200, await deviceLogin(cwd));
      } catch {
        return reject(res, 503, "Could not start ChatGPT sign-in. Try again.");
      }
    }
    if (path === "/api/agents" || path === "/api/agents/update") {
      const { name, instructions = "" } = body;
      if (
        !valid(name, 60) ||
        typeof instructions !== "string" ||
        instructions.length > 8000
      )
        return reject(
          res,
          400,
          "Use a name up to 60 characters and instructions up to 8,000.",
        );
      if (path.endsWith("/update")) {
        if (!valid(body.id, 64) || !agentById.get(body.id))
          return reject(res, 404, "Bot not found.");
        db.prepare("UPDATE agents SET name=?, instructions=? WHERE id=?").run(
          name.trim(),
          instructions.trim(),
          body.id,
        );
        return json(res, 200, agentById.get(body.id));
      }
      const id = randomUUID();
      db.prepare("INSERT INTO agents VALUES (?,?,?)").run(
        id,
        name.trim(),
        instructions.trim(),
      );
      return json(res, 201, agentById.get(id));
    }
    const { agentId, conversationId, message } = body;
    if (
      !valid(agentId, 64) ||
      !valid(message, 24000) ||
      (conversationId != null && !valid(conversationId, 36))
    )
      return reject(
        res,
        400,
        "Select a Bot and enter a message of up to 24,000 characters.",
      );
    const bot = agentById.get(agentId);
    if (
      !bot ||
      (conversationId && byId.get(conversationId)?.agentId !== agentId)
    )
      return reject(res, 404, "Bot or conversation not found.");
    if (active)
      return reject(
        res,
        409,
        "A Bot is already replying. Wait for it to finish and try again.",
      );
    const id = conversationId || randomUUID();
    const controller = new AbortController();
    active = controller;
    const signal = AbortSignal.any([
      controller.signal,
      AbortSignal.timeout(240000),
    ]);
    res.on("close", () => controller.abort());
    res.writeHead(200, {
      "Content-Type": "application/x-ndjson; charset=utf-8",
      "X-Accel-Buffering": "no",
    });
    const emit = (type, properties = {}) =>
      res.write(JSON.stringify({ type, ...properties }) + "\n");
    try {
      emit("start", { conversationId: id });
      const answer = await (subscription ? subscription.reply : reply)({
        cwd,
        signal,
        bot: {
          ...bot,
          instructions: [instructions, shelf.memory(bot.id), bot.instructions]
            .filter(Boolean)
            .join("\n"),
        },
        integrations: apps,
        approve: (calls) => ask(bot, calls, emit, signal),
        messages: history.all(id),
        message: message.trim(),
        delta: (text) => emit("delta", { text }),
      });
      signal.throwIfAborted();
      store(id, bot.id, message.trim(), answer);
      emit("done");
    } catch (e) {
      if (!res.destroyed)
        emit("error", {
          error: signal.aborted
            ? "The reply timed out. Try a shorter message."
            : /^(Codex |ChatGPT |Sign in to ChatGPT |Your ChatGPT )/.test(
                  e.message,
                )
              ? e.message
              : "Could not save the reply. Please try again.",
        });
    } finally {
      active = null;
      res.end();
    }
  } catch (e) {
    if (!res.headersSent) reject(res, 500, "Something went wrong. Try again.");
    else res.end();
  }
}
let privateServer;
if (privateHost || owner) {
  if (!privateHost?.endsWith(".ts.net") || !owner || !subscription)
    throw Error("Invalid private network configuration");
  const socket = join(data, "serve.sock");
  if (existsSync(socket)) unlinkSync(socket);
  privateServer = createServer((req, res) => handle(req, res, true));
  privateServer.listen(socket);
}
const server = createServer((req, res) => handle(req, res, false));
server.listen(port, "127.0.0.1", () => {
  const origin = "http://127.0.0.1:" + server.address().port;
  console.log("OpenBot listening on " + origin);
  if (openLocally) {
    ticket = randomBytes(32).toString("base64url");
    setTimeout(() => {
      ticket = undefined;
    }, 45000).unref();
    execFile("/usr/bin/open", [origin + "/open/" + ticket], (error) => {
      if (error)
        console.error(
          "Could not open your browser. Open " + origin + " manually.",
        );
    });
  }
});
for (const event of ["SIGINT", "SIGTERM"])
  process.once(event, () => {
    active?.abort();
    privateServer?.close();
    privateServer?.closeAllConnections();
    server.close(() => db.close());
    server.closeAllConnections();
  });
