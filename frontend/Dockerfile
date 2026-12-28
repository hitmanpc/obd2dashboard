FROM node:22-alpine AS development
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY public/ ./public/
COPY src/ ./src/
COPY index.html tsconfig.json vite.config.ts ./
CMD ["npm", "start", "--", "--host"]

FROM development AS build
RUN npm run build

FROM nginx:alpine AS production
COPY --from=build /app/build /usr/share/nginx/html
COPY nginx.conf /etc/nginx/conf.d/default.conf
