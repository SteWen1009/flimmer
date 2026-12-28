// Alle Apps, die Flimmer von Haus aus kennt.
//
//   light / deep  Farbe des eingeschalteten Bildschirms (hell und dunkel)
//   ink           Schriftfarbe darauf
//   music         läuft weiter, wenn man die App verlässt
//   nav           'web'  Flimmer steuert die Seite per Pfeiltasten
//                 'tv'   die Seite hat eine eigene Fernseh-Bedienung
//   player        Adressen, auf denen die Pfeiltasten dem Videoplayer gehören

export const CATEGORIES = [
  { id: 'video', name: 'Filme und Serien' },
  { id: 'live', name: 'Clips und Livestreams' },
  { id: 'tv', name: 'Fernsehen' },
  { id: 'music', name: 'Musik' },
  { id: 'own', name: 'Eigene' },
];

const YT_TV_URL = 'https://www.youtube.com/tv';

export const CATALOG = [
  { id: 'netflix', name: 'Netflix', cat: 'video', url: 'https://www.netflix.com/browse', light: '#d4182a', deep: '#4d0410', player: '/watch/' },
  { id: 'disney', name: 'Disney+', cat: 'video', url: 'https://www.disneyplus.com/', light: '#2a8fa8', deep: '#04263f', player: '/play/' },
  { id: 'prime', name: 'Prime Video', cat: 'video', url: 'https://www.primevideo.com/', light: '#2f8df5', deep: '#052a5e' },
  { id: 'hbomax', name: 'HBO Max', cat: 'video', url: 'https://play.hbomax.com/', light: '#8f7ce8', deep: '#1c1240', player: '/video/watch/' },
  { id: 'appletv', name: 'Apple TV', cat: 'video', url: 'https://tv.apple.com/', light: '#e9ecee', deep: '#7d868c', ink: '#0b0d0e' },
  { id: 'crunchyroll', name: 'Crunchyroll', cat: 'video', url: 'https://www.crunchyroll.com/', light: '#ff8a2b', deep: '#8a3400', ink: '#1a0a00', player: '/watch/' },
  { id: 'paramount', name: 'Paramount+', cat: 'video', url: 'https://www.paramountplus.com/', light: '#3f6bff', deep: '#0a1a63' },
  { id: 'rtl', name: 'RTL+', cat: 'video', url: 'https://plus.rtl.de/', light: '#e8456b', deep: '#3f1064' },
  { id: 'plex', name: 'Plex', cat: 'video', url: 'https://app.plex.tv/', light: '#f0b323', deep: '#7a4f00', ink: '#1b1200' },

  { id: 'youtube', name: 'YouTube', cat: 'live', url: YT_TV_URL, webUrl: 'https://www.youtube.com/', light: '#ff5a47', deep: '#a3110b', nav: 'tv', player: '/watch' },
  { id: 'twitch', name: 'Twitch', cat: 'live', url: 'https://www.twitch.tv/', light: '#a56bff', deep: '#36127a' },
  { id: 'kick', name: 'Kick', cat: 'live', url: 'https://kick.com/', light: '#6df24a', deep: '#1c6b10', ink: '#051503' },
  { id: 'dazn', name: 'DAZN', cat: 'live', url: 'https://www.dazn.com/', light: '#eef25a', deep: '#8c8f14', ink: '#141500' },

  { id: 'orfon', name: 'ORF ON', cat: 'tv', url: 'https://on.orf.at/', light: '#4b7bb5', deep: '#0c2340' },
  { id: 'servustv', name: 'ServusTV', cat: 'tv', url: 'https://www.servustv.com/', light: '#d9484f', deep: '#5a0d1f' },
  { id: 'joyn', name: 'Joyn', cat: 'tv', url: 'https://www.joyn.at/', light: '#c9a7ff', deep: '#5b34a6', ink: '#160a2e' },
  { id: 'ard', name: 'ARD Mediathek', cat: 'tv', url: 'https://www.ardmediathek.de/', light: '#3d63d8', deep: '#0a1650' },
  { id: 'zdf', name: 'ZDF', cat: 'tv', url: 'https://www.zdf.de/', light: '#ff7d33', deep: '#8f2f00', ink: '#1c0800' },
  { id: 'arte', name: 'Arte', cat: 'tv', url: 'https://www.arte.tv/de/', light: '#ff6a3d', deep: '#7d1d06' },

  { id: 'spotify', name: 'Spotify', cat: 'music', url: 'https://open.spotify.com/', light: '#35dd72', deep: '#0b6b32', ink: '#021407', music: true },
  { id: 'ytmusic', name: 'YouTube Music', cat: 'music', url: 'https://music.youtube.com/', light: '#f2453d', deep: '#5e0808', music: true },
  { id: 'applemusic', name: 'Apple Music', cat: 'music', url: 'https://music.apple.com/', light: '#ff5470', deep: '#8f0f2b', music: true },
  { id: 'soundcloud', name: 'SoundCloud', cat: 'music', url: 'https://soundcloud.com/', light: '#ff7a1f', deep: '#8a3000', ink: '#1c0900', music: true },
  { id: 'deezer', name: 'Deezer', cat: 'music', url: 'https://www.deezer.com/', light: '#b45cff', deep: '#3d0b78', music: true },
  { id: 'tidal', name: 'Tidal', cat: 'music', url: 'https://listen.tidal.com/', light: '#dfe6ea', deep: '#6b757b', ink: '#0a0c0d', music: true },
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
