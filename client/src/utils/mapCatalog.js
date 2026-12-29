import { normalizeGameName } from './gameConfig';

export function normalizeCatalogGame(gameName) {
  return normalizeGameName(gameName) || 'BGMI';
}

export const GAME_MAP_CATALOG = {
  BGMI: [
    { id: 'erangel', name: 'Erangel', game: 'BGMI', imageUrl: '/map/bgmi/erangel.webp', hasAsset: true, aliases: ['erangel 2.0'] },
    { id: 'miramar', name: 'Miramar', game: 'BGMI', imageUrl: '/map/bgmi/miramar.webp', hasAsset: true, aliases: ['miramar 2.0'] },
    { id: 'sanhok', name: 'Sanhok', game: 'BGMI', imageUrl: '/map/bgmi/sanhok.webp', hasAsset: true, aliases: [] },
    { id: 'vikendi', name: 'Vikendi', game: 'BGMI', imageUrl: '/map/bgmi/vikendi.webp', hasAsset: true, aliases: ['vikendi 2.0'] },
    { id: 'karakin', name: 'Karakin', game: 'BGMI', imageUrl: '/map/bgmi/karakin.webp', hasAsset: true, aliases: [] },
    { id: 'taego', name: 'Taego', game: 'BGMI', imageUrl: '/map/bgmi/taego.webp', hasAsset: true, aliases: [] },
    { id: 'deston', name: 'Deston', game: 'BGMI', imageUrl: '/map/bgmi/deston.webp', hasAsset: true, aliases: [] },
    { id: 'paramo', name: 'Paramo', game: 'BGMI', imageUrl: '/map/bgmi/paramo.webp', hasAsset: true, aliases: [] },
    { id: 'rondo', name: 'Rondo', game: 'BGMI', imageUrl: '/map/bgmi/rondo.webp', hasAsset: true, aliases: [] },
  ],
  'Free Fire': [
    { id: 'bermuda', name: 'Bermuda', game: 'Free Fire', imageUrl: '/map/free%20fire/bermuda.png', hasAsset: true, aliases: ['bermuda remastered'] },
    { id: 'purgatory', name: 'Purgatory', game: 'Free Fire', imageUrl: '/map/free%20fire/purgatory.jpeg', hasAsset: true, aliases: [] },
    { id: 'kalahari', name: 'Kalahari', game: 'Free Fire', imageUrl: '/map/free%20fire/kalahari.jpeg', hasAsset: true, aliases: [] },
    { id: 'alpine', name: 'Alpine', game: 'Free Fire', imageUrl: '/map/free%20fire/alpine.jpeg', hasAsset: true, aliases: [] },
    { id: 'nexterra', name: 'Nexterra', game: 'Free Fire', imageUrl: '/map/free%20fire/nexterra.jpeg', hasAsset: true, aliases: ['nextera', 'next terra'] },
    { id: 'solara', name: 'Solara', game: 'Free Fire', imageUrl: '/map/free%20fire/solara.jpg', hasAsset: true, aliases: [] },
  ],
  ScarFall: [
    { id: 'mumbai', name: 'Mumbai', game: 'ScarFall', imageUrl: null, hasAsset: false, aliases: ['mumbai map'] },
    { id: 'andaman', name: 'Andaman', game: 'ScarFall', imageUrl: null, hasAsset: false, aliases: ['andaman map'] },
    { id: 'goa', name: 'Goa', game: 'ScarFall', imageUrl: null, hasAsset: false, aliases: ['goa map'] },
    { id: 'kirok', name: 'Kirok', game: 'ScarFall', imageUrl: null, hasAsset: false, aliases: ['kirok map'] },
    { id: 'snow-park', name: 'Snow Park', game: 'ScarFall', imageUrl: null, hasAsset: false, aliases: ['snowpark'] },
  ],
};

export function getMapsForGame(gameName) {
  const normalized = normalizeCatalogGame(gameName);
  return GAME_MAP_CATALOG[normalized] || GAME_MAP_CATALOG.BGMI;
}

export function getAllCatalogMaps() {
  return [...GAME_MAP_CATALOG.BGMI, ...GAME_MAP_CATALOG['Free Fire'], ...GAME_MAP_CATALOG.ScarFall];
}

export function resolveMapEntry(gameName, rawMapName) {
  const normalizedGame = normalizeCatalogGame(gameName);
  const catalog = getMapsForGame(normalizedGame);
  const cleanRaw = String(rawMapName || '').trim();
  if (!cleanRaw) {
    return catalog[0];
  }

  const lower = cleanRaw.toLowerCase();
  const direct = catalog.find(
    (m) =>
      m.id === lower ||
      m.name.toLowerCase() === lower ||
      (Array.isArray(m.aliases) && m.aliases.includes(lower))
  );
  if (direct) return direct;

  for (const entries of Object.values(GAME_MAP_CATALOG)) {
    const cross = entries.find(
      (m) =>
        m.id === lower ||
        m.name.toLowerCase() === lower ||
        (Array.isArray(m.aliases) && m.aliases.includes(lower))
    );
    if (cross) return cross;
  }

  return {
    id: lower.replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'custom',
    name: cleanRaw,
    game: normalizedGame,
    imageUrl: null,
    hasAsset: false,
    isLegacyCustom: true,
  };
}
