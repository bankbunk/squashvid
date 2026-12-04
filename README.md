# Squash — Cloud Video Compressor

Private cloud video compression workstation powered by **Cloudflare Pages + D1** (GUI, instant edge pre-flight, encrypted dispatch, webhook receiver), **GitHub Actions** (multi-source downloading, conditional runner disk cleanup, FFmpeg encoding), and **Bunkr** (zero-extra-disk chunked streaming upload & album management).

## Architecture
- **`web/`** — Vite + React + TypeScript dark studio UI. Every setting, active preset, and custom preset auto-syncs to Cloudflare D1.
- **`functions/`** — Cloudflare Pages Functions (`/api/*`) with 400-day auto-renewing sliding `HttpOnly` cookie auth, instant free URL/file-host/HLS/`.torrent` pre-flight checks, AES-256-GCM payload encryption, HMAC-SHA256 webhooks, and Bunkr proxy.
- **`runner/`** — Headless Python engine (`aria2c`, `yt-dlp`, `gdown`, `curl_cffi`, `7z`, `ffmpeg`/`ffprobe`, streaming 50 MB chunked Bunkr uploader, conditional disk cleaner, 8s mid-video sample estimator, and private GitHub Release fallback).
- **`.github/workflows/`** — `compress.yml` (single-job `strategy.matrix` batching + cached BtbN static FFmpeg) and `inspect.yml` (fast 2-step magnet/playlist metadata lookup with 0 idle runner minutes).

## Local Development & Redeploy
1. Keep credentials in local `.env` (never committed; see `.env.example`).
2. `npm install`
3. `npm run build`
4. Deploy frontend + Functions locally via Wrangler (`CLOUDFLARE_EMAIL` + `CLOUDFLARE_API_KEY` or `CLOUDFLARE_API_TOKEN`).
