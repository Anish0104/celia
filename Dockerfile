# Backend only (FastAPI). The frontend deploys separately on Vercel from web/.
FROM python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_DISABLE_PIP_VERSION_CHECK=1 \
    MOCK=0

WORKDIR /app

# Every dependency ships manylinux wheels for Python 3.12 (numpy, scipy, pandas, cryptography, pymongocrypt
# with libmongocrypt bundled; lifelines is pure Python), so no compiler is installed. ca-certificates is
# for TLS to MongoDB Atlas and the model APIs.
RUN apt-get update \
 && apt-get install -y --no-install-recommends ca-certificates \
 && rm -rf /var/lib/apt/lists/*

# Requirements first so this layer is cached. requirements/*.txt start with "-r ../requirements.txt",
# which pip resolves relative to each file, so both are copied with the same layout as the repo.
COPY requirements.txt ./requirements.txt
COPY requirements/ ./requirements/
RUN set -e; args="-r requirements.txt"; \
    for f in requirements/*.txt; do [ -f "$f" ] && args="$args -r $f"; done; \
    pip install --no-cache-dir $args

# Backend code and the committed data it reads at runtime (fixtures, model.json, customers.json,
# data/*.json results). data/*.csv and other local-only files are excluded by .dockerignore.
COPY server/ ./server/
COPY shared/ ./shared/
COPY data/ ./data/

# Runtime files (cases, trust state, local ledger, passkeys, live Twin runs) go to DATA_DIR. Mount a
# Railway volume at /data to keep them across deploys.
ENV DATA_DIR=/data
RUN mkdir -p /data

EXPOSE 8000
# shell form so ${PORT} (set by Railway) expands; exec makes uvicorn PID 1 so it gets SIGTERM on redeploy
CMD exec python -m uvicorn server.main:app --host 0.0.0.0 --port ${PORT:-8000}
