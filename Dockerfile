# ==============================================================================
# Stage 1: Build Production Web Application (runs natively on build host)
# ==============================================================================
FROM --platform=$BUILDPLATFORM node:22-alpine AS builder

WORKDIR /app

# Skip Electron & Playwright binary downloads during Docker web build
ENV ELECTRON_SKIP_BINARY_DOWNLOAD=1 \
    PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1

# Install dependencies first for optimal Docker layer caching
COPY package.json package-lock.json ./
RUN npm ci

# Copy source files and build the production web bundle
COPY . .
RUN npm run build

# ==============================================================================
# Stage 2: Minimal Node.js Runtime (Web UI + AI/MCP Bridge + MCP Server)
# ==============================================================================
FROM node:22-alpine AS runtime

LABEL org.opencontainers.image.title="Mesh Editor" \
      org.opencontainers.image.description="Open-source 3D modeling studio powered by Babylon.js with integrated Local AI & MCP Bridge" \
      org.opencontainers.image.source="https://github.com/peer2p/mesheditor" \
      org.opencontainers.image.url="https://peer2p.github.io/mesheditor/" \
      org.opencontainers.image.licenses="Apache-2.0"

WORKDIR /app

ENV NODE_ENV=production \
    PORT=8080 \
    HOST=0.0.0.0 \
    ENABLE_BRIDGE=true \
    LOCAL_AI_BRIDGE_PORT=8787 \
    LOCAL_AI_BRIDGE_HOST=0.0.0.0

# Copy production web build, skills, and zero-dependency bridge/MCP scripts
COPY --from=builder /app/package.json ./package.json
COPY --from=builder /app/dist ./dist
COPY --from=builder /app/skills ./skills
COPY --from=builder /app/scripts/docker-server.js ./scripts/docker-server.js
COPY --from=builder /app/scripts/local-ai-bridge.js ./scripts/local-ai-bridge.js
COPY --from=builder /app/scripts/mcp-bridge.js ./scripts/mcp-bridge.js
COPY --from=builder /app/scripts/mesheditor-mcp-server.js ./scripts/mesheditor-mcp-server.js
COPY --from=builder /app/scripts/sync-skills.js ./scripts/sync-skills.js

# Run as non-root user
RUN chown -R node:node /app
USER node

# 8080 = Mesh Editor Web UI
# 8787 = Local AI & MCP Bridge (SSE Relay, Babylon MCP, Stable Diffusion Proxy)
EXPOSE 8080 8787

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD wget -q -O /dev/null http://127.0.0.1:8080/health || exit 1

CMD ["node", "scripts/docker-server.js"]
