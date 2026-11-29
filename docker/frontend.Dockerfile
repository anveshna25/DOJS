FROM node:22-alpine AS builder
WORKDIR /app
ARG VITE_API_URL=http://localhost:4000/api/v1
ARG VITE_WS_URL=http://localhost:4000
ARG VITE_ENV_LABEL=PROD
ENV VITE_API_URL=$VITE_API_URL
ENV VITE_WS_URL=$VITE_WS_URL
ENV VITE_ENV_LABEL=$VITE_ENV_LABEL
COPY package.json tsconfig.base.json ./
COPY packages/shared/package.json packages/shared/
COPY frontend/package.json frontend/
RUN npm install --workspace=packages/shared --workspace=frontend
COPY packages/shared packages/shared
COPY frontend frontend
RUN npm run build --workspace=packages/shared && npm run build --workspace=frontend

FROM nginx:1.27-alpine
COPY docker/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=builder /app/frontend/dist /usr/share/nginx/html
EXPOSE 80
CMD ["nginx", "-g", "daemon off;"]
