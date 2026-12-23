# Sorla frontend: Vite derlemesi (Node 26 LTS) -> ayrıcalıksız nginx. /api, /health ve /uploads aynı origin.
# Docker Hub sınırına takılmamak için resmî imajın AWS aynası (digest aynı).
FROM public.ecr.aws/docker/library/node:26-alpine AS build
WORKDIR /app
# Bağımlılık katmanı önbelleğe alınır.
COPY package.json package-lock.json* ./
RUN npm ci --no-audit --no-fund
# index.html, tsconfig*.json, vite.config.ts, public/, src/ vb.; .dockerignore node_modules/dist dışlar.
# `COPY . .`: olmayan klasör (örn. public) COPY hatası vermesin.
COPY . .
RUN npm run build

# NGINX'in AWS'de kendi yayımladığı imaj.
FROM public.ecr.aws/nginx/nginx-unprivileged:1.31-alpine
# Her SSE akışı iki bağlantı tutar (istemci + API): varsayılan 1024 ile nginx, API'nin 1000 akış sınırından önce tıkanır.
USER root
RUN sed -i 's/worker_connections .*/worker_connections 4096;/' /etc/nginx/nginx.conf && grep -q 'worker_connections 4096;' /etc/nginx/nginx.conf
USER 101
# Şablon açılışta API_UPSTREAM ile doldurulur ve varsayılan siteyi değiştirir.
COPY nginx.conf.template /etc/nginx/templates/default.conf.template
COPY --from=build /app/dist /usr/share/nginx/html
ENV API_UPSTREAM=api:8080
EXPOSE 5173
