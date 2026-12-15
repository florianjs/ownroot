# Debian 13 ships Unbound 1.26. Do not go back to bookworm (1.17): there, any
# local zone below a blocked domain unblocks that domain's other subdomains,
# which breaks the allowlist (checked 2026-12-15).
FROM debian:trixie-slim

# Same uid and gid as the app container (node = 1000): Unbound creates its
# control socket group-writable, and the app reaches it through that group.
RUN apt-get update \
    && apt-get install -y --no-install-recommends unbound dns-root-data \
    && rm -rf /var/lib/apt/lists/* \
    && groupadd --gid 1000 ownroot \
    && useradd --uid 1000 --gid 1000 --no-create-home --shell /usr/sbin/nologin ownroot \
    && mkdir -p /run/ownroot /var/lib/ownroot \
    && cp /usr/share/dns/root.key /var/lib/ownroot/root.key \
    && chown -R ownroot:ownroot /run/ownroot /var/lib/ownroot

COPY unbound.conf /etc/unbound/unbound.conf
COPY entrypoint.sh /entrypoint.sh
RUN chmod +x /entrypoint.sh && unbound-checkconf /etc/unbound/unbound.conf

VOLUME ["/run/ownroot", "/var/lib/ownroot"]
EXPOSE 53/udp 53/tcp

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s \
    CMD unbound-control -c /etc/unbound/unbound.conf status > /dev/null || exit 1

ENTRYPOINT ["/entrypoint.sh"]
