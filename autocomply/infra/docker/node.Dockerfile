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
ENV NODE_ENV=production PNPM_HOME=/pnpm PATH=/pnpm:$PATH NEXT_TELEMETRY_DISABLED=1 COREPACK_HOME=/opt/corepack
# Fetch pnpm at build time so containers never download it at start-up. / تنزيل pnpm أثناء البناء.
RUN corepack enable && corepack prepare pnpm@10.28.0 --activate && chmod -R a+rX /opt/corepack
# Amazon RDS certificate authorities, so database TLS can be verified (sslmode=verify-full).
# Kubernetes sets NODE_EXTRA_CA_CERTS to this file. / شهادات RDS للتحقق من اتصال قاعدة البيانات.
# ADD would create missing parent folders without the execute bit; make them readable first.
RUN mkdir -p -m 755 /etc/ssl/certs
ADD --chmod=644 https://truststore.pki.rds.amazonaws.com/global/global-bundle.pem /etc/ssl/certs/rds-global-bundle.pem
# Local invoice archive mount point (docker compose); owned by the app user. / مجلد الأرشيف المحلي.
RUN mkdir -p /archive && chown node:node /archive
WORKDIR /app
COPY --from=build --chown=node:node /app /app
USER node
EXPOSE 4000 3000
# Override per service: api | worker | web | migrate
CMD ["pnpm", "--filter", "@autocomply/api", "start"]
