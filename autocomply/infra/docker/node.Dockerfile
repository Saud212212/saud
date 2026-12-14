# Shared image for the API, the background worker and the web app (one build, three commands).
# صورة واحدة للواجهة الخلفية والعامل الخلفي ولوحة التحكم.
FROM node:22-bookworm-slim AS build
ENV PNPM_HOME=/pnpm PATH=/pnpm:$PATH NEXT_TELEMETRY_DISABLED=1 TURBO_TELEMETRY_DISABLED=1
RUN corepack enable
WORKDIR /app
COPY . .
RUN pnpm install --frozen-lockfile \
 && pnpm --filter @autocomply/db exec prisma generate \
 && pnpm --filter @autocomply/web build

FROM node:22-bookworm-slim
# openssl: ZATCA CSR generation. tesseract (Arabic + English): purchase-invoice OCR.
RUN apt-get update \
 && apt-get install -y --no-install-recommends openssl tesseract-ocr tesseract-ocr-ara tesseract-ocr-eng ca-certificates \
 && rm -rf /var/lib/apt/lists/*
ENV NODE_ENV=production PNPM_HOME=/pnpm PATH=/pnpm:$PATH NEXT_TELEMETRY_DISABLED=1
RUN corepack enable
WORKDIR /app
COPY --from=build --chown=node:node /app /app
USER node
EXPOSE 4000 3000
# Override per service: api | worker | web | migrate
CMD ["pnpm", "--filter", "@autocomply/api", "start"]
