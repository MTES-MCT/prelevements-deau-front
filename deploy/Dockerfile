ARG TARGETARCH
FROM scratch AS node-amd64
ADD --checksum=sha256:d1925d6e631a2182b4982b0fd694e4e8a5aedee3dae26c82d5f47b13acc616b6 https://nodejs.org/dist/v24.24.0/node-v24.24.0-linux-x64-musl.tar.gz /node.tar.gz
FROM scratch AS node-arm64
ADD --checksum=sha256:95cdad33dd2b3747250d46ff0e043c08be465099690a7d5ce82d077662931049 https://unofficial-builds.nodejs.org/download/release/v24.24.0/node-v24.24.0-linux-arm64-musl.tar.gz /node.tar.gz
FROM node-${TARGETARCH} AS node-release
FROM alpine:3.24@sha256:f59abe656b692d901e184be3445e084786602108599d2a51d229c0f5a48c71bf AS base
RUN apk upgrade --no-cache && apk add --no-cache 'busybox>=1.37.0-r34' libstdc++ 'libcrypto3>=3.5.10-r0' 'libssl3>=3.5.10-r0' 'zlib>=1.4-r0'
RUN --mount=type=bind,from=node-release,source=/node.tar.gz,target=/node.tar.gz \
    tar -xzf /node.tar.gz -C /usr/local --strip-components=1 && node --version
WORKDIR /app
COPY package.json ./
RUN npm install --global "$(node -p 'require("./package.json").packageManager')" --ignore-scripts --no-audit --no-fund

FROM base AS deps
WORKDIR /app

COPY package.json package-lock.json .npmrc ./

RUN npm ci

FROM base AS build
WORKDIR /app

COPY --from=deps /app/node_modules ./node_modules
COPY . .

ARG API_URL
ARG FRONT_URL
ARG NEXTAUTH_URL
ARG NEXT_PUBLIC_API_URL
ARG NEXT_PUBLIC_FRONTEND_URL
ARG NEXT_PUBLIC_PROCEDURE_DS_ID
ARG NEXT_PUBLIC_STORAGE_URL
ARG NEXT_PUBLIC_DEPLOY_ENV
ARG NEXT_PUBLIC_BUILD_SHA
ARG NEXT_PUBLIC_CRISP_DISABLED

ENV API_URL=$API_URL
ENV FRONT_URL=$FRONT_URL
ENV NEXTAUTH_URL=$NEXTAUTH_URL
ENV NEXT_PUBLIC_API_URL=$NEXT_PUBLIC_API_URL
ENV NEXT_PUBLIC_FRONTEND_URL=$NEXT_PUBLIC_FRONTEND_URL
ENV NEXT_PUBLIC_PROCEDURE_DS_ID=$NEXT_PUBLIC_PROCEDURE_DS_ID
ENV NEXT_PUBLIC_STORAGE_URL=$NEXT_PUBLIC_STORAGE_URL
ENV NEXT_PUBLIC_DEPLOY_ENV=$NEXT_PUBLIC_DEPLOY_ENV
ENV NEXT_PUBLIC_BUILD_SHA=$NEXT_PUBLIC_BUILD_SHA
ENV NEXT_PUBLIC_CRISP_DISABLED=$NEXT_PUBLIC_CRISP_DISABLED

RUN NEXT_TELEMETRY_DISABLED=1 npm run build

FROM base AS runner
WORKDIR /app

# The standalone server runs directly with Node; package managers are build-only.
RUN rm -rf /usr/local/lib/node_modules/npm /usr/local/bin/npm /usr/local/bin/npx /opt/yarn-* /usr/local/bin/yarn /usr/local/bin/yarnpkg

ARG API_URL
ARG FRONT_URL
ARG NEXTAUTH_URL

ENV NODE_ENV=production
ENV HOSTNAME=0.0.0.0
ENV PORT=8080
ENV API_URL=$API_URL
ENV FRONT_URL=$FRONT_URL
ENV NEXTAUTH_URL=$NEXTAUTH_URL
EXPOSE 8080

COPY --from=build /app/.next/standalone ./
COPY --from=build /app/.next/static ./.next/static
COPY --from=build /app/public ./public

CMD ["node", "server.js"]
