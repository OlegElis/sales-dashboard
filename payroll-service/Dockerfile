FROM node:22-bookworm-slim
WORKDIR /app/payroll-service
COPY payroll-service/package.json payroll-service/package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund
COPY payroll-service/domain.js payroll-service/sheets.js payroll-service/server.js ./
COPY pulse-sheets.js pulse-plan-store.js pulse-plans.js pulse-payroll.js pulse-motivation.js /app/
COPY tools/migrate_motivation.js /app/tools/
USER node
ENV TZ=Asia/Novosibirsk
CMD ["node", "server.js"]
