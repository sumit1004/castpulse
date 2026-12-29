export const SITE_ORIGIN = 'https://castpulse.online';
export const SITE_NAME = 'CastPulse';
export const DEFAULT_OG_IMAGE = `${SITE_ORIGIN}/og-castpulse.png`;
export const BRAND_LOGO_URL = `${SITE_ORIGIN}/favicon.svg`;

export const INDEXABLE_SEO_ROUTES = [
  {
    path: '/',
    title: 'CastPulse – Esports Tournament & OBS Overlay Software',
    description:
      'Manage Free Fire, BGMI and ScarFall tournaments with real-time leaderboards, OBS overlays, Champion Rush, live scoring and professional esports broadcast graphics.',
    h1: 'Esports Tournament Management & Live Broadcast Overlays',
    lead: 'Run Free Fire, BGMI, and ScarFall tournaments with real-time OBS browser-source overlays, multi-operator live scoring, Champion Rush tracking, and automated broadcast graphics.',
    keywords: 'esports tournament management, OBS overlay software, live leaderboard, Free Fire, BGMI, ScarFall, Champion Rush',
    changefreq: 'weekly',
    priority: '1.0',
    lastmod: '2026-12-29',
    ogType: 'website',
    breadcrumbs: [{ name: 'Home', path: '/' }],
    sections: [
      {
        heading: 'Supported Battle Royale Esports Titles',
        body: 'CastPulse provides dedicated scoring presets, map catalogs, and victory graphics for Free Fire MAX (12-team), BGMI (16-team), and ScarFall 2.0 (16-team) tournaments.',
      },
      {
        heading: 'Real-Time OBS Browser Source & Multi-Operator Desk',
        body: 'Connect one clean 1080p transparent OBS Browser Source URL while multiple crew operators update kills, player knock/revive/elimination states, and broadcast scenes simultaneously.',
      },
      {
        heading: 'Broadcast Graphics & Champion Rush Engine',
        body: 'Trigger full-screen Map Introductions, Team Logo and Team Image Introductions, New Kill Leader alerts, Elimination banners, Booyah/WWCD/Victory screens, Top 3 Podiums, and Champion Rush highlights.',
      },
    ],
    links: [
      { to: '/free-fire-overlay', label: 'Free Fire Overlay' },
      { to: '/bgmi-overlay', label: 'BGMI Overlay' },
      { to: '/scarfall-overlay', label: 'ScarFall Overlay' },
      { to: '/tournament-management', label: 'Tournament Management' },
      { to: '/features/live-leaderboard', label: 'Live Leaderboard' },
      { to: '/features/champion-rush', label: 'Champion Rush' },
      { to: '/guides/obs-setup', label: 'OBS Setup Guide' },
    ],
  },
  {
    path: '/free-fire-overlay',
    title: 'Free Fire Live Leaderboard & OBS Overlay | CastPulse',
    description:
      'Run 12-team Free Fire MAX tournaments with real-time OBS leaderboards, player knock and elimination tracking, Booyah graphics, and Champion Rush support.',
    h1: 'Free Fire Live Leaderboard & OBS Broadcast Overlay',
    lead: 'Built for 12-team Free Fire MAX lobbies with 12-point placement presets, live player status indicators, Booyah victory animations, and clean 1080p OBS browser-source output.',
    changefreq: 'weekly',
    priority: '0.9',
    lastmod: '2026-12-29',
    ogType: 'website',
    breadcrumbs: [
      { name: 'Home', path: '/' },
      { name: 'Free Fire Overlay', path: '/free-fire-overlay' },
    ],
    sections: [
      {
        heading: '12-Team Free Fire MAX Scoring & Leaderboard',
        body: 'Preconfigured 12-team squad grids, customizable placement points tables, automatic rank sorting, and live kill counters synchronized in real time via Socket.IO.',
      },
      {
        heading: 'Booyah Victory, Elimination & Map Introductions',
        body: 'Includes Bermuda, Purgatory, Kalahari, Alpine, Nexterra, and Solara map introductions, full-team photo elimination banners, and Booyah championship sequences.',
      },
    ],
    links: [
      { to: '/features/live-leaderboard', label: 'Live Leaderboard Features' },
      { to: '/features/champion-rush', label: 'Champion Rush Format' },
      { to: '/guides/obs-setup', label: 'OBS Setup Guide' },
      { to: '/bgmi-overlay', label: 'BGMI Overlay' },
    ],
  },
  {
    path: '/bgmi-overlay',
    title: 'BGMI Tournament Overlay & Live Leaderboard | CastPulse',
    description:
      'Produce 16-team BGMI broadcasts with live OBS leaderboards, knock/revive/elimination player tracking, Top 4 win prediction, and Chicken Dinner animations.',
    h1: 'BGMI Tournament Overlay & Live Leaderboard',
    lead: 'Engineered for 16-team BGMI lobbies (64 players) with real-time squad status dots, Top 4 win probability percentages, 9-map introductions, and Winner Winner Chicken Dinner graphics.',
    changefreq: 'weekly',
    priority: '0.9',
    lastmod: '2026-12-29',
    ogType: 'website',
    breadcrumbs: [
      { name: 'Home', path: '/' },
      { name: 'BGMI Overlay', path: '/bgmi-overlay' },
    ],
    sections: [
      {
        heading: '16-Team BGMI Lobby Control & Player Lifecycle',
        body: 'Manage 16 fixed squad slots with 1-click kill counters and individual alive (green), knocked (yellow), and eliminated (red) player states.',
      },
      {
        heading: 'Top 4 Win Prediction & Chicken Dinner Broadcasts',
        body: 'Automatically displays live winning probabilities inside the Top 4 Squads HUD and sequences final elimination into the full-screen Chicken Dinner and Top 3 Podium screens.',
      },
    ],
    links: [
      { to: '/features/live-leaderboard', label: 'Live Leaderboard' },
      { to: '/tournament-management', label: 'Tournament Management' },
      { to: '/guides/obs-setup', label: 'OBS Setup Guide' },
      { to: '/free-fire-overlay', label: 'Free Fire Overlay' },
    ],
  },
  {
    path: '/scarfall-overlay',
    title: 'ScarFall Tournament Overlay & Live Leaderboard | CastPulse',
    description:
      'Host configurable 16-team ScarFall 2.0 Battle Royale tournaments with Mumbai, Andaman, and Kirok map introductions, live OBS HUDs, and real-time scoring.',
    h1: 'ScarFall Tournament Overlay & Live Leaderboard',
    lead: 'Configurable 16-team ScarFall 2.0 Battle Royale tournament management featuring Mumbai, Andaman, and Kirok map introductions, ScarFall Victory graphics, and live OBS overlays.',
    changefreq: 'weekly',
    priority: '0.9',
    lastmod: '2026-12-29',
    ogType: 'website',
    breadcrumbs: [
      { name: 'Home', path: '/' },
      { name: 'ScarFall Overlay', path: '/scarfall-overlay' },
    ],
    sections: [
      {
        heading: 'Verified ScarFall 2.0 Map Catalog',
        body: 'Supports Battle Royale map introductions for Mumbai, Andaman, and Kirok, alongside centralized catalog previews for Goa (8v8 TDM) and Snow Park (4v4 TDM).',
      },
      {
        heading: 'Configurable 16-Team Format & ScarFall Branding',
        body: 'Uses CastPulse’s configurable 16-team, 64-player Battle Royale scoring engine with ScarFall Victory branding and persistent team logo and photograph rendering.',
      },
    ],
    links: [
      { to: '/tournament-management', label: 'Tournament Management' },
      { to: '/guides/obs-setup', label: 'OBS Setup Guide' },
      { to: '/bgmi-overlay', label: 'BGMI Overlay' },
      { to: '/free-fire-overlay', label: 'Free Fire Overlay' },
    ],
  },
  {
    path: '/tournament-management',
    title: 'Esports Tournament Management & Live Scoring Desk | CastPulse',
    description:
      'Create Free Fire, BGMI, and ScarFall tournaments with bulk team import, filename-matched logos and photos, custom points tables, and multi-operator crew controls.',
    h1: 'Esports Tournament Management & Multi-Operator Scoring Desk',
    lead: 'Set up 12-team or 16-team rosters in seconds with bulk team import, automatic asset matching, custom placement points, and role-based crew slot assignments.',
    changefreq: 'monthly',
    priority: '0.85',
    lastmod: '2026-12-29',
    ogType: 'website',
    breadcrumbs: [
      { name: 'Home', path: '/' },
      { name: 'Tournament Management', path: '/tournament-management' },
    ],
    sections: [
      {
        heading: 'Bulk Roster Import & Persistent Asset Matching',
        body: 'Paste numbered or plain team lists and bulk-upload team logos and team photographs matched automatically by filename to durable server-side storage.',
      },
      {
        heading: 'Multi-Operator Crew Coordination',
        body: 'Assign slot ranges and granular permissions (kills, player lifecycle, overlay controls) so multiple operators can score one live match without conflicts.',
      },
    ],
    links: [
      { to: '/features/live-leaderboard', label: 'Live Leaderboard' },
      { to: '/features/champion-rush', label: 'Champion Rush' },
      { to: '/guides/obs-setup', label: 'OBS Setup Guide' },
    ],
  },
  {
    path: '/features/live-leaderboard',
    title: 'Live Esports Leaderboard & Player Status Overlay | CastPulse',
    description:
      'Real-time 12-team and 16-team OBS leaderboards with alive, knocked, and eliminated player indicators, smooth rank transitions, and Champion Rush crowns.',
    h1: 'Live Esports Leaderboard & Real-Time Player Status HUD',
    lead: 'Keep viewers informed with real-time team rankings, live kills, total points, color-coded player indicators, animated elimination transitions, and external Champion Rush crowns.',
    changefreq: 'monthly',
    priority: '0.85',
    lastmod: '2026-12-29',
    ogType: 'website',
    breadcrumbs: [
      { name: 'Home', path: '/' },
      { name: 'Live Leaderboard', path: '/features/live-leaderboard' },
    ],
    sections: [
      {
        heading: 'Instant Rank Updates & Elimination Transitions',
        body: 'Team rows animate smoothly on rank changes and display a brief red elimination highlight before settling into their updated standings position.',
      },
      {
        heading: 'Template Builder Customization',
        body: 'Customize position, scale, row height, logo size, solid theme colors, and left/right Champion Rush crown placement on a 1920×1080 canvas.',
      },
    ],
    links: [
      { to: '/features/champion-rush', label: 'Champion Rush' },
      { to: '/free-fire-overlay', label: 'Free Fire Overlay' },
      { to: '/bgmi-overlay', label: 'BGMI Overlay' },
      { to: '/guides/obs-setup', label: 'OBS Setup Guide' },
    ],
  },
  {
    path: '/features/champion-rush',
    title: 'Champion Rush Tournament Format & Broadcast Graphics | CastPulse',
    description:
      'Run Champion Rush esports tournaments with configurable point thresholds, persistent gold qualification crowns, and subsequent-match championship rules.',
    h1: 'Champion Rush Tournament Format & Live Qualification Tracking',
    lead: 'Configure a custom cumulative points threshold where qualified teams earn an external golden crown and must win a subsequent match to claim the tournament championship.',
    changefreq: 'monthly',
    priority: '0.85',
    lastmod: '2026-12-29',
    ogType: 'website',
    breadcrumbs: [
      { name: 'Home', path: '/' },
      { name: 'Champion Rush', path: '/features/champion-rush' },
    ],
    sections: [
      {
        heading: 'Authoritative Champion Rush Qualification Rules',
        body: 'Teams that reach or exceed the configured Champion Rush target points become qualified for subsequent matches; the qualification match itself cannot award the title.',
      },
      {
        heading: 'External Crown & Championship Broadcast Presentation',
        body: 'Qualified squads receive a persistent golden row highlight and external left/right crown on the live leaderboard, plus dedicated championship celebration graphics upon winning a subsequent match.',
      },
    ],
    links: [
      { to: '/features/live-leaderboard', label: 'Live Leaderboard' },
      { to: '/tournament-management', label: 'Tournament Management' },
      { to: '/guides/obs-setup', label: 'OBS Setup Guide' },
    ],
  },
  {
    path: '/guides/obs-setup',
    title: 'OBS Browser Source Setup Guide for Esports Overlays | CastPulse',
    description:
      'Step-by-step guide to connecting CastPulse live leaderboards, team introductions, and broadcast graphics to OBS Studio using a transparent 1920×1080 Browser Source.',
    h1: 'OBS Browser Source Setup Guide for Live Esports Broadcasts',
    lead: 'Follow this 9-step production workflow to create a tournament, upload persistent team assets, configure a broadcast template, and go live in OBS Studio.',
    changefreq: 'monthly',
    priority: '0.85',
    lastmod: '2026-12-29',
    ogType: 'article',
    breadcrumbs: [
      { name: 'Home', path: '/' },
      { name: 'OBS Setup Guide', path: '/guides/obs-setup' },
    ],
    sections: [
      {
        heading: '9-Step OBS Production Workflow',
        body: 'Create your tournament, import team names, upload logos and photos, select a template, copy the OBS link, add a 1920×1080 Browser Source in OBS Studio, test visibility controls, and start the broadcast.',
      },
    ],
    links: [
      { to: '/tournament-management', label: 'Tournament Management' },
      { to: '/free-fire-overlay', label: 'Free Fire Overlay' },
      { to: '/bgmi-overlay', label: 'BGMI Overlay' },
      { to: '/scarfall-overlay', label: 'ScarFall Overlay' },
    ],
  },
  {
    path: '/terms',
    title: 'Terms & Conditions | CastPulse',
    description: 'Terms of service, acceptable use, and fair-play guidelines for the CastPulse esports broadcast platform.',
    h1: 'Terms & Conditions',
    lead: 'Governing terms for organizers, crew operators, and broadcasters using CastPulse.',
    changefreq: 'yearly',
    priority: '0.3',
    lastmod: '2026-12-29',
    ogType: 'website',
    breadcrumbs: [
      { name: 'Home', path: '/' },
      { name: 'Terms', path: '/terms' },
    ],
    sections: [],
    links: [{ to: '/privacy', label: 'Privacy Policy' }],
  },
  {
    path: '/privacy',
    title: 'Privacy Policy | CastPulse',
    description: 'Privacy and data handling policy for CastPulse tournament organizers, operators, and uploaded broadcast assets.',
    h1: 'Privacy Policy',
    lead: 'How CastPulse collects, stores, and protects account and tournament broadcast data.',
    changefreq: 'yearly',
    priority: '0.3',
    lastmod: '2026-12-29',
    ogType: 'website',
    breadcrumbs: [
      { name: 'Home', path: '/' },
      { name: 'Privacy Policy', path: '/privacy' },
    ],
    sections: [],
    links: [{ to: '/terms', label: 'Terms & Conditions' }],
  },
  {
    path: '/refund-policy',
    title: 'Access & Refund Policy | CastPulse',
    description: 'Studio access provisioning, renewal, and refund policy for CastPulse accounts.',
    h1: 'Access & Refund Policy',
    lead: 'Policy details for CastPulse studio access windows and organizer subscriptions.',
    changefreq: 'yearly',
    priority: '0.3',
    lastmod: '2026-12-29',
    ogType: 'website',
    breadcrumbs: [
      { name: 'Home', path: '/' },
      { name: 'Refund Policy', path: '/refund-policy' },
    ],
    sections: [],
    links: [{ to: '/terms', label: 'Terms & Conditions' }],
  },
];

export const NOINDEX_ROUTES_META = [
  { prefix: '/login', title: 'Sign In | CastPulse', description: 'Sign in to the CastPulse Broadcast Control Desk.' },
  { prefix: '/request-access', title: 'Request Studio Access | CastPulse', description: 'Request organizer access to CastPulse.' },
  { prefix: '/register', title: 'Request Studio Access | CastPulse', description: 'Request organizer access to CastPulse.' },
  { prefix: '/forgot-password', title: 'Forgot Password | CastPulse', description: 'Reset your CastPulse account password.' },
  { prefix: '/reset-password', title: 'Reset Password | CastPulse', description: 'Set a new CastPulse account password.' },
  { prefix: '/standings', title: 'Live Tournament Standings | CastPulse', description: 'Live esports tournament standings.' },
  { prefix: '/overlay', title: 'OBS Broadcast Overlay | CastPulse', description: 'CastPulse OBS Browser Source output.' },
  { prefix: '/dashboard', title: 'Broadcast Studio | CastPulse', description: 'CastPulse Organizer Broadcast Studio.' },
  { prefix: '/control', title: 'Live Control Panel | CastPulse', description: 'CastPulse Live Scoring & Broadcast Control.' },
  { prefix: '/admin', title: 'Admin Console | CastPulse', description: 'CastPulse System Administration.' },
];

export function normalizePathname(pathname = '/') {
  const clean = String(pathname || '/').split('?')[0].split('#')[0];
  if (clean === '/' || clean === '') return '/';
  return clean.replace(/\/+$/, '');
}

export function getSeoMetaForPath(pathname = '/') {
  const norm = normalizePathname(pathname);
  const indexable = INDEXABLE_SEO_ROUTES.find((r) => r.path === norm);
  if (indexable) {
    return {
      ...indexable,
      canonical: `${SITE_ORIGIN}${indexable.path === '/' ? '/' : indexable.path}`,
      robots: 'index, follow',
      isIndexable: true,
    };
  }
  const noindexMatch = NOINDEX_ROUTES_META.find(
    (r) => norm === r.prefix || norm.startsWith(`${r.prefix}/`)
  );
  if (noindexMatch) {
    return {
      path: norm,
      title: noindexMatch.title,
      description: noindexMatch.description,
      canonical: `${SITE_ORIGIN}${norm}`,
      robots: 'noindex, nofollow',
      ogType: 'website',
      isIndexable: false,
    };
  }
  return {
    path: norm,
    title: 'Page Not Found | CastPulse',
    description: 'The requested CastPulse page could not be found.',
    canonical: `${SITE_ORIGIN}/`,
    robots: 'noindex, nofollow',
    ogType: 'website',
    isIndexable: false,
  };
}

export function buildStructuredDataForRoute(meta) {
  if (!meta?.isIndexable) return [];

  const schemas = [];

  if (meta.path === '/') {
    schemas.push({
      '@context': 'https://schema.org',
      '@type': 'WebSite',
      name: SITE_NAME,
      url: `${SITE_ORIGIN}/`,
      description: meta.description,
    });
    schemas.push({
      '@context': 'https://schema.org',
      '@type': 'Organization',
      name: SITE_NAME,
      url: `${SITE_ORIGIN}/`,
      logo: BRAND_LOGO_URL,
      parentOrganization: {
        '@type': 'Organization',
        name: 'TARQ Digital',
        url: 'https://tarqdigital.in/',
      },
    });
    schemas.push({
      '@context': 'https://schema.org',
      '@type': 'SoftwareApplication',
      name: SITE_NAME,
      applicationCategory: 'MultimediaApplication',
      operatingSystem: 'Web, OBS Studio Browser Source',
      url: `${SITE_ORIGIN}/`,
      description: meta.description,
      featureList: [
        'Free Fire, BGMI, and ScarFall live tournament scoring',
        '1080p transparent OBS Browser Source overlays',
        'Champion Rush qualification tracking and crowns',
        'Multi-operator crew scoring and broadcast director controls',
        'Team Logo and Team Image broadcast introductions',
      ],
    });
  }

  if (meta.path === '/guides/obs-setup') {
    schemas.push({
      '@context': 'https://schema.org',
      '@type': 'TechArticle',
      headline: meta.h1,
      description: meta.description,
      url: meta.canonical,
      image: DEFAULT_OG_IMAGE,
      dateModified: meta.lastmod || '2026-12-29',
      publisher: {
        '@type': 'Organization',
        name: SITE_NAME,
        url: `${SITE_ORIGIN}/`,
      },
    });
  }

  if (Array.isArray(meta.breadcrumbs) && meta.breadcrumbs.length > 1) {
    schemas.push({
      '@context': 'https://schema.org',
      '@type': 'BreadcrumbList',
      itemListElement: meta.breadcrumbs.map((b, idx) => ({
        '@type': 'ListItem',
        position: idx + 1,
        name: b.name,
        item: `${SITE_ORIGIN}${b.path === '/' ? '/' : b.path}`,
      })),
    });
  }

  return schemas;
}
