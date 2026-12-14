FROM python:3.12-slim
WORKDIR /app
# Libraries the audio and WebRTC packages load at run time.
RUN apt-get update && apt-get install -y --no-install-recommends libgl1 libglib2.0-0 && rm -rf /var/lib/apt/lists/*
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY *.py ./
COPY providers ./providers
COPY agent ./agent
RUN useradd --create-home app && mkdir /data && chown app /data
USER app
ENV VOICE_HOST=0.0.0.0 VOICE_DATA=/data PYTHONUNBUFFERED=1
# Fails the build now, not at the first call, if something cannot be imported.
# Elsewhere than /data, or this service's name would be built into the image and shared by every container.
RUN VOICE_DATA=/tmp/import-check python -c "import live"
VOLUME /data
EXPOSE 8766
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s CMD python -c "import os,urllib.request; urllib.request.urlopen(f\"http://{os.environ['VOICE_HOST'].replace('0.0.0.0','127.0.0.1')}:8766/health\", timeout=3)"
CMD ["python", "live.py"]
