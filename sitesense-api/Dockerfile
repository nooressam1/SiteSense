FROM node:24-bookworm-slim

WORKDIR /app

ENV PLAYWRIGHT_BROWSERS_PATH=/ms-playwright

# Prisma requires OpenSSL and CA certificates on slim Debian images
RUN apt-get update \
  && apt-get install -y --no-install-recommends openssl ca-certificates \
  && rm -rf /var/lib/apt/lists/*

COPY package.json package-lock.json ./
COPY prisma ./prisma

RUN npm ci \
  && npx prisma generate \
  && npx playwright install --with-deps chromium \
  && rm -rf /var/lib/apt/lists/*

COPY tsconfig.json tsconfig.build.json nest-cli.json ./
COPY src ./src

RUN npm run build \
  && npm prune --omit=dev

ENV NODE_ENV=production
EXPOSE 10000

CMD ["sh", "-c", "npx prisma migrate deploy && node dist/main.js"]
