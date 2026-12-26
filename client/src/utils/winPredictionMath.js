/**
 * Deterministic Mode A Win Probability estimator shared for Template Builder interactive previews.
 * Authoritative live match predictions always run on the backend in server/utils/winPredictor.js.
 */

export const KNOCKED_WEIGHT = 0.45;

export const PREVIEW_ESTIMATED_WEIGHTS = {
  effectiveStrength: 2.60,
  aliveAdvantage: 0.90,
  diminishingKills: 0.55,
  killEfficiency: 0.25,
  histForm: 0.45,
};

export function roundPreviewProbabilitiesTo100(rawProbs) {
  if (!Array.isArray(rawProbs) || rawProbs.length === 0) return [];
  if (rawProbs.length === 1) return [100];

  const clean = rawProbs.map((p) => (Number.isFinite(p) && p > 0 ? p : 0));
  const total = clean.reduce((a, b) => a + b, 0);
  const normalized = total > 0 ? clean.map((p) => (p / total) * 100) : clean.map(() => 100 / clean.length);

  const floors = normalized.map((p) => Math.floor(p));
  let remainder = 100 - floors.reduce((a, b) => a + b, 0);
  const order = normalized
    .map((p, idx) => ({ idx, frac: p - Math.floor(p), val: p }))
    .sort((a, b) => b.frac - a.frac || b.val - a.val || a.idx - b.idx);

  for (let i = 0; i < order.length && remainder > 0; i++) {
    floors[order[i].idx] += 1;
    remainder -= 1;
  }

  if (rawProbs.length >= 2) {
    const idx100 = floors.findIndex((pct) => pct >= 100);
    if (idx100 !== -1) {
      floors[idx100] = 99;
      const runnerUpIdx = normalized
        .map((p, idx) => ({ idx, p }))
        .filter((item) => item.idx !== idx100)
        .sort((a, b) => b.p - a.p)[0]?.idx;
      if (runnerUpIdx !== undefined) floors[runnerUpIdx] += 1;
    }
  }

  return floors;
}

export function computePreviewWinPrediction(sampleTeams) {
  const activeTeams = Array.isArray(sampleTeams) ? sampleTeams.slice(0, 4) : [];
  if (activeTeams.length < 2) {
    return { active: false, mode: 'estimated', teams: [] };
  }

  const strengths = activeTeams.map((t) => {
    const alive = Math.max(0, Math.min(4, Number(t.alive_players) || 0));
    const knocked = Math.max(0, Math.min(alive, Number(t.knocked_players) || 0));
    const healthy = Math.max(0, alive - knocked);
    return {
      alive,
      knocked,
      healthy,
      effective: healthy + KNOCKED_WEIGHT * knocked,
    };
  });

  const meanEff = strengths.reduce((a, s) => a + s.effective, 0) / Math.max(1, strengths.length);

  const logits = activeTeams.map((t, idx) => {
    const s = strengths[idx];
    const kills = Math.max(0, Number(t.kills) || 0);
    const activeDenom = Math.max(1, s.healthy + 0.5 * s.knocked);
    const effNorm = s.effective / 4.0;
    const advNorm = Math.max(-1.5, Math.min(1.5, s.effective / Math.max(0.5, meanEff) - 1.0));
    const killDim = Math.min(1.35, Math.log1p(kills) / Math.log1p(12));
    const killEff = Math.min(1.0, kills / (4.0 * activeDenom));
    const histForm = Number.isFinite(Number(t.histForm)) ? Number(t.histForm) : 0.5;

    return (
      PREVIEW_ESTIMATED_WEIGHTS.effectiveStrength * effNorm +
      PREVIEW_ESTIMATED_WEIGHTS.aliveAdvantage * advNorm +
      PREVIEW_ESTIMATED_WEIGHTS.diminishingKills * killDim +
      PREVIEW_ESTIMATED_WEIGHTS.killEfficiency * killEff +
      PREVIEW_ESTIMATED_WEIGHTS.histForm * histForm
    );
  });

  const maxLogit = Math.max(...logits);
  const exps = logits.map((z) => Math.exp(Math.max(-30, Math.min(30, z - maxLogit))));
  const sumExp = exps.reduce((a, b) => a + b, 0) || 1;
  const rawProbs = exps.map((e) => e / sumExp);
  const pcts = roundPreviewProbabilitiesTo100(rawProbs);

  return {
    active: true,
    mode: 'estimated',
    remainingCount: activeTeams.length,
    teams: activeTeams.map((t, idx) => ({
      team_id: t.id || idx + 1,
      team_name: t.team_name,
      team_tag: t.team_tag,
      team_logo_url: t.team_logo_url || null,
      alive_players: strengths[idx].alive,
      knocked_players: strengths[idx].knocked,
      healthy_players: strengths[idx].healthy,
      p1_status: t.p1_status,
      p2_status: t.p2_status,
      p3_status: t.p3_status,
      p4_status: t.p4_status,
      kills: Math.max(0, Number(t.kills) || 0),
      win_probability: pcts[idx],
      raw_probability: Number(rawProbs[idx].toFixed(4)),
    })),
  };
}
