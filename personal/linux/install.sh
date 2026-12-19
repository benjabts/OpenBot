#!/usr/bin/env bash
# Install a new, isolated service from a release built by package.sh.
set -euo pipefail
cd "$(dirname "$0")/.."
[[ $(id -u) == 0 && -d /run/systemd/system && -f web/dist/index.html ]] || {
  echo "Run as root in the unpacked Linux bundle on a systemd server." >&2; exit 1;
}
base=/opt/openbot-personal
state=/var/lib/openbot-personal
unit=/etc/systemd/system/openbot-personal.service
if [[ -e $base || -e $state || -e $unit ]] || id openbot-personal &>/dev/null; then
  echo "Existing installation or user found. Stopping without overwriting it." >&2; exit 1
fi
for bin in ss curl tar xz sha256sum runuser useradd systemctl; do command -v "$bin" >/dev/null; done
if [[ -n $(ss -H -ltn 'sport = :4816') ]]; then echo 'Port 4816 already in use.' >&2; exit 1; fi
case "$(uname -m)" in
  x86_64) arch=x64; digest=e18f625c59096773a08eabc889e41a9b44a265478ca3ad36441b66f8216dde17;;
  aarch64) arch=arm64; digest=1d72b6c0f94bed300f455af7a57c373b1b899cf6768c51176b336a200db5de31;;
  *) echo 'Linux x64 or ARM64 required.' >&2; exit 1;;
esac
stage=$(mktemp -d)
trap 'rm -rf "$stage"' EXIT
curl -fsSL "https://nodejs.org/dist/v24.24.0/node-v24.24.0-linux-$arch.tar.xz" -o "$stage/node.tar.xz"
echo "$digest  $stage/node.tar.xz" | sha256sum -c -
mkdir "$stage/runtime"
tar -xJf "$stage/node.tar.xz" -C "$stage/runtime" --strip-components=1 --no-same-owner
export PATH="$stage/runtime/bin:/usr/sbin:/usr/bin:/sbin:/bin"
npm install -g --prefix "$stage/runtime" --ignore-scripts --no-fund --no-audit @openai/codex@0.167.0
"$stage/runtime/bin/codex" --version
install -d -m 755 "$base/web"
cp -R "$stage/runtime" "$base/"
cp -R web/dist "$base/web/"
install -m 644 server.mjs codex.mjs LICENSE "$base/"
chown -R root:root "$base"
chmod -R a+rX,go-w "$base"
useradd --system --user-group --home-dir "$state" --no-create-home --shell /usr/sbin/nologin openbot-personal
install -d -o openbot-personal -g openbot-personal -m 700 "$state"
install -m 644 linux/openbot-personal.service "$unit"
systemctl daemon-reload
systemctl enable --now openbot-personal
for attempt in {1..20}; do
  if [[ $(curl -s --max-time 2 -o /dev/null -w '%{http_code}' http://127.0.0.1:4816/) == 401 ]]; then
    echo "Listening privately. Run the device sign-in in the guide."
    exit 0
  fi
  sleep 1
done
systemctl status openbot-personal --no-pager
exit 1
