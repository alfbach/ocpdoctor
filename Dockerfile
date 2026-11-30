# syntax=docker/dockerfile:1.7
ARG BUILDPLATFORM
ARG TARGETOS=linux
ARG TARGETARCH

FROM --platform=$BUILDPLATFORM node:22-alpine AS web
WORKDIR /src/web
COPY web/package*.json ./
RUN npm ci
COPY web/ ./
RUN npm run build

FROM --platform=$BUILDPLATFORM golang:1.23-alpine AS server
ARG TARGETOS
ARG TARGETARCH
WORKDIR /src
COPY go.mod ./
COPY cmd/ ./cmd/
RUN CGO_ENABLED=0 GOOS=$TARGETOS GOARCH=$TARGETARCH go build -trimpath -ldflags="-s -w" -o /out/cluster-doctor ./cmd/server

FROM debian:bookworm-slim
ARG TARGETARCH
RUN apt-get update \
    && apt-get install -y --no-install-recommends ca-certificates curl openssh-client tar \
    && rm -rf /var/lib/apt/lists/* \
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
RUN groupadd --gid 1001 clusterdoctor \
    && useradd --uid 1001 --gid 1001 --create-home --shell /usr/sbin/nologin clusterdoctor \
    && mkdir -p /data \
    && chown -R 1001:1001 /app /data
USER 1001:1001
ENV LISTEN_ADDR=:8080 \
    STATIC_DIR=/app/web \
    CLUSTER_DATA_DIR=/data \
    KUBECONFIG=/config/kubeconfig
EXPOSE 8080
ENTRYPOINT ["/app/cluster-doctor"]

