# Backend API Coverage

| Route Group | Endpoints Covered | Auth & Negative Checks | Status |
|---|---|---|---|
| `/api/health` | `GET /api/health` | Security headers & CORS | **PASS** |
| `/api/auth/*` | `POST /request-access`, `/login`, `/forgot-password`, `/reset-password`, `/reset-password/:token`, `/logout`; `GET /me`; `PUT /change-password` | Rate limiting (429), invalid/expired/reused tokens (400), suspended account recovery blocked, SQLi payloads blocked | **PASS** |
| `/api/admin/*` | `GET /metrics`, `/requests`, `/users`; `POST /grant-access`, `/requests/:id/reject`, `/users/:id/revoke`, `/users/:id/extend` | Organizer blocked (403), Super Admin protection | **PASS** |
| `/api/members/*` | `GET /`, `POST /`, `PUT /:id`, `DELETE /:id` | Cross-tenant isolation, `token_version` bump on password change | **PASS** |
| `/api/org` | `GET /`, `POST /`, `PATCH /` | Auth required (401), magic-byte logo validation | **PASS** |
| `/api/templates/*` | `GET /`, `/:id`, `/preview-backgrounds`; `POST /`, `/preview-backgrounds`; `PATCH /preview-backgrounds/select`; `PUT /:id`; `DELETE /:id`, `/preview-backgrounds/:bgId` | Ownership enforcement, invalid IDs (404), legacy geometry merging | **PASS** |
| `/api/tournaments/*` | `GET /maps/catalog`, `/`, `/:id`, `/:id/hub`, `/:id/match-results/:matchNumber`, `/:id/prediction/status`; `POST /`, `/:id/next-match`, `/:id/reset-points`, `/:id/reopen`, `/:id/prediction/train`; `PUT /:id`, `/:id/match-results/:matchNumber`; `PATCH` toggles; `DELETE /:id` | Missing required fields (400), foreign team IDOR blocked, CR completion lock | **PASS** |
| `/api/overlay/:streamKey` & `/api/public/standings/:streamKey` | `GET /api/overlay/:streamKey`, `GET /api/public/standings/:streamKey` | Read-only (POST rejected), invalid key (404), zero private token/secret exposure | **PASS** |
