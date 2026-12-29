import React from 'react';
import { Link } from 'react-router-dom';
import { PublicNavbar, PublicFooter } from '../components/PublicChrome';
import './SeoPages.css';

const SeoPageShell = ({ eyebrow, title, lead, breadcrumbs = [], children, relatedLinks = [] }) => (
  <div className="cp-seo-page">
    <PublicNavbar />

    <main className="cp-seo-main">
      <div className="cp-seo-container">
        {breadcrumbs.length > 0 && (
          <nav className="cp-seo-breadcrumbs" aria-label="Breadcrumb">
            {breadcrumbs.map((b, i) => (
              <React.Fragment key={b.path}>
                {i > 0 && <span aria-hidden="true">/</span>}
                {i < breadcrumbs.length - 1 ? (
                  <Link to={b.path}>{b.name}</Link>
                ) : (
                  <span aria-current="page">{b.name}</span>
                )}
              </React.Fragment>
            ))}
          </nav>
        )}

        <header className="cp-seo-hero">
          <span className="cp-seo-eyebrow">{eyebrow}</span>
          <h1>{title}</h1>
          <p className="cp-seo-lead">{lead}</p>
          <div className="cp-seo-hero-actions">
            <Link to="/request-access" className="cp-seo-btn cp-seo-btn-primary">
              Get Started
            </Link>
            <Link to="/guides/obs-setup" className="cp-seo-btn cp-seo-btn-outline">
              Read OBS Setup Guide
            </Link>
          </div>
        </header>

        <div className="cp-seo-content">{children}</div>

        {relatedLinks.length > 0 && (
          <section className="cp-seo-related" aria-labelledby="related-heading">
            <h2 id="related-heading">Related CastPulse Pages</h2>
            <div className="cp-seo-related-grid">
              {relatedLinks.map((item) => (
                <Link key={item.to} to={item.to} className="cp-seo-related-card">
                  <strong>{item.label}</strong>
                  <span>{item.desc}</span>
                </Link>
              ))}
            </div>
          </section>
        )}
      </div>
    </main>

    <PublicFooter />
  </div>
);

export const FreeFireOverlayPage = () => (
  <SeoPageShell
    eyebrow="Free Fire MAX Broadcast Suite"
    title="Free Fire Live Leaderboard & OBS Broadcast Overlay"
    lead="Built for 12-team Free Fire MAX tournaments with real-time OBS leaderboards, player knock and elimination tracking, Booyah animations, and Champion Rush support."
    breadcrumbs={[{ name: 'Home', path: '/' }, { name: 'Free Fire Overlay', path: '/free-fire-overlay' }]}
    relatedLinks={[
      { to: '/features/live-leaderboard', label: 'Live Leaderboard', desc: 'Real-time ranking, player dots, and elimination highlights.' },
      { to: '/features/champion-rush', label: 'Champion Rush', desc: 'Qualification threshold, external crowns, and title rules.' },
      { to: '/guides/obs-setup', label: 'OBS Setup Guide', desc: 'Connect a 1920×1080 Browser Source in minutes.' },
      { to: '/bgmi-overlay', label: 'BGMI Overlay', desc: '16-team BGMI HUD and Top 4 win prediction.' },
    ]}
  >
    <section className="cp-seo-grid">
      <article className="cp-seo-card">
        <h2>12-Team Free Fire MAX HUD</h2>
        <p>
          Configure 12-squad lobbies in a compact 4×3 scoring grid and live OBS leaderboard. Customize placement points (including standard 12-9-8-7 Free Fire presets) and kill point multipliers per tournament.
        </p>
      </article>
      <article className="cp-seo-card">
        <h2>Live Kill &amp; Player-State Tracking</h2>
        <p>
          Track individual squad members across Alive (green), Knocked (yellow), and Eliminated (red) states with 1-click kill counters and automatic team elimination banners.
        </p>
      </article>
      <article className="cp-seo-card">
        <h2>Free Fire Map &amp; Booyah Graphics</h2>
        <p>
          Includes full-screen Map Introductions for Bermuda, Purgatory, Kalahari, Alpine, Nexterra, and Solara, Team Logo and Team Image Introductions, New Kill Leader alerts, and Booyah victory sequences.
        </p>
      </article>
      <article className="cp-seo-card">
        <h2>Champion Rush &amp; Points Tables</h2>
        <p>
          Enable optional Champion Rush thresholds for Free Fire finals, display Game Standings and Overall Standings boards, and share mobile-friendly public standings links.
        </p>
      </article>
    </section>
  </SeoPageShell>
);

export const BgmiOverlayPage = () => (
  <SeoPageShell
    eyebrow="BGMI Esports Production"
    title="BGMI Tournament Overlay & Live Leaderboard"
    lead="Produce 16-team BGMI tournaments (64 players) with live OBS leaderboards, knock/revive/elimination player tracking, Top 4 win prediction, and Chicken Dinner graphics."
    breadcrumbs={[{ name: 'Home', path: '/' }, { name: 'BGMI Overlay', path: '/bgmi-overlay' }]}
    relatedLinks={[
      { to: '/features/live-leaderboard', label: 'Live Leaderboard', desc: '16-team smooth ranking and elimination transitions.' },
      { to: '/tournament-management', label: 'Tournament Management', desc: 'Bulk roster import and crew slot assignments.' },
      { to: '/guides/obs-setup', label: 'OBS Setup Guide', desc: '9-step OBS Studio setup walkthrough.' },
      { to: '/scarfall-overlay', label: 'ScarFall Overlay', desc: '16-team ScarFall 2.0 Battle Royale support.' },
    ]}
  >
    <section className="cp-seo-grid">
      <article className="cp-seo-card">
        <h2>16-Team Format &amp; 10-Point Scoring</h2>
        <p>
          Designed around 16-team BGMI lobbies with fixed slot ordering, customizable 10-6-5-4 placement tables, and instant Socket.IO synchronization across all connected operators and OBS outputs.
        </p>
      </article>
      <article className="cp-seo-card">
        <h2>Knock, Revive &amp; Elimination Tracking</h2>
        <p>
          Operators manage all 64 players directly with fast mouse controls: left-click to eliminate, right-click to knock or revive, updating the live leaderboard and Top 4 Box colors instantly.
        </p>
      </article>
      <article className="cp-seo-card">
        <h2>Top 4 Win Prediction &amp; 9 BGMI Maps</h2>
        <p>
          Displays live winning probabilities totaling 100% inside the Top 4 Squads overlay when 2–4 teams remain, alongside Map Introductions for Erangel, Miramar, Sanhok, Vikendi, Karakin, Taego, Deston, Paramo, and Rondo.
        </p>
      </article>
      <article className="cp-seo-card">
        <h2>Chicken Dinner &amp; Top 3 Podium</h2>
        <p>
          Sequences the final elimination cleanly into a full-screen Winner Winner Chicken Dinner presentation and Top 3 Teams Performance breakdown with uploaded team photographs.
        </p>
      </article>
    </section>
  </SeoPageShell>
);

export const ScarFallOverlayPage = () => (
  <SeoPageShell
    eyebrow="ScarFall 2.0 Broadcast Support"
    title="ScarFall Tournament Overlay & Live Leaderboard"
    lead="Run configurable 16-team ScarFall 2.0 Battle Royale tournaments with Mumbai, Andaman, and Kirok map introductions, live OBS HUDs, and ScarFall Victory graphics."
    breadcrumbs={[{ name: 'Home', path: '/' }, { name: 'ScarFall Overlay', path: '/scarfall-overlay' }]}
    relatedLinks={[
      { to: '/tournament-management', label: 'Tournament Management', desc: 'Configure 16-team rosters and custom points.' },
      { to: '/guides/obs-setup', label: 'OBS Setup Guide', desc: 'Connect CastPulse to OBS Studio.' },
      { to: '/bgmi-overlay', label: 'BGMI Overlay', desc: 'Explore the 16-team Battle Royale engine.' },
      { to: '/free-fire-overlay', label: 'Free Fire Overlay', desc: 'Explore 12-team Free Fire MAX overlays.' },
    ]}
  >
    <section className="cp-seo-grid">
      <article className="cp-seo-card">
        <h2>Verified ScarFall 2.0 Map Catalog</h2>
        <p>
          Supports Battle Royale Map Introductions and Match Ribbon labels for Mumbai, Andaman, and Kirok, plus catalog previews for Goa (8v8 TDM) and Snow Park (4v4 TDM).
        </p>
      </article>
      <article className="cp-seo-card">
        <h2>Configurable 16-Team Tournament Format</h2>
        <p>
          Uses CastPulse’s configurable 16-team, 4-players-per-squad Battle Royale tournament configuration with live kill counters, player lifecycle dots, and optional Champion Rush rules.
        </p>
      </article>
      <article className="cp-seo-card">
        <h2>ScarFall Victory &amp; Team Introductions</h2>
        <p>
          Displays ScarFall-branded victory screens, 16-team Logo Introductions (4×4 grid), and paginated 6-team Image Introductions (6 + 6 + 4) using persistent server-side team media.
        </p>
      </article>
      <article className="cp-seo-card">
        <h2>Independent OBS Browser Source</h2>
        <p>
          Team logos, team photographs, and map visuals load directly in OBS Studio and external browsers without requiring cookies or login sessions from the control desk.
        </p>
      </article>
    </section>
  </SeoPageShell>
);

export const TournamentManagementPage = () => (
  <SeoPageShell
    eyebrow="Organizer Operations"
    title="Esports Tournament Management & Multi-Operator Scoring Desk"
    lead="Configure rosters, import team lists in bulk, match team logos and photographs by filename, customize scoring tables, and coordinate live crew operators."
    breadcrumbs={[{ name: 'Home', path: '/' }, { name: 'Tournament Management', path: '/tournament-management' }]}
    relatedLinks={[
      { to: '/features/live-leaderboard', label: 'Live Leaderboard', desc: 'How live scoring updates the OBS HUD.' },
      { to: '/features/champion-rush', label: 'Champion Rush', desc: 'Threshold-based championship format.' },
      { to: '/guides/obs-setup', label: 'OBS Setup Guide', desc: 'Connect your tournament to OBS Studio.' },
    ]}
  >
    <section className="cp-seo-grid">
      <article className="cp-seo-card">
        <h2>Bulk Team Import &amp; Short Tags</h2>
        <p>
          Paste plain, numbered, or slot-prefixed team lists to populate 12-team or 16-team rosters immediately while preserving exact slot order and generating clean 4-character tags.
        </p>
      </article>
      <article className="cp-seo-card">
        <h2>Automatic Logo &amp; Photo Matching</h2>
        <p>
          Bulk-upload team logos and team photographs matched automatically by filename to persistent server storage so assets remain available across OBS, public standings, and restarts.
        </p>
      </article>
      <article className="cp-seo-card">
        <h2>Custom Points &amp; Match History</h2>
        <p>
          Configure placement points and kill point values, advance through multiple matches with + Next Match, edit historical match tables when authorized, and export or reset standings cleanly.
        </p>
      </article>
      <article className="cp-seo-card">
        <h2>Crew Permissions &amp; Slot Locks</h2>
        <p>
          Assign crew operators specific slot ranges (such as Slots 1–8 and Slots 9–16) and granular permissions for kills, player states, and overlay director controls.
        </p>
      </article>
    </section>
  </SeoPageShell>
);

export const LiveLeaderboardPage = () => (
  <SeoPageShell
    eyebrow="Real-Time Broadcast HUD"
    title="Live Esports Leaderboard & Real-Time Player Status HUD"
    lead="Deliver crisp, solid-themed 12-team and 16-team leaderboards with color-coded player states, smooth rank reordering, elimination highlights, and Champion Rush crowns."
    breadcrumbs={[{ name: 'Home', path: '/' }, { name: 'Live Leaderboard', path: '/features/live-leaderboard' }]}
    relatedLinks={[
      { to: '/features/champion-rush', label: 'Champion Rush', desc: 'External crown and gold highlight rules.' },
      { to: '/free-fire-overlay', label: 'Free Fire Overlay', desc: '12-team Free Fire MAX leaderboard.' },
      { to: '/bgmi-overlay', label: 'BGMI Overlay', desc: '16-team BGMI leaderboard.' },
    ]}
  >
    <section className="cp-seo-grid">
      <article className="cp-seo-card">
        <h2>Individual Player Status Indicators</h2>
        <p>
          Every squad row displays four individual player indicators: Green (#22C55E) for Alive, Yellow (#FACC15) for Knocked, and Red (#EF4444) for Eliminated.
        </p>
      </article>
      <article className="cp-seo-card">
        <h2>Animated Elimination &amp; Rank Transitions</h2>
        <p>
          When a squad is eliminated, its row briefly highlights in red with an ELIMINATED indicator before smoothly animating to its updated placement position without flickering.
        </p>
      </article>
      <article className="cp-seo-card">
        <h2>Unified Broadcast Themes &amp; Template Builder</h2>
        <p>
          Customize position, scale, row spacing, logo size, entrance direction, and solid-color broadcast themes in the 1920×1080 Template Builder.
        </p>
      </article>
      <article className="cp-seo-card">
        <h2>External Champion Rush Crowns</h2>
        <p>
          Qualified squads receive a golden row accent and an external crown icon positioned outside the left or right edge of the leaderboard without shifting column widths.
        </p>
      </article>
    </section>
  </SeoPageShell>
);

export const ChampionRushPage = () => (
  <SeoPageShell
    eyebrow="Championship Rules Engine"
    title="Champion Rush Tournament Format & Live Qualification Tracking"
    lead="Configure an authoritative cumulative points threshold where qualified squads earn a persistent golden crown and must win a subsequent match to become tournament champions."
    breadcrumbs={[{ name: 'Home', path: '/' }, { name: 'Champion Rush', path: '/features/champion-rush' }]}
    relatedLinks={[
      { to: '/features/live-leaderboard', label: 'Live Leaderboard', desc: 'How Champion Rush crowns render live.' },
      { to: '/tournament-management', label: 'Tournament Management', desc: 'Configure thresholds during tournament setup.' },
      { to: '/guides/obs-setup', label: 'OBS Setup Guide', desc: 'Broadcast Champion Rush events in OBS.' },
    ]}
  >
    <section className="cp-seo-grid">
      <article className="cp-seo-card">
        <h2>Configurable Qualification Threshold</h2>
        <p>
          Toggle Champion Rush ON during tournament creation and set your target cumulative points threshold. Teams reaching or exceeding that total qualify automatically.
        </p>
      </article>
      <article className="cp-seo-card">
        <h2>Subsequent-Match Victory Rule</h2>
        <p>
          The match in which a team crosses the threshold grants qualification only. Winning any subsequent match while qualified crowns that team as the Tournament Champion.
        </p>
      </article>
      <article className="cp-seo-card">
        <h2>Persistent Server State &amp; Reset</h2>
        <p>
          Qualification is stored authoritatively on the backend, persists across page refreshes and server restarts, and clears cleanly if an organizer executes a full points reset.
        </p>
      </article>
      <article className="cp-seo-card">
        <h2>Broadcast Crown &amp; Championship Reveal</h2>
        <p>
          Qualified teams display an external golden crown and gold-accented leaderboard row, and a Champion Rush victory triggers the dedicated Championship presentation in OBS.
        </p>
      </article>
    </section>
  </SeoPageShell>
);

export const ObsSetupGuidePage = () => (
  <SeoPageShell
    eyebrow="Step-by-Step Production Guide"
    title="OBS Browser Source Setup Guide for Live Esports Broadcasts"
    lead="Connect CastPulse live leaderboards, team introductions, and match graphics to OBS Studio in nine straightforward steps."
    breadcrumbs={[{ name: 'Home', path: '/' }, { name: 'OBS Setup Guide', path: '/guides/obs-setup' }]}
    relatedLinks={[
      { to: '/tournament-management', label: 'Tournament Management', desc: 'Roster import and scoring setup.' },
      { to: '/free-fire-overlay', label: 'Free Fire Overlay', desc: '12-team Free Fire MAX settings.' },
      { to: '/bgmi-overlay', label: 'BGMI Overlay', desc: '16-team BGMI settings.' },
      { to: '/scarfall-overlay', label: 'ScarFall Overlay', desc: '16-team ScarFall 2.0 settings.' },
    ]}
  >
    <article className="cp-seo-guide-article">
      <h2>9-Step OBS Studio Setup Workflow</h2>
      <ol className="cp-seo-steps">
        <li>
          <strong>Create a tournament:</strong> Open the Dashboard, select Create Tournament, choose Free Fire, BGMI, or ScarFall, and set your placement points, kill point value, and optional Champion Rush threshold.
        </li>
        <li>
          <strong>Add participating teams:</strong> Paste your complete squad list into Bulk Import Team Names to populate all 12 or 16 slots in exact order.
        </li>
        <li>
          <strong>Upload team logos and photographs:</strong> Upload team logos and full squad photographs in bulk; CastPulse matches filenames automatically and stores them persistently on the server.
        </li>
        <li>
          <strong>Select or customize a broadcast template:</strong> Assign a saved Template Builder layout or use the default 1920×1080 broadcast theme.
        </li>
        <li>
          <strong>Copy the OBS link:</strong> Click Copy OBS in the Tournament Hub or Control Panel topbar to copy your unique Browser Source URL.
        </li>
        <li>
          <strong>Add an OBS Browser Source:</strong> In OBS Studio, add a new Browser Source above your gameplay capture and paste the copied URL.
        </li>
        <li>
          <strong>Configure broadcast dimensions:</strong> Set Width to <code>1920</code> and Height to <code>1080</code> (or <code>1280×720</code> scaled to canvas) with a transparent background.
        </li>
        <li>
          <strong>Test live scoring and visibility controls:</strong> In the Control Panel, test Team Logo Intro, Teams Image, Map Intro, Live HUD toggles, and Clean Screen while watching the Program Live preview.
        </li>
        <li>
          <strong>Start the broadcast:</strong> Press Start Match to run the Map Introduction (if enabled), switch to Live HUD when ready, and score kills and player states in real time.
        </li>
      </ol>
    </article>
  </SeoPageShell>
);
