# Performance & Stress Test Report

## 1. OBS Overlay Frame Timing (`qa_frontend_responsive_perf.mjs`)
- **Viewport:** `1920×1080` (`?obs=true`) with 16-team leaderboard & unified solid theme
- **Average Frame Time:** `16.67 ms` (`60 FPS`)
- **Max Frame Time (30-frame window):** `16.80 ms`
- **Optimizations Applied:** `contain: layout style` on `.ov-lb-rows` / `.ov-lb-row`, GPU-only `translate3d` + `opacity` transitions, removal of non-composited `filter` transitions and permanent idle `will-change` across 16 rows, and unmounting `BroadcastBackground` (`active={false}`) when fullscreen scenes are hidden.

## 2. Backend & Socket.IO Burst Load (`qa_full_backend_and_stress.mjs`)
- **10 Sequential/Burst `update_kills` + Duplicate `clientEventId` Deduplication:** `714 ms` total, exact final kill count (`10`), duplicate ignored.
- **30 Concurrent HTTP Reads (`/api/public/standings/:key` + `/api/overlay/:key`):** `58 ms` total wall time, `55 ms` max single-request latency, `100%` HTTP `200`.

## 3. Production Build (`client/npm run build`)
- `vite v5.4.21` built `180` modules in `5.96 s` (`dist/assets/index-*.js`: `314.29 kB` / `101.43 kB` gzip).
