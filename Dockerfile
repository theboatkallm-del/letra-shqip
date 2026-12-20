# Për Render: nis serverin e Letra Shqip me Node.
FROM node:20-alpine
WORKDIR /app
COPY package.json ./
RUN npm install --omit=dev
COPY server ./server
COPY shared ./shared
COPY public ./public
ENV NODE_ENV=production
EXPOSE 10000
CMD ["node", "server/index.js"]