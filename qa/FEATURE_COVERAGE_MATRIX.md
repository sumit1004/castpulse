# Feature Coverage Matrix

| Feature Area | Sub-Features Verified | Status |
|---|---|---|
| Public Landing & Navigation | Hero, Broadcast Command Center demo, mobile drawer, zero glow/blur, legal & OBS guide pages | **PASS** |
| Authentication & Recovery | Login, logout, Request Access, Forgot Password (SMTP), Reset Password (single-use SHA-256), token revocation | **PASS** |
| SMTP Email System | Nodemailer singleton (`smtp.gmail.com:587` STARTTLS verified), HTML + text templates, error classification, zero Resend | **PASS** |
| Role-Based Access Control | `super_admin`, `organizer`, `crew_member` permissions, slot-range enforcement, IDOR & cross-tenant isolation | **PASS** |
| Tournament Lifecycle | Create/edit/delete, BGMI/Free Fire MAX/Custom lobbies, bulk roster & asset matching, Next Match, Reopen, Reset Points | **PASS** |
| Scoring & Champion Rush | Kill point multipliers, placement matrix, CR threshold activation, same-match restriction, subsequent-match crown | **PASS** |
| Player Lifecycle | `ALIVE`, `KNOCKED`, `ELIMINATED`, direct mouse controls, team ELIM/REVIVE, shared color indicators | **PASS** |
| Broadcast Graphics & Timing | 12 graphics configurable (`auto`, `manual`, `manual_auto`), `BroadcastBackground` (4 styles), Director Controls | **PASS** |
| Extra Graphics | Per-scene targeting (`gameplay`, `map_intro`, `victory`, `winner_stats`, `top3`, `overall_standings`, `all`), anchors | **PASS** |
| OBS Overlay & Public Standings | 1080p/720p transparency, Top 3 podium, 12/16-team 2-column standings, live Socket.IO sync, mobile expandable rows | **PASS** |
| Native OBS Studio Binary / Firefox / WebKit | Simulated via headless Chromium 1080p/720p; native OBS binary & non-Chromium engines not installed | **NOT TESTED** |
