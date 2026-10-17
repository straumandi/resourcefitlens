FROM node:24-alpine
ARG VARIANT=baseline
ENV VARIANT=$VARIANT
WORKDIR /app
COPY server.mjs .
USER node
EXPOSE 3000
CMD ["node", "server.mjs"]
