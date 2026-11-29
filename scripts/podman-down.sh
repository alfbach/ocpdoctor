#!/bin/sh
set -eu

PODMAN_BIN=${PODMAN_BIN:-/opt/podman/bin/podman}
"$PODMAN_BIN" stop cluster-doctor-app

