import { isGenericTeamTag } from './teamTag.js';

export const ALLOWED_IMAGE_EXTENSIONS = new Set(['png', 'jpg', 'jpeg', 'webp']);
export const ALLOWED_IMAGE_MIME_TYPES = new Set(['image/png', 'image/jpeg', 'image/webp']);
export const MAX_IMAGE_BYTES = 3 * 1024 * 1024; // 3MB

const LOGO_SUFFIXES = [
  'team logo',
  'squad logo',
  'clan logo',
  'org logo',
  'logo',
  'emblem',
  'crest',
  'badge',
];

const IMAGE_SUFFIXES = [
  'team image',
  'squad image',
  'team photo',
  'squad photo',
  'roster image',
  'lineup image',
  'image',
  'photo',
  'portrait',
  'squad',
];

export function validateAssetFile(file) {
  if (!file) return 'No file provided.';
  const name = String(file.name || '');
  const dotIdx = name.lastIndexOf('.');
  const ext = dotIdx >= 0 ? name.slice(dotIdx + 1).toLowerCase() : '';
  const mime = String(file.type || '').toLowerCase();

  if (!ALLOWED_IMAGE_EXTENSIONS.has(ext) && !ALLOWED_IMAGE_MIME_TYPES.has(mime)) {
    return `Unsupported file type (${ext || mime || 'unknown'}). Allowed: PNG, JPG, JPEG, WEBP.`;
  }
  if (ALLOWED_IMAGE_EXTENSIONS.has(ext) === false) {
    return `Invalid file extension ".${ext}". Allowed: PNG, JPG, JPEG, WEBP.`;
  }
  if (file.size > MAX_IMAGE_BYTES) {
    const mb = (file.size / (1024 * 1024)).toFixed(2);
    return `File exceeds 3MB limit (${mb}MB).`;
  }
  return null;
}

/**
 * Parses a pasted multiline team list supporting:
 * - Plain text lines
 * - Numbered lists: "1. Name", "1) Name", "01 - Name", "1: Name"
 * - Slot-number format: "Slot 1: Name", "Slot 02 - Name"
 * - Team-number format: "Team 1 - Name", "Team 2: Name"
 * - Bracket / hash format: "#01 Name", "#1. Name", "[1] Name", "(1) Name"
 */
export function parseBulkTeamList(rawText, lobbySize = 16, maxSupported = 64) {
  const normalizedText = String(rawText || '').replace(/\r\n?/g, '\n');
  const rawLines = normalizedText.split('\n');

  const parsedEntries = [];
  const invalidSlots = [];
  const duplicateSlots = [];
  const overflowSlots = [];

  for (let i = 0; i < rawLines.length; i++) {
    const line = rawLines[i].trim();
    if (!line) continue;

    let explicitSlot = null;
    let name = line;

    // 1. "Slot 1: Indian Elite" / "Slot 02 - Demonsphere"
    let m = line.match(/^slot\s*#?\s*(\d+)\s*[:\-\.\)\]]*\s*(.+)$/i);
    if (m) {
      explicitSlot = parseInt(m[1], 10);
      name = m[2].trim();
    } else {
      // 2. "Team 1 - Indian Elite" / "Team 2: Demonsphere" (only when separator + name follows)
      m = line.match(/^team\s*#?\s*(\d+)\s*[-–—:\.\)]\s*(.+)$/i);
      if (m) {
        explicitSlot = parseInt(m[1], 10);
        name = m[2].trim();
      } else {
        // 3. "#01 Indian Elite" / "#1. Indian Elite" / "#2 - Demonsphere"
        m = line.match(/^#\s*0*(\d+)\s*[\.\):\-–—]*\s+(.+)$/);
        if (m) {
          explicitSlot = parseInt(m[1], 10);
          name = m[2].trim();
        } else {
          // 4. "[1] Indian Elite" or "(1) Indian Elite"
          m = line.match(/^[\[(]\s*0*(\d+)\s*[\])]\s*[-–—:\.]?\s*(.+)$/);
          if (m) {
            explicitSlot = parseInt(m[1], 10);
            name = m[2].trim();
          } else {
            // 5. "1. Indian Elite" / "2) Demonsphere" / "03 - Team Soul" / "4: Godlike"
            m = line.match(/^0*(\d+)\s*(?:[\.\):]|[-–—])\s*(.+)$/);
            if (m) {
              explicitSlot = parseInt(m[1], 10);
              name = m[2].trim();
            }
          }
        }
      }
    }

    // Strip wrapping quotes if copied from CSV/sheets
    name = name.replace(/^["']+|["']+$/g, '').trim();
    if (!name) continue;

    parsedEntries.push({
      lineNumber: i + 1,
      explicitSlot,
      name,
    });
  }

  const slotAssignments = new Map();
  const unplacedOverflow = [];

  // Place explicit slots first
  for (const entry of parsedEntries) {
    if (entry.explicitSlot === null) continue;

    if (!Number.isInteger(entry.explicitSlot) || entry.explicitSlot < 1 || entry.explicitSlot > maxSupported) {
      invalidSlots.push({
        slot: entry.explicitSlot,
        name: entry.name,
        lineNumber: entry.lineNumber,
      });
      continue;
    }

    if (slotAssignments.has(entry.explicitSlot)) {
      duplicateSlots.push({
        slot: entry.explicitSlot,
        existingName: slotAssignments.get(entry.explicitSlot).name,
        incomingName: entry.name,
        lineNumber: entry.lineNumber,
      });
      continue;
    }

    if (entry.explicitSlot > lobbySize) {
      overflowSlots.push({
        slot: entry.explicitSlot,
        name: entry.name,
        lineNumber: entry.lineNumber,
      });
    }

    slotAssignments.set(entry.explicitSlot, {
      slot: entry.explicitSlot,
      name: entry.name,
      lineNumber: entry.lineNumber,
    });
  }

  // Place plain-order entries sequentially into the next free slot (never alphabetically sorted)
  let nextSlot = 1;
  for (const entry of parsedEntries) {
    if (entry.explicitSlot !== null) continue;
    while (slotAssignments.has(nextSlot)) {
      nextSlot++;
    }
    if (nextSlot > maxSupported) {
      invalidSlots.push({
        slot: nextSlot,
        name: entry.name,
        lineNumber: entry.lineNumber,
      });
      continue;
    }
    if (nextSlot > lobbySize) {
      unplacedOverflow.push({
        slot: nextSlot,
        name: entry.name,
        lineNumber: entry.lineNumber,
      });
    }
    slotAssignments.set(nextSlot, {
      slot: nextSlot,
      name: entry.name,
      lineNumber: entry.lineNumber,
    });
    nextSlot++;
  }

  const orderedEntries = Array.from(slotAssignments.values()).sort((a, b) => a.slot - b.slot);

  // Detect duplicate team names
  const seenNames = new Map();
  const duplicateNames = [];
  for (const item of orderedEntries) {
    const key = normalizeTeamWords(item.name);
    if (!key) continue;
    if (seenNames.has(key)) {
      duplicateNames.push({
        name: item.name,
        slots: [seenNames.get(key), item.slot],
      });
    } else {
      seenNames.set(key, item.slot);
    }
  }

  const maxAssignedSlot = orderedEntries.reduce((max, item) => Math.max(max, item.slot), 0);
  const effectiveRequiredLobby = Math.min(
    maxSupported,
    Math.max(lobbySize, maxAssignedSlot)
  );

  const unfilledSlots = [];
  for (let s = 1; s <= lobbySize; s++) {
    if (!slotAssignments.has(s)) {
      unfilledSlots.push(s);
    }
  }

  return {
    totalDetected: parsedEntries.length,
    orderedEntries,
    slotAssignments,
    maxAssignedSlot,
    effectiveRequiredLobby,
    invalidSlots,
    duplicateSlots,
    overflowSlots,
    unplacedOverflow,
    duplicateNames,
    unfilledSlots,
    isFewerThanLobby: orderedEntries.length > 0 && unfilledSlots.length > 0,
    isMoreThanLobby: maxAssignedSlot > lobbySize || parsedEntries.length > lobbySize,
  };
}

export function normalizeTeamWords(str) {
  return String(str || '')
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/[_\-.]+/g, ' ')
    .replace(/[^a-zA-Z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

export function canonicalizeCompact(str) {
  return normalizeTeamWords(str).replace(/\s+/g, '');
}

/**
 * Strips extension, splits CamelCase and separators, and extracts trailing asset category suffix
 * without accidentally stripping legitimate words inside team names.
 */
export function parseAssetFilename(filename, mode = 'combined') {
  const raw = String(filename || '').trim();
  const dotIdx = raw.lastIndexOf('.');
  const base = dotIdx > 0 ? raw.slice(0, dotIdx) : raw;

  const spaced = base
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/[_\-.]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  const lowerSpaced = spaced.toLowerCase();

  let detectedCategory = null;
  let strippedTeamBase = spaced;

  // Check multi-word and single-word suffixes at end of filename
  for (const suffix of LOGO_SUFFIXES) {
    if (lowerSpaced === suffix) {
      detectedCategory = 'logo';
      strippedTeamBase = '';
      break;
    }
    if (lowerSpaced.endsWith(` ${suffix}`)) {
      detectedCategory = 'logo';
      strippedTeamBase = spaced.slice(0, spaced.length - suffix.length).trim();
      break;
    }
  }

  if (!detectedCategory) {
    for (const suffix of IMAGE_SUFFIXES) {
      if (lowerSpaced === suffix) {
        detectedCategory = 'image';
        strippedTeamBase = '';
        break;
      }
      if (lowerSpaced.endsWith(` ${suffix}`)) {
        detectedCategory = 'image';
        strippedTeamBase = spaced.slice(0, spaced.length - suffix.length).trim();
        break;
      }
    }
  }

  // Also check leading prefix like "Logo - Indian Elite" or "Team Image Indian Elite"
  if (!detectedCategory) {
    for (const prefix of [...LOGO_SUFFIXES]) {
      if (lowerSpaced.startsWith(`${prefix} `)) {
        detectedCategory = 'logo';
        strippedTeamBase = spaced.slice(prefix.length).trim();
        break;
      }
    }
  }
  if (!detectedCategory) {
    for (const prefix of ['team image', 'squad image', 'team photo', 'squad photo', 'image', 'photo']) {
      if (lowerSpaced.startsWith(`${prefix} `)) {
        detectedCategory = 'image';
        strippedTeamBase = spaced.slice(prefix.length).trim();
        break;
      }
    }
  }

  const finalCategory =
    mode === 'logo'
      ? 'logo'
      : mode === 'image'
        ? 'image'
        : detectedCategory; // null if combined mode and no keyword found

  return {
    base,
    spaced,
    strippedTeamBase,
    detectedCategory,
    finalCategory,
  };
}

/**
 * Matches a candidate base string against the roster using strict safety priorities:
 * 1. Exact normalized full team name (spaced words or compact alphanumeric)
 * 2. Unique normalized filename variation (stripping leading "team ")
 * 3. Unique custom team short name (tag)
 * Never auto-assigns ambiguous partial matches.
 */
function findUniqueTeamMatch(candidateStr, roster) {
  const wordsNorm = normalizeTeamWords(candidateStr);
  const compactNorm = canonicalizeCompact(candidateStr);
  if (!wordsNorm && !compactNorm) {
    return { status: 'none', team: null, suggestedTeam: null };
  }

  // 1. Exact normalized full team name
  const exactMatches = roster.filter((t) => {
    const tWords = normalizeTeamWords(t.name);
    const tCompact = canonicalizeCompact(t.name);
    return (tWords && tWords === wordsNorm) || (tCompact && tCompact === compactNorm);
  });
  if (exactMatches.length === 1) {
    return { status: 'matched', matchReason: 'exact_name', team: exactMatches[0], suggestedTeam: null };
  }
  if (exactMatches.length > 1) {
    return { status: 'ambiguous', team: null, suggestedTeam: null };
  }

  // 2. Unique normalized variation stripping leading "team " prefix from filename
  if (wordsNorm.startsWith('team ')) {
    const withoutTeamWords = wordsNorm.slice(5).trim();
    const withoutTeamCompact = withoutTeamWords.replace(/\s+/g, '');
    if (withoutTeamWords) {
      const prefixMatches = roster.filter((t) => {
        const tWords = normalizeTeamWords(t.name);
        const tCompact = canonicalizeCompact(t.name);
        return tWords === withoutTeamWords || tCompact === withoutTeamCompact;
      });
      if (prefixMatches.length === 1) {
        return { status: 'matched', matchReason: 'team_prefix_variation', team: prefixMatches[0], suggestedTeam: null };
      }
      if (prefixMatches.length > 1) {
        return { status: 'ambiguous', team: null, suggestedTeam: null };
      }
    }
  }

  // 3. Unique custom team short name (only non-generic tags)
  const tagMatches = roster.filter((t) => {
    if (!t.tag || isGenericTeamTag(t.tag)) return false;
    return canonicalizeCompact(t.tag) === compactNorm;
  });
  if (tagMatches.length === 1) {
    return { status: 'matched', matchReason: 'custom_tag', team: tagMatches[0], suggestedTeam: null };
  }

  // 4. Optional suggestion for manual confirmation (never auto-applied!)
  const partialSuggestions = roster.filter((t) => {
    const tWords = normalizeTeamWords(t.name);
    if (!tWords || wordsNorm.length < 3) return false;
    return tWords.includes(wordsNorm) || wordsNorm.includes(tWords);
  });

  return {
    status: 'unmatched',
    team: null,
    suggestedTeam: partialSuggestions.length === 1 ? partialSuggestions[0] : null,
  };
}

/**
 * Classifies and matches an array of selected File objects against the current roster.
 * Returns { matchedAssignments, conflicts, unassigned, invalidFiles }.
 */
export function classifyAndMatchAssetFiles(fileList, roster, mode = 'combined') {
  const files = Array.from(fileList || []);
  const invalidFiles = [];
  const unassigned = [];
  const candidateBuckets = new Map(); // key: `${slot}:${category}` -> Array<candidate>

  for (const file of files) {
    const validationError = validateAssetFile(file);
    if (validationError) {
      invalidFiles.push({
        id: `inv_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
        file,
        filename: file.name,
        fileType: file.type || 'unknown',
        reason: validationError,
      });
      continue;
    }

    const parsed = parseAssetFilename(file.name, mode);

    // First check if the unstripped full basename directly matches an existing team
    const directMatch = findUniqueTeamMatch(parsed.spaced, roster);
    let matchResult = directMatch;
    let effectiveCategory = parsed.finalCategory;

    // If the full basename itself is an exact team name (e.g. "Squad Zero.png" or "Image Makers.png")
    // and only a leading prefix triggered category detection, keep category null in combined mode so user confirms.
    if (
      mode === 'combined' &&
      directMatch.status === 'matched' &&
      parsed.strippedTeamBase !== parsed.spaced &&
      !LOGO_SUFFIXES.some((s) => parsed.spaced.toLowerCase().endsWith(` ${s}`)) &&
      !IMAGE_SUFFIXES.some((s) => parsed.spaced.toLowerCase().endsWith(` ${s}`))
    ) {
      effectiveCategory = null;
    }

    // If full basename didn't match uniquely and we stripped a suffix, match using strippedTeamBase
    if (matchResult.status !== 'matched' && parsed.strippedTeamBase && parsed.strippedTeamBase !== parsed.spaced) {
      const strippedMatch = findUniqueTeamMatch(parsed.strippedTeamBase, roster);
      if (strippedMatch.status === 'matched') {
        matchResult = strippedMatch;
      } else if (!matchResult.suggestedTeam && strippedMatch.suggestedTeam) {
        matchResult = strippedMatch;
      }
    }

    // If in combined mode and category couldn't be determined, send to Unassigned with suggested team if any
    if (matchResult.status === 'matched' && effectiveCategory) {
      const bucketKey = `${matchResult.team.slot}:${effectiveCategory}`;
      if (!candidateBuckets.has(bucketKey)) {
        candidateBuckets.set(bucketKey, []);
      }
      candidateBuckets.get(bucketKey).push({
        id: `cand_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
        file,
        filename: file.name,
        fileType: file.type || '',
        slot: matchResult.team.slot,
        teamId: matchResult.team.id || null,
        teamName: matchResult.team.name,
        category: effectiveCategory,
        matchReason: matchResult.matchReason,
      });
    } else {
      unassigned.push({
        id: `unassigned_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
        file,
        filename: file.name,
        fileType: file.type || '',
        suggestedSlot: matchResult.team?.slot || matchResult.suggestedTeam?.slot || '',
        suggestedCategory: effectiveCategory || (mode === 'image' ? 'image' : 'logo'),
        selectedSlot: matchResult.team?.slot ? String(matchResult.team.slot) : (matchResult.suggestedTeam?.slot ? String(matchResult.suggestedTeam.slot) : ''),
        selectedCategory: effectiveCategory || (mode === 'image' ? 'image' : 'logo'),
        reason:
          matchResult.status === 'matched' && !effectiveCategory
            ? 'Could not determine whether file is a Team Logo or Team Image from filename.'
            : matchResult.status === 'ambiguous'
              ? 'Multiple teams matched this filename.'
              : 'No unique team name match found.',
      });
    }
  }

  const matchedAssignments = [];
  const conflicts = [];

  for (const [, candidates] of candidateBuckets.entries()) {
    if (candidates.length === 1) {
      matchedAssignments.push(candidates[0]);
    } else {
      conflicts.push({
        id: `conf_${candidates[0].slot}_${candidates[0].category}_${Date.now()}`,
        slot: candidates[0].slot,
        teamName: candidates[0].teamName,
        category: candidates[0].category,
        reason: 'Multiple uploaded files matched this team asset.',
        candidates,
      });
    }
  }

  return {
    matchedAssignments,
    conflicts,
    unassigned,
    invalidFiles,
  };
}
