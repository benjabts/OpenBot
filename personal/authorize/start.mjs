// Run on the setup Mac, with a verified SSH local forward terminating at
// the VM's loopback listener. The app password comes only from stdin.
import { authorize } from "./connect.mjs";
const port = Number(process.argv[2]);
if (
  !Number.isSafeInteger(port) ||
  port < 1 ||
  port > 65535 ||
  process.stdin.isTTY
)
  throw Error(
    "Supply a forwarded port and pipe your OpenBot password on stdin.",
  );
let password = "";
for await (const chunk of process.stdin) password += chunk;
if (password.trim().length < 24) throw Error("Missing app password");
const credentials =
  "Basic " + Buffer.from("openbot:" + password.trim()).toString("base64");
await authorize(async (action, body) => {
  const res = await fetch("http://127.0.0.1:" + port + "/api/plan/" + action, {
    method: "POST",
    headers: {
      authorization: credentials,
      "x-openbot": "personal",
      "x-openbot-setup": "ssh",
      "content-type": "application/json",
    },
    body: JSON.stringify(body),
    redirect: "error",
    signal: AbortSignal.timeout(25000),
  });
  if (!res.ok) throw Error("Setup refused. Check the secure connection.");
  return res.json();
});
