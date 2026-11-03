# Python order service for release validation. Build both variants:
#   docker build --build-arg VARIANT=candidate -t resourcefitlens-python:candidate fixtures/services/python
FROM python:3.13-alpine
ARG VARIANT=baseline
ENV VARIANT=$VARIANT PYTHONUNBUFFERED=1
WORKDIR /app
COPY server.py .
USER nobody
EXPOSE 3000
CMD ["python", "server.py"]
