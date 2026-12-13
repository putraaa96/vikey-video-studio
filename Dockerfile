# Image APLIKASI (satu image untuk api, agent-worker, render-worker).
#
# Hanya menambahkan kode + dependensi npm di atas image dasar `vikey-base:1`
# (docker/Dockerfile.base): tanpa unduhan sistem/model/Piper, jadi deploy harian
# cepat dan tidak bergantung pada internet selain registry npm (cache lapisan
# npm tetap dipakai selama package.json tidak berubah).
#
# Dibangun lewat `npm run deploy` (scripts/deploy.mjs) yang memastikan image dasar ada.
ARG BASE_IMAGE=vikey-base:1
FROM ${BASE_IMAGE}

WORKDIR /app

# Dependensi npm dulu (lapisan ter-cache selama lockfile sama).
COPY package.json package-lock.json* ./
RUN npm install
COPY remotion/package.json remotion/package-lock.json ./remotion/
RUN cd remotion && npm ci --no-audit --no-fund

# edge-tts dipatok di lapisan aplikasi (bukan hanya di image dasar): Microsoft menolak (403) versi lama
# begitu Sec-MS-GEC-Version berganti, jadi versi ini perlu dinaikkan cepat tanpa membangun ulang vikey-base.
# Samakan dengan docker/Dockerfile.base.
RUN /opt/whisper/venv/bin/pip install --no-cache-dir edge-tts==7.3.1

# Skrip bantu Python (berubah lebih sering dari alat dasar, jadi di lapisan aplikasi).
COPY video/timeline/whisper/transcribe.py /opt/whisper/transcribe.py
COPY video/voice-engine/edge_say.py /opt/edge/edge_say.py

COPY . .

RUN npx prisma generate
RUN npm run build
RUN mkdir -p dist/config && cp -R config/. dist/config/
RUN mkdir -p /app/storage

# Identitas build: dipakai deploy script untuk memverifikasi container yang berjalan = image baru.
ARG BUILD_ID=dev
ENV BUILD_ID=${BUILD_ID}

EXPOSE 8080

# tini = PID 1 yang meneruskan sinyal (docker stop cepat, tanpa proses zombie).
ENTRYPOINT ["/usr/bin/tini", "--"]
CMD ["node", "dist/apps/api/src/server.js"]
