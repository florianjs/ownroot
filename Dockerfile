FROM node:25-alpine AS build
WORKDIR /app
COPY . .
RUN npm ci && npm run build

FROM node:25-alpine
ENV NODE_ENV=production HOST=0.0.0.0 PORT=3000
WORKDIR /app
COPY --from=build --chown=node:node /app/.output ./.output
RUN mkdir /data && chown node:node /data

# uid/gid 1000, same as the resolver container: see docker/unbound/Dockerfile.
USER node
VOLUME ["/data"]
EXPOSE 3000 8853

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s \
    CMD wget -qO /dev/null http://127.0.0.1:3000/api/auth/me || exit 1

CMD ["node", ".output/server/index.mjs"]
