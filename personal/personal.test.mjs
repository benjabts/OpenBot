import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { mkdtempSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { plan, consume } from "./plan.mjs";
import { library } from "./library.mjs";
test("Bot scope, shared memories, limits, edit, disable and routines as drafts", () => {
  const db = new DatabaseSync(":memory:");
  db.exec(
    "CREATE TABLE agents(id TEXT); INSERT INTO agents VALUES('one'),('two')",
  );
  const shelf = library(db);
  const save = (entry) => shelf.change("/api/library", entry);
  const item = save({
    kind: "memory",
    title: "Note",
    body: "test",
    agentId: "one",
  });
  assert.match(shelf.memory("one"), /test/);
  assert.equal(shelf.memory("two"), "");
  save({ ...item, agentId: "" });
  assert.match(shelf.memory("two"), /test/);
  save({ ...item, enabled: false });
  assert.equal(shelf.memory("one"), "");
  const shared = { kind: "memory", title: "Large", body: "q".repeat(8000) };
  save(shared);
  assert.throws(() => save(shared), /16,000/);
  assert.equal(shelf.list("memory").items.length, 2);
  assert.throws(() => save({ ...item, kind: "skills" }));
  assert.throws(() => save({ ...item, agentId: "unknown" }));
  const routine = save({
    kind: "routines",
    agentId: "two",
    schedule: "daily",
    body: "Check in",
    title: "Daily",
  });
  assert.ok(shelf.change("/api/library/run", routine).lastRun);
  assert.throws(() => shelf.change("/api/library/run", item));
  assert.deepEqual(shelf.change("/api/library/remove", item), { ok: true });
  assert.throws(() => save(item));
  db.close();
});
const event = (e) => "data: " + JSON.stringify(e) + "\r\n\r\n";
const delta = event({ type: "response.output_text.delta", delta: "Works" });
const done = (output) =>
  event({
    type: "response.completed",
    response: { status: "completed", output },
  });
test("Partial streams cannot save an incomplete turn", async () => {
  await assert.rejects(
    consume(new Response(delta).body, () => {}),
    /disconnected/,
  );
  const chunks = [];
  assert.equal(
    await consume(new Response(delta + done([])).body, (x) => chunks.push(x)),
    "Works",
  );
  assert.deepEqual(chunks, ["Works"]);
});
test("Self-hosted plan enforces owner, scope, refresh rotation and one approval per app read", async (t) => {
  const folder = mkdtempSync(join(tmpdir(), "ob-plan-"));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  const p = plan(folder);
  const { host } = p.registration();
  assert.match(host, /^urn:uuid:/);
  const record = {
    host,
    client_id: "test",
    access_token: "synthetic-access",
    refresh_token: "synthetic-refresh",
    sub: "owner",
    expires_at: Date.now() + 15000,
    scope: "chatgpt.tokens.use.direct",
  };
  assert.throws(() => p.install({ ...record, scope: "openid" }));
  assert.throws(() => p.install({ ...record, host: "other" }));
  p.install(record);
  assert.equal(statSync(join(folder, "plan.json")).mode & 0o777, 0o600);
  assert.throws(() => p.install({ ...record, sub: "someone else" }));
  assert.equal(plan(folder).registration().host, host);
  let invoked = 0,
    refreshed = 0;
  t.mock.method(globalThis, "fetch", async (target, req) => {
    if (target === "https://auth.openai.com/api/accounts/oauth/token") {
      refreshed++;
      assert.equal(req.body.get("grant_type"), "refresh_token");
      return Response.json({
        access_token: "synthetic-updated",
        refresh_token: "synthetic-rotated",
        expires_in: 3600,
      });
    }
    assert.equal(req.headers.authorization, "Bearer synthetic-updated");
    if (target.endsWith("/models"))
      return Response.json({ models: [{ slug: "test", visibility: "list" }] });
    assert.equal(target, "https://api.openai.com/v1/responses");
    const r = JSON.parse(req.body);
    assert.equal(r.store, false);
    assert.equal(r.stream, true);
    if (r.tools) {
      assert.equal(r.tools[0].type, "namespace");
      return new Response(
        done([
          {
            type: "function_call",
            namespace: "connected_apps",
            name: "READ_TEST",
            call_id: "test",
            arguments: "{}",
          },
        ]),
      );
    }
    assert.equal(r.input.at(-1).output, "synthetic-data");
    return new Response(delta + done([]));
  });
  const turn = {
    bot: { name: "test" },
    signal: AbortSignal.timeout(5000),
    messages: [],
    message: "sample",
    delta: () => {},
    integrations: {
      forBot: () => ({
        tools: [{ name: "READ_TEST" }],
        execute: () => {
          invoked++;
          return "synthetic-data";
        },
      }),
    },
  };
  await assert.rejects(
    p.reply({ ...turn, approve: () => false }),
    /not approved/,
  );
  assert.equal(invoked, 0);
  assert.equal(await p.reply({ ...turn, approve: () => true }), "Works");
  assert.equal(invoked, 1);
  assert.equal(refreshed, 1);
});
