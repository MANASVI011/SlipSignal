FROM node:24-bookworm-slim AS build
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY . .
RUN npm run check && npm prune --omit=dev

FROM node:24-bookworm-slim
WORKDIR /app
ENV HOST=0.0.0.0 PORT=4317 DB_PATH=/data/pilot.sqlite
RUN mkdir /data && chown node:node /data
COPY --from=build /app/package*.json ./
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
COPY --from=build /app/server ./server
COPY --from=build /app/src/domain.ts ./src/domain.ts
USER node
EXPOSE 4317
CMD ["node","server/index.ts"]
