# ─── Loop Orchestrator Dockerfile ──────────────────────────────────────────
#
# Multi-stage build: compile TypeScript → slim runtime image
#
# Usage:
#   docker build -t loop .
#   docker run -d --name loop \
#     -v ~/.loop:/root/.loop \
#     -p 3784:3784 \
#     -e OPENCODE_API_KEY=... \
#     loop
#

FROM node:22-slim AS base
RUN corepack enable && corepack prepare pnpm@latest --activate
WORKDIR /app

# ─── Stage 1: Install deps + build ─────────────────────────────────────────
FROM base AS builder
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY .npmrc ./
RUN pnpm install --frozen-lockfile

COPY tsconfig.json ./
COPY src/ ./src/
RUN pnpm build

# ─── Stage 2: Production runtime ───────────────────────────────────────────
FROM base AS runtime

# Install only production deps
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY .npmrc ./
RUN pnpm install --frozen-lockfile --prod

# Copy compiled output + schema
COPY --from=builder /app/dist ./dist
COPY --from=builder /app/src/db/schema.sql ./dist/db/schema.sql

# Install opencode CLI (agent backend)
RUN npm install -g @anthropic-ai/opencode 2>/dev/null || true

# Volume for persistent data (SQLite DB, config, skills, logs)
VOLUME ["/root/.loop"]

EXPOSE 3784

# Start worker pool + dashboard
CMD ["node", "dist/index.js", "start", "--workers", "3"]
