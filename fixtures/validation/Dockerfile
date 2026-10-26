# Controlled validation targets (#11). Build one image per mode, for example:
#   docker build --build-arg MODE=memory -t resourcefitlens-validation:memory fixtures/validation
ARG BASE=node:24-alpine
FROM ${BASE}
ARG MODE=stable
ENV MODE=$MODE
WORKDIR /app
COPY server.mjs .
USER node
EXPOSE 3000
# A shell stays PID 1 and reports the server's exit status. Node as PID 1 would ignore the
# self-sent SIGKILL of the self-kill mode: the kernel protects a namespace's init process.
CMD ["sh", "-c", "node server.mjs; exit $?"]
