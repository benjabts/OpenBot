import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const dir = fileURLToPath(new URL(".", import.meta.url));
async function instance(t, live = false) {
  const data = mkdtempSync(join(tmpdir(), "openbot-check-"));
  let proc, base, auth;
  async function stop() {
    if (proc && proc.exitCode === null) {
      const done = once(proc, "exit");
      proc.kill();
      await done;
    }
  }
  t.after(async () => {
    await stop();
    rmSync(data, { recursive: true, force: true });
  });
  async function start() {
    await stop();
    proc = spawn(process.execPath, ["server.mjs"], {
      cwd: dir,
      env: {
        ...process.env,
        PORT: "0",
        OPENBOT_DATA: data,
        ...(live ? {} : { CODEX_HOME: data, PATH: data }),
      },
      stdio: ["ignore", "pipe", "inherit"],
    });
    const [line] = await once(proc.stdout, "data", {
      signal: AbortSignal.timeout(8000),
    });
    base = String(line).trim().split(" ").at(-1);
    auth =
      "Basic " +
      Buffer.from(
        "openbot:" + readFileSync(join(data, "password"), "utf8").trim(),
      ).toString("base64");
  }
  await start();
  function call(path, body, headers = {}, signal) {
    return fetch(base + "/api/" + path, {
      headers: {
        authorization: auth,
        "X-OpenBot": "personal",
        "Content-Type": "application/json",
        ...headers,
      },
      ...(body ? { method: "POST", body: JSON.stringify(body) } : {}),
      signal,
    });
  }
  return { call, start };
}

test("private, same-origin API and persistent Bots without a login", async (t) => {
  const { call, start } = await instance(t);
  assert.equal(
    (await call("state", null, { authorization: "Basic Zm9v" })).status,
    401,
  );
  assert.equal(
    (await call("agents", { name: "A" }, { origin: "https://example.com" }))
      .status,
    403,
  );
  assert.equal(
    (await call("agents", { name: "A" }, { "X-OpenBot": "" })).status,
    403,
  );
  assert.equal((await call("agents", { name: " " })).status, 400);
  assert.equal((await call("device", {}, { authorization: "" })).status, 401);
  assert.equal((await call("device", {}, { "X-OpenBot": "" })).status, 403);
  assert.equal((await call("device", {})).status, 503);
  const bot = await (
    await call("agents", {
      name: "Writer",
      instructions: "Use short sentences.",
    })
  ).json();
  await start();
  const state = await (await call("state")).json();
  assert.equal(state.authenticated, false);
  assert.equal(state.agents[1].name, "Writer");
  assert.equal(state.agents[1].id, bot.id);
  const failed = await call("chat", { agentId: bot.id, message: "Hi" });
  assert.match(await failed.text(), /"type":"error"/);
  assert.deepEqual((await (await call("state")).json()).conversations, []);
  assert.equal(
    (await call("chat", { agentId: "unknown", message: "Hi" })).status,
    404,
  );
  assert.equal(
    (await call("chat", { agentId: bot.id, message: "a".repeat(24001) }))
      .status,
    400,
  );
});

test(
  "real ChatGPT stream, saved context across restart and interrupted reply",
  { skip: process.env.LIVE_CODEX !== "1", timeout: 180000 },
  async (t) => {
    const { call, start } = await instance(t, true);
    assert.equal((await (await call("state")).json()).authenticated, true);
    const bot = await (
      await call("agents", {
        name: "Reviewer",
        instructions: "Answer very concisely.",
      })
    ).json();
    const chat = async (message, conversationId) => {
      const r = await call("chat", {
        agentId: bot.id,
        message,
        conversationId,
      });
      assert.equal(r.status, 200);
      const events = (await r.text())
        .trim()
        .split("\n")
        .map((line) => JSON.parse(line));
      assert.equal(events[0].type, "start");
      assert.equal(events.at(-1).type, "done", events.at(-1).error);
      assert.ok(events.some((e) => e.type === "delta" && e.text));
      return [
        events[0].conversationId,
        events.map((e) => e.text || "").join(""),
      ];
    };
    const [id, first] = await chat(
      "Remember the code SILVER-831. Reply with only that code.",
    );
    assert.match(first, /SILVER-831/);
    await start();
    const path = "conversations/" + id;
    assert.equal((await (await call(path)).json()).messages[1].content, first);
    assert.equal(
      (
        await call("chat", {
          agentId: "personal",
          conversationId: id,
          message: "wrong Bot",
        })
      ).status,
      404,
    );
    const [, next] = await chat(
      "What was my code? Reply only with the code.",
      id,
    );
    assert.match(next, /SILVER-831/);
    const controller = new AbortController();
    const pending = await call(
      "chat",
      { agentId: bot.id, conversationId: id, message: "Say hello." },
      {},
      controller.signal,
    );
    await pending.body.getReader().read();
    controller.abort();
    await new Promise((resolve) => setTimeout(resolve, 300));
    assert.equal((await (await call(path)).json()).messages.length, 4);
  },
);
