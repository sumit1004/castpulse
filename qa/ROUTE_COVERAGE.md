# Frontend Route Coverage

| Route | Access | Tested Viewports | Result |
|---|---|---|---|
| `/` | Public | `1440×900`, `390×844`, `320×568` | **PASS** |
| `/terms`, `/privacy`, `/refund-policy`, `/obs-guide` | Public | `1440×900`, `390×844`, `320×568` | **PASS** |
| `/login`, `/request-access`, `/register` (redirect) | Public | `1440×900`, `390×844`, `320×568` | **PASS** |
| `/forgot-password`, `/reset-password`, `/reset-password/:token` | Public | `1440×900`, `1280×800`, `390×844`, `320×568` | **PASS** |
| `/standings/:streamKey` | Public | `1440×900`, `1280×900`, `390×844`, `320×568` | **PASS** |
| `/overlay/:streamKey`, `/overlay/live/:streamKey`, `/overlay/standings/:streamKey` | Public OBS | `1920×1080`, `1280×720` | **PASS** |
| `/dashboard`, `/dashboard/settings`, `/dashboard/org` (redirect) | Protected | `1440×900` | **PASS** |
| `/dashboard/templates`, `/dashboard/templates/new` | Organizer/Admin | `1440×900` | **PASS** |
| `/dashboard/tournaments`, `/dashboard/tournaments/new`, `/dashboard/tournaments/:id` | Protected | `1440×900` | **PASS** |
| `/dashboard/tournaments/:id/control`, `/control/:id` | Protected | `1440×900` | **PASS** |
| `/admin` | Super Admin | `1440×900` | **PASS** |
| `*` (404 NotFound) | Public | `1440×900` | **PASS** |
