#!/bin/sh
set -eu

ANCHOR=/var/lib/ownroot/root.key

# First start: seed the DNSSEC root trust anchor shipped with the OS package.
# Unbound keeps it up to date afterwards (RFC 5011).
if [ ! -s "$ANCHOR" ]; then
    cp /usr/share/dns/root.key "$ANCHOR"
fi
chown -R ownroot:ownroot /var/lib/ownroot /run/ownroot

exec unbound -d -c /etc/unbound/unbound.conf
