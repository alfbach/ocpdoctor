#!/bin/sh
set -eu

PODMAN_BIN=${PODMAN_BIN:-/opt/podman/bin/podman}
IMAGE=${CLUSTER_DOCTOR_IMAGE:-localhost/alfslab/cluster-doctor:local}
KUBECONFIG_FILE=${KUBECONFIG_FILE:-$HOME/.kube/config}
MOBILESNO_SSH_HOST=${MOBILESNO_SSH_HOST:-core@10.10.10.220}
MOBILESNO_SSH_IDENTITY=${MOBILESNO_SSH_IDENTITY:-/home/clusterdoctor/.ssh/id_ed25519}
MOBILESNO_KUBECONFIG_FILE=${MOBILESNO_KUBECONFIG_FILE:-$HOME/.kube/mobilesno-recovery-kubeconfig}

if [ ! -r "$KUBECONFIG_FILE" ]; then
  echo "Kubeconfig is not readable: $KUBECONFIG_FILE" >&2
  exit 1
fi
if [ ! -r "$MOBILESNO_KUBECONFIG_FILE" ]; then
  echo "MobileSNO recovery kubeconfig is not readable: $MOBILESNO_KUBECONFIG_FILE" >&2
  exit 1
fi

"$PODMAN_BIN" info >/dev/null
"$PODMAN_BIN" build -t "$IMAGE" .
if ! "$PODMAN_BIN" volume exists ocpdoctor-data; then
  "$PODMAN_BIN" volume create ocpdoctor-data >/dev/null
fi
"$PODMAN_BIN" rm -f cluster-doctor-app >/dev/null 2>&1 || true
"$PODMAN_BIN" run -d --name cluster-doctor-app \
  --restart=unless-stopped \
  --read-only \
  --tmpfs /tmp:rw,size=32m,mode=1777 \
  --cap-drop=ALL \
  --security-opt=no-new-privileges \
  -e "MOBILESNO_SSH_HOST=$MOBILESNO_SSH_HOST" \
  -e "MOBILESNO_SSH_IDENTITY=$MOBILESNO_SSH_IDENTITY" \
  -e "MOBILESNO_KUBECONFIG=/config/mobilesno-recovery" \
  -p 127.0.0.1:8080:8080 \
  -v "$KUBECONFIG_FILE:/config/kubeconfig:ro" \
  -v "$MOBILESNO_KUBECONFIG_FILE:/config/mobilesno-recovery:ro" \
  -v "ocpdoctor-data:/data:U" \
  "$IMAGE"

echo "Cluster Doctor: http://localhost:8080"

