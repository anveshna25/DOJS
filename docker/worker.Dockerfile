FROM node:22-alpine AS builder
WORKDIR /app
COPY package.json tsconfig.base.json ./
COPY packages/shared/package.json packages/shared/
COPY backend/prisma backend/prisma
COPY worker/package.json worker/
RUN npm install --workspace=packages/shared --workspace=worker --include-workspace-root
COPY packages/shared packages/shared
COPY worker worker
RUN npx prisma generate --schema backend/prisma/schema.prisma && npm run build --workspace=packages/shared && npm run build --workspace=worker

FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/packages/shared/package.json ./packages/shared/
COPY --from=builder /app/packages/shared/dist ./packages/shared/dist
COPY --from=builder /app/worker/package.json ./worker/
COPY --from=builder /app/worker/dist ./worker/dist
CMD ["node", "worker/dist/index.js"]
