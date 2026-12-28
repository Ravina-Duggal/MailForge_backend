# ---- Build Stage ----
FROM node:22-alpine AS builder

WORKDIR /app

# Install native build tools for compiling canvas and native modules
RUN apk add --no-cache \
    build-base \
    g++ \
    cairo-dev \
    jpeg-dev \
    pango-dev \
    giflib-dev \
    pixman-dev \
    python3 \
    make

# Copy package files
COPY package.json ./

# Install dependencies
RUN npm install

# Copy source
COPY src/ ./src/

# ---- Production Stage ----
FROM node:22-alpine AS production

WORKDIR /app

# Install runtime libraries for canvas and dumb-init
RUN apk add --no-cache \
    dumb-init \
    cairo \
    jpeg \
    pango \
    giflib \
    pixman

# Create non-root user
RUN addgroup -g 1001 -S appgroup && \
    adduser -S appuser -u 1001 -G appgroup

# Copy package files and compiled node_modules from builder
COPY --from=builder /app/package.json ./
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/src ./src/

# Create uploads directory
RUN mkdir -p uploads/resumes && chown -R appuser:appgroup uploads

# Switch to non-root user
USER appuser

# Expose port
EXPOSE 4000

# Health check
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD wget --no-verbose --tries=1 --spider http://localhost:4000/api/health || exit 1

# Start with dumb-init for proper PID 1 signal handling
ENTRYPOINT ["dumb-init", "--"]
CMD ["node", "src/server.js"]
