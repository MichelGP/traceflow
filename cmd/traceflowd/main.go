package main

import (
	"context"
	"flag"
	"log"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"

	"traceflow.nl/internal/cell"
	"traceflow.nl/internal/selfotel"
	"traceflow.nl/internal/server"
	"traceflow.nl/internal/wishlist"
)

var version = "1.0.0"

func main() {
	listenAddr := flag.String("listen", envOr("TRACEFLOW_LISTEN", "127.0.0.1:8090"), "HTTP listen address")
	publicURL := flag.String("public-url", envOr("TRACEFLOW_PUBLIC_URL", ""), "Canonical public base URL (e.g. https://traceflow.nl)")
	cellTTL := flag.Duration("cell-ttl", 30*time.Minute, "Hard TTL for ephemeral in-memory cells")
	trustProxy := flag.Bool("trust-proxy", envOr("TRACEFLOW_TRUST_PROXY", "true") == "true", "Trust X-Forwarded-* from loopback/private Caddy proxy")
	wishlistPath := flag.String("wishlist-path", os.Getenv("TRACEFLOW_WISHLIST_PATH"), "Optional bounded JSON persistence path for agent tool wishlist")
	otlpInterval := flag.Duration("self-otlp-interval", parseDurOr(os.Getenv("TRACEFLOW_SELF_OTLP_INTERVAL"), 15*time.Second), "Flush interval for self-observability OTLP export")
	flag.Parse()

	cells := cell.NewManager(*cellTTL)
	defer cells.Close()

	wl, err := wishlist.NewStore(*wishlistPath)
	if err != nil {
		log.Fatalf("wishlist init failed: %v", err)
	}

	exporter := selfotel.NewExporter(selfotel.Config{
		Endpoint:      os.Getenv("TRACEFLOW_SELF_OTLP_ENDPOINT"),
		HeadersRaw:    os.Getenv("TRACEFLOW_SELF_OTLP_HEADERS"),
		ServiceName:   envOr("TRACEFLOW_SERVICE_NAME", "traceflowd"),
		Version:       version,
		Environment:   envOr("TRACEFLOW_ENV", "production"),
		FlushInterval: *otlpInterval,
		ActiveCellsFn: cells.ActiveCount,
		WishlistFn:    wl.ListPublic,
	})
	defer exporter.Close()

	srvHandler := server.NewWithOptions(server.Options{
		Cells:         cells,
		Wishlist:      wl,
		Telemetry:     exporter,
		PublicURL:     *publicURL,
		AdminToken:    os.Getenv("TRACEFLOW_ADMIN_TOKEN"),
		TrustLoopback: *trustProxy,
	})

	httpSrv := &http.Server{
		Addr:              *listenAddr,
		Handler:           srvHandler,
		ConnContext:       server.AnnotateConnContext,
		ReadHeaderTimeout: 5 * time.Second,
		ReadTimeout:       15 * time.Second,
		WriteTimeout:      35 * time.Second,
		IdleTimeout:       60 * time.Second,
		MaxHeaderBytes:    32 * 1024,
	}

	errCh := make(chan error, 1)
	go func() {
		log.Printf("traceflowd v%s listening on %s (ttl=%s, self_otlp=%t)", version, *listenAddr, cellTTL.String(), exporter.Enabled())
		if err := httpSrv.ListenAndServe(); err != nil && err != http.ErrServerClosed {
			errCh <- err
		}
	}()

	sigCh := make(chan os.Signal, 1)
	signal.Notify(sigCh, syscall.SIGINT, syscall.SIGTERM)

	select {
	case sig := <-sigCh:
		log.Printf("received %s, shutting down cleanly...", sig)
	case err := <-errCh:
		log.Fatalf("server failed: %v", err)
	}

	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	_ = httpSrv.Shutdown(ctx)
}

func envOr(key, fallback string) string {
	if v := os.Getenv(key); v != "" {
		return v
	}
	return fallback
}

func parseDurOr(raw string, fallback time.Duration) time.Duration {
	if raw == "" {
		return fallback
	}
	if d, err := time.ParseDuration(raw); err == nil && d > 0 {
		return d
	}
	return fallback
}
