# Security

## Reporting a vulnerability

Please report privately through GitHub: open the **Security** tab of this repository and click
**Report a vulnerability**. Do not open a public issue for a security problem.

Once a fix is released, the advisory is published with credit to you, unless you prefer otherwise.

## Supported versions

Only the latest release gets security fixes. `scripts/update.sh` moves an install to it.

## What ownroot protects

- **Which names your devices look up.** Nothing logs them: not the app, not Unbound (`log-queries: no`),
  not Caddy (no access log, proxy errors dropped). The dashboard shows aggregate counters only.
- **Your resolver from strangers.** Each device has a secret DNS over HTTPS address (and a secret DNS over
  TLS hostname). Port 53 is never published in public mode. An unknown address gets a 404, an unknown TLS
  name a closed connection. Each device is rate limited, so a leaked address cannot carry heavy traffic:
  remove the device to revoke it.
- **The dashboard.** Admin password hashed with scrypt, 5 sign-in tries a minute per address, or GitHub
  sign-in limited to the accounts you allowed. Session cookies are `HttpOnly` and `SameSite=Lax`, and `Secure` over HTTPS.
  Changing the password signs out every other browser.
- **The server, if a container is compromised.** Containers run with a read-only file system, no extra
  Linux capabilities (Unbound keeps the few it needs to start, then runs as uid 1000) and
  `no-new-privileges`. The app sends text commands to Unbound only after validating every value.

## What it does not protect against

- **Someone with root on the server**, or who can read the Docker volumes: device addresses are stored
  there in clear so the dashboard can show them again.
- **The upstream path.** Unbound asks authoritative servers directly. Those queries are not encrypted
  (almost no authoritative server supports it), so your hosting provider can see the names your server
  resolves, mixed for all your devices. DNSSEC protects the answers from tampering, not from being seen.
- **Your VPS provider**, who controls the machine.
- **An open public resolver.** If you turn it on, anyone can use it (rate limited per address, local
  names never answered). It is off by default.

## Outside connections

The dashboard never makes the browser load anything from a third party. The server itself connects to:
authoritative DNS servers (Unbound), the blocklist URLs you subscribe to, GitHub for sign-in and the
release check (`NUXT_UPDATE_CHECK=false` turns that off), and, only when DNS over TLS is set up, Let's
Encrypt and the Cloudflare DNS API for the certificate.
