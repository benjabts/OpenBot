import { createRemoteJWKSet, jwtVerify } from "jose";
import { createHash, randomBytes } from "node:crypto";
import { createServer } from "node:http";
import { once } from "node:events";
import { execFile } from "node:child_process";
const issuer = "https://auth.openai.com";
const resource = "https://api.openai.com/v1";
const random = () => randomBytes(32).toString("base64url");
export async function authorize(transfer) {
  const old = await transfer("registration", {});
  const state = random(),
    nonce = random(),
    verifier = random();
  const callback = createServer();
  callback.listen(0, "127.0.0.1");
  await once(callback, "listening");
  const host = "127.0.0.1:" + callback.address().port;
  const redirect_uri = "http://" + host + "/auth/callback";
  const url = new URL(issuer + "/api/accounts/authorize");
  url.search = new URLSearchParams({
    client_id: old.client_id || "dynamic_agent_client",
    ext_agent_host_id: old.host,
    ...(!old.client_id ? { agent_name_hint: "OpenBot Personal" } : {}),
    response_type: "code",
    redirect_uri,
    scope:
      "openid profile email offline_access resource.invoke chatgpt.tokens.use.direct",
    resource,
    state,
    nonce,
    code_challenge_method: "S256",
    code_challenge: createHash("sha256").update(verifier).digest("base64url"),
  });
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => finish(false), 600000);
    let used = false;
    function finish(ok) {
      clearTimeout(timer);
      callback.close();
      ok ? resolve() : reject(Error("Authorization incomplete."));
    }
    callback.on("request", async (req, res) => {
      res.setHeader("Cache-Control", "no-store");
      res.setHeader("Referrer-Policy", "no-referrer");
      res.setHeader(
        "Content-Security-Policy",
        "default-src 'none'; frame-ancestors 'none'; base-uri 'none'",
      );
      if (
        used ||
        req.method !== "GET" ||
        req.headers.host !== host ||
        !req.url.startsWith("/auth/callback?")
      ) {
        res.writeHead(404);
        return res.end();
      }
      const q = new URL(req.url, redirect_uri).searchParams;
      if (q.get("state") !== state) {
        res.writeHead(403);
        return res.end();
      }
      used = true;
      let stage = "OpenAI approval";
      try {
        const code = q.get("code"),
          client_id = q.get("client_id") || old.client_id;
        if (
          !code ||
          !client_id ||
          client_id === "dynamic_agent_client" ||
          (old.client_id && client_id !== old.client_id) ||
          q.has("error")
        )
          throw Error();
        stage = "authorization code exchange";
        const result = await fetch(issuer + "/api/accounts/oauth/token", {
          method: "POST",
          redirect: "error",
          signal: AbortSignal.timeout(25000),
          body: new URLSearchParams({
            grant_type: "authorization_code",
            client_id,
            code,
            code_verifier: verifier,
            redirect_uri,
            resource,
          }),
        });
        if (!result.ok) throw Error();
        const tokens = await result.json();
        stage = "identity verification";
        const { payload } = await jwtVerify(
          tokens.id_token,
          createRemoteJWKSet(new URL(issuer + "/.well-known/jwks.json")),
          {
            issuer,
            audience: client_id,
            algorithms: ["RS256"],
            requiredClaims: ["exp", "nonce", "sub"],
          },
        );
        if (
          payload.nonce !== nonce ||
          !payload.sub ||
          (old.sub && payload.sub !== old.sub)
        )
          throw Error();
        stage = "ChatGPT plan permission";
        if (
          !tokens.scope?.split(/\s+/).includes("chatgpt.tokens.use.direct") ||
          !tokens.refresh_token ||
          !tokens.access_token ||
          !Number(tokens.expires_in)
        )
          throw Error();
        stage = "secure transfer to the self-hosted VM";
        await transfer("install", {
          host: old.host,
          client_id,
          sub: payload.sub,
          access_token: tokens.access_token,
          refresh_token: tokens.refresh_token,
          scope: tokens.scope,
          expires_at: Date.now() + Number(tokens.expires_in) * 1000,
        });
        res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
        res.end(
          '<title>OpenBot Personal</title><h1>ChatGPT connected</h1><p>OpenBot Personal now uses your ChatGPT plan on your private server. You can close this window.</p><p><a href="https://chatgpt.com/settings/usage">Manage usage in ChatGPT</a></p>',
        );
        finish(true);
      } catch {
        console.error("Stopped at " + stage);
        res.writeHead(400, { "content-type": "text/plain" });
        res.end(
          "OpenBot could not complete " +
            stage +
            ". Open Connect ChatGPT.command to try again.",
        );
        finish(false);
      }
    });
    execFile("/usr/bin/open", [url.href], (e) => {
      if (e) finish(false);
    });
  });
}
