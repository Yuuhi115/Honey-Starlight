FROM python:3.12-slim AS build
WORKDIR /build
COPY requirements.txt .
ARG PIP_INDEX_URL=https://mirrors.aliyun.com/pypi/simple/
RUN python -m venv /opt/venv && /opt/venv/bin/pip install --no-cache-dir -i "${PIP_INDEX_URL}" -r requirements.txt

FROM python:3.12-slim
ENV PATH=/opt/venv/bin:$PATH PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1
WORKDIR /app
RUN groupadd --system --gid 10001 honey && useradd --system --uid 10001 --gid honey --no-create-home honey \
    && install -d -o honey -g honey -m 0750 /app/storage /app/storage/audio
COPY --from=build /opt/venv /opt/venv
COPY app ./app
COPY alembic ./alembic
COPY alembic.ini .
COPY docker-entrypoint.sh /usr/local/bin/honey-entrypoint
RUN sed -i 's/\r$//' /usr/local/bin/honey-entrypoint && chmod 0755 /usr/local/bin/honey-entrypoint
USER honey
EXPOSE 8000
ENTRYPOINT ["honey-entrypoint"]
