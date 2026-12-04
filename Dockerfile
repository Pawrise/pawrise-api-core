# syntax=docker/dockerfile:1
FROM node:26-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
COPY prisma ./prisma
RUN npm ci
COPY tsconfig*.json nest-cli.json ./
COPY src ./src
RUN npx nest build && npm prune --omit=dev

FROM node:26-alpine
ENV NODE_ENV=production
WORKDIR /app
# Correctifs de sécurité Alpine, et retrait de npm : inutile à l'exécution, il embarque
# ses propres dépendances vulnérables (signalées par Trivy).
# hadolint ignore=DL3017
RUN apk upgrade --no-cache \
 && rm -rf /usr/local/lib/node_modules/npm /usr/local/bin/npm /usr/local/bin/npx \
 && addgroup -S -g 10001 app && adduser -S -u 10001 -G app app
COPY --from=build --chown=app:app /app/node_modules ./node_modules
COPY --from=build --chown=app:app /app/dist ./dist
COPY --from=build --chown=app:app /app/prisma ./prisma
COPY --chown=app:app package.json ./
RUN mkdir -p /app/var/photos && chown -R app:app /app/var
USER 10001:10001
EXPOSE 3000
HEALTHCHECK --interval=10s --timeout=3s CMD ["sh", "-c", "wget -qO- http://127.0.0.1:3000/health || exit 1"]
# Les migrations s'appliquent au démarrage (une seule instance) ; à sortir dans un job dédié si on passe à plusieurs.
CMD ["sh", "-c", "node_modules/.bin/prisma migrate deploy && node dist/seed/run.js && node dist/main.js"]
