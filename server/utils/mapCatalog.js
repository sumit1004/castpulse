import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const CLIENT_PUBLIC_DIR = path.resolve(__dirname, '..', '..', 'client', 'public');

function verifyPublicAsset(relativeFilePath) {
  if (!relativeFilePath) return false;
  try {
    const cleanRel = relativeFilePath.replace(/^\/+/, '').replace(/\//g, path.sep);
    const fullPath = path.join(CLIENT_PUBLIC_DIR, cleanRel);
    return fs.existsSync(fullPath) && fs.statSync(fullPath).size > 0;
  } catch {
    return false;
  }
}

import { normalizeGameName } from './gameConfig.js';

export function normalizeCatalogGame(gameName) {
  return normalizeGameName(gameName) || 'BGMI';
}

const RAW_MAP_CATALOG = {
  BGMI: [
    { id: 'erangel', name: 'Erangel', aliases: ['erangel 2.0'], file: 'map/bgmi/erangel.webp', url: '/map/bgmi/erangel.webp' },
    { id: 'miramar', name: 'Miramar', aliases: ['miramar 2.0'], file: 'map/bgmi/miramar.webp', url: '/map/bgmi/miramar.webp' },
    { id: 'sanhok', name: 'Sanhok', aliases: [], file: 'map/bgmi/sanhok.webp', url: '/map/bgmi/sanhok.webp' },
    { id: 'vikendi', name: 'Vikendi', aliases: ['vikendi 2.0'], file: 'map/bgmi/vikendi.webp', url: '/map/bgmi/vikendi.webp' },
    { id: 'karakin', name: 'Karakin', aliases: [], file: 'map/bgmi/karakin.webp', url: '/map/bgmi/karakin.webp' },
    { id: 'taego', name: 'Taego', aliases: [], file: 'map/bgmi/taego.webp', url: '/map/bgmi/taego.webp' },
    { id: 'deston', name: 'Deston', aliases: [], file: 'map/bgmi/deston.webp', url: '/map/bgmi/deston.webp' },
    { id: 'paramo', name: 'Paramo', aliases: [], file: 'map/bgmi/paramo.webp', url: '/map/bgmi/paramo.webp' },
    { id: 'rondo', name: 'Rondo', aliases: [], file: 'map/bgmi/rondo.webp', url: '/map/bgmi/rondo.webp' },
  ],
  'Free Fire': [
    { id: 'bermuda', name: 'Bermuda', aliases: ['bermuda remastered'], file: 'map/free fire/bermuda.png', url: '/map/free%20fire/bermuda.png' },
    { id: 'purgatory', name: 'Purgatory', aliases: [], file: 'map/free fire/purgatory.jpeg', url: '/map/free%20fire/purgatory.jpeg' },
    { id: 'kalahari', name: 'Kalahari', aliases: [], file: 'map/free fire/kalahari.jpeg', url: '/map/free%20fire/kalahari.jpeg' },
    { id: 'alpine', name: 'Alpine', aliases: [], file: 'map/free fire/alpine.jpeg', url: '/map/free%20fire/alpine.jpeg' },
    { id: 'nexterra', name: 'Nexterra', aliases: ['nextera', 'next terra'], file: 'map/free fire/nexterra.jpeg', url: '/map/free%20fire/nexterra.jpeg' },
    { id: 'solara', name: 'Solara', aliases: [], file: 'map/free fire/solara.jpg', url: '/map/free%20fire/solara.jpg' },
  ],
  ScarFall: [
    { id: 'mumbai', name: 'Mumbai', mode: 'BR', isTdm: false, aliases: ['mumbai map'], file: 'map/scarfall/mumbai.jpeg', url: '/map/scarfall/mumbai.jpeg' },
    { id: 'andaman', name: 'Andaman', mode: 'BR', isTdm: false, aliases: ['andaman & nicobar', 'andaman nicobar', 'andaman map'], file: 'map/scarfall/andaman.png', url: '/map/scarfall/andaman.png' },
    { id: 'kirok', name: 'Kirok', mode: 'BR', isTdm: false, aliases: ['kirok map'], file: 'map/scarfall/Kirok.jpeg', url: '/map/scarfall/Kirok.jpeg' },
    { id: 'goa', name: 'Goa', mode: '8v8 TDM', isTdm: true, aliases: ['goa map'], file: 'map/scarfall/goa.jpg', url: '/map/scarfall/goa.jpg' },
    { id: 'snow-park', name: 'Snow Park', mode: '4v4 TDM', isTdm: true, aliases: ['snowpark', 'snow park map'], file: 'map/scarfall/snowpark.png', url: '/map/scarfall/snowpark.png' },
  ],
};

function hydrateCatalog() {
  const hydrated = {};
  for (const [game, entries] of Object.entries(RAW_MAP_CATALOG)) {
    hydrated[game] = entries.map((entry) => {
      const diskExists = verifyPublicAsset(entry.file);
      return {
        id: entry.id,
        name: entry.name,
        game,
        mode: entry.mode || 'BR',
        isTdm: Boolean(entry.isTdm),
        aliases: entry.aliases,
        imageUrl: diskExists ? entry.url : null,
        hasAsset: diskExists,
      };
    });
  }
  return hydrated;
}

export const GAME_MAP_CATALOG = hydrateCatalog();

export function getMapsForGame(gameName, { includeTdm = false } = {}) {
  const normalized = normalizeCatalogGame(gameName);
  const list = GAME_MAP_CATALOG[normalized] || GAME_MAP_CATALOG.BGMI;
  return includeTdm ? list : list.filter((m) => !m.isTdm);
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

  // Fallback cross-game lookup in case a tournament switched game preset or legacy label exists
  for (const entries of Object.values(GAME_MAP_CATALOG)) {
    const cross = entries.find(
      (m) =>
        m.id === lower ||
        m.name.toLowerCase() === lower ||
        (Array.isArray(m.aliases) && m.aliases.includes(lower))
    );
    if (cross) return cross;
  }

  // Legacy custom map compatibility without breaking historical values
  return {
    id: lower.replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'custom',
    name: cleanRaw,
    game: normalizedGame,
    imageUrl: null,
    hasAsset: false,
    isLegacyCustom: true,
  };
}
