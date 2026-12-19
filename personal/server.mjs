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
// Double-click on macOS. Only the process launched from the local desktop
// creates a one-use ticket. Neither the password nor Codex credentials go in URLs.
let ticket;
let localSession;
const openLocally =
  process.platform === "darwin" && process.argv.includes("--open");
const types = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript",
  ".css": "text/css",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".woff2": "font/woff2",
  ".ico": "image/x-icon",
  ".webp": "image/webp",
};
const server = createServer(async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Referrer-Policy", "no-referrer");
  res.setHeader(
    "Content-Security-Policy",
    "default-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'; object-src 'none'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self' data:",
  );
  try {
    const host = req.headers.host;
    if (
      !/^(localhost|127\.0\.0\.1)(:\d{1,5})?$/.test(host) ||
      (req.headers.origin && req.headers.origin !== "http://" + host) ||
      req.headers["sec-fetch-site"] === "cross-site"
    )
      return reject(res, 403, "Open the app through the private connection.");
    if (ticket && req.method === "GET" && req.url === "/open/" + ticket) {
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
      if (path === "/api/state")
        return json(res, 200, {
          authenticated: await connected(cwd),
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
    if (req.method !== "POST" || !["/api/chat", "/api/agents", "/api/device"].includes(path))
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
    if (path === "/api/device") {
      try {
        return json(res, 200, await deviceLogin(cwd));
      } catch {
        return reject(res, 503, "Could not start ChatGPT sign-in. Try again.");
      }
    }
    if (path === "/api/agents") {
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
      const answer = await reply({
        cwd,
        signal,
        bot,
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
            : /^(Codex |Sign in to ChatGPT |Your ChatGPT )/.test(e.message)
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
});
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
    server.close(() => db.close());
    server.closeAllConnections();
  });
