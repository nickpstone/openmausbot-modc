#!/bin/sh
# Starts as root only to hand the data folder to `maus` (an App Store bind mount starts out root's), then runs
# everything as maus: the password page, Caddy on the web port, and OpenMausBot's own launcher.
set -eu

mkdir -p /data /run/openmausbot
if [ "$(stat -c %u /data)" != "$(id -u maus)" ]; then
  chown maus:maus /data
fi
# Only the top of /data is handed over; files a previous run made are maus's already.
chown maus:maus /run/openmausbot
chmod 0755 /run/openmausbot

# The container's environment carries through; HOME and USER become maus's.
as_maus() { setpriv --reuid=maus --regid=maus --init-groups -- env HOME=/data USER=maus LOGNAME=maus "$@"; }

(
  while :; do
    as_maus node /opt/omarchy/signin.mjs || true
    sleep 2
  done
) &
(
  while :; do
    as_maus env -u OMB_APP_PASSWORD XDG_DATA_HOME=/tmp/caddy XDG_CONFIG_HOME=/tmp/caddy caddy run --config /opt/omarchy/Caddyfile --adapter caddyfile || true
    sleep 2
  done
) &

# OpenMausBot and its bots never see the app password; only the sign-in page needs it.
cd /app
exec setpriv --reuid=maus --regid=maus --init-groups -- env -u OMB_APP_PASSWORD HOME=/data USER=maus LOGNAME=maus \
  node dist-server/server-launcher.js
