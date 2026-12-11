FROM node:24-bookworm-slim
WORKDIR /app
ENV NODE_ENV=production PIECES_DB=/data/stock.sqlite PIECES_CONTAINER=1 PORT=8080
RUN mkdir -p /data /backups && chown node:node /data /backups
COPY --chown=node:node server/app.cjs server/domain.cjs server/backups.cjs server/test.cjs ./server/
COPY --chown=node:node server/web/index.html ./server/web/index.html
COPY --chown=node:node logo-pieces-stock.svg apple-touch-icon.png ./
USER node
EXPOSE 8080
CMD ["node", "server/app.cjs", "serve"]
