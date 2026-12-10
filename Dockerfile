FROM node:24-bookworm-slim
WORKDIR /app
ENV NODE_ENV=production PIECES_DB=/data/stock.sqlite PIECES_CONTAINER=1 PORT=8080
RUN mkdir -p /data && chown node:node /data
COPY --chown=node:node server/app.cjs server/domain.cjs server/test.cjs ./server/
USER node
EXPOSE 8080
CMD ["node", "server/app.cjs", "serve"]
