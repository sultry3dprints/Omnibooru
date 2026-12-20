# Omnibooru — production image.
#
# Multi-stage so the runtime carries no toolchain: the final image is the
# standalone server plus Node, and nothing else.

FROM node:22-alpine AS builder
WORKDIR /app

# sharp is a native module; on musl it needs these to build and to load.
RUN apk add --no-cache libc6-compat

# Dependencies first, so a source-only change does not reinstall them.
COPY package.json package-lock.json* ./
# No lockfile is committed, so `npm ci` cannot run; the `||` is what makes this
# work either way rather than failing the build outright.
RUN npm ci || npm install

COPY . .
ENV NEXT_TELEMETRY_DISABLED=1
RUN npm run build

FROM node:22-alpine AS runner
WORKDIR /app

RUN apk add --no-cache libc6-compat

ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1
ENV PORT=3000

# The one line that decides whether a published port works at all. The standalone
# server binds to localhost unless told otherwise, and localhost inside a
# container is only that container: `-p 3000:3000` would then forward to nothing,
# which looks exactly like "the port is not public".
# Keep this as its own instruction — a comment inside an ENV line continuation
# can swallow the value that follows it.
ENV HOSTNAME=0.0.0.0

# The answer cache snapshots here (lib/cache.ts). Mount a volume on it, or a
# restart starts cold — a burst of upstream requests at the moment you are least
# watching.
ENV BOORU_CACHE_FILE=/data/answers.json

RUN addgroup -g 1001 nodejs \
 && adduser -u 1001 -G nodejs -S nextjs \
 && mkdir -p /data \
 && chown nextjs:nodejs /data

# `output: 'standalone'` traces only what the server imports, so the static
# assets it serves have to be copied in alongside it.
COPY --from=builder --chown=nextjs:nodejs /app/.next/standalone ./
COPY --from=builder --chown=nextjs:nodejs /app/.next/static ./.next/static

USER nextjs
EXPOSE 3000

# No VOLUME declaration on purpose: it would create an anonymous volume on every
# `docker run`, which surprises people and some panels handle badly. The compose
# files mount a named volume on /data instead.

# No curl or wget in the runtime image, so probe with the Node already here.
# A generous start-period: on a small VPS a cold Next boot can take 20 s, and a
# container marked unhealthy is one some orchestrators and panels refuse to route
# to — which reads as "it never got a port".
HEALTHCHECK --interval=30s --timeout=5s --start-period=45s --retries=5 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:'+(process.env.PORT||3000)+'/api/status').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"]

CMD ["node", "server.js"]
