# Compile the TypeScript
FROM node:26-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY tsconfig.json tsconfig.build.json ./
COPY src ./src
COPY public/shared ./public/shared
RUN npm run build

# Run the compiled server with production dependencies only
FROM node:26-alpine
WORKDIR /app
ENV NODE_ENV=production
COPY package.json package-lock.json ./
RUN npm ci --omit=dev
COPY --from=build /app/dist ./dist
COPY public ./dist/public
USER node
EXPOSE 3000
CMD ["node", "dist/src/server.js"]
