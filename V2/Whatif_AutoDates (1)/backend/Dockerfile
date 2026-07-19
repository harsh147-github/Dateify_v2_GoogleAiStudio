# Dateify backend — production container, portable to any host (Render/Railway/Fly/VPS/K8s)
FROM node:20-slim AS base

# tini = proper PID 1 (forwards SIGTERM so server.js can flush the store on
# shutdown, reaps zombies). Keep the image small.
RUN apt-get update \
  && apt-get install -y --no-install-recommends tini \
  && rm -rf /var/lib/apt/lists/*

WORKDIR /app

# Install deps first for better layer caching. Use the lockfile for reproducible
# builds; fall back to install if the lockfile is absent.
COPY package.json package-lock.json* ./
RUN npm ci --omit=dev || npm install --omit=dev

# App source
COPY . .

ENV NODE_ENV=production \
    PORT=3000 \
    DATEIFY_DATA_DIR=/data \
    DATEIFY_MEMORY_DIR=/data/agent-memory

# Persist user/session/memory data across restarts when /data is a mounted volume
VOLUME ["/data"]
# Run as the non-root user that the node image ships with, and let it own /data.
RUN mkdir -p /data/agent-memory && chown -R node:node /data
USER node

EXPOSE 3000
STOPSIGNAL SIGTERM

# Container-native health check: the orchestrator restarts the container if the
# app stops answering. (Render/K8s also probe /api/health over HTTP.)
HEALTHCHECK --interval=30s --timeout=4s --start-period=20s --retries=3 \
  CMD node -e "require('http').get('http://127.0.0.1:'+(process.env.PORT||3000)+'/api/health',r=>process.exit(r.statusCode===200?0:1)).on('error',()=>process.exit(1))"

ENTRYPOINT ["/usr/bin/tini", "--"]
CMD ["node", "server.js"]
