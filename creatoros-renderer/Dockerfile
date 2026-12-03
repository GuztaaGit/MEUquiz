FROM node:22-bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends ffmpeg fonts-dejavu-core ca-certificates && rm -rf /var/lib/apt/lists/*
WORKDIR /app/creatoros-renderer
COPY creatoros-renderer/package.json ./
RUN npm install --omit=dev --ignore-scripts
COPY creatoros-renderer/server.js creatoros-renderer/script-contract.js creatoros-renderer/job-runtime.js creatoros-renderer/request-limits.js creatoros-renderer/scene-render.js creatoros-renderer/job-registry.js creatoros-renderer/job-drain.js creatoros-renderer/durable-queue-poller.js creatoros-renderer/render-output-guard.js creatoros-renderer/storage-object-path.js creatoros-renderer/signed-upload-url.js creatoros-renderer/supabase-base-url.js creatoros-renderer/text-normalization.js ./
COPY creatoros/video-renderer.js /app/creatoros/video-renderer.js
ENV PORT=8080
EXPOSE 8080
CMD ["node","server.js"]
