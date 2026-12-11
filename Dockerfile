FROM node:24-bookworm-slim AS dependencies
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1
COPY package*.json ./
COPY apps/api/package.json apps/api/package.json
COPY apps/web/package.json apps/web/package.json
RUN if [ -f package-lock.json ]; then npm ci; else npm install; fi

FROM dependencies AS api
COPY apps/api apps/api
RUN npm run build --workspace @chat-with-my-docs/api
ENV NODE_ENV=production
USER node
CMD ["node", "apps/api/dist/server.js"]

FROM dependencies AS web
COPY --chown=node:node apps/web apps/web
RUN chown node:node /app/apps/web
USER node
RUN npm run build --workspace @chat-with-my-docs/web
ENV NODE_ENV=production
CMD ["npm", "run", "start", "--workspace", "@chat-with-my-docs/web", "--", "--hostname", "0.0.0.0"]
