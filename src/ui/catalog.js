// Alle Apps, die Flimmer von Haus aus kennt.
//
//   light / deep  Farbe des eingeschalteten Bildschirms (hell und dunkel)
//   ink           Schriftfarbe darauf
//   music         läuft weiter, wenn man die App verlässt
//   nav           'web'  Flimmer steuert die Seite per Pfeiltasten
//                 'tv'   die Seite hat eine eigene Fernseh-Bedienung
//   native        Kennung der Windows-App, die stattdessen gestartet wird
//   search        Adresse der Suche, {q} steht für den Suchbegriff
//   player        Adressen, auf denen die Pfeiltasten dem Videoplayer gehören

export const CATEGORIES = [
  { id: 'video', name: 'Filme und Serien' },
  { id: 'free', name: 'Gratis mit Werbung' },
  { id: 'anime', name: 'Anime und Asien' },
  { id: 'tv', name: 'Fernsehen und Mediatheken' },
  { id: 'sport', name: 'Sport' },
  { id: 'live', name: 'Clips und Livestreams' },
  { id: 'music', name: 'Musik' },
  { id: 'audio', name: 'Radio, Podcasts und Hörbücher' },
  { id: 'own', name: 'Eigene' },
];

const YT_TV_URL = 'https://www.youtube.com/tv';

export const CATALOG = [
  { id: 'netflix', name: 'Netflix', cat: 'video', url: 'https://www.netflix.com/browse', light: '#d4182a', deep: '#4d0410', player: '/watch/', search: 'https://www.netflix.com/search?q={q}' },
  { id: 'disney', name: 'Disney+', cat: 'video', url: 'https://www.disneyplus.com/', light: '#2a8fa8', deep: '#04263f', player: '/play/', search: 'https://www.disneyplus.com/browse/search?q={q}' },
  { id: 'prime', name: 'Prime Video', cat: 'video', url: 'https://www.primevideo.com/', light: '#2f8df5', deep: '#052a5e', search: 'https://www.primevideo.com/search/?phrase={q}' },
  { id: 'hbomax', name: 'HBO Max', cat: 'video', url: 'https://play.hbomax.com/', light: '#8f7ce8', deep: '#1c1240', player: '/video/watch/', search: 'https://play.hbomax.com/search/result?q={q}' },
  { id: 'appletv', name: 'Apple TV', cat: 'video', url: 'https://tv.apple.com/', native: 'AppleInc.AppleTVWin_', light: '#e9ecee', deep: '#7d868c', ink: '#0b0d0e' },
  { id: 'paramount', name: 'Paramount+', cat: 'video', url: 'https://www.paramountplus.com/', light: '#3f6bff', deep: '#0a1a63', search: 'https://www.paramountplus.com/search/?q={q}' },
  { id: 'rtl', name: 'RTL+', cat: 'video', url: 'https://plus.rtl.de/', light: '#e8456b', deep: '#3f1064', search: 'https://plus.rtl.de/suche?term={q}' },
  { id: 'wow', name: 'WOW', cat: 'video', url: 'https://www.wowtv.de/', light: '#4f7dff', deep: '#141a5c' },
  { id: 'canal', name: 'Canal+', cat: 'video', url: 'https://www.canalplus.com/at/', light: '#dfe3e5', deep: '#6d7679', ink: '#0a0c0d' },
  { id: 'discovery', name: 'discovery+', cat: 'video', url: 'https://www.discoveryplus.com/', light: '#3f7bff', deep: '#0b1f66' },
  { id: 'magenta', name: 'MagentaTV', cat: 'video', url: 'https://tv.magenta.at/', light: '#f0389a', deep: '#6e0845' },
  { id: 'mubi', name: 'MUBI', cat: 'video', url: 'https://mubi.com/de', light: '#5f86f5', deep: '#13205e', search: 'https://mubi.com/de/search/films?query={q}' },
  { id: 'sooner', name: 'Sooner', cat: 'video', url: 'https://sooner.de/', light: '#f25f4c', deep: '#5c1230', search: 'https://sooner.de/de/search?q={q}' },
  { id: 'vodclub', name: 'Kino VOD Club', cat: 'video', url: 'https://www.vodclub.online/', light: '#d9b26a', deep: '#54380f', ink: '#171003' },
  { id: 'filmfriend', name: 'filmfriend', cat: 'video', url: 'https://www.filmfriend.at/', light: '#46c2a5', deep: '#0b4a40', ink: '#02140f' },
  { id: 'hayu', name: 'hayu', cat: 'video', url: 'https://www.hayu.com/', light: '#ff6d86', deep: '#7a1233' },
  { id: 'curiosity', name: 'Curiosity Stream', cat: 'video', url: 'https://curiositystream.com/', light: '#f7a93b', deep: '#7a4300', ink: '#1b0f00', search: 'https://curiositystream.com/search/{q}' },
  { id: 'nebula', name: 'Nebula', cat: 'video', url: 'https://nebula.tv/', light: '#5aa9f0', deep: '#152a63', search: 'https://nebula.tv/search?q={q}' },
  { id: 'dropout', name: 'Dropout', cat: 'video', url: 'https://www.dropout.tv/', light: '#f7dc4a', deep: '#86690a', ink: '#171200', search: 'https://www.dropout.tv/search?q={q}' },

  { id: 'plex', name: 'Plex', cat: 'free', url: 'https://app.plex.tv/', light: '#f0b323', deep: '#7a4f00', ink: '#1b1200' },
  { id: 'rakuten', name: 'Rakuten TV', cat: 'free', url: 'https://www.rakuten.tv/at', light: '#e0454f', deep: '#55091a', search: 'https://www.rakuten.tv/at/search?q={q}' },
  { id: 'pluto', name: 'Pluto TV', cat: 'free', url: 'https://pluto.tv/', light: '#f5e04d', deep: '#7c6b0a', ink: '#161300', search: 'https://pluto.tv/search?q={q}' },
  { id: 'netzkino', name: 'Netzkino', cat: 'free', url: 'https://www.netzkino.de/', light: '#e05a3a', deep: '#541507', search: 'https://www.netzkino.de/search?q={q}' },
  { id: 'wedotv', name: 'wedotv', cat: 'free', url: 'https://www.wedotv.com/', light: '#48b6e8', deep: '#0a3a5c' },
  { id: 'archive', name: 'Internet Archive', cat: 'free', url: 'https://archive.org/details/movies', light: '#c9ced0', deep: '#59636a', ink: '#0a0c0d', search: 'https://archive.org/search?query={q}' },

  { id: 'crunchyroll', name: 'Crunchyroll', cat: 'anime', url: 'https://www.crunchyroll.com/', light: '#ff8a2b', deep: '#8a3400', ink: '#1a0a00', player: '/watch/', search: 'https://www.crunchyroll.com/search?q={q}' },
  { id: 'viki', name: 'Rakuten Viki', cat: 'anime', url: 'https://www.viki.com/', light: '#3fb0f5', deep: '#0a3f73', search: 'https://www.viki.com/search?q={q}' },
  { id: 'adn', name: 'ADN', cat: 'anime', url: 'https://animationdigitalnetwork.com/de/', light: '#3a8cff', deep: '#0a2570' },
  { id: 'iqiyi', name: 'iQIYI', cat: 'anime', url: 'https://www.iq.com/', light: '#3bd957', deep: '#0b5a1c', ink: '#021405', search: 'https://www.iq.com/search?query={q}' },

  { id: 'orfon', name: 'ORF ON', cat: 'tv', url: 'https://on.orf.at/', light: '#4b7bb5', deep: '#0c2340', search: 'https://on.orf.at/suche?q={q}' },
  { id: 'servustv', name: 'ServusTV', cat: 'tv', url: 'https://www.servustv.com/', light: '#d9484f', deep: '#5a0d1f', search: 'https://www.servustv.com/search?q={q}' },
  { id: 'joyn', name: 'Joyn', cat: 'tv', url: 'https://www.joyn.at/', light: '#c9a7ff', deep: '#5b34a6', ink: '#160a2e', search: 'https://www.joyn.at/suche?q={q}' },
  { id: 'ard', name: 'ARD Mediathek', cat: 'tv', url: 'https://www.ardmediathek.de/', light: '#3d63d8', deep: '#0a1650', search: 'https://www.ardmediathek.de/suche/{q}' },
  { id: 'zdf', name: 'ZDF', cat: 'tv', url: 'https://www.zdf.de/', light: '#ff7d33', deep: '#8f2f00', ink: '#1c0800', search: 'https://www.zdf.de/suche?q={q}' },
  { id: 'arte', name: 'Arte', cat: 'tv', url: 'https://www.arte.tv/de/', light: '#ff6a3d', deep: '#7d1d06', search: 'https://www.arte.tv/de/search/?q={q}' },
  { id: 'dreisat', name: '3sat', cat: 'tv', url: 'https://www.3sat.de/', light: '#e2604a', deep: '#54130b', search: 'https://www.3sat.de/suche?q={q}' },
  { id: 'kika', name: 'KiKA', cat: 'tv', url: 'https://www.kika.de/', light: '#4fc3f0', deep: '#0a4a6b', ink: '#02131b' },
  { id: 'zattoo', name: 'Zattoo', cat: 'tv', url: 'https://zattoo.com/', light: '#ff8640', deep: '#7d2c00', ink: '#1c0900' },
  { id: 'simpli', name: 'simpli', cat: 'tv', url: 'https://www.simpli.at/', light: '#e24c62', deep: '#4f0a22' },
  { id: 'srf', name: 'Play SRF', cat: 'tv', url: 'https://www.srf.ch/play/tv', light: '#d8404a', deep: '#4a0812', search: 'https://www.srf.ch/play/tv/suche?query={q}' },

  { id: 'dazn', name: 'DAZN', cat: 'sport', url: 'https://www.dazn.com/', light: '#eef25a', deep: '#8c8f14', ink: '#141500' },
  { id: 'redbull', name: 'Red Bull TV', cat: 'sport', url: 'https://www.redbull.com/at-de/discover', light: '#4a6be0', deep: '#0c1a55' },
  { id: 'f1tv', name: 'F1 TV', cat: 'sport', url: 'https://f1tv.formula1.com/', light: '#ff4438', deep: '#6b0a05' },
  { id: 'laola1', name: 'LAOLA1', cat: 'sport', url: 'https://www.laola1.at/', light: '#e5483f', deep: '#560c0c' },

  { id: 'youtube', name: 'YouTube', cat: 'live', url: YT_TV_URL, webUrl: 'https://www.youtube.com/', light: '#ff5a47', deep: '#a3110b', nav: 'tv', player: '/watch', search: 'https://www.youtube.com/results?search_query={q}' },
  { id: 'twitch', name: 'Twitch', cat: 'live', url: 'https://www.twitch.tv/', light: '#a56bff', deep: '#36127a', search: 'https://www.twitch.tv/search?term={q}' },
  { id: 'kick', name: 'Kick', cat: 'live', url: 'https://kick.com/', light: '#6df24a', deep: '#1c6b10', ink: '#051503', search: 'https://kick.com/search?query={q}' },
  { id: 'tiktok', name: 'TikTok', cat: 'live', url: 'https://www.tiktok.com/', light: '#4fe3e0', deep: '#7a1038', ink: '#041414', search: 'https://www.tiktok.com/search?q={q}' },
  { id: 'vimeo', name: 'Vimeo', cat: 'live', url: 'https://vimeo.com/watch', light: '#3cc3f2', deep: '#08506e', ink: '#02141b', search: 'https://vimeo.com/search?q={q}' },

  { id: 'spotify', name: 'Spotify', cat: 'music', url: 'https://open.spotify.com/', light: '#35dd72', deep: '#0b6b32', ink: '#021407', music: true, search: 'https://open.spotify.com/search/{q}' },
  { id: 'ytmusic', name: 'YouTube Music', cat: 'music', url: 'https://music.youtube.com/', light: '#f2453d', deep: '#5e0808', music: true, search: 'https://music.youtube.com/search?q={q}' },
  { id: 'applemusic', name: 'Apple Music', cat: 'music', url: 'https://music.apple.com/', light: '#ff5470', deep: '#8f0f2b', music: true, search: 'https://music.apple.com/at/search?term={q}' },
  { id: 'soundcloud', name: 'SoundCloud', cat: 'music', url: 'https://soundcloud.com/', light: '#ff7a1f', deep: '#8a3000', ink: '#1c0900', music: true, search: 'https://soundcloud.com/search?q={q}' },
  { id: 'deezer', name: 'Deezer', cat: 'music', url: 'https://www.deezer.com/', light: '#b45cff', deep: '#3d0b78', music: true, search: 'https://www.deezer.com/search/{q}' },
  { id: 'tidal', name: 'Tidal', cat: 'music', url: 'https://listen.tidal.com/', light: '#dfe6ea', deep: '#6b757b', ink: '#0a0c0d', music: true, search: 'https://tidal.com/search?q={q}' },
  { id: 'amazonmusic', name: 'Amazon Music', cat: 'music', url: 'https://music.amazon.de/', light: '#3fd0e6', deep: '#0a4f6b', ink: '#02151a', music: true, search: 'https://music.amazon.de/search/{q}' },
  { id: 'qobuz', name: 'Qobuz', cat: 'music', url: 'https://play.qobuz.com/', light: '#7fa6d6', deep: '#1c2f4d', music: true, search: 'https://play.qobuz.com/search?q={q}' },
  { id: 'bandcamp', name: 'Bandcamp', cat: 'music', url: 'https://bandcamp.com/', light: '#4aa8b8', deep: '#0c4450', music: true, search: 'https://bandcamp.com/search?q={q}' },

  { id: 'orfsound', name: 'ORF Sound', cat: 'audio', url: 'https://sound.orf.at/', light: '#5f9fd8', deep: '#0f2f52', music: true, search: 'https://sound.orf.at/suche?q={q}' },
  { id: 'radioat', name: 'radio.at', cat: 'audio', url: 'https://www.radio.at/', light: '#5fd06a', deep: '#125a22', ink: '#03140a', music: true, search: 'https://www.radio.at/search?q={q}' },
  { id: 'tunein', name: 'TuneIn', cat: 'audio', url: 'https://tunein.com/', light: '#36d6c0', deep: '#0a5a55', ink: '#021512', music: true, search: 'https://tunein.com/search/?query={q}' },
  { id: 'ardsounds', name: 'ARD Sounds', cat: 'audio', url: 'https://www.ardsounds.de/', light: '#4f74e6', deep: '#0c1c5c', music: true, search: 'https://www.ardsounds.de/suche/{q}/' },
  { id: 'pocketcasts', name: 'Pocket Casts', cat: 'audio', url: 'https://play.pocketcasts.com/', light: '#f55246', deep: '#630d0b', music: true, search: 'https://pocketcasts.com/search?q={q}' },
  { id: 'audible', name: 'Audible', cat: 'audio', url: 'https://www.audible.de/', light: '#f9a02e', deep: '#7d4300', ink: '#1c0f00', music: true, search: 'https://www.audible.de/search?keywords={q}' },
];

export const DEFAULT_PINS = ['netflix', 'spotify', 'youtube', 'twitch', 'disney', 'prime', 'orfon'];

export const OWN_COLORS = [
  { name: 'Türkis', light: '#2fb8a6', deep: '#07443d' },
  { name: 'Blau', light: '#4a86f7', deep: '#0b2566' },
  { name: 'Violett', light: '#9a6cf5', deep: '#2f1270' },
  { name: 'Rosa', light: '#f2609a', deep: '#6b0f38' },
  { name: 'Orange', light: '#f98a3c', deep: '#7a3200', ink: '#1c0a00' },
  { name: 'Weiß', light: '#e6e9ea', deep: '#7b8488', ink: '#0b0d0e' },
];
