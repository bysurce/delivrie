FROM node:22-alpine
WORKDIR /app
COPY mime.mjs server.mjs imap.mjs start.mjs ./
USER node
ENV NODE_ENV=production
EXPOSE 2525 2587 2993
CMD ["node", "start.mjs"]
