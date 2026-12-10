# OTP Share

<div align="center">

<img src="public/icon.svg" alt="OTP Share logo" width="80" height="80" />

**Browser TOTP generation · Two sharing modes · Text/JSON API · Self-hosted**

Generate TOTP codes locally, create setup links, share temporary code access, or expose the current code through a stateless API.

English · [简体中文](README.zh-CN.md)

[Report Bug](https://github.com/Kadxy/otp-share/issues) · [Request Feature](https://github.com/Kadxy/otp-share/issues)

</div>

## Highlights

- Generates TOTP codes in the browser with no account or database required.
- Supports SHA1, SHA256, and SHA512; 6- or 8-digit codes; and 15-, 30-, or 60-second periods.
- Automatically parses pasted `otpauth://totp/...` URIs (importing secret and parameters while discarding account labels/issuers).
- Creates `otpauth://` QR codes for authenticator apps.
- Offers client-only setup links and temporary code links (1 hour, 12 hours, 24 hours, or 7 days) with on-demand reads, optional early revocation, and plain-text / JSON access for scripts and automation.
- Works out of the box with a built-in 128 MB TTL in-memory store, or optionally connects to Redis (`OTP2` binary + `GETRANGE`) to preserve links across app restarts and share state across multiple replicas.
- Returns the current code from `/api/code` as JSON or plain text.
- Includes English and Simplified Chinese interfaces, plus light and dark themes.
- Publishes prebuilt `linux/amd64` and `linux/arm64` Docker images (~107 MB) to GHCR, supports one-command single-container deployment or Docker Compose with Redis, and compiles to a single standalone executable via `deno compile`.

## Access Modes

OTP Share deliberately provides three modes with different trust boundaries:

| Mode | URL | What the server receives | Lifetime and access |
| --- | --- | --- | --- |
| Setup link | `https://host/#<secret>` | The HTTP request does not contain the fragment | The recipient receives the complete TOTP secret and can generate future codes until the secret is rotated |
| Temporary link | `https://host/s/<id>` | Pre-generated OTP codes (BCD-packed), never the TOTP secret | UI options are 1 hour, 12 hours, 24 hours, or 7 days; on-demand reads, optional burn-after-reading, optional early revocation, plus JSON/plain-text API |
| Direct code API | `/api/code?secret=<secret>` | The TOTP secret on every request | Stateless; returns the code for the server's current time and does not intentionally persist the secret |

These modes are not interchangeable. A setup link protects the secret from the application server, but it gives the secret to the recipient. A temporary link limits what the recipient receives, while the direct API explicitly sends the secret to the server for calculation.

## Quick Start

### Option 1: Single container (zero Redis)

For personal self-hosting or demos, OTP Share needs no external database or Compose file—temporary links use the built-in 128 MB TTL in-memory store automatically when `REDIS_URL` is unset:

```bash
docker run -d \
  --name otp-share \
  --restart unless-stopped \
  -p 3000:3000 \
  ghcr.io/kadxy/otp-share:latest
```

Open [http://localhost:3000](http://localhost:3000). Note that restarting the container clears in-memory temporary links.

### Option 2: Docker Compose with Redis (recommended for production)

Requirements: Docker with the Compose plugin (`docker compose`). Running with Redis keeps active temporary links across app upgrades/restarts and supports multiple app replicas.

```bash
mkdir otp-share && cd otp-share
curl -fsSLO https://raw.githubusercontent.com/Kadxy/otp-share/refs/heads/main/compose.yaml
docker compose up -d
```

Open [http://localhost:3000](http://localhost:3000). Only `compose.yaml` is needed: there is no repository to clone, image to build, environment file, database migration, or initialization command.

To use another host port, set `PORT` in the shell or in a `.env` file next to `compose.yaml`:

```bash
PORT=8080 docker compose up -d
```

Useful commands:

```bash
docker compose ps
docker compose logs -f app
docker compose down
```

The app container publishes only port `3000`. Redis is reachable only from the internal Compose network.

### Upgrading

```bash
docker compose pull
docker compose up -d
```

Compose recreates only the containers whose image or configuration changed. Recreating the Redis container discards all active temporary links; to upgrade only the app and keep them, run `docker compose pull app` instead of `docker compose pull`.

## Docker Images

Images are built by GitHub Actions on native amd64 and arm64 runners and published to `ghcr.io/kadxy/otp-share`:

| Tag | Source |
| --- | --- |
| `latest` | The latest commit on `main` |
| `X.Y.Z`, `X.Y` | Release tags such as `v1.2.3` |
| `sha-<commit>` | A specific commit, for example `sha-b0ca842` |

`latest` follows `main`. To pin a version, set `OTP_SHARE_TAG` in the shell or in `.env`:

```bash
OTP_SHARE_TAG=1.2.3 docker compose up -d
```

To run a locally built image instead:

```bash
git clone https://github.com/Kadxy/otp-share.git
cd otp-share
docker build -t ghcr.io/kadxy/otp-share:local .
OTP_SHARE_TAG=local docker compose up -d
```

## Setup Links

For the default SHA1, 6-digit, 30-second configuration, a setup link contains only the normalized Base32 secret:

```text
https://example.com/#JBSWY3DPEHPK3PXP
```

Non-default settings use this fragment format:

```text
#<secret>.<algorithm-code>.<digits>.<period>
```

For example:

```text
https://example.com/#JBSWY3DPEHPK3PXP.256.8.60
```

Algorithm codes are `1` for SHA1, `256` for SHA256, and `512` for SHA512. The three settings fields must be supplied together.

Setup-link fragments accept case-insensitive, unpadded Base32 secrets and ignore whitespace. This is intentionally stricter than the direct API, which also accepts valid Base32 padding.

URL fragments are not sent in HTTP requests or HTTP `Referer` headers. They are still visible to the recipient, browser history, the clipboard, browser extensions, screenshots, and any client-side code running on the page. Treat a setup link as the TOTP credential itself: it is not temporary and cannot be revoked without rotating the secret.

Legacy `?secret=...` links are accepted for compatibility and rewritten to a fragment in the browser. Do not create new query-string setup links because the initial URL can be recorded by servers, proxies, and analytics systems.

## Temporary Links

Temporary links are created entirely from the browser:

1. A Web Worker in the sender's browser calculates all codes for the selected window and packs them into compact BCD bytes (3 bytes per 6-digit code, 4 bytes per 8-digit code).
2. Only the Base64-encoded BCD codes and timing metadata are sent to `POST /api/share` (never the TOTP secret).
3. The backend stores a single compact binary entry (`OTP2` header + BCD codes) under a random seven-character ID with a TTL—either in the built-in 128 MB in-memory store (when `REDIS_URL` is unset) or in Redis using O(1) `GETRANGE` reads (when `REDIS_URL` is set).
4. The recipient opens `/s/<id>` (or fetches via API) and receives the current code matching the server clock.

The UI offers 1-hour, 12-hour, 24-hour, and 7-day windows (`1h`, `12h`, `24h`, `7d`). **Burn after reading** is enabled by default; when disabled (reusable link), **Allow early revoke** becomes available as an opt-in switch (off by default).

- **Burn-after-reading links**: the first successful API read atomically deletes the stored payload and returns `max(10, ceil(180 / period))` upcoming codes (10 codes for 30s/60s, 12 codes for 15s) so the code will not expire mid-login. The web page warns before refresh or tab close while the received window is still active. Later requests receive `410 Gone` (`SHARE_BURNED`). Normal HTML `GET`/`HEAD /s/<id>` requests (including link-preview crawlers sending `Accept: */*`) never consume the link.
- **Reusable links**: reads return only the current code plus the next period on demand, and the web page silently refreshes before the local buffer ends.
- **Early revocation**: optional for reusable links (off by default). When enabled, anyone holding the share ID can revoke it early via the `/s/<id>` confirmation dialog or `DELETE /api/share/<id>` (also `DELETE /s/<id>`). Once revoked, subsequent reads return `410 Gone` (`SHARE_REVOKED`). If disabled (or for burn-after-reading links), `DELETE` returns `403 Forbidden` (`SHARE_REVOKE_DISABLED`).

### Temporary Link API

Temporary links support the same content negotiation as `/api/code`:

```bash
# Plain text via /s/<id> or /api/share/<id>
curl -sS 'http://localhost:3000/s/<id>?format=text'
curl -sS -H 'Accept: text/plain' 'http://localhost:3000/s/<id>'

# Compact JSON (current code + metadata + short buffer)
curl -sS 'http://localhost:3000/api/share/<id>'

# Early revocation (when enabled)
curl -sS -X DELETE 'http://localhost:3000/s/<id>'
```

For reusable links, plain text returns the single current code ending with a newline; for burn-after-reading links, plain text returns the 10–12 upcoming codes (one per line, current code first) and immediately burns the link. Plain-text responses include `X-OTP-Remaining-Seconds`, `X-OTP-Valid-From`, `X-OTP-Valid-Until`, `X-OTP-Period`, `X-OTP-Count`, `X-OTP-Burn-After-Reading`, `X-OTP-Allow-Revoke`, and `X-OTP-Expires-At` headers.

Temporary links are bearer credentials: anyone who has the URL can open them (and revoke them if early revocation is enabled). Generated codes are stored unencrypted in server or Redis memory; the underlying TOTP secret is never stored.

## Direct Code API

`GET /api/code` returns the current TOTP code using the application server's clock. It does not require Redis.

### Parameters

| Parameter | Required | Default | Accepted values |
| --- | --- | --- | --- |
| `secret` | Yes | — | Base32 secret; case-insensitive, whitespace ignored, valid padded or unpadded input, maximum raw length 1024 characters |
| `token` | No | — | Alias for `secret`; `secret` takes precedence when both are present |
| `algorithm` | No | `SHA1` | `SHA1`, `SHA256`, `SHA512` |
| `digits` | No | `6` | `6`, `8` |
| `period` | No | `30` | `15`, `30`, `60` seconds |
| `format` | No | `json` | `json`, `text` |

When `format` is omitted, the endpoint returns JSON unless the `Accept` header explicitly includes an allowed `text/plain` media range.

### JSON

```bash
curl 'http://localhost:3000/api/code?secret=JBSWY3DPEHPK3PXP&format=json'
```

```json
{
  "code": "123456",
  "algorithm": "SHA1",
  "digits": 6,
  "period": 30,
  "remainingSeconds": 18,
  "validFrom": "2026-07-12T10:29:30.000Z",
  "validUntil": "2026-07-12T10:30:00.000Z"
}
```

### Plain text

```bash
curl 'http://localhost:3000/api/code?secret=JBSWY3DPEHPK3PXP&format=text'
```

```text
123456
```

Plain-text success responses also include `X-OTP-Remaining-Seconds` and `X-OTP-Valid-Until` headers. Text bodies end with a newline for command-line use.

### Errors

Invalid requests return HTTP `400` with one of these error codes:

- `MISSING_SECRET`
- `INVALID_SECRET`
- `INVALID_FORMAT`
- `INVALID_ALGORITHM`
- `INVALID_DIGITS`
- `INVALID_PERIOD`

Unexpected generation failures return HTTP `500` with `INTERNAL_SERVER_ERROR`. When `format=text` is valid, errors are returned as plain text; an invalid format always returns JSON.

The endpoint is intended for server-to-server, command-line, and same-origin use. It does not currently add cross-origin browser CORS headers, application-level authentication, or application-level rate limiting.

> The API does not intentionally store the secret, but the secret is still sent through the application server in the URL. It may be recorded by browser history, shell history, reverse proxies, CDN/WAF products, APM tools, or access logs. Use HTTPS and redact the `/api/code` query string throughout the request path.

## Local Development

Requirements:

- [Deno 2](https://deno.com/) (2.9.9 or newer)
- Redis is optional (only needed if you want to test the Redis backend instead of the built-in in-memory store)

Install dependencies:

```bash
deno install
```

Run in development mode with Vite HMR (two terminals):

```bash
# Terminal 1: Deno API & share server (port 3002, auto-reload)
deno task dev:api

# Terminal 2: Vite frontend dev server (port 3000, proxies /api, /s, /view to :3002)
deno task dev:web
```

Or build and run the unified production server directly on port `3000`:

```bash
deno task build
deno task start
```

### Standalone Binary

Compile the entire frontend and backend into a single self-contained executable (`build/otp-share`, ~72 MB, no Node/Deno/Redis installation required to run):

```bash
deno task compile
./build/otp-share
```

### Testing with Local Redis (optional)

Temporary links work out of the box using the built-in memory store. To test the Redis backend locally:

```bash
docker run --rm -d \
  --name otp-share-dev-redis \
  -p 127.0.0.1:6379:6379 \
  redis:7.4-alpine \
  redis-server --save "" --appendonly no

REDIS_URL=redis://127.0.0.1:6379 deno task start
```

Remove the example development Redis container when done:

```bash
docker rm -f otp-share-dev-redis
```

Development commands:

```bash
deno task check    # Type-check server (Deno) and frontend (TypeScript)
deno task lint     # Lint src/ and server/
deno task test     # Run RFC 6238 & HTTP E2E tests
deno task build    # Build Vite production bundle into dist/
deno task compile  # Build standalone binary into build/otp-share
```

## Configuration

Compose variables can be set in the shell or in a `.env` file next to `compose.yaml`:

| Variable | Default | Description |
| --- | --- | --- |
| `PORT` | `3000` | Host port for the app. Use `127.0.0.1:3000` to accept connections only from the local machine, such as a reverse proxy on the same host |
| `OTP_SHARE_TAG` | `latest` | Image tag of `ghcr.io/kadxy/otp-share` |

Runtime environment variables read by the server:

| Variable | Default | Description |
| --- | --- | --- |
| `PORT` | `3000` | Listening port for the HTTP server |
| `HOSTNAME` | `0.0.0.0` | Listening bind address |
| `REDIS_URL` | *(unset)* | Optional Redis connection URL for temporary links. When unset or empty, the server uses its built-in 128 MB in-memory TTL store; `compose.yaml` sets `redis://redis:6379` |

To run the image with an external Redis instance without `compose.yaml`:

```bash
docker run -d -p 3000:3000 \
  -e REDIS_URL=redis://redis.example.internal:6379 \
  ghcr.io/kadxy/otp-share:latest
```

## Storage Behavior

OTP Share supports two storage modes for temporary links, selected automatically via `REDIS_URL`:

### Built-in in-memory store (default when `REDIS_URL` is unset)

- Zero external dependencies; ideal for single-container deployments, demos, or standalone binaries.
- Uses the same compact `OTP2` binary layout capped at 128 MB, evicting the shortest-TTL entries first when the cap is reached.
- All active temporary links are cleared when the process restarts, and state is not shared across multiple replicas.

### Redis mode (when `REDIS_URL` is set, including `compose.yaml`)

The provided Redis service in `compose.yaml` is intentionally ephemeral:

- RDB snapshots and AOF are disabled.
- `/data` is mounted as a 16 MB `tmpfs` rather than a disk-backed volume, so no anonymous volumes are left behind.
- Redis `maxmemory` is set to 128 MB. This is a Redis dataset limit, not a container or process memory limit.
- The `volatile-ttl` eviction policy may remove active links before their configured TTL when Redis is under memory pressure.

Restarting only the app container preserves active links. Restarting, replacing, or removing the Redis container removes all links. Multiple app replicas can share the same Redis instance behind a load balancer. This deployment is designed for disposable sharing, not durable storage or high availability.

## Production and Reverse Proxy Checklist

- Terminate HTTPS before exposing the application publicly.
- When the reverse proxy runs on the same host, set `PORT=127.0.0.1:3000` so the app is not reachable directly.
- Deploy the app at the origin root, such as `https://otp.example.com/`. The current client URLs and API calls do not support mounting the app below a subpath such as `/otp-share`.
- Keep host, container, and user-device clocks synchronized with NTP. Browser codes use the device clock, `/api/code` uses the app-server clock, and temporary links rely on sender and server time alignment.
- Bypass caching for `/api/code`, `/api/share`, `/api/share/*`, and `/s/*`. The routes also send `no-store` response headers.
- Redact `/api/code` query strings and avoid client analytics that collect setup-link fragments or full URLs.
- Apply rate limits to `/api/code` and the share endpoints at the CDN or reverse proxy.
- Cap `/api/share` request bodies at 256 KiB before they reach the app (covers the extreme `7d / 15s / 8-digit` BCD+Base64 payload of ~210 KiB).
- Do not publish the Redis port to the public network.
- Remember that setup and temporary links are bearer credentials; there is no account-based access control.

## Tech Stack

- [Deno 2](https://deno.com/) (`Deno.serve` + `URLPattern`) runtime, test runner, linter, and `deno compile` single-binary bundler
- [Vite 6](https://vite.dev/), React 19, and TypeScript
- Tailwind CSS 4
- Zero-dependency RFC 6238 TOTP implementation (`fast-totp.ts`, shared between browser Web Worker and `/api/code`)
- Lightweight built-in i18n for English and Simplified Chinese
- Dual temporary-link store: built-in 128 MB TTL in-memory store (default) + optional Redis 7.4 (`OTP2` binary + `GETRANGE`)
- Multi-stage Docker Alpine image (`denoland/deno:alpine`) built by GitHub Actions and published to GHCR

## Contributing

Before opening a pull request, run:

```bash
deno task check
deno task lint
deno task build
deno task test
```

CI runs type-checking, linting, unit/E2E tests, and builds the amd64 and arm64 images for every pull request. Images are published only from `main` and release tags; each published image is then deployed with `compose.yaml` on amd64 and arm64 runners and smoke-tested.

Bug reports and feature requests are welcome through [GitHub Issues](https://github.com/Kadxy/otp-share/issues).

## License

Distributed under the MIT License. See [LICENSE](LICENSE) for details.
