# syntax=docker/dockerfile:1.7
FROM node:22-alpine AS web
WORKDIR /src/web
COPY web/package*.json ./
RUN npm ci
COPY web/ ./
RUN npm run build

FROM golang:1.23-alpine AS server
WORKDIR /src
COPY go.mod ./
COPY cmd/ ./cmd/
RUN CGO_ENABLED=0 GOOS=linux go build -trimpath -ldflags="-s -w" -o /out/cluster-doctor ./cmd/server

FROM alpine:3.21
ARG TARGETARCH
RUN apk add --no-cache ca-certificates curl openssh-client tar \
    && case "$TARGETARCH" in \
         arm64) OC_ARCH="linux-arm64" ;; \
         amd64) OC_ARCH="linux" ;; \
         *) echo "Unsupported architecture: $TARGETARCH" >&2; exit 1 ;; \
       esac \
    && curl -fsSL "https://mirror.openshift.com/pub/openshift-v4/clients/ocp/stable/openshift-client-${OC_ARCH}.tar.gz" \
       | tar -xz -C /usr/local/bin oc \
    && oc version --client
WORKDIR /app
COPY --from=server /out/cluster-doctor /app/cluster-doctor
COPY --from=web /src/web/dist /app/web
RUN addgroup -g 1001 clusterdoctor \
    && adduser -D -u 1001 -G clusterdoctor clusterdoctor \
    && mkdir -p /data \
    && chown -R 1001:1001 /app /data
USER 1001:1001
ENV LISTEN_ADDR=:8080 \
    STATIC_DIR=/app/web \
    CLUSTER_DATA_DIR=/data \
    KUBECONFIG=/config/kubeconfig
EXPOSE 8080
ENTRYPOINT ["/app/cluster-doctor"]

