<p align="center">
  <img src="docs/banner.jpg" alt="ownroot: your own recursive DNS resolver, with a dashboard" width="100%">
</p>

<p align="center">
  <img src="https://img.shields.io/badge/resolver-Unbound-2855e5" alt="Unbound">
  <img src="https://img.shields.io/badge/DNSSEC-validating-2855e5" alt="DNSSEC">
  <img src="https://img.shields.io/badge/Docker-Compose-2855e5" alt="Docker Compose">
  <a href="./LICENSE"><img src="https://img.shields.io/badge/license-MIT-2855e5" alt="MIT"></a>
</p>

<p align="center">
  Your own recursive DNS resolver, with a dashboard. Self-hosted on a VPS or at home.
</p>

A public resolver (1.1.1.1, 8.8.8.8, 9.9.9.9) is a third party that sees every name you look up, and that can be ordered to change its answers or to stop serving your country. ownroot removes that third party: your resolver asks the root servers itself and follows the chain down to each site's own name server.

- **Recursive and validating.** [Unbound](https://nlnetlabs.nl/projects/unbound/about/) does the resolution, with DNSSEC validation and QNAME minimisation. It forwards to no one.
- **No query log.** Not in Unbound, not in the dashboard, not in the reverse proxy. The dashboard shows counters only.
- **Encrypted DNS per device.** Each device gets its own secret DNS over HTTPS address, and a one-tap profile for iPhone, iPad and Mac. Remove a device and its address stops working.
- **Rules applied live.** Block domains and name the machines on your network from the dashboard. No restart.
- **Clear one domain.** In Overview, enter a name under Resolver cache to clear common cached answers for all devices. Select **Include subdomains** to expire all record types for that name and its subdomains.
- **Ad and tracker blocking.** Pick public lists (HaGeZi, OISD, StevenBlack, AdGuard) or add your own; they update every day. An allowlist fixes what a list breaks.
- **Stats without logs.** Charts of queries, cache hits, lookup time and failures over 30 days, from counters only.
- **Your sign-in.** A setup wizard on first start: admin password, GitHub, or both.
- **Private by design.** Only your devices can use it, unless you open it on purpose (see below). Port 53 is never open to the internet.

## Screenshots

| Overview | Stats |
| --- | --- |
| ![Overview: resolver status, devices, DNS answers](docs/overview.jpg) | ![Stats: queries per minute, cache share, lookup time](docs/stats.jpg) |
| **Blocklists** | **Devices** |
| ![Blocklists: lists in use, catalogue, allowlist](docs/blocklists.jpg) | ![Devices: one DNS over HTTPS address per device](docs/devices.jpg) |

<p align="center">
  <img src="docs/phone-overview.jpg" alt="Overview on a phone" width="30%">
  &nbsp;
  <img src="docs/phone-blocklists.jpg" alt="Blocklists on a phone" width="30%">
</p>

## How it works

```
your devices ──DoH──▶ Caddy (TLS) ──▶ ownroot app ──▶ Unbound ──▶ root ──▶ TLD ──▶ authoritative
                                       dashboard       cache
                                       devices, rules  DNSSEC
```

| Part | Role |
| --- | --- |
| `docker/unbound` | The resolver. Recursion, cache, DNSSEC. |
| Nuxt app (this repo) | Dashboard, admin API, and the DNS over HTTPS endpoint (RFC 8484). |
| `docker/caddy` | HTTPS certificate and reverse proxy, in public mode. |

The app manages Unbound through its control socket (the `unbound-control` protocol), so it never rewrites Unbound's configuration.

## Install

Pick where it runs:

| | Public mode | LAN mode |
| --- | --- | --- |
| Where | A VPS | A machine at home that stays on: mini PC, NAS, Raspberry Pi |
| What your devices use | Their own encrypted address (DNS over HTTPS), at home and away | Plain DNS on port 53, at home only |
| You need | A domain name pointing at the server, ports 80 and 443 open | A fixed local IP address, port 53 free on that machine |
| Dashboard | `https://<your domain>` | `http://<machine IP>:3000` |

Both need Docker (the installer adds it), 1 GB of RAM and 4 GB of free disk. 2 GB of RAM is more comfortable:
see [Memory and CPU](#memory-and-cpu). To look around first without touching your network, run it on your own
computer: see [Development](#development).

On a fresh Debian or Ubuntu server, as root:

```sh
curl -fsSL https://raw.githubusercontent.com/florianjs/ownroot/main/scripts/install.sh -o install.sh
sudo bash install.sh
```

The installer:

1. checks the server (system, RAM, disk, free ports, your domain's DNS record);
2. asks the mode: **public** (a VPS with a domain name, HTTPS) or **lan** (a machine at home, DNS on port 53);
3. installs Docker, git and curl if they are missing;
4. runs the security checks (`scripts/harden-host.sh`): SSH keys only, fail2ban, automatic security updates,
   firewall. Each fix is explained and asked first; nothing that could lock you out is the default;
5. downloads the latest release to `/opt/ownroot`, writes `.env` with fresh secrets, builds and starts;
6. prints a one-time link that opens the setup wizard, where you choose how you sign in
   (an admin password, GitHub, or both).

Without questions: `sudo bash install.sh --yes --mode public --domain dns.example.com` (or `--mode lan`).
Run it again at any time: it keeps `.env` and your data. `--help` lists the options.

Public mode needs a domain name pointing at the server and ports 80 and 443 open. In LAN mode, set the
machine's IP as the DNS server in your router's DHCP settings, and do not forward port 53 from your router.
On Ubuntu, the installer offers to turn off systemd-resolved's listener, which holds port 53.

<details>
<summary>By hand (any system with Docker)</summary>

```sh
git clone https://github.com/florianjs/ownroot && cd ownroot
scripts/init.sh public dns.example.com   # or: scripts/init.sh lan
docker compose up -d --build
```

`init.sh` prints the setup link. Security checks, on Debian or Ubuntu: `sudo scripts/harden-host.sh`.
</details>

## Run it at home (LAN mode)

One machine on your home network answers DNS for every device on it: no domain name, no VPS.

1. Give the machine a fixed local IP address (a DHCP reservation in your router), for example `192.168.1.20`.
2. Install with `sudo bash install.sh --mode lan`, or by hand with `scripts/init.sh lan` (above).
3. Open the setup link it prints, `http://192.168.1.20:3000/setup#code=…`, and choose how you sign in.
4. Check that it answers, from another machine: `dig @192.168.1.20 example.org`.
5. In your router's DHCP settings, enter that address as the DNS server, then reconnect your devices.
   To try it on one device first, set the DNS server in that device's network settings instead.

What to know:

- **Blocklists, blocked domains and local names work the same.** They are applied in Unbound, so plain DNS gets them too.
- **No encrypted DNS.** Per-device addresses, the Apple profile, DNS over TLS and the public resolver need public mode
  with a domain name. Away from home, your devices use the DNS of the network they are on.
- **The dashboard is plain HTTP**, on port 3000, for your local network only. Do not forward that port from your router.
- **Never forward port 53 from your router.** Unbound answers private addresses only (`10.0.0.0/8`, `172.16.0.0/12`,
  `192.168.0.0/16`), and an open resolver is a tool for DDoS amplification.
- **Port 53 must be free.** On Ubuntu, systemd-resolved holds it: the installer offers to turn its listener off.
- **The machine is your network's DNS.** When it is off, names stop resolving at home until it is back.

### Memory and CPU

- **1 GB of RAM** is the minimum: the first build needs it. The installer warns below 900 MB.
- **Unbound's cache** is set to about 330 MB and can use up to twice that when full. On a 1 GB machine, lower
  `msg-cache-size` and `rrset-cache-size` in `docker/unbound/unbound.conf`.
- **Blocklists** take the most: lists of 1.3 million domains use about 750 MB in the app. The app container is
  capped at 2 GB (`OWNROOT_APP_MEMORY` in `.env`).
- **CPU:** Unbound runs 2 threads. Set `num-threads` in the same file to the number of cores of the machine.

After a change to `unbound.conf`, run `docker compose up -d --build`. `scripts/update.sh` stops when files are
changed: run `git stash` before an update and `git stash pop` after it.

## Set up a device (public mode)

| Device | How |
| --- | --- |
| iPhone, iPad, Mac | Download the Apple profile from the Devices page, install it from Settings. System-wide. |
| Windows 11 | DNS over HTTPS set to manual, with the server IP and the device address as template. |
| Android | Private DNS setting with the device's own hostname, once DNS over TLS is set up (below). Otherwise the Intra app (custom DoH server), or a browser. |
| Chrome, Edge, Brave, Firefox | Secure DNS setting, custom provider, paste the device address. That browser only. |

The Devices page has step-by-step guides for each one.

## DNS over TLS for Android (optional)

Android's Private DNS setting speaks DNS over TLS (port 853) and takes a hostname, not an address.
ownroot gives each device its own hostname, `<secret label>.<your domain>`, shown next to the device.

It needs a certificate for every name under your domain, which Let's Encrypt only gives through DNS:

1. At your DNS host, add a wildcard record `*.<your domain>` pointing at the server, like the domain itself (Cloudflare: DNS only, grey cloud).
2. Create a Cloudflare API token with **Zone › DNS › Edit** on that zone, and put it in `.env` as `NUXT_DOT_CLOUDFLARE_TOKEN`.
3. Run `docker compose up -d`. The app gets the certificate (about a minute), renews it on its own, and port 853 starts answering.

Only Cloudflare is supported for now. Without the token, nothing changes and port 853 stays silent.

The label is a secret separate from the DNS over HTTPS address, and it is weaker: the phone sends the
hostname unencrypted when it connects (TLS server name) and looks it up through the DNS of the network it is on.
Someone who sees it can use your resolver as that device, nothing more. Removing the device cuts it off, open connections included.

## Public resolver (optional)

Off by default. On the Devices page, **Open to everyone** adds a second address,
`https://<your domain>/dns-query`, that anyone can use for DNS over HTTPS, without a device secret.
Device addresses keep working as before. With DNS over TLS set up, the bare domain also answers on port 853.

- Each client address gets 20 queries a second (bursts of 100). Addresses are kept in memory for that and nothing else: never written, logged or shown.
- `ANY` queries and zone transfers are refused, and so are the names of your local records: strangers do not learn your home network.
- Blocklists and blocked domains apply to public queries too.
- Plain DNS on port 53 stays closed: an open UDP resolver is a tool for DDoS amplification.
- You become a DNS provider for whoever uses it (see below). Close it from the same page at any time.

## What it does not do

Be clear about what you get.

- **It is not anonymity.** Name servers see queries coming from your server's IP address, and that address is yours alone. A public resolver hides you in a crowd; your own resolver removes the middleman. Pick the trade-off you prefer.
- **Resolver-to-name-server traffic is not encrypted.** That is how DNS works today. Your hosting provider's network can observe it.
- **It is not a VPN.** Your ISP still sees which IP addresses you connect to.
- **You are the operator.** Running a resolver for yourself and your household is ordinary. Offering it to the public makes you a DNS provider with the obligations that come with it in your country. This is not legal advice.
- **Rules live in Unbound's memory.** After an Unbound restart the dashboard replays them within 15 seconds.

## Configuration

`scripts/init.sh` writes `.env`. See [.env.example](.env.example) for every variable.

### Updates

When a new release is out, the dashboard shows a banner. On the server:

```sh
sudo /opt/ownroot/scripts/update.sh
```

It moves to the latest release tag and rebuilds; devices, rules, lists, stats and sign-in live in Docker
volumes and are kept. The check reads the latest release from the GitHub API twice a day, from the server
only; set `NUXT_UPDATE_CHECK=false` in `.env` to turn it off.

### Signing in

The first visit opens a setup wizard, unlocked by a one-time code the app prints in its logs, so nobody
else can claim a fresh server. Choose an admin password (stored as a scrypt hash), GitHub sign-in, or both.

- **GitHub:** create an OAuth App (Settings, Developer settings, OAuth Apps); the wizard shows the two
  addresses to paste. The GitHub account you authorize during setup is the only one allowed in.
  Your browser goes to github.com only when you click the button, and the server calls GitHub only to
  finish a sign-in.
- **Lost access:** `docker compose exec app rm /data/auth.json && docker compose restart app` reopens
  the wizard. Devices, rules and lists are kept.
- **Change the password:** Password, at the top of the dashboard. Every other browser is signed out.
- **Older installs** with `NUXT_ADMIN_PASSWORD` in `.env` keep signing in with it until they set a new
  password from the dashboard; the line can then be removed from `.env`.

Security reports and the threat model: [SECURITY.md](SECURITY.md).

The admin API accepts either the dashboard session or `Authorization: Bearer $NUXT_API_KEY` when a key is set:

```sh
curl -H "Authorization: Bearer $NUXT_API_KEY" https://dns.example.com/api/overview
```

## Development

Runs the Nuxt dev server with hot reload next to a real Unbound, both in Docker. It is also the way to try
ownroot on your own computer: both ports listen on `127.0.0.1` only, and your system's DNS is not changed.

```sh
scripts/init.sh dev
docker compose up --build
```

- Dashboard: http://localhost:3000 (first visit opens the setup wizard; the code is in `docker compose logs app`)
- Resolver: `dig @127.0.0.1 -p 5335 example.org`

Checks, on the host (`npm install` first):

```sh
npm run lint
npm run typecheck
npm run test
npm run check   # all three
```

## Roadmap

- Several resolvers on one dashboard, rules kept in sync, automatic failover
- DNS over TLS with other DNS hosts than Cloudflare
- Desktop app wrapping the dashboard, for people who run several resolvers
- Cloudflare: a Worker cannot run a recursive resolver, and one that forwards to 1.1.1.1 is not your own resolver. A container-based deployment is being looked at.

## Acknowledgments

- [HaGeZi DNS blocklists](https://hagezi-mirror.dnsbunker.org/): several of the blocklists offered in the dashboard.

## License

[MIT](LICENSE)

[![GAFAM poster by La Quadrature du Net](https://ptrace.gafam.info/unofficial/img/color/lqdn-gafam-poster-en-color-5x1-2560x.png)](https://gafam.info/)
