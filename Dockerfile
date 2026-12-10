FROM denoland/deno:2.9.9 AS builder

WORKDIR /app

COPY deno.json deno.lock ./
RUN deno install --frozen

COPY . .
RUN deno task build:web

FROM denoland/deno:alpine-2.9.9 AS runner

WORKDIR /app

ENV PORT=3000 \
    HOSTNAME=0.0.0.0

COPY --chown=deno:deno server/deno.json server/deno.lock ./server/
COPY --chown=deno:deno messages ./messages
COPY --chown=deno:deno server ./server
COPY --chown=deno:deno src ./src
COPY --from=builder --chown=deno:deno /app/dist ./dist

USER deno

RUN deno install --frozen --config server/deno.json --entrypoint server/main.ts

EXPOSE 3000

HEALTHCHECK --interval=15s --timeout=5s --start-period=10s --retries=3 \
    CMD ["deno", "eval", "const r = await fetch('http://127.0.0.1:' + (Deno.env.get('PORT') ?? '3000') + '/'); Deno.exit(r.ok ? 0 : 1);"]

CMD ["deno", "run", "--config", "server/deno.json", "--cached-only", "--allow-net", "--allow-env", "--allow-read", "server/main.ts"]
