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
    { id: 'mumbai', name: 'Mumbai', game: 'ScarFall', mode: 'BR', isTdm: false, imageUrl: '/map/scarfall/mumbai.jpeg', hasAsset: true, aliases: ['mumbai map'] },
    { id: 'andaman', name: 'Andaman', game: 'ScarFall', mode: 'BR', isTdm: false, imageUrl: '/map/scarfall/andaman.png', hasAsset: true, aliases: ['andaman & nicobar', 'andaman nicobar', 'andaman map'] },
    { id: 'kirok', name: 'Kirok', game: 'ScarFall', mode: 'BR', isTdm: false, imageUrl: '/map/scarfall/Kirok.jpeg', hasAsset: true, aliases: ['kirok map'] },
    { id: 'goa', name: 'Goa', game: 'ScarFall', mode: '8v8 TDM', isTdm: true, imageUrl: '/map/scarfall/goa.jpg', hasAsset: true, aliases: ['goa map'] },
    { id: 'snow-park', name: 'Snow Park', game: 'ScarFall', mode: '4v4 TDM', isTdm: true, imageUrl: '/map/scarfall/snowpark.png', hasAsset: true, aliases: ['snowpark', 'snow park map'] },
  ],
};

export function getMapsForGame(gameName, { includeTdm = false } = {}) {
  const normalized = normalizeCatalogGame(gameName);
  const list = GAME_MAP_CATALOG[normalized] || GAME_MAP_CATALOG.BGMI;
  return includeTdm ? list : list.filter((m) => !m.isTdm);
}

export function getAllCatalogMaps() {
  return [...GAME_MAP_CATALOG.BGMI, ...GAME_MAP_CATALOG['Free Fire'], ...GAME_MAP_CATALOG.ScarFall];
}

export function resolveMapEntry(gameName, rawMapName) {
  const normalizedGame = normalizeCatalogGame(gameName);
  const catalog = getMapsForGame(normalizedGame, { includeTdm: true });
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
