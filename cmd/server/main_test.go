package main

import (
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestAuthenticationErrorClassification(t *testing.T) {
	for _, message := range []string{
		"the server has asked for the client to provide credentials (Unauthorized)",
		"You must be logged in to the server",
		"authentication required",
	} {
		if !isAuthenticationError(errors.New(message)) {
			t.Fatalf("expected authentication error for %q", message)
		}
	}
	if isAuthenticationError(errors.New("context deadline exceeded")) {
		t.Fatal("network timeout must not be classified as authentication failure")
	}
}

func TestShellQuote(t *testing.T) {
	got := shellQuote("node/it's-safe")
	want := `'node/it'"'"'s-safe'`
	if got != want {
		t.Fatalf("shellQuote() = %q, want %q", got, want)
	}
}

func TestClusterMetadataDoesNotPersistCredentialPath(t *testing.T) {
	dataDir := t.TempDir()
	app := &App{
		dataDir: dataDir,
		clusters: map[string]Cluster{
			"example": {
				ID: "example", Name: "Example", APIURL: "https://api.example.test:6443",
				CredentialType: "api-key", LocalKubeconfig: filepath.Join(dataDir, "kubeconfigs", "example.json"),
			},
		},
	}
	if err := app.saveClustersLocked(); err != nil {
		t.Fatal(err)
	}
	data, err := os.ReadFile(filepath.Join(dataDir, "clusters.json"))
	if err != nil {
		t.Fatal(err)
	}
	if strings.Contains(string(data), "kubeconfigs") || strings.Contains(string(data), "token") {
		t.Fatalf("credential details leaked into metadata: %s", data)
	}
}

func TestEmptyAuditSerializesAsArray(t *testing.T) {
	data, err := json.Marshal([]AuditEvent{})
	if err != nil {
		t.Fatal(err)
	}
	if string(data) != "[]" {
		t.Fatalf("empty audit encoded as %s, want []", data)
	}
}
