# Performance & Stress Test Report (Reconciled)

## 1. 1080p OBS Overlay Frame Timing
- **Idle Gameplay HUD (`qa_frontend_responsive_perf.mjs`, 30 frames):** `16.67 ms` avg / `16.80 ms` max (`60 FPS`).
- **Active Fullscreen Scene Transitions (`qa_release_candidate_verification.mjs`, 138 frames, headless `--disable-gpu` SwiftShader during Map Intro -> Top 3 -> Gameplay):**
  - `avgFrameMs: 23.4 ms`, `p95FrameMs: 50 ms`, `maxFrameMs: 66.7 ms`, `droppedFramesOver20ms: 46` (expected under software `--disable-gpu` rendering during fullscreen transitions), `heapDeltaMB: +1.39 MB`.
- **30-Minute Sustained Broadcast Soak & Native OBS GPU Profiling:** **NOT TESTED** (short bounded transitions tested; manual OBS Studio soak recommended prior to live major events).

## 2. Backend & Socket.IO Burst Load (`qa_full_backend_and_stress.mjs`)
- **10 Sequential/Burst `update_kills` + Duplicate `clientEventId` Deduplication:** `714 ms` total, exact final kill count (`10`).
- **30 Concurrent HTTP Reads (`/api/public/standings/:key` + `/api/overlay/:key`):** `58 ms` total wall time, `55 ms` max latency, `100%` HTTP `200`.

## 3. Production Build (`client/npm run build`)
- `vite v5.4.21` transformed `187` modules in `7.23 s` (`dist/assets/index-*.js`: `336.89 kB` / `109.19 kB` gzip).
