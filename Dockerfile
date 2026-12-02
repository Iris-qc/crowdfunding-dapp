FROM node:24-bookworm-slim

WORKDIR /app
ENV HARDHAT_DISABLE_TELEMETRY_PROMPT=true
COPY package.json package-lock.json ./
RUN --mount=type=cache,id=crowdfunding-npm,target=/root/.npm npm ci --prefer-offline --no-audit --no-fund --fetch-retries=4 --fetch-timeout=25000 --fetch-retry-mintimeout=1000 --fetch-retry-maxtimeout=5000
COPY . .
ARG VITE_LOCAL_DEMO=0
ARG VITE_WALLET_RPC=http://127.0.0.1:8545
RUN npm run compile && VITE_LOCAL_DEMO=$VITE_LOCAL_DEMO VITE_WALLET_RPC=$VITE_WALLET_RPC npm run build && mkdir -p /run/dapp
EXPOSE 8545 5173
