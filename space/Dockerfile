# Folio's API on a Hugging Face Space (Docker SDK). The Space holds this file and a README; the code comes from the
# public GitHub repo at FOLIO_REF, so the Space runs exactly what GitHub has. To release a new version: put the
# commit's hash in FOLIO_REF and commit this file to the Space (it rebuilds).
# Space secrets: HF_TOKEN (the read-only dataset token), HF_DATASET, GROQ_API_KEY, API_SECRET.
FROM python:3.13-slim

RUN apt-get update && apt-get install -y --no-install-recommends git ca-certificates \
    && rm -rf /var/lib/apt/lists/*

# Spaces run the container as user 1000
RUN useradd -m -u 1000 user
USER user
ENV HOME=/home/user PATH=/home/user/.local/bin:$PATH PYTHONUNBUFFERED=1 FOLIO_WARM=1
WORKDIR /home/user

ARG FOLIO_REF=main
RUN git clone --filter=blob:none https://github.com/BillyGeros94/folio.git app \
    && git -C app checkout "$FOLIO_REF"
WORKDIR /home/user/app
RUN pip install --no-cache-dir --user -r requirements-api.txt

EXPOSE 7860
CMD ["uvicorn", "api:app", "--host", "0.0.0.0", "--port", "7860", "--workers", "1"]
