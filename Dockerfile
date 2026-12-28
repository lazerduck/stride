FROM python:3.13-alpine@sha256:2dafa4c95926379dcc636436837cce19e084c7c42cf65f141e011529febca06e
LABEL org.opencontainers.image.source="https://github.com/lazerduck/stride"
ENV PYTHONUNBUFFERED=1 PYTHONDONTWRITEBYTECODE=1
COPY app/collector.py app/manual.py app/web.py app/app.js app/style.css app/index.html app/icons.svg app/logo.svg app/manrope.woff2 app/space.woff2 app/LICENSES.txt /app/
USER 1000:1000
EXPOSE 8080
WORKDIR /app
CMD ["python", "-B", "/app/web.py"]
