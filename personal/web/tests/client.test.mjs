import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer } from "node:http";
import test from "node:test";
import { chat, updateBot, workspace } from "../client.ts";

// Send real HTTP bytes split in a non-ASCII character and across JSON line boundaries.
async function testServer(t, handler) {
  const server = createServer(handler);
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => {
    server.closeAllConnections();
    server.close();
  });
  const fetch = globalThis.fetch;
  t.mock.method(globalThis, "fetch", (path, init) =>
    fetch(new URL(path, "http://127.0.0.1:" + server.address().port), init),
  );
}

const turn = { message: "test", agentId: "personal", conversationId: "abc" };
test("A reply streams in order and retains the conversation ID", async (t) => {
  await testServer(t, async (req, res) => {
    assert.equal(req.method, "POST");
    assert.equal(req.url, "/api/chat");
    assert.equal(req.headers["x-openbot"], "personal");
    const input = [];
    for await (const chunk of req) input.push(chunk);
    assert.deepEqual(JSON.parse(Buffer.concat(input)), turn);
    const payload = Buffer.from(
      '{"type":"start","conversationId":"abc"}\n{"type":"delta","text":"🌙"}\n{"type":"delta","text":"!"}\n{"type":"done"}',
    );
    const cut = payload.indexOf("🌙") + 1;
    res.write(payload.subarray(0, cut));
    setTimeout(() => res.end(payload.subarray(cut)), 10);
  });
  const seen = [];
  const answer = await chat(turn, new AbortController().signal, (text) =>
    seen.push(text),
  );
  assert.deepEqual(seen, ["🌙", "🌙!"]);
  assert.deepEqual(answer, { content: "🌙!", conversationId: "abc" });
});

test("An incomplete stream and an explicit failure are never a saved reply", async (t) => {
  const cases = [
    [
      200,
      '{"type":"start","conversationId":"abc"}\n{"type":"delta","text":"partial"}\n',
      /connection closed/,
    ],
    [200, '{"type":"error","error":"Session expired."}\n', /Session expired/],
    [409, '{"error":"Busy."}', /Busy/],
  ];
  let index = 0;
  await testServer(t, (_, res) => {
    const [status, body] = cases[index++];
    res.writeHead(status);
    res.end(body);
  });
  for (const [, , pattern] of cases)
    await assert.rejects(
      chat(turn, new AbortController().signal, () => {}),
      pattern,
    );
});

test("A Bot edit keeps its ID and is visible after the workspace refreshes", async (t) => {
  const bot = {
    id: "personal",
    name: "Assistant",
    instructions: "Be concise.",
  };
  let saved;
  await testServer(t, async (req, res) => {
    if (req.url === "/api/state") {
      assert.equal(req.method, "GET");
      res.end(
        JSON.stringify({
          agents: [saved],
          authenticated: true,
          provider: "plan",
          conversations: [],
        }),
      );
      return;
    }
    assert.equal(req.method, "POST");
    assert.equal(req.url, "/api/agents/update");
    assert.equal(req.headers["x-openbot"], "personal");
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    saved = JSON.parse(Buffer.concat(chunks));
    res.end(JSON.stringify(saved));
  });
  assert.deepEqual(await updateBot(bot), bot);
  const data = await workspace();
  assert.deepEqual(data.agents, [bot]);
  assert.equal(data.provider, "plan");
});

test("Apps uses the selected Bot and rejects unexpected sign-in links", async (t) => {
  const { listApps, connectApp, setAppAccess } = await import("../client.ts");
  const params = { agentId: "example", slug: "gmail" };
  const calls = [];
  let url = "https://connect.composio.dev/link/example";
  await testServer(t, async (req, res) => {
    assert.equal(req.url, "/api/connectors");
    assert.equal(req.method, "POST");
    assert.equal(req.headers["x-openbot"], "personal");
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const body = JSON.parse(Buffer.concat(chunks));
    calls.push(body);
    res.end(
      JSON.stringify(
        body.action === "list"
          ? { configured: true, items: [] }
          : body.action === "set"
            ? { enabled: body.enabled }
            : { url },
      ),
    );
  });
  assert.equal(
    (await listApps({ agentId: params.agentId, connectedOnly: true }))
      .configured,
    true,
  );
  assert.equal(await connectApp(params), url);
  assert.deepEqual(await setAppAccess({ ...params, enabled: false }), {
    enabled: false,
  });
  assert.deepEqual(calls, [
    { action: "list", agentId: params.agentId, connectedOnly: true },
    { action: "connect", ...params },
    { action: "set", ...params, enabled: false },
  ]);
  for (url of [
    "http://connect.composio.dev/link/test",
    "https://example.com/link/test",
    "https://app.composio.dev/unrelated",
  ]) {
    await assert.rejects(connectApp(params), /verify/);
  }
});

test("Shared instructions can be cleared", async (t) => {
  const { saveInstructions } = await import("../client.ts");
  await testServer(t, async (req, res) => {
    assert.equal(req.url, "/api/preferences");
    assert.equal(req.method, "POST");
    assert.equal(req.headers["x-openbot"], "personal");
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    res.end(Buffer.concat(chunks));
  });
  assert.deepEqual(await saveInstructions(""), { instructions: "" });
});

test("An approval reaches the owner without appearing in the answer", async (t) => {
  const approval = { type: "approval", id: "test", name: "Calendar" };
  const previous = globalThis.window;
  const win = new EventTarget();
  globalThis.window = win;
  t.after(() => {
    if (previous === undefined) delete globalThis.window;
    else globalThis.window = previous;
  });
  const seen = [];
  win.addEventListener("openbot-approval", (event) => seen.push(event.detail));
  await testServer(t, (_, res) =>
    res.end(
      [
        { type: "start", conversationId: "abc" },
        approval,
        { type: "delta", text: "Result" },
        { type: "done" },
      ]
        .map((event) => JSON.stringify(event))
        .join("\n"),
    ),
  );
  const result = await chat(turn, new AbortController().signal, () => {});
  assert.deepEqual(seen, [approval]);
  assert.equal(result.content, "Result");
});
