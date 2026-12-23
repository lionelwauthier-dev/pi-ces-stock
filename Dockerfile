FROM node:24-bookworm-slim
WORKDIR /app
ENV NODE_ENV=production PIECES_DB=/data/stock.sqlite PIECES_CONTAINER=1 PORT=8080
RUN mkdir -p /data /backups && chown node:node /data /backups
COPY --chown=node:node server/app.cjs server/domain.cjs server/locations.cjs server/backups.cjs server/test.cjs server/location-ui.test.cjs server/vendor.cjs server/test-migration.cjs ./server/
COPY --chown=node:node server/web/index.html server/web/app.js server/web/orders.js server/web/manufacturers.js ./server/web/
COPY --chown=node:node server/vendor/ ./server/vendor/
COPY --chown=node:node logo-pieces-stock.svg apple-touch-icon.png ./
USER node
RUN node server/vendor.cjs verify
EXPOSE 8080
CMD ["node", "server/app.cjs", "serve"]
