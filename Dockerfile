FROM node:22-bookworm-slim AS build
WORKDIR /app
COPY package*.json ./
COPY server/build-client.js ./server/
RUN npm ci
COPY . .
RUN npm run build && npm prune --omit=dev

FROM node:22-bookworm-slim
WORKDIR /app
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
COPY package.json ./
COPY server ./server
COPY shared ./shared
RUN mkdir /data && chown node /data
ENV DB_PATH=/data/canvas.sqlite
USER node
EXPOSE 3000
CMD ["npm","start"]
