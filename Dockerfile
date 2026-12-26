FROM node:24-trixie-slim AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts --no-audit --no-fund
RUN node --input-type=module -e "import {extractBytes} from '@kreuzberg/node'; if (!(await extractBytes(Buffer.from('check'),'text/plain',{useCache:false})).content) process.exit(1)"

FROM node:24-trixie-slim AS assets
WORKDIR /public
COPY compat.json compat.mjs site.mjs search.mjs vault.mjs server.mjs anchors.mjs cc.mjs review.mjs boards.mjs ./
COPY ops/clone-db.mjs ops/backup.mjs ops/restore.mjs ops/recovery-key.mjs ./ops/
COPY ai/*.mjs ./ai/
COPY dist ./dist
RUN chmod -R u=rwX,go=rX /public

FROM node:24-trixie-slim
WORKDIR /app
ENV HOST=0.0.0.0 NODE_ENV=production
ENV WIKIGENT_KEY_DIR=/app/keys
RUN mkdir -m 700 data keys && chown node:node data keys
COPY --from=deps /app/node_modules ./node_modules
COPY --from=assets /public/ ./
USER node
EXPOSE 18740
HEALTHCHECK --interval=30s --timeout=5s CMD node -e "fetch('http://127.0.0.1:18740/').then(r=>process.exit(+!r.ok))"
CMD ["node","server.mjs"]
