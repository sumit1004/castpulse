import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { PublicNavbar, PublicFooter } from '../components/PublicChrome';
import './LandingPage.css';

const INITIAL_DEMO_SQUADS = [
  { id: 'soul', tag: 'SOUL', short: 'SL', name: 'Team Soul', color: '#f59e0b', placementPts: 10, kills: 12, statuses: ['ALIVE', 'ALIVE', 'ALIVE', 'ALIVE'], eliminated: false },
  { id: 'godl', tag: 'GODL', short: 'GL', name: 'GodLike', color: '#8b5cf6', placementPts: 6, kills: 11, statuses: ['ALIVE', 'ALIVE', 'KNOCKED', 'ALIVE'], eliminated: false },
  { id: 'tx', tag: 'TX', short: 'TX', name: 'Team XSpark', color: '#38bdf8', placementPts: 5, kills: 9, statuses: ['ALIVE', 'ELIMINATED', 'ALIVE', 'ALIVE'], eliminated: false },
  { id: 'og', tag: 'OG', short: 'OG', name: 'Orangutan', color: '#f97316', placementPts: 4, kills: 7, statuses: ['ALIVE', 'KNOCKED', 'ELIMINATED', 'ALIVE'], eliminated: false },
];

const DEMO_SCENES = [
  { id: 'live', label: 'Live HUD' },
  { id: 'map_intro', label: 'Map Intro' },
  { id: 'elim', label: 'Elimination' },
  { id: 'victory', label: 'BOOYAH / WWCD' },
  { id: 'top3', label: 'Top 3 Podium' },
];

const SCORING_PRESETS = {
  bgmi: {
    label: 'BGMI 10-PT',
    winLabel: 'WWCD',
    rows: [
      { pos: '#1 (WWCD)', pts: '+10 PTS' },
      { pos: '#2 Place', pts: '+6 PTS' },
      { pos: '#3 Place', pts: '+5 PTS' },
      { pos: 'Each Finish', pts: '+1 PT' },
    ],
  },
  freefire: {
    label: 'FREE FIRE MAX 12-PT',
    winLabel: 'BOOYAH',
    rows: [
      { pos: '#1 (BOOYAH)', pts: '+12 PTS' },
      { pos: '#2 Place', pts: '+9 PTS' },
      { pos: '#3 Place', pts: '+8 PTS' },
      { pos: 'Each Kill', pts: '+1 PT' },
    ],
  },
};

const LandingPage = () => {
  const { hash } = useLocation();
  const heroRef = useRef(null);
  const [heroInView, setHeroInView] = useState(true);
  const [squads, setSquads] = useState(INITIAL_DEMO_SQUADS);
  const [activeScene, setActiveScene] = useState('live');
  const [autoCycleDemo, setAutoCycleDemo] = useState(true);
  const [lastUpdatedId, setLastUpdatedId] = useState(null);
  const [killFeedToast, setKillFeedToast] = useState(null);
  const [elimBanner, setElimBanner] = useState(null);
  const [activePreset, setActivePreset] = useState('bgmi');
  const [copiedUrl, setCopiedUrl] = useState(false);

  const timersRef = useRef([]);

  const registerTimer = (fn, ms) => {
    const id = setTimeout(fn, ms);
    timersRef.current.push(id);
    return id;
  };

  useEffect(() => {
    if (hash) {
      const target = document.getElementById(hash.slice(1));
      if (target) {
        target.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    }
  }, [hash]);

  // Pause hero showcase cycle when hero leaves viewport
  useEffect(() => {
    const node = heroRef.current;
    if (!node || typeof IntersectionObserver === 'undefined') return undefined;
    const obs = new IntersectionObserver(
      ([entry]) => setHeroInView(Boolean(entry?.isIntersecting)),
      { threshold: 0.15 }
    );
    obs.observe(node);
    return () => obs.disconnect();
  }, []);

  // Respect prefers-reduced-motion & pause auto-cycle outside viewport
  useEffect(() => {
    if (!heroInView || !autoCycleDemo) return undefined;
    const reduced =
      typeof window !== 'undefined' &&
      window.matchMedia &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduced) return undefined;

    const timer = setInterval(() => {
      setActiveScene((prev) => {
        const idx = DEMO_SCENES.findIndex((s) => s.id === prev);
        return DEMO_SCENES[(idx + 1) % DEMO_SCENES.length].id;
      });
    }, 4200);
    return () => clearInterval(timer);
  }, [heroInView, autoCycleDemo]);

  useEffect(() => {
    return () => {
      timersRef.current.forEach((t) => clearTimeout(t));
    };
  }, []);

  const rankedSquads = useMemo(() => {
    return [...squads]
      .map((s) => ({
        ...s,
        totalPts: s.placementPts + s.kills,
      }))
      .sort((a, b) => {
        if (b.totalPts !== a.totalPts) return b.totalPts - a.totalPts;
        if (b.kills !== a.kills) return b.kills - a.kills;
        return a.tag.localeCompare(b.tag);
      });
  }, [squads]);

  const handleSelectScene = (sceneId) => {
    setAutoCycleDemo(false);
    setActiveScene(sceneId);
  };

  const handleAddKill = (squadId) => {
    setAutoCycleDemo(false);
    setActiveScene('live');
    let scored = null;
    setSquads((prev) =>
      prev.map((sq) => {
        if (sq.id !== squadId) return sq;
        scored = { ...sq, kills: sq.kills + 1 };
        return scored;
      })
    );
    setLastUpdatedId(squadId);
    registerTimer(() => setLastUpdatedId(null), 550);
    if (scored) {
      setKillFeedToast(`${scored.tag} +1 ELIM (${scored.kills} KILLS)`);
      registerTimer(() => setKillFeedToast(null), 1800);
    }
  };

  const handleToggleEliminate = (squadId) => {
    setAutoCycleDemo(false);
    let target = null;
    let becomingElim = false;
    setSquads((prev) =>
      prev.map((sq) => {
        if (sq.id !== squadId) return sq;
        becomingElim = !sq.eliminated;
        target = { ...sq };
        return {
          ...sq,
          eliminated: becomingElim,
          statuses: becomingElim
            ? ['ELIMINATED', 'ELIMINATED', 'ELIMINATED', 'ELIMINATED']
            : ['ALIVE', 'ALIVE', 'ALIVE', 'ALIVE'],
        };
      })
    );
    if (becomingElim && target) {
      setElimBanner({ tag: target.tag, name: target.name, kills: target.kills });
      setActiveScene('elim');
    } else {
      setElimBanner(null);
      setActiveScene('live');
    }
  };

  const handleResetDemo = () => {
    setAutoCycleDemo(false);
    setElimBanner(null);
    setKillFeedToast(null);
    setLastUpdatedId(null);
    setSquads(INITIAL_DEMO_SQUADS);
    setActiveScene('live');
  };

  const handleCopyPreviewUrl = () => {
    const sampleUrl = `${window.location.origin}/standings/cp-bgmi-finals-2026`;
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(sampleUrl).catch(() => {});
    }
    setCopiedUrl(true);
    registerTimer(() => setCopiedUrl(false), 1800);
  };

  const aliveSquadsCount = squads.filter((s) => !s.eliminated).length;
  const currentPreset = SCORING_PRESETS[activePreset];
  const leader = rankedSquads[0];
  const activeElimDisplay = elimBanner || { tag: 'OG', name: 'Orangutan', kills: 7 };

  return (
    <div className="landing-page">
      <PublicNavbar />

      <main>
      {/* 1. Split-Screen Hero & Broadcast Command Center Demo */}
      <section ref={heroRef} className="cp-hero" aria-labelledby="hero-heading">
        <div className="cp-hero-container">
          {/* Left Column */}
          <div className="cp-hero-left">
            <div className="cp-hero-pills" id="games">
              <span className="cp-pill cp-pill-gold">BGMI</span>
              <span className="cp-pill cp-pill-crimson">FREE FIRE MAX</span>
              <span className="cp-pill cp-pill-neutral">SCARFALL 2.0</span>
              <span className="cp-pill cp-pill-neutral">1080P 60FPS OBS</span>
            </div>

            <h1 id="hero-heading" className="cp-hero-title">
              Esports Tournament Management &amp; Live Broadcast Overlays
            </h1>

            <p className="cp-hero-sub">
              Manage Free Fire, BGMI, and ScarFall tournaments with real-time leaderboards, transparent OBS overlays, Champion Rush tracking, and multi-operator production control.
            </p>

            <div className="cp-hero-ctas">
              <Link to="/request-access" className="cp-btn cp-btn-primary">
                <span>Get Started</span>
                <span aria-hidden="true">→</span>
              </Link>
              <a href="#features" className="cp-btn cp-btn-outline">
                Explore Features
              </a>
            </div>

            <div className="cp-workflow-strip" aria-label="3-Step Production Workflow">
              <div className="cp-workflow-step">
                <span className="cp-wf-num">01</span> Add Roster &amp; Assets
              </div>
              <span className="cp-wf-sep" aria-hidden="true">/</span>
              <div className="cp-workflow-step">
                <span className="cp-wf-num">02</span> Add OBS Source
              </div>
              <span className="cp-wf-sep" aria-hidden="true">/</span>
              <div className="cp-workflow-step">
                <span className="cp-wf-num">03</span> Direct Live Broadcast
              </div>
            </div>
          </div>

          {/* Right Column: Isolated CastPulse Broadcast Command Center Demo */}
          <div className="cp-hero-right">
            <div className="cp-console" aria-label="CastPulse Broadcast Command Center Demonstration">
              <div className="cp-console-topbar">
                <div className="cp-console-title-group">
                  <span className="cp-console-badge">DEMO CONSOLE</span>
                  <span className="cp-console-sub">Isolated Sample Data</span>
                </div>
                <div className="cp-scene-tabs" role="tablist" aria-label="Broadcast Scene Switcher">
                  {DEMO_SCENES.map((sc) => (
                    <button
                      key={sc.id}
                      type="button"
                      role="tab"
                      aria-selected={activeScene === sc.id}
                      className={`cp-scene-tab ${activeScene === sc.id ? 'is-active' : ''}`}
                      onClick={() => handleSelectScene(sc.id)}
                    >
                      {sc.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Broadcast Output Preview Viewport */}
              <div className="cp-output-viewport">
                <div className="cp-output-meta-bar">
                  <span className="cp-output-scene-lbl">
                    SCENE: <strong>{DEMO_SCENES.find((s) => s.id === activeScene)?.label.toUpperCase()}</strong>
                  </span>
                  <span className="cp-output-alive">{aliveSquadsCount}/4 SQUADS ALIVE</span>
                </div>

                <div className="cp-output-stage">
                  {activeScene === 'live' && (
                    <div className="cp-stage-live">
                      <div className="cp-stage-left-hud">
                        <div className="cp-demo-ribbon">
                          <span className="cp-demo-ribbon-game">GAME 01</span>
                          <span className="cp-demo-ribbon-map">ERANGEL</span>
                        </div>
                        {killFeedToast && (
                          <div className="cp-demo-kill-pill" role="status">
                            {killFeedToast}
                          </div>
                        )}
                      </div>

                      <div className="cp-demo-lb">
                        <div className="cp-demo-lb-head">
                          <span>GAME STANDINGS</span>
                          <span>ELIMS · PTS</span>
                        </div>
                        {rankedSquads.map((sq, idx) => (
                          <div
                            key={sq.id}
                            className={`cp-demo-lb-row ${sq.eliminated ? 'is-dead' : ''} ${idx === 0 ? 'is-first' : ''} ${lastUpdatedId === sq.id ? 'is-updated' : ''}`}
                          >
                            <span className="cp-demo-rank">#{idx + 1}</span>
                            <span className="cp-demo-swatch" style={{ background: sq.color }} aria-hidden="true" />
                            <span className="cp-demo-tag">{sq.tag}</span>
                            <span className="cp-demo-pips" aria-label={`Player statuses for ${sq.tag}`}>
                              {sq.statuses.map((st, i) => (
                                <span key={i} className={`cp-demo-pip is-${st.toLowerCase()}`} />
                              ))}
                            </span>
                            <span className="cp-demo-pts">
                              {sq.kills}K · <strong>{sq.totalPts}</strong>
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {activeScene === 'map_intro' && (
                    <div className="cp-stage-fullscreen is-map">
                      <span className="cp-fs-kicker">GAME 01 • BGMI</span>
                      <div className="cp-fs-map-frame">
                        <img src="/map/bgmi/erangel.webp" alt="Erangel Tactical Map" className="cp-fs-map-img" />
                      </div>
                      <span className="cp-fs-title">ERANGEL</span>
                    </div>
                  )}

                  {activeScene === 'elim' && (
                    <div className="cp-stage-elim">
                      <div className="cp-elim-card">
                        <span className="cp-elim-badge">TEAM ELIMINATED</span>
                        <div className="cp-elim-name">{activeElimDisplay.name.toUpperCase()}</div>
                        <div className="cp-elim-stats">
                          {activeElimDisplay.kills} ELIMS • #{aliveSquadsCount + 1} PLACE
                        </div>
                      </div>
                    </div>
                  )}

                  {activeScene === 'victory' && (
                    <div className="cp-stage-fullscreen is-victory">
                      <span className="cp-fs-kicker">MATCH 01 CHAMPION</span>
                      <div className="cp-fs-victory-title">BOOYAH! / WWCD</div>
                      <div className="cp-fs-victory-team">
                        {leader?.name.toUpperCase()} [{leader?.tag}]
                      </div>
                      <div className="cp-fs-victory-stats">
                        {leader?.kills} ELIMS • {leader?.totalPts} MATCH PTS
                      </div>
                    </div>
                  )}

                  {activeScene === 'top3' && (
                    <div className="cp-stage-fullscreen is-top3">
                      <span className="cp-fs-kicker">TOP 3 TEAMS PERFORMANCE</span>
                      <div className="cp-demo-podium">
                        {rankedSquads.slice(0, 3).map((sq, idx) => (
                          <div key={sq.id} className={`cp-demo-podium-card is-rank-${idx + 1}`}>
                            <span className="cp-dp-rank">#{idx + 1}</span>
                            <span className="cp-dp-tag">{sq.tag}</span>
                            <span className="cp-dp-pts">{sq.totalPts} PTS</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              </div>

              {/* Compact Operator & Director Strip */}
              <div className="cp-console-controls">
                <div className="cp-console-squads">
                  {squads.map((sq) => (
                    <div key={sq.id} className="cp-ctrl-chip">
                      <span className="cp-ctrl-tag">{sq.tag}</span>
                      <button
                        type="button"
                        className="cp-ctrl-btn"
                        onClick={() => handleAddKill(sq.id)}
                        disabled={sq.eliminated}
                        aria-label={`Add 1 kill for ${sq.tag}`}
                      >
                        +1
                      </button>
                      <button
                        type="button"
                        className={`cp-ctrl-btn ${sq.eliminated ? 'is-revive' : 'is-elim'}`}
                        onClick={() => handleToggleEliminate(sq.id)}
                        aria-label={sq.eliminated ? `Restore ${sq.tag}` : `Eliminate ${sq.tag}`}
                      >
                        {sq.eliminated ? 'REV' : 'ELIM'}
                      </button>
                    </div>
                  ))}
                </div>
                <button type="button" className="cp-ctrl-reset" onClick={handleResetDemo}>
                  Reset Demo
                </button>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Section 1: 3-Step Workflow */}
      <section id="how-it-works" className="cp-section cp-section-alt" aria-labelledby="how-heading">
        <div className="cp-container">
          <div className="cp-section-head">
            <span className="cp-eyebrow">Production Workflow</span>
            <h2 id="how-heading" className="cp-section-title">Built for Live Broadcast Desks</h2>
            <p className="cp-section-sub">
              No fragile OCR bots or game API dependencies—operate multi-operator scoring and OBS scenes from one synchronized console.
            </p>
          </div>

          <div className="cp-steps-grid">
            <article className="cp-card">
              <div className="cp-card-top">
                <span className="cp-step-badge">01</span>
                <span className="cp-card-meta">Template Studio</span>
              </div>
              <h3>Design &amp; Time Every Graphic</h3>
              <p>
                Choose from 5 unified broadcast themes, configure 4 animated stage environments, and set exact entry, visible, and exit durations per graphic.
              </p>
            </article>

            <article className="cp-card">
              <div className="cp-card-top">
                <span className="cp-step-badge">02</span>
                <span className="cp-card-meta">OBS / vMix Source</span>
              </div>
              <h3>Add One 1080p Browser Source</h3>
              <p>
                Paste your tournament’s transparent OBS URL once. HUD panels stay crisp while fullscreen intros, victory, and Top 3 podiums render cleanly.
              </p>
            </article>

            <article className="cp-card">
              <div className="cp-card-top">
                <span className="cp-step-badge">03</span>
                <span className="cp-card-meta">Live Crew Sync</span>
              </div>
              <h3>Score &amp; Direct in Real Time</h3>
              <p>
                Assign scoring slots across crew members while the broadcast director triggers Map Intro, Winner Stats, Top 3 Podium, and Overall Standings live.
              </p>
            </article>
          </div>
        </div>
      </section>

      {/* Section 2: Core Broadcast Capabilities */}
      <section id="features" className="cp-section" aria-labelledby="cap-heading">
        <div className="cp-container">
          <div className="cp-section-head">
            <span className="cp-eyebrow">Platform Capabilities</span>
            <h2 id="cap-heading" className="cp-section-title">Everything Required for Championship Production</h2>
          </div>

          <div className="cp-cap-grid">
            <article className="cp-card cp-cap-wide">
              <div className="cp-cap-copy">
                <span className="cp-card-meta">Live Graphics &amp; Director Controls</span>
                <h3>Independent Playback &amp; Trigger Modes</h3>
                <p>
                  Run Map Introduction, BOOYAH / Chicken Dinner, Winner Statistics, Top 3 Podium, and Overall Standings automatically, manually, or with hybrid director override.
                </p>
              </div>
              <div className="cp-mock-panel" aria-hidden="true">
                <div className="cp-mock-row is-head">
                  <span>DIRECTOR PLAYBACK</span>
                  <span>MANUAL + AUTO</span>
                </div>
                <div className="cp-mock-row">
                  <span>Map Introduction</span>
                  <strong>8s · Tactical Grid</strong>
                </div>
                <div className="cp-mock-row">
                  <span>BOOYAH / WWCD</span>
                  <strong>10s · Fullscreen</strong>
                </div>
                <div className="cp-mock-row">
                  <span>Top 3 Performance</span>
                  <strong>12s · Podium</strong>
                </div>
              </div>
            </article>

            <article className="cp-card">
              <div className="cp-cap-copy">
                <span className="cp-card-meta">Scoring Engine</span>
                <h3>BGMI &amp; Free Fire MAX Presets</h3>
                <p>
                  Built-in Champion Rush support, custom kill point multipliers, and placement matrices with instant tie-breaking.
                </p>
              </div>
              <div className="cp-mock-panel">
                <div className="cp-preset-tabs" role="tablist" aria-label="Game Scoring Presets">
                  <button
                    type="button"
                    role="tab"
                    aria-selected={activePreset === 'bgmi'}
                    className={`cp-preset-tab ${activePreset === 'bgmi' ? 'is-active' : ''}`}
                    onClick={() => setActivePreset('bgmi')}
                  >
                    BGMI 10-PT
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={activePreset === 'freefire'}
                    className={`cp-preset-tab ${activePreset === 'freefire' ? 'is-active' : ''}`}
                    onClick={() => setActivePreset('freefire')}
                  >
                    FF MAX 12-PT
                  </button>
                </div>
                <div className="cp-preset-table">
                  {currentPreset.rows.map((r) => (
                    <div key={r.pos} className="cp-preset-row">
                      <span>{r.pos}</span>
                      <strong>{r.pts}</strong>
                    </div>
                  ))}
                </div>
              </div>
            </article>

            <article className="cp-card">
              <div className="cp-cap-copy">
                <span className="cp-card-meta">Multi-Operator Crew</span>
                <h3>Role-Based Slot Control</h3>
                <p>
                  Keep scoring fast with direct left/right-click player status tracking (Alive, Knocked, Eliminated) and slot-range assignments.
                </p>
              </div>
              <div className="cp-mock-panel" aria-hidden="true">
                <div className="cp-mock-row">
                  <span>Scorer A (Slots 1–8)</span>
                  <strong>Kills · Players</strong>
                </div>
                <div className="cp-mock-row">
                  <span>Scorer B (Slots 9–16)</span>
                  <strong>Kills · Players</strong>
                </div>
                <div className="cp-mock-row">
                  <span>Broadcast Director</span>
                  <strong>HUD · Scenes</strong>
                </div>
              </div>
            </article>

            <article className="cp-card cp-cap-wide">
              <div className="cp-cap-copy">
                <span className="cp-card-meta">Public Spectator Experience</span>
                <h3>Live Mobile-First Public Standings</h3>
                <p>
                  Share one clean tournament link with captains and fans for live overall rankings, Top 3 podiums, and match-by-match breakdowns on any screen.
                </p>
              </div>
              <div className="cp-mock-url">
                <div className="cp-url-bar">
                  <code>/standings/cp-bgmi-finals-2026</code>
                </div>
                <button
                  type="button"
                  className={`cp-copy-btn ${copiedUrl ? 'is-copied' : ''}`}
                  onClick={handleCopyPreviewUrl}
                >
                  {copiedUrl ? 'Copied Sample URL' : 'Copy Link'}
                </button>
              </div>
            </article>
          </div>
        </div>
      </section>

      {/* Section 3: Final Conversion Banner */}
      <section className="cp-section cp-section-alt" aria-labelledby="cta-heading">
        <div className="cp-container">
          <div className="cp-final-banner">
            <div className="cp-banner-copy">
              <span className="cp-eyebrow">Studio Access</span>
              <h2 id="cta-heading">Ready to Upgrade Your Tournament Broadcast?</h2>
              <p>
                Request organizer access or sign in to your CastPulse Control Desk to configure your next tournament.
              </p>
            </div>
            <div className="cp-banner-actions">
              <Link to="/request-access" className="cp-btn cp-btn-primary">
                Get Started
              </Link>
              <Link to="/login" className="cp-btn cp-btn-outline">
                Sign In
              </Link>
            </div>
          </div>

          <nav className="cp-seo-hub-links" aria-label="Explore CastPulse Overlay Solutions">
            <Link to="/free-fire-overlay">Free Fire Overlay</Link>
            <Link to="/bgmi-overlay">BGMI Overlay</Link>
            <Link to="/scarfall-overlay">ScarFall Overlay</Link>
            <Link to="/tournament-management">Tournament Management</Link>
            <Link to="/features/live-leaderboard">Live Leaderboard</Link>
            <Link to="/features/champion-rush">Champion Rush</Link>
            <Link to="/guides/obs-setup">OBS Setup Guide</Link>
          </nav>
        </div>
      </section>
      </main>

      <PublicFooter />
    </div>
  );
};

export default LandingPage;
