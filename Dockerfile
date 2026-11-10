# Imagem da aplicação (API + telas). Mesma imagem para homologação e produção.
FROM node:24-alpine AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci

FROM node:24-alpine AS build
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY . .
RUN npm run build

FROM node:24-alpine
WORKDIR /app
ENV NODE_ENV=production
RUN apk add --no-cache tini
COPY --from=build /app ./
EXPOSE 3000
ENTRYPOINT ["/sbin/tini", "--"]
# Aplica migrações pendentes e sobe o servidor
CMD ["sh", "-c", "node scripts/migrar.mjs && npx next start -p 3000"]
