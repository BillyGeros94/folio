# Folio's API on Render (a Docker web service; Dockerfile path: deploy/Dockerfile, build context: the repo root).
# Render checks out the repo through its GitHub connection (works for a private repo too) and builds this image from
# that commit. To release a new version: Manual Deploy -> Deploy latest commit.
# Environment: HF_TOKEN (the read-only token of the data's private Hugging Face dataset), HF_DATASET, GROQ_API_KEY,
# API_SECRET, PORT=7860.
FROM python:3.13-slim

# not root
RUN useradd -m -u 1000 user
USER user
ENV HOME=/home/user PATH=/home/user/.local/bin:$PATH PYTHONUNBUFFERED=1 FOLIO_WARM=1
WORKDIR /home/user/app

COPY --chown=user requirements-api.txt .
RUN pip install --no-cache-dir --user -r requirements-api.txt
COPY --chown=user . .

EXPOSE 7860
CMD ["uvicorn", "api:app", "--host", "0.0.0.0", "--port", "7860", "--workers", "1"]
