.PHONY: dev build test container

dev:
	go run ./cmd/server

build:
	cd web && npm run build
	go build ./cmd/server

test:
	go test ./...
	cd web && npm run typecheck

container:
	./scripts/podman-up.sh

