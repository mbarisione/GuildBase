# syntax=docker/dockerfile:1
# Build from the repository root:
#   docker build -f backend/src/platform/node/Dockerfile -t guildbase-api .
# Run (static files are optional; mount the built web app at /assets to serve it):
#   docker run -p 8787:8787 -v guildbase-data:/data -v "$PWD/dist:/assets:ro" guildbase-api

FROM node:24-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
COPY backend/package.json backend/package.json
RUN npm ci --workspace backend
COPY backend backend
RUN node backend/scripts/bundle.ts node

FROM node:24-slim
ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=8787 \
    DATA_DIR=/data \
    ASSETS_DIR=/assets \
    MIGRATIONS_DIR=/app/migrations
WORKDIR /app
COPY --from=build /app/backend/dist/node ./
COPY --from=build /app/backend/migrations ./migrations
RUN mkdir -p /data /assets && chown node:node /data
USER node
VOLUME /data
EXPOSE 8787
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||8787)+'/healthz').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"
CMD ["node", "main.js"]
