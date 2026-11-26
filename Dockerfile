# OpenMausBot (https://github.com/milind-soni/OpenMausBot) packaged for Omarchy Server / Modc App Store.
# The official server image, pinned by digest, plus the Claude Code and Codex engines, Caddy on one web port, and a
# password page that signs a browser in with a one-time pairing code.
ARG OMB_VERSION=v0.1.181
ARG OMB_DIGEST=sha256:c834c0b921cf57e3b8d1c59e57fb08cd3e0b2fe9256524880f6c0c24372dd2b1

# A plain copy drops the official Caddy's privileged-port file capability; the web port here is 8790.
FROM docker.io/library/caddy:2.10.2 AS edge
RUN cp /usr/bin/caddy /caddy

FROM ghcr.io/milind-soni/openmausbot:${OMB_VERSION}@${OMB_DIGEST}
ARG OMB_VERSION
LABEL org.opencontainers.image.source=https://github.com/nickpstone/openmausbot-modc \
      org.opencontainers.image.description="OpenMausBot ${OMB_VERSION} for Omarchy Server" \
      org.opencontainers.image.licenses=Apache-2.0

USER root
# The engines bots run on. OpenMausBot's image ships none; its own compose file adds these two the same way.
ARG ENGINES="@anthropic-ai/claude-code @openai/codex"
RUN HOME=/tmp/omb-build-home npm install -g $ENGINES \
 && HOME=/tmp/omb-build-home claude --version && HOME=/tmp/omb-build-home codex --version \
 && rm -rf /tmp/omb-build-home /tmp/node-compile-cache /root/.npm

COPY --from=edge /caddy /usr/local/bin/caddy
COPY Caddyfile signin.mjs signin.html /opt/omarchy/
COPY entrypoint.sh /usr/local/bin/omarchy-entrypoint
RUN chmod 0755 /usr/local/bin/omarchy-entrypoint && chmod -R go-w /opt/omarchy \
 && caddy validate --config /opt/omarchy/Caddyfile --adapter caddyfile

# The engines live in the read-only image, so they can't update themselves; a new image brings new ones.
ENV DISABLE_AUTOUPDATER=1 \
    OMB_TUNNEL_SOCKET=/run/openmausbot/http.sock \
    OMB_WEBHOOK_SOCKET=/run/openmausbot/hooks.sock

EXPOSE 8790
HEALTHCHECK --interval=30s --timeout=5s --start-period=40s --retries=3 \
  CMD curl -sf http://127.0.0.1:8799/api/health | grep -q openmausbot && curl -sf -o /dev/null http://127.0.0.1:8790/omarchy-signin || exit 1
ENTRYPOINT ["/usr/bin/tini", "-s", "--", "/usr/local/bin/omarchy-entrypoint"]
CMD []
