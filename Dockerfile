FROM node:24-alpine@sha256:deb5d6677935319519001805859a80efb24b45a7e9e291f574809f3b938eba6f AS build

WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .

ARG VITE_API_BASE_URL=""
ARG VITE_AUTH_BASE_URL=""
ARG VITE_API_TIMEOUT_MS="15000"
ENV VITE_API_BASE_URL=${VITE_API_BASE_URL} \
    VITE_AUTH_BASE_URL=${VITE_AUTH_BASE_URL} \
    VITE_API_TIMEOUT_MS=${VITE_API_TIMEOUT_MS}
RUN npm run build
# Only plain https origins may enter the policy; anything else stops the build.
RUN set -eu; origins=""; for value in "$VITE_API_BASE_URL" "$VITE_AUTH_BASE_URL"; do \
      [ -n "$value" ] || continue; \
      printf '%s' "$value" | grep -Eqx 'https://[A-Za-z0-9.-]+(:[0-9]+)?/?' || { echo "Not an https origin: $value" >&2; exit 1; }; \
      origins="$origins ${value%/}"; \
    done; sed "s|__API_ORIGINS__|$origins|" nginx-security-headers.conf > /tmp/security-headers.conf

FROM nginxinc/nginx-unprivileged:stable-alpine@sha256:f5116ed4606f3eb015dd4a8e28cb9b351476dc0ad4bc6e9f93b19cec130cdf03 AS runtime

COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /tmp/security-headers.conf /etc/nginx/security-headers.conf
COPY --from=build --chown=101:101 /app/dist /usr/share/nginx/html

USER 101:101
EXPOSE 8080
