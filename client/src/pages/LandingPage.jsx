import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { PublicNavbar, PublicFooter } from '../components/PublicChrome';
import './LandingPage.css';

const INITIAL_DEMO_SQUADS = [
  { id: 'soul', tag: 'SOUL', name: 'Team Soul', placementPts: 10, kills: 12, aliveCount: 4, eliminated: false },
  { id: 'godl', tag: 'GODL', name: 'GodLike', placementPts: 6, kills: 11, aliveCount: 4, eliminated: false },
  { id: 'tx', tag: 'TX', name: 'Team XSpark', placementPts: 5, kills: 9, aliveCount: 3, eliminated: false },
  { id: 'og', tag: 'OG', name: 'Orangutan', placementPts: 4, kills: 7, aliveCount: 2, eliminated: false },
];

const LandingPage = () => {
  const { hash } = useLocation();
  const [squads, setSquads] = useState(INITIAL_DEMO_SQUADS);
  const [elimBanner, setElimBanner] = useState(null);
  const [booyahBanner, setBooyahBanner] = useState(null);
  const elimTimerRef = useRef(null);
  const booyahTimerRef = useRef(null);

  useEffect(() => {
    if (hash) {
      const target = document.getElementById(hash.slice(1));
      if (target) {
        target.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    }
  }, [hash]);

  useEffect(() => {
    return () => {
      if (elimTimerRef.current) clearTimeout(elimTimerRef.current);
      if (booyahTimerRef.current) clearTimeout(booyahTimerRef.current);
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

  const handleAddKill = (squadId) => {
    setSquads((prev) =>
      prev.map((sq) => {
        if (sq.id !== squadId) return sq;
        return {
          ...sq,
          kills: sq.kills + 1,
        };
      })
    );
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

    if (elimTimerRef.current) clearTimeout(elimTimerRef.current);
    if (becomingEliminated && targetSquad) {
      setBooyahBanner(null);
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
    const leader = rankedSquads[0];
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
    setElimBanner(null);
    setBooyahBanner(null);
    setSquads(INITIAL_DEMO_SQUADS);
  };

  const aliveSquadsCount = squads.filter((s) => !s.eliminated).length;

  return (
    <div className="landing-page">
      <PublicNavbar />

      {/* 1. Split-Screen "2-Second Clarity" Hero */}
      <section className="cp-hero" aria-labelledby="hero-heading">
        <div className="cp-hero-bg-grid" aria-hidden="true" />
        <div className="cp-hero-container">
          {/* Left Column */}
          <div className="cp-hero-left">
            <div className="cp-hero-pills" id="games">
              <span className="cp-pill cp-pill-gold">BGMI</span>
              <span className="cp-pill cp-pill-crimson">FREE FIRE MAX</span>
              <span className="cp-pill cp-pill-dark">OBS 1080p 60FPS</span>
            </div>

            <h1 id="hero-heading" className="cp-hero-title">
              Live Tournament Leaderboards &amp; Kill Feeds — Without Game APIs.
            </h1>

            <p className="cp-hero-sub">
              Tap kills and eliminations on your phone or laptop control panel—CASTPULSE updates your live YouTube/OBS stream standings, Top-4 strip, and Booyah/WWCD animations in under 35ms.
            </p>

            <div className="cp-hero-ctas">
              <Link to="/request-access" className="cp-btn cp-btn-gold">
                <span>Request Studio Access</span>
                <span aria-hidden="true">→</span>
              </Link>
              <Link to="/login" className="cp-btn cp-btn-glass">
                Sign In to Control Desk
              </Link>
            </div>

            <div className="cp-workflow-strip" aria-label="Workflow steps">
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
          <div className="cp-hero-right">
            <div className="cp-split-demo" aria-label="Interactive broadcast demo">
              {/* Mini Operator Desk */}
              <div className="cp-demo-desk">
                <div className="cp-demo-pane-head">
                  <div className="cp-demo-pane-title">
                    <span className="cp-pane-chip">OPERATOR DESK</span>
                    <span className="cp-pane-hint">Tap to test live sync</span>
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
                      className={`cp-desk-row ${sq.eliminated ? 'is-eliminated' : ''}`}
                    >
                      <div className="cp-desk-team">
                        <span className="cp-desk-tag">{sq.tag}</span>
                        <span className="cp-desk-meta">
                          {sq.kills} Kills · {sq.placementPts + sq.kills} Pts
                        </span>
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
                    Trigger Booyah / WWCD
                  </button>
                </div>
              </div>

              {/* Sync Bridge */}
              <div className="cp-sync-bridge" aria-hidden="true">
                <span className="cp-sync-line" />
                <span className="cp-sync-badge">⚡ &lt;35ms LIVE SYNC</span>
                <span className="cp-sync-line" />
              </div>

              {/* Live Stream Frame */}
              <div className="cp-demo-stream">
                <div className="cp-stream-topbar">
                  <div className="cp-stream-live">
                    <span className="cp-rec-dot" />
                    <span>OBS STREAM OUTPUT · 1920x1080</span>
                  </div>
                  <span className="cp-stream-alive">{aliveSquadsCount}/4 SQUADS ALIVE</span>
                </div>

                <div className="cp-stream-canvas">
                  <div className="cp-stream-hud-top">
                    <div className="cp-hud-match-badge">
                      <span className="cp-hud-match-gold">MATCH 1</span>
                      <span className="cp-hud-match-map">ERANGEL</span>
                    </div>

                    {/* Championship Gold & Royal Purple Standings Card */}
                    <div className="cp-hud-standings">
                      <div className="cp-hud-standings-head">
                        <span>GAME STANDINGS</span>
                        <span>ELIMS · PTS</span>
                      </div>
                      {rankedSquads.map((sq, idx) => (
                        <div
                          key={sq.id}
                          className={`cp-hud-row ${sq.eliminated ? 'is-dead' : ''} ${idx === 0 ? 'is-leader' : ''}`}
                        >
                          <span className="cp-hud-rank">#{idx + 1}</span>
                          <span className="cp-hud-tag">{sq.tag}</span>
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

                  {/* Squad Eliminated Banner */}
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

      {/* Section 1: How It Works in 3 Steps */}
      <section id="how-it-works" className="cp-section cp-section-timeline" aria-labelledby="how-heading">
        <div className="cp-container">
          <div className="cp-section-head">
            <span className="cp-eyebrow">3-Minute Onboarding</span>
            <h2 id="how-heading" className="cp-section-title">How It Works in 3 Steps</h2>
            <p className="cp-section-sub">
              No screen-scraping bots, no fragile OCR, and zero game API approvals required.
            </p>
          </div>

          <div className="cp-steps-grid">
            <article className="cp-step-card">
              <div className="cp-step-top">
                <span className="cp-step-num">STEP 01</span>
                <span className="cp-step-chip">Studio Designer</span>
              </div>
              <h3>Build Your Custom HUD</h3>
              <p>
                Pick from 5 pro themes or customize every color &amp; 9-point screen position in the Broadcast Template Studio.
              </p>
            </article>

            <article className="cp-step-card">
              <div className="cp-step-top">
                <span className="cp-step-num">STEP 02</span>
                <span className="cp-step-chip">1080p Alpha</span>
              </div>
              <h3>Add 1 Browser Source in OBS</h3>
              <p>
                Copy your unique 1920x1080 transparent URL into OBS Studio, Streamlabs, or vMix—zero plugins needed.
              </p>
            </article>

            <article className="cp-step-card">
              <div className="cp-step-top">
                <span className="cp-step-num">STEP 03</span>
                <span className="cp-step-chip">Crew Ready</span>
              </div>
              <h3>Multi-Operator Live Scoring</h3>
              <p>
                Assign 2–3 crew members to tap kills and eliminations simultaneously while CASTPULSE calculates WWCD/Booyah standings automatically.
              </p>
            </article>
          </div>
        </div>
      </section>

      {/* Section 2: Core Broadcast Capabilities (Asymmetric Feature Showcase) */}
      <section id="features" className="cp-section cp-section-features" aria-labelledby="cap-heading">
        <div className="cp-container">
          <div className="cp-section-head">
            <span className="cp-eyebrow">Core Broadcast Capabilities</span>
            <h2 id="cap-heading" className="cp-section-title">Engineered for Live Production Desks</h2>
            <p className="cp-section-sub">
              Every module mirrors the Championship Gold &amp; Royal Purple broadcast language teams expect on stream.
            </p>
          </div>

          <div className="cp-cap-grid">
            {/* Card 1: Championship Standings HUD */}
            <article className="cp-cap-card cp-cap-wide">
              <div className="cp-cap-text">
                <span className="cp-cap-tag">1080p HUD Engine</span>
                <h3>Championship Gold &amp; Royal Purple Standings</h3>
                <p>
                  Crisp slanted alive bars (////), team crests, elimination dims, and row-by-row cascade entrances built specifically for battle royale livestreams.
                </p>
              </div>
              <div className="cp-cap-mockup cp-mock-hud" aria-hidden="true">
                <div className="cp-mock-row is-top">
                  <span>#1</span>
                  <span className="cp-mock-name">SOUL</span>
                  <span className="cp-mock-slashes">
                    <i className="on" /><i className="on" /><i className="on" /><i className="on" />
                  </span>
                  <span className="cp-mock-score">24 PTS</span>
                </div>
                <div className="cp-mock-row">
                  <span>#2</span>
                  <span className="cp-mock-name">GODL</span>
                  <span className="cp-mock-slashes">
                    <i className="on" /><i className="on" /><i className="off" /><i className="off" />
                  </span>
                  <span className="cp-mock-score">19 PTS</span>
                </div>
              </div>
            </article>

            {/* Card 2: Multi-Match Points Engine */}
            <article className="cp-cap-card">
              <div className="cp-cap-text">
                <span className="cp-cap-tag">Scoring &amp; Audit</span>
                <h3>Multi-Match Points Engine</h3>
                <p>
                  BGMI 10-pt &amp; Free Fire MAX 12-pt placement presets with automatic tie-breakers and a 1-click match audit table.
                </p>
              </div>
              <div className="cp-cap-mockup cp-mock-points" aria-hidden="true">
                <div className="cp-pts-pill">BGMI 10-PT</div>
                <div className="cp-pts-pill">FF MAX 12-PT</div>
                <div className="cp-pts-mini-table">
                  <span>#1 +10/+12</span>
                  <span>#2 +6/+9</span>
                  <span>1 KILL = 1 PT</span>
                </div>
              </div>
            </article>

            {/* Card 3: Multi-Operator Crew Access */}
            <article className="cp-cap-card">
              <div className="cp-cap-text">
                <span className="cp-cap-tag">Production Crew</span>
                <h3>Multi-Operator Crew Access</h3>
                <p>
                  Split live match duties across multiple devices with role-based locks for Kills, Eliminations, and Overlay layout toggles.
                </p>
              </div>
              <div className="cp-cap-mockup cp-mock-crew" aria-hidden="true">
                <div className="cp-crew-chip on">Kills: Allowed</div>
                <div className="cp-crew-chip on">Elims: Allowed</div>
                <div className="cp-crew-chip locked">HUD Admin: Locked</div>
              </div>
            </article>

            {/* Card 4: Shareable Public Standings Link */}
            <article className="cp-cap-card cp-cap-wide">
              <div className="cp-cap-text">
                <span className="cp-cap-tag">Community &amp; Players</span>
                <h3>Shareable Public Standings Link</h3>
                <p>
                  Share a live mobile leaderboard link directly in WhatsApp captain groups and Discord announcements—players verify match-by-match points immediately after each game.
                </p>
              </div>
              <div className="cp-cap-mockup cp-mock-url" aria-hidden="true">
                <span className="cp-url-dot" />
                <code>/standings/cp-bgmi-finals-2026</code>
                <span className="cp-url-badge">LIVE</span>
              </div>
            </article>
          </div>
        </div>
      </section>

      {/* Section 3: Built For Tournament Organizers & Production Houses */}
      <section className="cp-section cp-section-usecases" aria-labelledby="usecase-heading">
        <div className="cp-container">
          <div className="cp-section-head">
            <span className="cp-eyebrow">Built For Production</span>
            <h2 id="usecase-heading" className="cp-section-title">
              From College Fest Stages to Pro Scrim Rooms
            </h2>
          </div>

          <div className="cp-usecase-grid">
            <article className="cp-usecase-card">
              <div className="cp-uc-badge">Campus</div>
              <h3>Campus &amp; College Esports Clubs</h3>
              <p>
                Set up full 16-squad brackets with college emblems and run polished YouTube streams right from campus lab laptops.
              </p>
            </article>

            <article className="cp-usecase-card">
              <div className="cp-uc-badge cp-uc-gold">Daily Custom</div>
              <h3>Scrims &amp; Daily Custom Room Organizers</h3>
              <p>
                Roll between Erangel, Miramar, and Bermuda matches in seconds while crew operators score straight from their phones.
              </p>
            </article>

            <article className="cp-usecase-card">
              <div className="cp-uc-badge cp-uc-purple">Broadcast Studio</div>
              <h3>LAN &amp; Invitational Broadcast Studios</h3>
              <p>
                Deliver frame-accurate Top-4 strips, sponsor rotations, MVP callouts, and Championship Overall Standings boards over OBS &amp; vMix.
              </p>
            </article>
          </div>
        </div>
      </section>

      {/* Section 4: Final Conversion Banner */}
      <section className="cp-section cp-section-cta" aria-labelledby="cta-heading">
        <div className="cp-container">
          <div className="cp-final-banner">
            <div className="cp-banner-copy">
              <span className="cp-banner-kicker">READY TO GO LIVE</span>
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
