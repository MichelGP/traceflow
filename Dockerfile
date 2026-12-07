FROM golang:1.23-alpine AS builder
WORKDIR /src
COPY go.mod main.go main_test.go ./
COPY web ./web
ARG VERSION=1.0.0
RUN mkdir -p /empty/patches && \
    CGO_ENABLED=0 go vet ./... && \
    CGO_ENABLED=0 go test -count=1 ./... && \
    CLEAN_VER="${VERSION#v}" && \
    CGO_ENABLED=0 GOOS=linux go build -trimpath \
      -ldflags="-s -w -X main.version=${CLEAN_VER}" \
      -o /out/traceflowd .

FROM gcr.io/distroless/static-debian12:nonroot
LABEL org.opencontainers.image.title="orbital-synth"
LABEL org.opencontainers.image.description="Orbital Synth - Gravity-driven generative music sandbox & physics puzzle game (traceflow.nl)"
LABEL org.opencontainers.image.licenses="MIT"
COPY --from=builder /out/traceflowd /usr/local/bin/traceflowd
COPY --from=builder --chown=nonroot:nonroot /empty /var/lib/traceflow
USER nonroot:nonroot
EXPOSE 8090
ENTRYPOINT ["/usr/local/bin/traceflowd"]
