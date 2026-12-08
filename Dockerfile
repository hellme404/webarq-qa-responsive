# WEBARQ QA · Responsive Live on a team server.
# The official Playwright image already has Chromium, WebKit and Firefox plus every system library
# they need; its tag must match the "playwright" version in package-lock.json (browsers are built
# for one Playwright release).
FROM mcr.microsoft.com/playwright:v1.65.2-noble

WORKDIR /app
ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=5177

COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force

COPY server ./server
COPY public ./public

# Non-root user that ships with the image.
USER pwuser
EXPOSE 5177

HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||5177)+'/api/health',{headers:process.env.QA_AUTH?{authorization:'Basic '+Buffer.from(process.env.QA_AUTH).toString('base64')}:{}}).then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"

CMD ["node", "server/index.js"]
