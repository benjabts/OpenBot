import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer } from "node:http";
import test from "node:test";
import { chat } from "../client.ts";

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
