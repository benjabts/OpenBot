import test from "node:test";
import assert from "node:assert/strict";
import {
  mkdtempSync,
  rmSync,
  writeFileSync,
  chmodSync,
  statSync,
  readFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { connectors } from "./connectors.mjs";

function project(t) {
  const dir = mkdtempSync(join(tmpdir(), "openbot-connectors-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const key = join(dir, "composio-key");
  function configure() {
    writeFileSync(key, "fixture-key\n", { mode: 0o600 });
  }
  const calls = [];
  let sessionOwner,
    linked,
    active = false;
  const api = async (url, options) => {
    const target = new URL(url);
    assert.equal(target.origin, "https://backend.composio.dev");
    assert.equal(options.redirect, "error");
    assert.equal(options.headers["x-api-key"], "fixture-key");
    const path = target.pathname.replace(/^\/api\/v3\.1\//, "");
    const body = options.body ? JSON.parse(options.body) : null;
    calls.push({ path, body });
    if (path === "toolkits") {
      assert.equal(target.searchParams.get("search"), "Gmail & personal");
      return Response.json({
        items: [
          { slug: "gmail", name: "Gmail" },
          {
            slug: "other",
            name: "New app",
            meta: { description: "Not approved" },
          },
          { slug: "../invalid", name: "Malformed" },
        ],
        next_cursor: "p2",
      });
    }
    if (path === "tool_router/session") {
      sessionOwner = body.user_id;
      assert.equal(body.instant, false);
      assert.deepEqual(body.toolkits, { enable: ["gmail"] });
      return Response.json({ session_id: "trs_test" });
    }
    if (path === "tool_router/session/trs_test/link") {
      assert.deepEqual(body, { toolkit: "gmail" });
      linked = "ca_gmail";
      return Response.json({
        connected_account_id: linked,
        redirect_url: "https://connect.composio.dev/link/ln_test",
      });
    }
    if (path === "connected_accounts") {
      assert.equal(target.searchParams.get("user_ids"), sessionOwner);
      const item = {
        id: linked,
        status: "ACTIVE",
        user_id: sessionOwner,
        toolkit: { slug: "gmail" },
        data: { secret: "do not show" },
      };
      return Response.json(
        target.searchParams.get("cursor") === "page2"
          ? { items: [{ ...item, status: active ? "ACTIVE" : "INITIATED" }] }
          : {
              items: [
                { ...item, user_id: "wrong-user" },
                { ...item, id: "ca_unrelated" },
                { ...item, is_disabled: true },
              ],
              next_cursor: "page2",
            },
      );
    }
    assert.equal(path, "tools/execute/GMAIL_FETCH_EMAILS");
    assert.equal(body.connected_account_id, linked);
    assert.equal(body.user_id, sessionOwner);
    assert.equal(body.arguments.user_id, "me");
    assert.equal(body.arguments.max_results, 8);
    assert.equal(body.arguments.query, "in:inbox");
    return Response.json({
      successful: true,
      data: {
        messages: [
          {
            snippet: "Meeting tomorrow",
            headers: { authorization: "do not show" },
            attachment: "do not show",
          },
        ],
      },
      log_id: "do not show",
    });
  };
  return {
    dir,
    key,
    configure,
    calls,
    reload: () => connectors(dir, api),
    activate: () => {
      active = true;
    },
  };
}

test("search and preview before configuration, key mode and safe failure", async (t) => {
  const p = project(t),
    api = p.reload();
  const params = { action: "list", agentId: "personal" };
  const preview = await api.handle({ ...params, search: "gmail" });
  assert.equal(preview.configured, false);
  assert.deepEqual(
    preview.items.map((x) => x.slug),
    ["gmail"],
  );
  assert.deepEqual(
    (await api.handle({ ...params, connectedOnly: true })).items,
    [],
  );
  assert.deepEqual((await api.forBot("personal")).tools, []);
  await assert.rejects(
    api.handle({ ...params, action: "connect", slug: "gmail" }),
    { status: 409 },
  );
  assert.equal(p.calls.length, 0);
  p.configure();
  chmodSync(p.key, 0o644);
  await assert.rejects(api.handle(params), { status: 503 });
  chmodSync(p.key, 0o600);
  const list = await api.handle({ ...params, search: "Gmail & personal" });
  assert.equal(list.configured, true);
  assert.equal(list.next, "p2");
  assert.deepEqual(
    list.items.map((x) => [x.slug, x.supported]),
    [
      ["gmail", true],
      ["other", false],
    ],
  );
  assert.ok(!JSON.stringify(list).includes("fixture-key"));
});

test("owner links one account then grants, reads and revokes access for one Bot", async (t) => {
  const p = project(t);
  p.configure();
  const api = p.reload();
  const args = { slug: "gmail", agentId: "personal" };
  const list = { ...args, action: "list", connectedOnly: true };
  const enable = { ...args, action: "set", enabled: true };
  const connect = await api.handle({ ...args, action: "connect" });
  assert.equal(connect.url, "https://connect.composio.dev/link/ln_test");
  await assert.rejects(api.handle(enable), { status: 409 });
  assert.deepEqual((await api.handle(list)).items, []);
  p.activate();
  const linked = await api.handle(list);
  assert.equal(linked.items[0].connected, true);
  assert.equal(linked.items[0].enabled, false);
  assert.ok(!JSON.stringify(linked).includes("do not show"));
  assert.deepEqual((await api.forBot("personal")).tools, []);
  await api.handle(enable);
  const reopened = p.reload();
  assert.equal((await reopened.handle(list)).items[0].enabled, true);
  const file = join(p.dir, "connectors.json");
  assert.equal(statSync(file).mode & 0o777, 0o600);
  assert.ok(
    !/fixture-key|do not show|ln_test/.test(readFileSync(file, "utf8")),
  );
  const other = await reopened.forBot("second");
  assert.deepEqual(other.tools, []);
  const { tools, execute } = await reopened.forBot("personal");
  assert.deepEqual(
    tools.map((t) => t.name),
    ["GMAIL_FETCH_EMAILS"],
  );
  assert.equal(tools[0].parameters.additionalProperties, false);
  const input = JSON.stringify({ query: "in:inbox" });
  const count = p.calls.length;
  await other.execute(tools[0].name, input);
  await execute("GMAIL_SEND_EMAIL", input);
  await execute(tools[0].name, { query: "foo", user_id: "other" });
  await execute(tools[0].name, {
    query: "foo",
    connected_account_id: "ca_other",
  });
  assert.equal(p.calls.length, count);
  const answer = await execute(tools[0].name, input);
  assert.match(answer, /Meeting tomorrow/);
  assert.doesNotMatch(answer, /do not show/);
  assert.equal(p.calls.length, count + 1);
  await reopened.handle({ ...enable, enabled: false });
  await execute(tools[0].name, input);
  assert.equal(p.calls.length, count + 1);
  assert.equal((await p.reload().handle(list)).items[0].enabled, false);
});

test("reject untrusted redirects, unsupported app grants, unsafe slugs and raw provider errors", async (t) => {
  const p = project(t);
  p.configure();
  const params = { action: "connect", agentId: "personal", slug: "gmail" };
  const api = connectors(p.dir, async () =>
    Response.json({
      session_id: "trs_orig",
      redirect_url: "https://connect.composio.dev.evil.test/link/ln_bad",
      connected_account_id: "ca_bad",
    }),
  );
  await assert.rejects(api.handle(params), { status: 502 });
  await assert.rejects(api.handle({ ...params, slug: "../tools" }), {
    status: 400,
  });
  await assert.rejects(api.handle({ ...params, slug: "constructor" }), {
    status: 400,
  });
  await assert.rejects(
    api.handle({ ...params, slug: "unknown", action: "set", enabled: true }),
    { status: 409 },
  );
  const broken = connectors(p.dir, async () =>
    Response.json({ error: "secret" }, { status: 403 }),
  );
  await assert.rejects(
    broken.handle(params),
    (e) => e.status === 502 && !e.message.includes("secret"),
  );
});
