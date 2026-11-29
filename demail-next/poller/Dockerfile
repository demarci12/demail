# Build from demail-next/:  docker build -f poller/Dockerfile -t demail-poller .
FROM node:22-alpine
WORKDIR /app
RUN npm install --no-audit --no-fund tsx@4
COPY poller/index.ts poller/package.json poller/
COPY src/lib/mail/imap/client.ts src/lib/mail/imap/parse.ts src/lib/mail/imap/
USER node
ENV NODE_ENV=production
CMD ["npx", "tsx", "poller/index.ts"]
