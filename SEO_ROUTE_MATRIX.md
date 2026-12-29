# CastPulse — SEO Route Matrix

Canonical Origin: `https://castpulse.online`

| Route | Title | Canonical URL | Robots / Header | In `sitemap.xml` |
|---|---|---|---|---|
| `/` | `CastPulse – Esports Tournament & OBS Overlay Software` | `https://castpulse.online/` | `index, follow` | Yes (`1.0`) |
| `/free-fire-overlay` | `Free Fire Live Leaderboard & OBS Overlay \| CastPulse` | `https://castpulse.online/free-fire-overlay` | `index, follow` | Yes (`0.9`) |
| `/bgmi-overlay` | `BGMI Tournament Overlay & Live Leaderboard \| CastPulse` | `https://castpulse.online/bgmi-overlay` | `index, follow` | Yes (`0.9`) |
| `/scarfall-overlay` | `ScarFall Tournament Overlay & Live Leaderboard \| CastPulse` | `https://castpulse.online/scarfall-overlay` | `index, follow` | Yes (`0.9`) |
| `/tournament-management` | `Esports Tournament Management & Live Scoring Desk \| CastPulse` | `https://castpulse.online/tournament-management` | `index, follow` | Yes (`0.85`) |
| `/features/live-leaderboard` | `Live Esports Leaderboard & Player Status Overlay \| CastPulse` | `https://castpulse.online/features/live-leaderboard` | `index, follow` | Yes (`0.85`) |
| `/features/champion-rush` | `Champion Rush Tournament Format & Broadcast Graphics \| CastPulse` | `https://castpulse.online/features/champion-rush` | `index, follow` | Yes (`0.85`) |
| `/guides/obs-setup` | `OBS Browser Source Setup Guide for Esports Overlays \| CastPulse` | `https://castpulse.online/guides/obs-setup` | `index, follow` | Yes (`0.85`) |
| `/obs-guide` | *(301 Redirect)* | `https://castpulse.online/guides/obs-setup` | `301 Moved Permanently` | No |
| `/terms` | `Terms & Conditions \| CastPulse` | `https://castpulse.online/terms` | `index, follow` | Yes (`0.3`) |
| `/privacy` | `Privacy Policy \| CastPulse` | `https://castpulse.online/privacy` | `index, follow` | Yes (`0.3`) |
| `/refund-policy` | `Access & Refund Policy \| CastPulse` | `https://castpulse.online/refund-policy` | `index, follow` | Yes (`0.3`) |
| `/login` | `Sign In \| CastPulse` | `https://castpulse.online/login` | `noindex, nofollow` | No |
| `/request-access` | `Request Studio Access \| CastPulse` | `https://castpulse.online/request-access` | `noindex, nofollow` | No |
| `/register` | *(Redirects to `/request-access`)* | `https://castpulse.online/request-access` | `noindex, nofollow` | No |
| `/forgot-password` | `Forgot Password \| CastPulse` | `https://castpulse.online/forgot-password` | `noindex, nofollow` | No |
| `/reset-password/*` | `Reset Password \| CastPulse` | `https://castpulse.online/reset-password` | `noindex, nofollow` | No |
| `/standings/:streamKey` | `Live Tournament Standings \| CastPulse` | `https://castpulse.online/standings/:streamKey` | `noindex, nofollow` | No |
| `/overlay/*` | `OBS Broadcast Overlay \| CastPulse` | `https://castpulse.online/overlay/*` | `noindex, nofollow` | No |
| `/dashboard/*`, `/control/*`, `/admin` | Protected App Routes | N/A | `noindex, nofollow` | No |
| `/api/*` | API Endpoints | N/A | `X-Robots-Tag: noindex, nofollow` | No |
| Unknown URLs (`*`) | `Page Not Found \| CastPulse` | `https://castpulse.online/` | HTTP `404` + `noindex, nofollow` | No |
