FROM node:22-alpine AS builder
WORKDIR /app
COPY package.json tsconfig.base.json ./
COPY packages/shared/package.json packages/shared/
COPY backend/prisma backend/prisma
COPY scheduler/package.json scheduler/
RUN npm install --workspace=packages/shared --workspace=scheduler --include-workspace-root
COPY packages/shared packages/shared
COPY scheduler scheduler
RUN npx prisma generate --schema backend/prisma/schema.prisma && npm run build --workspace=packages/shared && npm run build --workspace=scheduler

FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/packages/shared/package.json ./packages/shared/
COPY --from=builder /app/packages/shared/dist ./packages/shared/dist
COPY --from=builder /app/scheduler/package.json ./scheduler/
COPY --from=builder /app/scheduler/dist ./scheduler/dist
CMD ["node", "scheduler/dist/index.js"]
