const fs = require('node:fs');
const path = require('node:path');
const { sanitizeViewedDecks } = require('../renderer/deck-library.mjs');
const { sanitizeLayout, sanitizePresets, sanitizeModularAppearance, starterPresets } = require('../renderer/modular-layout.mjs');

const THEMES = ['aura', 'etk', 'hirochi', 'ibishu', 'bmw', 'porsche', 'ferrari', 'custom'];
const WIDGETS = ['media', 'vehicle', 'journey'];
const DECKS = ['plaid-track','martin', 'm235', 'model-s', 'model-three', 'civetta', 'homosexual', 'iadnuyh', 'ultra', 'atlas', 'gt-atlas', 'pure', 'sound', 'lyrics', 'modular', 'levels', 'vivace', 'reality', 'era'];
const DEFAULTS = Object.freeze({
  notificationsEnabled:false,notificationsScope:'all',notificationPromptSeen:false,notificationPreviews:true, mobilePort:49259, mobileLanding:false, excludeBeamngAudio:true, cameraFps:5,renderDistance:120,trafficView:'full',realityFps:12,realityQuality:'balanced',liveCarModel:true,crashCam:true,crashCamCollapsed:false,cinematicCrashes:true,cinematicJumps:true,cinematicTarget:'app',cinematicQuality:'high',cinematicFps:30,momentOverlays:true,eraMode:'auto',visualizerMotion:100, bassFlash:false,
  theme: 'aura', autoTheme: true, units: 'mph', layout: 'touring', deck: 'ultra', autoDeck: false,
  animatedArtwork: true, animationOrder: ['canvas','apple'], canvasEnabled: true, appleEnabled: true,
  miniPlayerView: 'visualizer', songVisualizer: false, audioView: 'artwork', mapZoom: 1, mapAppearance: 'dark', gtAtlasAppearance: 'light', gtAtlasZoom: 1, atlasView: '2d', mapTerrain: true, mapHeadingUp: true, demoDriveMode: 'comfort', civettaPage: 'auto',
  customName: 'YOUR MARQUE', accent: '#d5f38a', maxRpm: 8000, redline: 6500,
  windowWidth:1560,windowHeight:650,port: 4444, brightness: 100, alwaysOnTop: false, demo: false,
  widgets: ['media', 'vehicle', 'journey'], displayId: null,
  brandMappings: { etk: 'etk', hirochi: 'hirochi', ibishu: 'ibishu', bmw: 'bmw', porsche: 'porsche', ferrari: 'ferrari' },
});

function validateSettings(input = {}, {platform=process.platform} = {}) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) input = {};
  const number = (name, min, max) => typeof input[name] === 'number' && Number.isFinite(input[name])
    ? Math.round(Math.max(min, Math.min(max, input[name]))) : DEFAULTS[name];
  const maxRpm = number('maxRpm', 1000, 30000);
  const widgets = Array.isArray(input.widgets) ? [...new Set(input.widgets.filter(w => WIDGETS.includes(w)))] : [...DEFAULTS.widgets];
  const mappings = {};
  const rawMappings = input.brandMappings && typeof input.brandMappings === 'object' && !Array.isArray(input.brandMappings)
    ? input.brandMappings : DEFAULTS.brandMappings;
  for (const [key, theme] of Object.entries(rawMappings).slice(0, 100)) {
    if (/^[a-z0-9_-]{1,64}$/i.test(key) && THEMES.includes(theme) && !['__proto__', 'constructor', 'prototype'].includes(key)) mappings[key.toLowerCase()] = theme;
  }
  const modularLayout = sanitizeLayout(input.modularLayout);
  const modularPresets = sanitizePresets(input.modularPresets);
  const modularDesktopConfigured = modularLayout.length > 0 && (
    input.modularDesktopConfigured === true ||
    JSON.stringify(modularLayout) !== JSON.stringify(starterPresets[0].layout) ||
    modularPresets.some(preset => preset.layout.length > 0)
  );
  return {
    notificationsEnabled:input.notificationsEnabled===true,notificationsScope:input.notificationsScope==='phone'?'phone':'all',notificationPromptSeen:input.notificationPromptSeen===true,notificationPreviews:input.notificationPreviews!==false,
    mobilePort:number('mobilePort',1024,65535),
    mobileLanding:input.mobileLanding===true,
    excludeBeamngAudio:input.excludeBeamngAudio!==false,
    cameraFps:Math.round(number('cameraFps',0,30)),
    renderDistance:number('renderDistance',30,120),
    trafficView:['absolute','full','road','off'].includes(input.trafficView)?input.trafficView:'full',
    realityFps:number('realityFps',5,60),
    realityQuality:['low','balanced','high','ultra','max'].includes(input.realityQuality)?input.realityQuality:'balanced',
    liveCarModel:input.liveCarModel!==false,
    cinematicCrashes:input.cinematicCrashes!==false,cinematicJumps:input.cinematicJumps!==false,momentOverlays:input.momentOverlays!==false,
    cinematicTarget:['app','game','both'].includes(input.cinematicTarget)?input.cinematicTarget:'app',
    crashCam:input.crashCam!==false,
    crashCamCollapsed:input.crashCamCollapsed===true,
    cinematicQuality:['low','balanced','high','ultra','max'].includes(input.cinematicQuality)?input.cinematicQuality:'high',
    cinematicFps:Number.isFinite(Number(input.cinematicFps))?Math.max(10,Math.min(60,Math.round(Number(input.cinematicFps)))):30,
    eraMode:['auto','chrome','seventies','digital','nineties','modern'].includes(input.eraMode)?input.eraMode:'auto',
    visualizerMotion:number('visualizerMotion',0,200),
    bassFlash:input.robobeatUnlocked===true&&input.bassFlash===true,
    animatedArtwork: input.animatedArtwork !== false,
    animationOrder: Array.isArray(input.animationOrder) && input.animationOrder[0] === 'apple' ? ['apple','canvas'] : ['canvas','apple'],
    canvasEnabled: input.canvasEnabled !== false, appleEnabled: input.appleEnabled !== false,
    deck: input.deck === 'scenes' ? 'lyrics' : (DECKS.includes(input.deck)||(platform==='linux'&&input.deck==='arch')||(input.deck==='robobeat'&&input.robobeatUnlocked===true)) ? input.deck : DEFAULTS.deck,
    viewedFeaturedDecks: sanitizeViewedDecks(input.viewedFeaturedDecks),
    modularLayout,
    modularPresets,
    modularDesktopConfigured,
    modularAppearance: sanitizeModularAppearance(input.modularAppearance),
    robobeatUnlocked:input.robobeatUnlocked===true,
    plaidView:['temp','clean','plaid','sensors','stability','plaid-stability'].includes(input.plaidView)?input.plaidView:'temp',
    martinCenter:['artwork','map','map3d','tires'].includes(input.martinCenter)?input.martinCenter:'artwork',
    songVisualizer: input.songVisualizer === true,
    miniPlayerView: input.miniPlayerView === 'lyrics' ? 'lyrics' : 'visualizer',
    audioView: ['visualizer', 'lyrics'].includes(input.audioView) ? input.audioView : 'artwork',
    autoDeck: input.autoDeck === true,
    mapZoom: typeof input.mapZoom === 'number' && Number.isFinite(input.mapZoom) ? Math.max(.4, Math.min(3, input.mapZoom)) : 1,
    mapTerrain: input.mapTerrain !== false,
    atlasView: input.atlasView === '3d' ? '3d' : '2d',
    mapAppearance: input.mapAppearance === 'light' ? 'light' : 'dark',
    gtAtlasAppearance: input.gtAtlasAppearance === 'dark' ? 'dark' : 'light',
    gtAtlasZoom: typeof input.gtAtlasZoom === 'number' && Number.isFinite(input.gtAtlasZoom) ? Math.max(.4, Math.min(8, input.gtAtlasZoom)) : 1,
    mapHeadingUp: input.mapHeadingUp !== false,
    civettaPage: ['auto','info','gforce','tires'].includes(input.civettaPage) ? input.civettaPage : 'auto',
    demoDriveMode: ['comfort', 'sport', 'arsenic', 'off', 'offroad', 'street', 'track', 'drift', 'topspeed', 'race'].includes(input.demoDriveMode) ? input.demoDriveMode : 'comfort',
    theme: THEMES.includes(input.theme) ? input.theme : DEFAULTS.theme,
    autoTheme: typeof input.autoTheme === 'boolean' ? input.autoTheme : DEFAULTS.autoTheme,
    units: input.units === 'kmh' ? 'kmh' : 'mph',
    layout: ['touring', 'sport', 'focus'].includes(input.layout) ? input.layout : DEFAULTS.layout,
    customName: typeof input.customName === 'string' && input.customName.trim() ? input.customName.trim().slice(0, 24) : DEFAULTS.customName,
    accent: typeof input.accent === 'string' && /^#[0-9a-f]{6}$/i.test(input.accent) ? input.accent : DEFAULTS.accent,
    maxRpm, redline: Math.min(maxRpm, number('redline', 500, 30000)),
    windowWidth:number('windowWidth',1000,7680),windowHeight:number('windowHeight',520,4320),port: number('port', 1024, 65535), brightness: number('brightness', 20, 100),
    alwaysOnTop: input.alwaysOnTop === true, demo: input.demo === true,
    displayId: Number.isInteger(input.displayId) ? input.displayId : null,
    widgets, brandMappings: mappings,
  };
}

function readSettings(file) {
  try { return validateSettings(JSON.parse(fs.readFileSync(file, 'utf8'))); }
  catch { return validateSettings(); }
}

function writeSettings(file, settings) {
  const validated = validateSettings(settings);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(`${file}.tmp`, JSON.stringify(validated, null, 2));
  fs.renameSync(`${file}.tmp`, file);
  return validated;
}

module.exports = { DEFAULTS, THEMES, WIDGETS, validateSettings, readSettings, writeSettings };



