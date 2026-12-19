# OpenBot Personal

A private, single-owner fork of the [OpenBot MIT application template](../LICENSE). The web app imports the original navigation strip, sidebar, layout, animated input, orbs, typography, theme, dialogs and conversation controls. It uses a new backend. No CopilotKit server images or Intelligence license are required by this build.

## Use it on your devices

Open your private Tailscale HTTPS address from your own devices. Sign in to Tailscale with the same personal account on each one. The server checks the identity sent by Tailscale Serve against the configured owner. A shared network alone does not grant access. Keep Funnel off.

- **Mac** — Open in Safari, then File → Add to Dock.
- **Windows** — Open in Edge, then Apps → Install this site as an app.
- **iPhone** — Open in Safari, then Share → Add to Home Screen. Settings → Devices shows a QR code containing only the address.
- Other clients refresh on focus and every 20 seconds while open. One reply can run at a time. Conversations and Bots persist on the VM. Theme and browser notifications are device preferences.

## What works

- **Chats and Bots** — Create or edit a Bot, send a message, interrupt a reply and reopen saved history. A Bot named Chief of Staff gets a shortcut. Text files are inserted as editable text before you send. Only completed turns are committed.
- **Memory** — Save context for one Bot or all Bots. Enabled notes are included with requests. There is no automatic learning.
- **Skills and Routines** — Save reusable prompts and daily or weekly reminders. Run opens a draft. Sending it requires an explicit action. There are no background model calls.
- **Artifacts** — Save replies, edit text and Markdown, preview and export. Executable artifacts are not run.
- **Apps** — See [supported read tools and setup](CONNECTORS.md). The owner configures a separate Composio project and authorizes each app, grants a Bot access and approves individual reads. Returned content goes to the model. Declined, expired or disconnected requests cannot proceed.
- **Settings** — Change appearance, shared instructions, notifications, model, device setup, and see usage links, approval decisions and activity.

This build does not implement the entire upstream API or provide remote desktop control, automatic learning, voice, multi-user access, autonomous schedules or external writes. The stock native clients depend on upstream services. The installable web app serves all devices here.

## Private Ubuntu VM

Build on a Mac with Node 24.24+ and npm. Run the following from this directory, substituting an SSH alias whose server key you have verified. The installer targets Ubuntu 24.04 x64 or arm64 with systemd, curl, xz-utils and iproute2. It refuses to overwrite an existing installation. Run it as root if sudo is unavailable.

```sh
./package.sh "$PWD/openbot-personal.tgz"
ssh HOST 'umask 077 && mkdir openbot-release'
scp openbot-personal.tgz HOST:openbot-release/
ssh -t HOST 'cd openbot-release && tar -xzf openbot-personal.tgz && sudo bash linux/install.sh'
```

The service binds to 127.0.0.1 on port 4816. The Linux service uses the self-hosted ChatGPT plan flow. It runs as openbot-personal. It stores SQLite, configuration and private credentials in /var/lib/openbot-personal. Back up the database with SQLite's backup tooling or stop the service before copying the database and its journal files. Protect credentials separately and exclude them from source control, screenshots and shared backups.

### Authorize this one VM

Use [OpenAI’s self-hosted VM flow](https://developers.openai.com/siwc/token-sharing-open-source/self-hosted-vms). On the setup Mac, use a verified SSH forward and pipe the app password from the server directly to the sign-in helper. If your SSH account cannot read the password, use a private file readable only by you. Never send credentials into chat. A restricted SSH relay can use the exported authorize function with its own authenticated transfer instead.

```sh
ssh -N -o ExitOnForwardFailure=yes -L 127.0.0.1:14816:127.0.0.1:4816 HOST
# Another terminal, in personal/
(cd authorize && npm ci --ignore-scripts)
ssh HOST 'sudo -n cat /var/lib/openbot-personal/password' | node authorize/start.mjs 14816
```

The helper opens the default browser, uses PKCE, checks state, nonce, issuer, signature, audience, expiry, account and plan permission, then sends the grant over the private channel. The server keeps its own stable host ID and renews its own session. Reauthorize the same account with the helper. Review or revoke access in [ChatGPT settings](https://chatgpt.com/settings/usage). The app does not accept a paid OpenAI API key or route around limits. ChatGPT plan permissions and any separately enabled credit settings apply.

### Private HTTPS

Install [Tailscale](https://tailscale.com/docs/install/linux) and sign in as your own user. Use [Serve](https://tailscale.com/docs/features/tailscale-serve) over the private Unix socket. Set these values in a systemd service override, replacing both examples with the server's actual DNS name and the exact personal Tailscale login. Then restart the service.

```ini
[Service]
Environment=OPENBOT_TS_HOST=openbot.example.ts.net
Environment=OPENBOT_TS_OWNER=you@example.com
```

```sh
sudo systemctl daemon-reload
sudo systemctl restart openbot-personal
sudo tailscale serve --bg unix:/var/lib/openbot-personal/serve.sock
sudo tailscale serve status
```

Verify the result says tailnet only. Never publish the TCP listener or route the Unix socket through a proxy that does not enforce Tailscale identity. The TCP listener ignores Tailscale identity headers and requires its own app password. The sign-in import routes are unavailable through Serve.

## Local development

Run `(cd web && npm ci --ignore-scripts && npm run typecheck && npm test && npm run build)` and `node --test *.test.mjs`. Run `node server.mjs` to start a standalone local instance. The standalone Mac launcher uses the official Codex App Server login for local development only. Its SQLite database is separate from the VM. The optional LIVE_CODEX=1 test uses the local Codex allowance. No test requires access to a real outside app.

The private app protocol is in [API.md](API.md). The upstream routes and generated clients are left intact. Changes to this entry point live in personal/.
