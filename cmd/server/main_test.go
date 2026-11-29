package main

import (
	"errors"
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
