# One image, two services. The web service runs `npm start`, the monitoring
# worker runs `npm run worker`, and both need the same source tree because the
# worker executes TypeScript through tsx.

FROM node:22-alpine AS base
RUN apk add --no-cache libc6-compat
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1

FROM base AS deps
COPY package.json package-lock.json ./
RUN npm ci

# The runtime does not need the build tooling, only next, tsx and their deps.
FROM base AS proddeps
COPY package.json package-lock.json ./
RUN npm ci --omit=dev

FROM base AS build
COPY --from=deps /app/node_modules ./node_modules
COPY . .
# Next needs a value at build time, but nothing here talks to the database.
ENV DATABASE_URL=postgres://build:build@localhost:5432/build
RUN npm run build

FROM base AS runner
ENV NODE_ENV=production
RUN addgroup -g 1001 -S nodejs && adduser -S studiepad -u 1001

COPY --from=proddeps /app/node_modules ./node_modules
COPY --from=build /app/.next ./.next
COPY --from=build /app/public ./public
COPY package.json package-lock.json tsconfig.json next.config.ts ./
COPY drizzle ./drizzle
COPY src ./src
COPY worker ./worker

USER studiepad
EXPOSE 3000
CMD ["npm", "run", "start"]
