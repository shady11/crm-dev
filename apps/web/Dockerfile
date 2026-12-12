# Production image for the web app: a static build served by nginx, which also
# proxies /api and the notifications WebSocket to the API container. Browser
# and API then share one origin, so the same image works under any host name
# or IP the office uses to reach it.
#
#   docker build -t crm-web apps/web
#
# See docker-compose.prod.yml at the repository root for the full stack.

FROM node:22-bookworm-slim AS build

WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci

COPY . .
# Relative by default: served through the nginx proxy below. Set an absolute
# URL only to point the app at an API on another origin.
ARG VITE_API_URL=/api
ENV VITE_API_URL=$VITE_API_URL
RUN npm run build

FROM nginx:1.29-alpine AS runtime

COPY docker/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/dist /usr/share/nginx/html

EXPOSE 80
