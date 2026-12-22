FROM node:22-alpine

WORKDIR /app

COPY package.json config.json schema.sql ./
COPY src ./src
COPY public ./public
COPY mcp ./mcp

RUN mkdir -p /app/data /app/data/uploads

ENV NODE_ENV=production
ENV PORT=8787
ENV HOST=0.0.0.0
ENV DATAVIEW_DB_PATH=/app/data/labeling.sqlite

EXPOSE 8787

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD wget -qO- http://127.0.0.1:8787/api/health || exit 1

CMD ["node", "src/server.js"]
