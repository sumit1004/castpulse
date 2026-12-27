# Responsive & Cross-Viewport Report

## Tested Viewports (`qa_frontend_responsive_perf.mjs` & `verify_public_v50.mjs`)
| Viewport | Pages Tested | Horizontal Overflow | Broken Images | Console Errors | Status |
|---|---|---:|---:|---:|---|
| `1920×1080` | OBS Overlay (`?obs=true`), Live HUD, Standings, Map Intro, Top 3 Podium | `0` | `0` | `0` | **PASS** |
| `1440×900` | Landing Page, Legal/OBS Guide, Auth Pages, Dashboard, Settings, Template Builder, Tournaments, Hub, Control Panel, Admin | `0` | `0` | `0` | **PASS** |
| `1280×720` | Live HUD & OBS Output | `0` | `0` | `0` | **PASS** |
| `390×844` | Landing Page (+ mobile drawer), Public Standings (+ expandable rows), Auth & Recovery | `0` | `0` | `0` | **PASS** |
| `320×568` | All 10 Public Routes + Public Standings | `0` | `0` | `0` | **PASS** |

- **Browser Engines:** Verified on Chromium headless (`Chrome`). Firefox, WebKit/Safari, and native OBS Studio desktop binary remain `NOT TESTED` in this environment.
