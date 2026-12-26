const COMPOUND_SPLITS = [
  ['demon', 'sphere'],
  ['shadow', 'strike'],
  ['dark', 'soul'],
  ['night', 'hawk'],
  ['night', 'mare'],
  ['fire', 'storm'],
  ['blood', 'hound'],
  ['sky', 'walker'],
  ['storm', 'rider'],
  ['iron', 'clad'],
  ['thunder', 'bolt'],
  ['black', 'hawk'],
  ['red', 'bull'],
  ['wild', 'fire'],
  ['cyber', 'squad'],
  ['hyper', 'nova'],
  ['phantom', 'force'],
  ['venom', 'strike'],
  ['ghost', 'rider'],
  ['frost', 'bite'],
  ['power', 'house'],
  ['death', 'wish'],
  ['soul', 'reaper'],
  ['dragon', 'force'],
];

export function isGenericTeamName(name) {
  if (!name || typeof name !== 'string') return true;
  const trimmed = name.trim();
  if (!trimmed) return true;
  return /^Team\s*\d+$/i.test(trimmed);
}

export function isGenericTeamTag(tag) {
  if (!tag || typeof tag !== 'string') return true;
  const trimmed = tag.trim().toUpperCase();
  if (!trimmed) return true;
  return /^T\d{1,3}$/.test(trimmed);
}

/**
 * Generates an uppercase 1-4 character short name from a full team name.
 * Examples:
 * - "Indian Elite" -> "IE"
 * - "Demonsphere" -> "DS"
 * - "Godlike Esports" -> "GE"
 * - "Team Soul" -> "TS"
 * - "Eternal Zone" -> "EZ"
 * - "Reckless Gaming" -> "RG"
 * - "Night Warriors" -> "NW"
 */
export function generateTeamTag(teamName, slotNumber = 1) {
  const raw = String(teamName || '').trim();
  if (!raw) {
    return `T${slotNumber}`.slice(0, 4).toUpperCase();
  }

  // Keep generic Team # as T#
  const genericMatch = raw.match(/^Team\s*(\d+)$/i);
  if (genericMatch) {
    return `T${genericMatch[1]}`.slice(0, 4).toUpperCase();
  }

  // Split by whitespace, hyphens, underscores, dots
  const words = raw
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .split(/[\s\-_./]+/)
    .map((w) => w.replace(/[^a-zA-Z0-9]/g, ''))
    .filter(Boolean);

  if (words.length >= 2) {
    return words
      .slice(0, 4)
      .map((w) => w[0])
      .join('')
      .toUpperCase()
      .slice(0, 4);
  }

  const single = (words[0] || raw.replace(/[^a-zA-Z0-9]/g, '')).toUpperCase();
  if (!single) {
    return `T${slotNumber}`.slice(0, 4).toUpperCase();
  }

  if (single.length <= 4) {
    return single;
  }

  const lower = single.toLowerCase();
  for (const [first, second] of COMPOUND_SPLITS) {
    if (lower.startsWith(first) && lower.slice(first.length).startsWith(second)) {
      return `${first[0]}${second[0]}`.toUpperCase();
    }
  }

  return single.slice(0, 4);
}

/**
 * Resolves a team's effective tag: preserves intentional custom tags,
 * upgrades generic tags (T1, T2...) when a meaningful team name exists.
 */
export function resolveTeamTag(teamName, currentTag, slotNumber = 1) {
  const cleanTag = String(currentTag || '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 4);

  if (cleanTag && !isGenericTeamTag(cleanTag)) {
    return cleanTag;
  }

  if (!isGenericTeamName(teamName)) {
    return generateTeamTag(teamName, slotNumber);
  }

  return cleanTag || `T${slotNumber}`.slice(0, 4).toUpperCase();
}
