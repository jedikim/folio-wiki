FROM node:24-bookworm-slim AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts --no-audit --no-fund

FROM node:24-bookworm-slim
WORKDIR /app
ENV HOST=0.0.0.0 NODE_ENV=production
RUN mkdir data && chown node:node data
COPY --from=deps /app/node_modules ./node_modules
COPY compat.json compat.mjs site.mjs search.mjs vault.mjs server.mjs anchors.mjs cc.mjs review.mjs boards.mjs ./
COPY ops/clone-db.mjs ./ops/clone-db.mjs
COPY dist ./dist
USER node
EXPOSE 18740
HEALTHCHECK --interval=30s --timeout=5s CMD node -e "fetch('http://127.0.0.1:18740/').then(r=>process.exit(+!r.ok))"
CMD ["node","server.mjs"]
