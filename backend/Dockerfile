# Sorla API: derleme (Go) -> distroless nonroot (uid 65532).
FROM golang:1.27.4-bookworm AS build
WORKDIR /src
ENV GOWORK=off CGO_ENABLED=0
COPY go.mod go.sum* ./
RUN go mod download
# Kaynaklar (cmd/ internal/ pkg/); .dockerignore .env, uploads/, bin/ dışlar.
# `COPY . .` kullanılır: henüz var olmayan klasör (örn. pkg) COPY hatası vermesin.
COPY . .
ARG VERSION=dev
ARG COMMIT=unknown
ARG BUILT_AT=unknown
# -X, hedef değişken yoksa sessizce yok sayılır. main.version/commit/builtAt cmd/api içinde tanımlanmalı.
RUN go build -trimpath \
      -ldflags="-s -w -X main.version=${VERSION} -X main.commit=${COMMIT} -X main.builtAt=${BUILT_AT}" \
      -o /out/api ./cmd/api \
 && go build -trimpath -ldflags="-s -w" -o /out/seed ./cmd/seed \
 && mkdir -p /out/uploads

FROM gcr.io/distroless/static-debian12:nonroot
WORKDIR /app
COPY --from=build /out/api /app/api
# Seed ikilisi yalnızca bulundurulur (ENTRYPOINT api). Üretimde çalıştırma biçimi AÇIK KARARDIR
# (docs/DEPLOY.md §14 madde 8): `docker compose run --rm --entrypoint /app/seed api` / ayrı imaj / api alt komutu.
COPY --from=build /out/seed /app/seed
# Volume ilk kullanımda bu sahipliği devralır.
COPY --from=build --chown=65532:65532 /out/uploads /uploads
ENV PORT=8080 UPLOAD_DIR=/uploads APP_ENV=production GIN_MODE=release
EXPOSE 8080
USER 65532:65532
ENTRYPOINT ["/app/api"]
