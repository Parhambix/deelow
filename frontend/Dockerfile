FROM node:24.11-alpine AS base
WORKDIR /app
COPY package*.json ./

FROM base AS dependencies
RUN npm install --no-audit --no-fund

FROM dependencies AS development
COPY . .
EXPOSE 4173
CMD ["npm", "run", "dev"]

FROM dependencies AS build
COPY . .
RUN npm run build

FROM nginx:1.29-alpine AS runtime
COPY --from=build /app/dist /usr/share/nginx/html
COPY nginx.conf /etc/nginx/conf.d/default.conf
EXPOSE 8080
CMD ["nginx", "-g", "daemon off;"]
