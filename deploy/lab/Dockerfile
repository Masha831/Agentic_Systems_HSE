# Dedicated MOCK image. The regular application and k3s image stay unchanged.
FROM python:3.12-slim
ENV PYTHONUNBUFFERED=1 PYTHONDONTWRITEBYTECODE=1 PIP_NO_CACHE_DIR=1
RUN apt-get -o Acquire::Retries=3 update && apt-get install -y --no-install-recommends ffmpeg && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY backend/requirements.txt /app/
RUN pip install --disable-pip-version-check -r requirements.txt prometheus-client==0.23.1
RUN useradd --create-home --uid 1000 app && mkdir -p backend/data && chown -R app:app backend/data
RUN mkdir /snap && chown app:app /snap
COPY --chown=1000:1000 backend backend
COPY --chown=1000:1000 frontend frontend
COPY --chown=1000:1000 tests tests
COPY --chown=1000:1000 deploy/lab/overlay overlay
USER app
RUN python overlay/instrument.py
ARG GIT_SHA
ENV GIT_SHA=$GIT_SHA
CMD ["uvicorn","overlay.observed:app","--host","0.0.0.0","--port","8000","--no-access-log"]
