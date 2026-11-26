# OpenMausBot for Omarchy Server

[OpenMausBot](https://github.com/milind-soni/OpenMausBot) (Apache-2.0, by Milind Soni) packaged as one app for
[Omarchy Server](https://github.com/MyOwnDataCenter/Modc-app-store) / TouchWorkStation. OpenMausBot is a chat app
where every contact is an AI agent (Claude Code or Codex under the hood), each with its own model, browser and
connected apps.

The image is the official `ghcr.io/milind-soni/openmausbot` server image, pinned by digest, with these additions:

- **Engines.** Claude Code (`@anthropic-ai/claude-code`) and Codex (`@openai/codex`) are installed in the image, as
  OpenMausBot's own `compose.yaml` does. Sign them in from **Settings → AI → Providers**; logins are kept in `/data`.
  Auto-update is off (`DISABLE_AUTOUPDATER=1`), since the image is read-only; a new image brings new versions.
- **One web port.** OpenMausBot only listens on loopback and on two Unix sockets. Caddy listens on port 8790 and
  forwards to the socket, as OpenMausBot's Docker setup does, so every browser request is a remote one that needs a
  paired session. Port 8790, not 8080, because OpenMausBot probes `localhost:8080` for a local model server.
- **Password sign-in.** OpenMausBot signs browsers in with one-time pairing codes from `openmausbot pair`, and the
  App Store has no terminal. `/omarchy-signin` asks for the app password (`OMB_APP_PASSWORD`). When it matches, it
  mints a code over the loopback API (the owner, like the CLI), redeems it over the socket for that browser, and
  passes back OpenMausBot's own session cookie (30 days, renewed on use, up to 180 days). A browser without a session
  cookie that opens `/` is sent to that page. Wrong passwords wait longer each time.
- **Data folder.** The entrypoint starts as root only to hand `/data` to the image's `maus` user (an App Store bind
  mount starts out root's), then runs everything as `maus`. OpenMausBot and the bots never see the app password.

## Volumes

| Path | What |
| --- | --- |
| `/data` | `HOME` for `maus`: OpenMausBot's state in `/data/.openmausbot` (chats, bots, paired devices) and engine logins (`~/.claude`, `~/.codex`) |

## Settings

| Variable | Default | What |
| --- | --- | --- |
| `OMB_APP_PASSWORD` | (none) | The sign-in password. Without one, the sign-in page refuses every password. |
| `OMB_SERVER_NAME` | container id | The name the app shows for this server |
| `OMB_PUBLIC_URL` | `http://localhost:8080` | The address pairing links point at |

Any other `OMB_*` setting from OpenMausBot's docs passes through.

## Security notes

- Local requests inside the container are the owner (OpenMausBot's self-hosted default), so a bot's shell can do
  anything the owner can. This is the same as OpenMausBot's own Docker install.
- The image has no bots' sandbox (bubblewrap/AppArmor profile). Use it as a single-person server.
- Analytics from the web UI go to PostHog unless turned off under **Settings → General → Privacy**.

## Build

```sh
podman build --format docker -t ghcr.io/nickpstone/openmausbot:0.1.181-1 .
```

To update, change `OMB_VERSION` and `OMB_DIGEST` (the `linux/amd64` digest of the release tag), rebuild with a new tag,
and bump the image and version in the store's `openmausbot/` folder.
