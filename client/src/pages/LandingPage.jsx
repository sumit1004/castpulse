import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { PublicNavbar, PublicFooter } from '../components/PublicChrome';
import './LandingPage.css';

const INITIAL_DEMO_SQUADS = [
  { id: 'soul', tag: 'SOUL', short: 'SL', name: 'Team Soul', color: '#f59e0b', placementPts: 10, kills: 12, aliveCount: 4, eliminated: false },
  { id: 'godl', tag: 'GODL', short: 'GL', name: 'GodLike', color: '#8b5cf6', placementPts: 6, kills: 11, aliveCount: 4, eliminated: false },
  { id: 'tx', tag: 'TX', short: 'TX', name: 'Team XSpark', color: '#38bdf8', placementPts: 5, kills: 9, aliveCount: 3, eliminated: false },
  { id: 'og', tag: 'OG', short: 'OG', name: 'Orangutan', color: '#f97316', placementPts: 4, kills: 7, aliveCount: 2, eliminated: false },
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
  const [squads, setSquads] = useState(INITIAL_DEMO_SQUADS);
  const [syncSeq, setSyncSeq] = useState(0);
  const [lastUpdatedId, setLastUpdatedId] = useState(null);
  const [killFeedToast, setKillFeedToast] = useState(null);
  const [elimBanner, setElimBanner] = useState(null);
  const [booyahBanner, setBooyahBanner] = useState(null);
  const [activePreset, setActivePreset] = useState('bgmi');
  const [copiedUrl, setCopiedUrl] = useState(false);

  const elimTimerRef = useRef(null);
  const booyahTimerRef = useRef(null);
  const killFeedTimerRef = useRef(null);
  const copyTimerRef = useRef(null);
  const pulseTimerRef = useRef(null);

  useEffect(() => {
    if (hash) {
      const target = document.getElementById(hash.slice(1));
      if (target) {
        target.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    }
  }, [hash]);

  // Progressive scroll reveals below the fold (once-only, respects reduced motion cleanly in CSS)
  useEffect(() => {
    const nodes = document.querySelectorAll('.cp-reveal');
    if (!nodes.length) return undefined;

    if (typeof IntersectionObserver === 'undefined') {
      nodes.forEach((el) => el.classList.add('is-visible'));
      return undefined;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            entry.target.classList.add('is-visible');
            observer.unobserve(entry.target);
          }
        });
      },
      { threshold: 0.14, rootMargin: '0px 0px -30px 0px' }
    );

    nodes.forEach((el) => observer.observe(el));
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    return () => {
      if (elimTimerRef.current) clearTimeout(elimTimerRef.current);
      if (booyahTimerRef.current) clearTimeout(booyahTimerRef.current);
      if (killFeedTimerRef.current) clearTimeout(killFeedTimerRef.current);
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
      if (pulseTimerRef.current) clearTimeout(pulseTimerRef.current);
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

  const fireSyncFeedback = (squadId) => {
    setSyncSeq((n) => n + 1);
    setLastUpdatedId(squadId);
    if (pulseTimerRef.current) clearTimeout(pulseTimerRef.current);
    pulseTimerRef.current = setTimeout(() => {
      setLastUpdatedId(null);
    }, 650);
  };

  const handleAddKill = (squadId) => {
    let scoredSquad = null;
    setSquads((prev) =>
      prev.map((sq) => {
        if (sq.id !== squadId) return sq;
        scoredSquad = { ...sq, kills: sq.kills + 1 };
        return scoredSquad;
      })
    );
    fireSyncFeedback(squadId);

    if (scoredSquad) {
      if (killFeedTimerRef.current) clearTimeout(killFeedTimerRef.current);
      setKillFeedToast(`${scoredSquad.tag} +1 ELIM (${scoredSquad.kills} TOTAL)`);
      killFeedTimerRef.current = setTimeout(() => {
        setKillFeedToast(null);
      }, 1700);
    }
  };

  const handleToggleEliminate = (squadId) => {
    let targetSquad = null;
    let becomingEliminated = false;

    setSquads((prev) =>
      prev.map((sq) => {
        if (sq.id !== squadId) return sq;
        becomingEliminated = !sq.eliminated;
        targetSquad = { ...sq, totalPts: sq.placementPts + sq.kills };
        return {
          ...sq,
          eliminated: becomingEliminated,
          aliveCount: becomingEliminated ? 0 : 4,
        };
      })
    );
    fireSyncFeedback(squadId);

    if (elimTimerRef.current) clearTimeout(elimTimerRef.current);
    if (becomingEliminated && targetSquad) {
      setBooyahBanner(null);
      setKillFeedToast(null);
      setElimBanner({
        tag: targetSquad.tag,
        name: targetSquad.name,
        kills: targetSquad.kills,
      });
      elimTimerRef.current = setTimeout(() => {
        setElimBanner(null);
      }, 2800);
    } else {
      setElimBanner(null);
    }
  };

  const handleTriggerBooyah = () => {
    if (booyahTimerRef.current) clearTimeout(booyahTimerRef.current);
    setElimBanner(null);
    setKillFeedToast(null);
    const leader = rankedSquads[0];
    fireSyncFeedback(leader?.id || 'soul');
    setBooyahBanner({
      tag: leader?.tag || 'SOUL',
      name: leader?.name || 'Team Soul',
      kills: leader?.kills ?? 12,
      totalPts: leader?.totalPts ?? 22,
    });
    booyahTimerRef.current = setTimeout(() => {
      setBooyahBanner(null);
    }, 3600);
  };

  const handleResetDemo = () => {
    if (elimTimerRef.current) clearTimeout(elimTimerRef.current);
    if (booyahTimerRef.current) clearTimeout(booyahTimerRef.current);
    if (killFeedTimerRef.current) clearTimeout(killFeedTimerRef.current);
    if (pulseTimerRef.current) clearTimeout(pulseTimerRef.current);
    setElimBanner(null);
    setBooyahBanner(null);
    setKillFeedToast(null);
    setLastUpdatedId(null);
    setSquads(INITIAL_DEMO_SQUADS);
  };

  const handleCopyPreviewUrl = () => {
    const sampleUrl = `${window.location.origin}/standings/cp-bgmi-finals-2026`;
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(sampleUrl).catch(() => {});
    }
    setCopiedUrl(true);
    if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    copyTimerRef.current = setTimeout(() => setCopiedUrl(false), 1800);
  };

  const aliveSquadsCount = squads.filter((s) => !s.eliminated).length;
  const currentPreset = SCORING_PRESETS[activePreset];

  return (
    <div className="landing-page">
      <PublicNavbar />

      {/* 1. Split-Screen "2-Second Clarity" Hero */}
      <section className="cp-hero" aria-labelledby="hero-heading">
        <div className="cp-hero-backdrop" aria-hidden="true">
          <div className="cp-hero-bg-grid" />
          <div className="cp-hero-spotlight" />
        </div>

        <div className="cp-hero-container">
          {/* Left Column: Staggered Editorial Entrance */}
          <div className="cp-hero-left">
            <div className="cp-hero-pills cp-enter-deco" id="games">
              <span className="cp-pill cp-pill-gold">
                <span className="cp-pill-dot" aria-hidden="true" />
                BGMI
              </span>
              <span className="cp-pill cp-pill-crimson">FREE FIRE MAX</span>
              <span className="cp-pill cp-pill-dark">OBS 1080p 60FPS</span>
            </div>

            <h1 id="hero-heading" className="cp-hero-title cp-enter-lead">
              Live Tournament Leaderboards &amp; Kill Feeds — Without Game APIs.
            </h1>

            <p className="cp-hero-sub cp-enter-support">
              Tap kills and eliminations on your phone or laptop control panel—CASTPULSE updates your live YouTube/OBS stream standings, Top-4 strip, and Booyah/WWCD animations in under 35ms.
            </p>

            <div className="cp-hero-ctas cp-enter-ctas">
              <Link to="/request-access" className="cp-btn cp-btn-gold">
                <span>Request Studio Access</span>
                <span className="cp-btn-arrow" aria-hidden="true">→</span>
              </Link>
              <Link to="/login" className="cp-btn cp-btn-glass">
                Sign In to Control Desk
              </Link>
            </div>

            <div className="cp-workflow-strip cp-enter-strip" aria-label="3-Step Production Workflow">
              <div className="cp-workflow-step">
                <span className="cp-wf-num">1.</span> Add Teams &amp; Logos
              </div>
              <span className="cp-wf-arrow" aria-hidden="true">→</span>
              <div className="cp-workflow-step">
                <span className="cp-wf-num">2.</span> Paste OBS Link
              </div>
              <span className="cp-wf-arrow" aria-hidden="true">→</span>
              <div className="cp-workflow-step">
                <span className="cp-wf-num">3.</span> 1-Click Live Scoring
              </div>
            </div>
          </div>

          {/* Right Column: Interactive Operator Desk -> Live Stream Split Demo */}
          <div className="cp-hero-right cp-enter-stage">
            <div className="cp-split-demo" aria-label="Interactive Operator Desk to Live Stream simulator">
              {/* Top Half: Operator Control Console */}
              <div className="cp-demo-desk">
                <div className="cp-demo-pane-head">
                  <div className="cp-demo-pane-title">
                    <span className="cp-pane-chip">OPERATOR DESK</span>
                    <span className="cp-pane-hint">Tap controls below to drive stream HUD</span>
                  </div>
                  <button
                    type="button"
                    className="cp-demo-reset-btn"
                    onClick={handleResetDemo}
                  >
                    Reset
                  </button>
                </div>

                <div className="cp-desk-rows">
                  {squads.map((sq) => (
                    <div
                      key={sq.id}
                      className={`cp-desk-row ${sq.eliminated ? 'is-eliminated' : ''} ${lastUpdatedId === sq.id ? 'is-pinged' : ''}`}
                    >
                      <div className="cp-desk-team">
                        <span
                          className="cp-desk-crest"
                          style={{ background: sq.color }}
                          aria-hidden="true"
                        >
                          {sq.short}
                        </span>
                        <div className="cp-desk-team-copy">
                          <span className="cp-desk-tag">{sq.tag}</span>
                          <span className="cp-desk-meta">
                            {sq.kills} Kills · {sq.placementPts + sq.kills} Pts
                          </span>
                        </div>
                      </div>
                      <div className="cp-desk-controls">
                        <button
                          type="button"
                          className="cp-mini-btn cp-mini-btn-kill"
                          onClick={() => handleAddKill(sq.id)}
                          disabled={sq.eliminated}
                          aria-label={`Add 1 kill for ${sq.tag}`}
                        >
                          +1 Kill
                        </button>
                        <button
                          type="button"
                          className={`cp-mini-btn ${sq.eliminated ? 'cp-mini-btn-revive' : 'cp-mini-btn-elim'}`}
                          onClick={() => handleToggleEliminate(sq.id)}
                          aria-label={sq.eliminated ? `Restore ${sq.tag}` : `Eliminate ${sq.tag}`}
                        >
                          {sq.eliminated ? 'Restore' : 'Eliminate'}
                        </button>
                      </div>
                    </div>
                  ))}
                </div>

                <div className="cp-desk-footer-action">
                  <button
                    type="button"
                    className="cp-booyah-trigger"
                    onClick={handleTriggerBooyah}
                  >
                    <span className="cp-booyah-star" aria-hidden="true">★</span>
                    <span>Trigger Booyah / WWCD</span>
                  </button>
                </div>
              </div>

              {/* Signal Sync Bridge */}
              <div className="cp-sync-bridge" aria-hidden="true">
                <span className="cp-sync-line" />
                <span
                  key={syncSeq}
                  className={`cp-sync-badge ${syncSeq > 0 ? 'is-pulsing' : ''}`}
                >
                  ⚡ &lt;35ms LIVE SYNC
                </span>
                <span className="cp-sync-line" />
              </div>

              {/* Bottom Half: Simulated 16:9 Live OBS Stream Gameplay Viewport */}
              <div className="cp-demo-stream">
                <div className="cp-stream-topbar">
                  <div className="cp-stream-live">
                    <span className="cp-rec-dot" />
                    <span>OBS STREAM OUTPUT · 1920x1080</span>
                  </div>
                  <span className="cp-stream-alive">{aliveSquadsCount}/4 ALIVE</span>
                </div>

                <div className="cp-stream-canvas">
                  {/* Atmospheric Arena Backdrop Graphics (Zone Circle & Viewfinder Brackets) */}
                  <div className="cp-arena-radar" aria-hidden="true">
                    <span className="cp-radar-ring" />
                    <span className="cp-radar-core" />
                  </div>

                  <div className="cp-stream-hud-top">
                    <div className="cp-hud-left-stack">
                      <div className="cp-hud-match-badge">
                        <span className="cp-hud-match-gold">MATCH 1</span>
                        <span className="cp-hud-match-map">ERANGEL</span>
                      </div>

                      {killFeedToast && (
                        <div className="cp-stream-kill-pill" role="status">
                          <span className="cp-kill-pill-dot" />
                          <span>{killFeedToast}</span>
                        </div>
                      )}
                    </div>

                    {/* Championship Gold & Royal Purple GAME STANDINGS HUD */}
                    <div className="cp-hud-standings">
                      <div className="cp-hud-standings-head">
                        <span>GAME STANDINGS</span>
                        <span>ELIMS · PTS</span>
                      </div>
                      {rankedSquads.map((sq, idx) => (
                        <div
                          key={sq.id}
                          className={`cp-hud-row ${sq.eliminated ? 'is-dead' : ''} ${idx === 0 ? 'is-leader' : ''} ${lastUpdatedId === sq.id ? 'is-row-flash' : ''}`}
                        >
                          <span className="cp-hud-rank">#{idx + 1}</span>
                          <div className="cp-hud-team-cell">
                            <span
                              className="cp-hud-swatch"
                              style={{ background: sq.color }}
                              aria-hidden="true"
                            />
                            <span className="cp-hud-tag">{sq.tag}</span>
                          </div>
                          <div className="cp-hud-bars" aria-label={`${sq.aliveCount} of 4 alive`}>
                            {[0, 1, 2, 3].map((barIdx) => (
                              <span
                                key={barIdx}
                                className={`cp-alive-slash ${barIdx < sq.aliveCount && !sq.eliminated ? 'alive' : 'dead'}`}
                              />
                            ))}
                          </div>
                          <span className="cp-hud-stats">
                            {sq.kills}K · <strong>{sq.totalPts}</strong>
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* Elimination Banner */}
                  {elimBanner && (
                    <div className="cp-stream-elim-banner" role="status">
                      <div className="cp-elim-flag">TEAM ELIMINATED</div>
                      <div className="cp-elim-detail">
                        {elimBanner.name.toUpperCase()} [{elimBanner.tag}] · {elimBanner.kills} ELIMS
                      </div>
                    </div>
                  )}

                  {/* Full-Canvas Booyah / WWCD Champion Reveal */}
                  {booyahBanner && (
                    <div className="cp-stream-booyah-overlay" role="status">
                      <div className="cp-booyah-kicker">WINNER WINNER CHICKEN DINNER</div>
                      <div className="cp-booyah-title">BOOYAH!</div>
                      <div className="cp-booyah-team">
                        {booyahBanner.tag} · {booyahBanner.kills} ELIMS · {booyahBanner.totalPts} PTS
                      </div>
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Section 1: How It Works in 3 Steps (Connected Broadcast Signal Timeline) */}
      <section id="how-it-works" className="cp-section cp-section-timeline" aria-labelledby="how-heading">
        <div className="cp-container">
          <div className="cp-section-head cp-reveal">
            <span className="cp-eyebrow">3-Minute Onboarding</span>
            <h2 id="how-heading" className="cp-section-title">How It Works in 3 Steps</h2>
            <p className="cp-section-sub">
              Built cleanly for live tournament desks—no screen-scraping bots, zero fragile OCR, and zero game API waits.
            </p>
          </div>

          <div className="cp-timeline-track cp-reveal">
            <div className="cp-timeline-conduit" aria-hidden="true" />
            <div className="cp-steps-grid">
              <article className="cp-step-card">
                <div className="cp-step-node">01</div>
                <div className="cp-step-top">
                  <span className="cp-step-num">TEMPLATE STUDIO</span>
                  <span className="cp-step-chip">5 Pro Themes</span>
                </div>
                <h3>Build Your Custom HUD</h3>
                <p>
                  Pick from 5 pro themes or customize every color &amp; 9-point screen position in the Broadcast Template Studio.
                </p>
              </article>

              <article className="cp-step-card">
                <div className="cp-step-node">02</div>
                <div className="cp-step-top">
                  <span className="cp-step-num">OBS / VMIX SOURCE</span>
                  <span className="cp-step-chip">1080p Alpha</span>
                </div>
                <h3>Add 1 Browser Source in OBS</h3>
                <p>
                  Copy your unique 1920x1080 transparent URL into OBS Studio, Streamlabs, or vMix—zero plugins needed.
                </p>
              </article>

              <article className="cp-step-card">
                <div className="cp-step-node">03</div>
                <div className="cp-step-top">
                  <span className="cp-step-num">CREW SYNC DESK</span>
                  <span className="cp-step-chip">&lt;35ms Real-Time</span>
                </div>
                <h3>Multi-Operator Live Scoring</h3>
                <p>
                  Assign 2–3 crew members to tap kills and eliminations simultaneously while CASTPULSE calculates WWCD/Booyah standings automatically.
                </p>
              </article>
            </div>
          </div>
        </div>
      </section>

      {/* Section 2: Core Broadcast Capabilities (Asymmetric Showcase with Interactive Product UI Mockups) */}
      <section id="features" className="cp-section cp-section-features" aria-labelledby="cap-heading">
        <div className="cp-container">
          <div className="cp-section-head cp-reveal">
            <span className="cp-eyebrow">Core Broadcast Capabilities</span>
            <h2 id="cap-heading" className="cp-section-title">Designed Like a Broadcast Control Switcher</h2>
            <p className="cp-section-sub">
              Every module outputs production-ready Championship Gold &amp; Royal Purple telemetry synced across every screen.
            </p>
          </div>

          <div className="cp-cap-grid">
            {/* Showcase 1 (Wide): Championship Gold & Royal Purple Standings */}
            <article className="cp-cap-card cp-cap-wide cp-reveal">
              <div className="cp-cap-text">
                <span className="cp-cap-tag">1080p HUD Engine</span>
                <h3>Championship Gold &amp; Royal Purple Standings</h3>
                <p>
                  Authentic esports broadcast geometry with 4 slanted gold alive bars (////), squad crests, row-by-row cascade reveals, and instant elimination fading.
                </p>
              </div>
              <div className="cp-cap-mockup cp-mock-hud" aria-hidden="true">
                <div className="cp-mock-hud-head">
                  <span>GAME STANDINGS</span>
                  <span>MATCH 3 · ERANGEL</span>
                </div>
                <div className="cp-mock-row is-top">
                  <span className="cp-mock-rank">#1</span>
                  <span className="cp-mock-name">SOUL</span>
                  <span className="cp-mock-slashes">
                    <i className="on" /><i className="on" /><i className="on" /><i className="on" />
                  </span>
                  <span className="cp-mock-score">28 PTS</span>
                </div>
                <div className="cp-mock-row">
                  <span className="cp-mock-rank">#2</span>
                  <span className="cp-mock-name">GODL</span>
                  <span className="cp-mock-slashes">
                    <i className="on" /><i className="on" /><i className="off" /><i className="off" />
                  </span>
                  <span className="cp-mock-score">21 PTS</span>
                </div>
                <div className="cp-mock-row is-faded">
                  <span className="cp-mock-rank">#3</span>
                  <span className="cp-mock-name">TX</span>
                  <span className="cp-mock-slashes">
                    <i className="off" /><i className="off" /><i className="off" /><i className="off" />
                  </span>
                  <span className="cp-mock-score">14 PTS</span>
                </div>
              </div>
            </article>

            {/* Showcase 2: Interactive Multi-Match Points Engine Preview */}
            <article className="cp-cap-card cp-reveal">
              <div className="cp-cap-text">
                <span className="cp-cap-tag">Scoring &amp; Audit</span>
                <h3>Multi-Match Points Engine</h3>
                <p>
                  BGMI 10-pt &amp; Free Fire MAX 12-pt auto-calculation with head-to-head kill tie-breakers and 1-click audit table.
                </p>
              </div>
              <div className="cp-cap-mockup cp-mock-points">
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

            {/* Showcase 3: Multi-Operator Crew Access */}
            <article className="cp-cap-card cp-reveal">
              <div className="cp-cap-text">
                <span className="cp-cap-tag">Production Crew</span>
                <h3>Multi-Operator Crew Access</h3>
                <p>
                  Delegate live kill updates and eliminations across 2–3 crew devices while keeping HUD overlays and tournament deletion locked to the lead director.
                </p>
              </div>
              <div className="cp-cap-mockup cp-mock-crew" aria-hidden="true">
                <div className="cp-crew-line">
                  <span className="cp-crew-role">Scorer A (Mobile)</span>
                  <span className="cp-crew-chip on">Kills · Elims</span>
                </div>
                <div className="cp-crew-line">
                  <span className="cp-crew-role">Producer (OBS PC)</span>
                  <span className="cp-crew-chip gold">HUD · Overlays</span>
                </div>
                <div className="cp-crew-line">
                  <span className="cp-crew-role">Crew Member</span>
                  <span className="cp-crew-chip locked">Delete Locked</span>
                </div>
              </div>
            </article>

            {/* Showcase 4 (Wide): Shareable Public Standings Link */}
            <article className="cp-cap-card cp-cap-wide cp-reveal">
              <div className="cp-cap-text">
                <span className="cp-cap-tag">Community &amp; Captains</span>
                <h3>Shareable Public Standings Link</h3>
                <p>
                  Drop your public leaderboard link straight into WhatsApp captain groups and Discord announcements—players inspect match-by-match totals cleanly right from their phones.
                </p>
              </div>
              <div className="cp-cap-mockup cp-mock-url">
                <div className="cp-url-bar">
                  <span className="cp-url-dot" aria-hidden="true" />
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

      {/* Section 3: Built For Tournament Organizers & Production Houses */}
      <section className="cp-section cp-section-usecases" aria-labelledby="usecase-heading">
        <div className="cp-container">
          <div className="cp-section-head cp-reveal">
            <span className="cp-eyebrow">Built For Organizers</span>
            <h2 id="usecase-heading" className="cp-section-title">
              Built For Every Competitive Production Scale
            </h2>
          </div>

          <div className="cp-usecase-grid cp-reveal">
            <article className="cp-usecase-card">
              <div className="cp-uc-top">
                <span className="cp-uc-badge">01 · Campus</span>
                <span className="cp-uc-spec">16 Squads · Fast Setup</span>
              </div>
              <h3>Campus &amp; College Esports Clubs</h3>
              <p>
                Configure full lobby rosters with team logos and deliver crisp college championship broadcasts from a single laptop and observer phone.
              </p>
            </article>

            <article className="cp-usecase-card cp-uc-featured">
              <div className="cp-uc-top">
                <span className="cp-uc-badge cp-uc-gold">02 · Daily Scrims</span>
                <span className="cp-uc-spec">Multi-Match Auto Roll</span>
              </div>
              <h3>Scrims &amp; Daily Custom Room Organizers</h3>
              <p>
                Switch between Erangel, Miramar, and Bermuda matches effortlessly while co-hosts update kills live and players verify overall points right away.
              </p>
            </article>

            <article className="cp-usecase-card">
              <div className="cp-uc-top">
                <span className="cp-uc-badge cp-uc-purple">03 · Production House</span>
                <span className="cp-uc-spec">1080p60 OBS &amp; vMix</span>
              </div>
              <h3>LAN &amp; Invitational Broadcast Studios</h3>
              <p>
                Run synchronized Top-4 battle strips, sponsor banners, elimination stingers, and animated podium overall standings across studio control rigs.
              </p>
            </article>
          </div>
        </div>
      </section>

      {/* Section 4: Final Conversion Banner */}
      <section className="cp-section cp-section-cta" aria-labelledby="cta-heading">
        <div className="cp-container">
          <div className="cp-final-banner cp-reveal">
            <div className="cp-banner-copy">
              <span className="cp-banner-kicker">BROADCAST STUDIO ACCESS</span>
              <h2 id="cta-heading">Ready to Upgrade Your Tournament Stream?</h2>
              <p>
                Request your verified organizer pass or launch an active tournament directly from your Broadcast Control Desk.
              </p>
            </div>
            <div className="cp-banner-actions">
              <Link to="/request-access" className="cp-btn cp-btn-gold">
                Request Studio Access
              </Link>
              <Link to="/login" className="cp-btn cp-btn-glass">
                Login to Dashboard
              </Link>
            </div>
          </div>
        </div>
      </section>

      <PublicFooter />
    </div>
  );
};

export default LandingPage;
