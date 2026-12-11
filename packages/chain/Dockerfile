FROM node:22-bookworm-slim
WORKDIR /app
COPY package.json package-lock.json ./
COPY packages/chain/package.json packages/chain/package.json
COPY packages/shares/package.json packages/shares/package.json
COPY packages/wallet/package.json packages/wallet/package.json
COPY web/package.json web/package.json
RUN npm ci
COPY config/coin.json config/coin.json
COPY packages/shares packages/shares
COPY packages/chain packages/chain
RUN npm run build -w minerva-shares && npm run build -w @minerva/chain
ENV COIN_CONFIG=/app/config/coin.json
ENV DATA_DIR=/data
EXPOSE 3001 4001
CMD ["node", "packages/chain/dist/cli.js"]
