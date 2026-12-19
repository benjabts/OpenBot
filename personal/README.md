# OpenBot Personal

This is an independent single-user web app in a fork of CopilotKit/OpenBot. It imports the upstream sidebar, layout, animated input, Bot orbs, typography, theme, buttons and conversation components. It has a separate web entry point and a new API. The original desktop and mobile clients still require the upstream server. Use the web app on your phone or computer.

## Try it on a Mac

Install Node.js 24.24 or newer and the [official Codex CLI](https://developers.openai.com/codex/cli/). Sign in with ChatGPT using Codex. Open **Start OpenBot.command** in this folder. The first run builds the web app if necessary. The launcher opens a one-use link on this Mac and keeps the app running until you press Control-C. Reopen the launcher if the link expires. Do not forward the link.

In **Bots**, choose **New Bot**, enter a name and instructions, then **Create Bot**. Send a message. Select an existing conversation under **Chats** to continue it. Select a Bot to start a separate conversation. Stop a reply to put its prompt back in the composer. The app saves a message and reply together only after the reply completes.

## Development

Run from this folder with Node 24.24 or newer. The tests and the web build use their own dependencies. No upstream services, license token, API key or Docker daemon are needed.

```sh
(cd web && npm ci --ignore-scripts && npm run typecheck && npm test && npm run build)
node --test server.test.mjs
# Optional. Uses a small amount of your signed-in ChatGPT allowance.
LIVE_CODEX=1 node --test server.test.mjs
node server.mjs
```

Open http://127.0.0.1:4816 directly. Use the username **openbot** and the random password in `.data/password`. Set OPENBOT_DATA to use a different private directory or PORT to change the local port. Rebuild after UI changes. The local launcher's one-time browser session is an alternative to the password. See [API.md](API.md) for the protocol.

## Private Ubuntu deployment

Use an Ubuntu 24.04 x64 or arm64 server with systemd, curl, xz-utils and iproute2. Use a verified SSH connection. A changed SSH fingerprint must be checked against the server console before deploying. Keep the service on loopback and use a tunnel. Do not publish the port or expose the Codex App Server.

From this directory, build a portable Linux release locally. Replace HOST with the verified SSH alias. The archive contains the UI build, server, service files, license and docs. No session, local password, chat history or node_modules is included.

```sh
./package.sh "$PWD/openbot-personal.tgz"
ssh HOST 'umask 077 && mkdir openbot-release'
scp openbot-personal.tgz HOST:openbot-release/
ssh -t HOST 'cd openbot-release && tar -xzf openbot-personal.tgz && sudo bash linux/install.sh'
```

The first-install script refuses to overwrite an existing installation or use an occupied port. It downloads a checksum-pinned Node runtime and the official Codex CLI 0.167.0 from npm into /opt/openbot-personal. A separate unprivileged account owns /var/lib/openbot-personal. The systemd unit starts on boot. If already root, omit sudo.

Choose **Connect ChatGPT** in the private web app, follow the OpenAI link, enter the temporary code there, then choose **Check connection**. You can also sign in from a private server terminal. Sign in on your own device through [OpenAI's device authorization flow](https://learn.chatgpt.com/docs/auth). Never paste a login code, token or password into chat. You might need to enable device code login in ChatGPT security settings.

```sh
cd /var/lib/openbot-personal
sudo -u openbot-personal -H env PATH=/opt/openbot-personal/runtime/bin:/usr/bin:/bin codex login --device-auth
sudo systemctl status openbot-personal --no-pager
sudo cat /var/lib/openbot-personal/password
```

On your Mac, run the tunnel and keep it open. Go directly to http://127.0.0.1:4816 and enter **openbot** with the server password you just read. This is separate from ChatGPT sign-in.

```sh
ssh -N -o ExitOnForwardFailure=yes -L 127.0.0.1:4816:127.0.0.1:4816 HOST
```

To stop the service and disable startup, run `sudo systemctl disable --now openbot-personal`. For a backup, stop the service before copying the chat.sqlite database and any adjacent WAL files. Store backups privately. The password and .codex sign-in files are sensitive. Keep them out of the repository and out of shared backups.

## Boundaries

- Chat only, one turn at a time. Run times are limited to four minutes. No files, browser control, scheduling, team features or cross-Bot delegation.
- The backend verifies a ChatGPT account and starts an ephemeral [Codex App Server](https://learn.chatgpt.com/docs/app-server) thread over standard input and output for each turn. No automatic fallback to an API key. Your subscription limits apply. The app sends your Bot instructions, current message and recent complete pairs (up to 48,000 serialized characters of history) to Codex. Earlier messages remain visible in SQLite. State is private to the host and is not synced.
- Tool access is restricted using read-only mode, disabled shell, web search, apps and plugins, and rejection of approval requests. Use a clean, dedicated service account. This is for one trusted user. Do not use it as a public gateway or a multi-user sandbox.
- The upstream application code is covered by the [MIT license](../LICENSE). No CopilotKit backend binaries or Intelligence services are bundled. This fork is independent of CopilotKit. The new service is not a replacement for every upstream API.
