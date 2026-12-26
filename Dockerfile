FROM node:24.24.0-bookworm-slim@sha256:57701ab7c5e907b8a28c043c4ae5dad66156fc2016bc05602f07d688cf2c0202 AS base
WORKDIR /app

FROM base AS build
COPY package.json package-lock.json ./
RUN npm ci --include=dev --ignore-scripts --no-audit --no-fund
COPY tsconfig.json ./
COPY scripts/ scripts/
COPY common/ common/
COPY bearing/ bearing/
COPY roadmap/ roadmap/
COPY server/ server/
RUN npm run build && node_modules/.bin/esbuild server/main.ts server/source.ts \
    --bundle --platform=node --format=esm --target=node24 --splitting --outdir=runtime

FROM base AS runtime
ENV NODE_ENV=production BEARING_HOME=/var/lib/bearing
RUN install -d -m 0700 -o 1000 -g 1000 "$BEARING_HOME" /run/bearing && \
    printf '%s\n' '{"type":"module"}' > package.json
COPY --from=build /app/runtime/ server/
COPY --from=build /app/dist/ dist/
USER 1000:1000
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD test -s /run/bearing/codes && test -S "$BEARING_HOME/intake.sock" && \
      node --input-type=module -e "for (const path of ['/', '/roadmap']) { const r = await fetch('http://127.0.0.1:47372' + path); if (r.status !== 200) process.exit(1); await r.body.cancel() }"
ENTRYPOINT ["node", "server/main.js", "--docker"]
