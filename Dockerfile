FROM golang:1.23-alpine AS builder
WORKDIR /src
COPY go.mod ./
COPY internal ./internal
COPY cmd ./cmd
ARG VERSION=1.0.0
RUN mkdir -p /empty && \
    CGO_ENABLED=0 go vet ./... && \
    CGO_ENABLED=0 go test -count=1 ./... && \
    CLEAN_VER="${VERSION#v}" && \
    CGO_ENABLED=0 GOOS=linux go build -trimpath \
      -ldflags="-s -w -X main.version=${CLEAN_VER}" \
      -o /out/traceflowd ./cmd/traceflowd

FROM gcr.io/distroless/static-debian12:nonroot
LABEL org.opencontainers.image.title="traceflowd"
LABEL org.opencontainers.image.description="Zero-UI ephemeral OpenTelemetry, webhook, CSP, chaos, and voted tool wishlist blackbox for AI coding agents"
LABEL org.opencontainers.image.licenses="Apache-2.0"
COPY --from=builder /out/traceflowd /usr/local/bin/traceflowd
COPY --from=builder --chown=nonroot:nonroot /empty /var/lib/traceflow
USER nonroot:nonroot
EXPOSE 8090
ENTRYPOINT ["/usr/local/bin/traceflowd"]
