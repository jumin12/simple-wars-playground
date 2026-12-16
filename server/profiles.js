/**
 * Server-authoritative player profiles — cloud saves, shop, achievements, MP anticheat.
 */
const fs = require('fs');
const path = require('path');
const catalog = require('./store-catalog');
const missionManifest = require('./mission-catalog.json');
const crypto=require('crypto');
const {ProfileStore}=require('./profile-store');
const profileStore=new ProfileStore();
const steamTokens=new Map();
let saveWork=Promise.resolve();
const persisted=new Map();

const PROFILES_FILE = path.join(__dirname, 'player-profiles.json');
const SAVE_DEBOUNCE_MS = 1500;
const DEFAULT_GOLD = 100;
const SHOP_SKIN_COST = 500;
const SHOP_ANCIENT_CIV_GAUL_COST = 500;
const SHOP_ANCIENT_CIV_PACK_COST = 1000;
const SHOP_VISUAL_COST = 500;
const SHOP_MAP_DEFAULT_PRICE = 750;

const ANCIENT_CIV_PACKS = {
  civRome: { cost: SHOP_ANCIENT_CIV_PACK_COST, variants: ['civRome', 'civRome2'] },
  civCarthage: { cost: SHOP_ANCIENT_CIV_PACK_COST, variants: ['civCarthage', 'civCarthage2'] },
  civEgypt: { cost: SHOP_ANCIENT_CIV_PACK_COST, variants: ['civEgypt', 'civEgypt2'] },
  civMacedon: { cost: SHOP_ANCIENT_CIV_PACK_COST, variants: ['civMacedon', 'civMacedon2'] },
  civSparta: { cost: SHOP_ANCIENT_CIV_PACK_COST, variants: ['civSparta', 'civSparta2'] },
  civGaul: { cost: SHOP_ANCIENT_CIV_GAUL_COST, variants: ['civGaul'] },
};
const ANCIENT_CIV_PACK_IDS = Object.keys(ANCIENT_CIV_PACKS);
const ANCIENT_CIV_VARIANT_IDS = ANCIENT_CIV_PACK_IDS.flatMap((id) => ANCIENT_CIV_PACKS[id].variants);

const PURCHASABLE_SKINS = new Set([
  'napoleonic', 'medieval', 'ancient',
  'civRome', 'civCarthage', 'civGaul', 'civEgypt', 'civMacedon', 'civSparta',
  'usa', 'uk', 'germany', 'france', 'japan', 'ussr', 'italy', 'china',
  'ruseUsa', 'ruseUk', 'ruseFrance', 'ruseGermany', 'ruseUssr', 'ruseJapan', 'ruseItaly', 'ruseChina',
]);

const SHOP_VISUAL_IDS = new Set([
  'map_atlas_hd', 'map_chalkboard', 'map_whiteboard', 'map_diorama3d',
  'viz_frontline_dotted', 'viz_frontline_double', 'viz_frontline_dashed', 'viz_frontline_dashdot',
  'viz_frontline_thick', 'viz_frontline_glow',
  'viz_arrow_dotted', 'viz_arrow_line', 'viz_arrow_dashed', 'viz_arrow_chevron',
  'viz_arrow_bold', 'viz_arrow_rail',
  'viz_color_gold', 'viz_color_white', 'viz_color_red', 'viz_color_blue',
]);

const LIFETIME_KEYS = [
  'enemyMotorizedKills', 'ownMotorizedLosses', 'enemyMountaineerKills', 'ownMountaineerLosses', 'enemyTruckKills', 'ownTruckLosses', 'enemyHorseKills', 'ownHorseLosses',
  'enemyTroopKills', 'ownTroopLosses', 'enemyMarineKills', 'ownMarineLosses',
  'enemyTankKills', 'ownTankLosses', 'enemyShipKills', 'ownShipLosses',
  'peakFieldManpower', 'battlesWon', 'campaignLosses', 'citiesCaptured', 'convoysCaptured',
  'factoriesBuilt', 'harborsBuilt', 'farmsBuilt', 'fortsBuilt', 'hospitalsBuilt', 'peakMoneyHeld',
  'unitsBuiltLight', 'unitsBuiltMotorized', 'unitsBuiltMountaineer', 'unitsBuiltHeavy', 'unitsBuiltShip', 'unitsBuiltTransport', 'unitsBuiltSupply', 'unitsBuiltMarine', 'gamesStarted',
  'missionsCompleted', 'campaignsWon', 'campaignBattlesWon',
  'matchesCompleted', 'matchesWon', 'matchesLost', 'matchesSurrendered',
];

const LIFETIME_MAX_JUMP = {
  enemyMotorizedKills: 800, ownMotorizedLosses: 800, enemyMountaineerKills: 800, ownMountaineerLosses: 800, enemyTruckKills: 400, ownTruckLosses: 400, enemyHorseKills: 800, ownHorseLosses: 800,
  enemyTroopKills: 800, enemyMarineKills: 400, enemyTankKills: 200, enemyShipKills: 80,
  ownTroopLosses: 800, ownMarineLosses: 400, ownTankLosses: 200, ownShipLosses: 80,
  battlesWon: 5, campaignLosses: 5, citiesCaptured: 40, convoysCaptured: 40,
  factoriesBuilt: 20, harborsBuilt: 20, farmsBuilt: 20, fortsBuilt: 20, hospitalsBuilt:20,
  peakFieldManpower: 100000, peakMoneyHeld: 500000,
  unitsBuiltLight: 200, unitsBuiltMotorized:120,unitsBuiltMountaineer:160, unitsBuiltHeavy: 80, unitsBuiltShip: 40, unitsBuiltTransport:100, unitsBuiltSupply:100, unitsBuiltMarine: 80,
  gamesStarted: 5,
  matchesCompleted: 10, matchesWon: 10, matchesLost: 10, matchesSurrendered: 10,
  missionsCompleted: 10, campaignsWon: 3, campaignBattlesWon: 30,
};

/** @type {Map<string, object>} */
const profiles = new Map();
let saveTimer = null;

function clampInt(v, min, max) {
  const n = parseInt(v, 10);
  if (!Number.isFinite(n)) return min;
  return Math.max(min, Math.min(max, n));
}

function sanitizePlayerId(id) {
  const s = String(id || '').trim().slice(0, 32);
  if (!/^WOD-[A-Z0-9]{4}-[A-Z0-9]{4}$/.test(s)) return '';
  return s;
}

function sanitizeSkin(raw) {
  const s = String(raw || 'nato').trim().slice(0, 32);
  return s || 'nato';
}

function defaultLifetime() {
  const o = {};
  for (const k of LIFETIME_KEYS) o[k] = 0;
  return o;
}

function defaultProfile(playerId) {
  return {
    playerId,
    version: 1,
    createdAt: Date.now(),
    progressImported:false,
    updatedAt: Date.now(),
    profile: {
      gold: DEFAULT_GOLD,
      unitSkin: 'nato',
      aiUnitSkin: 'nato',
      ownedUnitSkins: { nato: true },
      ownedShopVisuals: {},
      equippedShopMapId: null,
      gamePeriod: 'modern',
      gamePeriodChangedAt: 0,
      mpDisplayName: '',
      nameConfirmedAt: 0,
      friends: [],
      friendRequestsOut: [],
      friendRequestsIn: [],
    },
    achievements: {
      goldenChipMaster: false,
      periodNapoleonic: false,
      periodAncient: false,
      periodMedieval: false,
    },
    achievementGoldGranted: {},
    matchGoldGranted: {},
    secrets: { creditsCoin: 0 },
    missions: { completed: {} },
    storeMissions: { completed: {}, spent: {} },
    lifetime: defaultLifetime(),
    lifetimeByPeriod: {},
    statsByMode:{singleplayer:{totals:{},byPeriod:{}},multiplayer:{totals:{},byPeriod:{}}},
    mpMatchReceipts:{},multiplayerByPeriod:{},
    multiplayer: { gamesPlayed: 0, wins: 0, losses: 0 },
  };
}

function sanitizeLifetime(obj) {
  const out = defaultLifetime();
  if (!obj || typeof obj !== 'object') return out;
  for (const k of LIFETIME_KEYS) out[k] = clampInt(obj[k], 0, 999999999);
  return out;
}

function sanitizeOwnedMap(obj) {
  const out = { nato: true };
  if (!obj || typeof obj !== 'object') return out;
  // (a few hundred items exist; a sync naming thousands made up kept them all, and every save carried them)
  for (const [k, v] of Object.entries(obj).slice(0, 800)) {
    const key = String(k).slice(0, 48);
    if (key && v) out[key] = true;
  }
  out.nato = true;
  return out;
}

function sanitizeFriendsList(arr) {
  if (!Array.isArray(arr)) return [];
  const out = [];
  for (const f of arr) {
    if (!f || typeof f !== 'object') continue;
    const playerId = sanitizePlayerId(f.playerId);
    if (!playerId) continue;
    out.push({
      playerId,
      displayName: String(f.displayName || '').trim().slice(0, 24),
      unitSkin: sanitizeSkin(f.unitSkin),
    });
  }
  return out.slice(0, 200);
}

function sanitizeFriendRequests(arr) {
  if (!Array.isArray(arr)) return [];
  const out = [];
  for (const r of arr) {
    if (!r || typeof r !== 'object') continue;
    const playerId = sanitizePlayerId(r.playerId || r.fromPlayerId);
    if (!playerId) continue;
    out.push({
      playerId,
      fromName: String(r.fromName || r.displayName || '').trim().slice(0, 24),
      unitSkin: sanitizeSkin(r.unitSkin),
    });
  }
  return out.slice(0, 100);
}

function mergeFriendRequestsArrays(a, b) {
  const merged = sanitizeFriendRequests(a);
  const seen = new Set(merged.map((r) => r.playerId));
  for (const r of sanitizeFriendRequests(b)) {
    if (!seen.has(r.playerId)) {
      merged.push(r);
      seen.add(r.playerId);
    }
  }
  return merged.slice(0, 100);
}

function recordFriendRequest(fromId, fromName, fromSkin, toId) {
  const from = sanitizePlayerId(fromId);
  const to = sanitizePlayerId(toId);
  if (!from || !to || from === to) return false;
  // (to a player who exists: requests to made-up IDs used to make a profile for each)
  const fp = peekProfile(from);
  const tp = peekProfile(to);
  if (!fp || !tp) return false;
  if ((tp.profile.friends || []).some((f) => f && f.playerId === from)) return false;
  if ((tp.profile.friendRequestsIn || []).length >= 100) return false;
  const outEntry = { playerId: to, fromName: String(fromName || '').trim().slice(0, 24), unitSkin: sanitizeSkin(fromSkin) };
  const inEntry = { playerId: from, fromName: String(fromName || '').trim().slice(0, 24), unitSkin: sanitizeSkin(fromSkin) };
  fp.profile.friendRequestsOut = mergeFriendRequestsArrays(fp.profile.friendRequestsOut, [outEntry]);
  tp.profile.friendRequestsIn = mergeFriendRequestsArrays(tp.profile.friendRequestsIn, [inEntry]);
  fp.updatedAt = Date.now();
  tp.updatedAt = Date.now();
  scheduleSave();
  return true;
}

function applyFriendRequestReply(fromId, toId, accept, toName, toSkin) {
  const from = sanitizePlayerId(fromId);
  const to = sanitizePlayerId(toId);
  if (!from || !to) return false;
  const fp = peekProfile(from);
  const tp = peekProfile(to);
  if (!fp || !tp) return false;
  // (accepting needs the request: the asker's own list of requests sent, which only the asker's game writes. Anyone
  // could add themselves to anyone's friends by "accepting" a request that was never made)
  const asked = (fp.profile.friendRequestsOut || []).some((r) => r && r.playerId === to);
  if (accept && !asked) return false;
  fp.profile.friendRequestsOut = (fp.profile.friendRequestsOut || []).filter((r) => r && r.playerId !== to);
  tp.profile.friendRequestsIn = (tp.profile.friendRequestsIn || []).filter((r) => r && r.playerId !== from);
  if (accept) {
    const a = { playerId: to, displayName: String(toName || '').trim().slice(0, 24), unitSkin: sanitizeSkin(toSkin) };
    const b = { playerId: from, displayName: String(fp.profile.mpDisplayName || '').trim().slice(0, 24) || 'Player', unitSkin: sanitizeSkin(fp.profile.unitSkin) };
    if (!(fp.profile.friends || []).some((f) => f && f.playerId === to)) {
      fp.profile.friends = sanitizeFriendsList([...(fp.profile.friends || []), a]);
    }
    if (!(tp.profile.friends || []).some((f) => f && f.playerId === from)) {
      tp.profile.friends = sanitizeFriendsList([...(tp.profile.friends || []), b]);
    }
  }
  fp.updatedAt = Date.now();
  tp.updatedAt = Date.now();
  scheduleSave();
  return true;
}

function recomputeAchievements(profile) {
  const A = profile.achievements;
  const L = profile.lifetime || defaultLifetime();
  const owned = profile.profile.ownedUnitSkins || {};
  if (owned.goldenChip) A.goldenChipMaster = true;
  if (owned.napoleonic) A.periodNapoleonic = true;
  if (owned.medieval) A.periodMedieval = true;
  if (owned.ancient) A.periodAncient = true;
  const met =
    (L.battlesWon || 0) >= 1 &&
    (L.citiesCaptured || 0) >= 15 &&
    (L.enemyTankKills || 0) >= 200 &&
    (L.enemyShipKills || 0) >= 40 &&
    (L.convoysCaptured || 0) >= 30 &&
    (L.factoriesBuilt || 0) >= 12 &&
    (L.harborsBuilt || 0) >= 12 &&
    (L.peakMoneyHeld || 0) >= 20000 &&
    (L.peakFieldManpower || 0) >= 50000 &&
    (L.battlesWon || 0) >= 5 &&
    (L.missionsCompleted || 0) >= 10 &&
    (L.campaignsWon || 0) >= 1 &&
    (L.campaignBattlesWon || 0) >= 10 &&
    !!(A.periodNapoleonic || owned.napoleonic) &&
    !!(A.periodAncient || owned.ancient) &&
    !!(A.periodMedieval || owned.medieval);
  if (met) {
    A.goldenChipMaster = true;
    profile.profile.ownedUnitSkins.goldenChip = true;
  }
}

function mergeLifetimeMonotonic(serverL, clientL) {
  const out = Object.assign({}, serverL);
  for (const k of LIFETIME_KEYS) {
    const sv = out[k] || 0;
    const cv = clampInt(clientL && clientL[k], 0, 999999999);
    if (cv <= sv) {
      out[k] = sv;
      continue;
    }
    const maxJump = LIFETIME_MAX_JUMP[k] || 120;
    out[k] = Math.min(cv, sv + maxJump);
  }
  return out;
}

function mergeLifetimeByPeriod(serverMap, clientMap) {
  const out = Object.assign({}, serverMap || {});
  if (!clientMap || typeof clientMap !== 'object') return out;
  for (const [pid, block] of Object.entries(clientMap)) {
    // (by era: the four eras only. Any key used to be kept, each a block of forty counters, without end)
    const key = String(pid).slice(0, 24);
    if (!['modern', 'ancient', 'medieval', 'napoleonic'].includes(key)) continue;
    out[key] = mergeLifetimeMonotonic(sanitizeLifetime(out[key]), sanitizeLifetime(block));
  }
  return out;
}

function hydrateModeStats(value){const out={};for(const mode of ['singleplayer','multiplayer','legacy']){const block=value?.[mode];if(mode==='legacy'&&!block)continue;out[mode]={totals:sanitizeLifetime(block?.totals),byPeriod:{}};for(const [era,row]of Object.entries(block?.byPeriod||{}))if(['modern','ancient','medieval','napoleonic'].includes(era))out[mode].byPeriod[era]=sanitizeLifetime(row);}return out;}
function hydratePeriodStats(value){return Object.fromEntries(Object.entries(value||{}).filter(([era])=>['modern','ancient','medieval','napoleonic'].includes(era)).map(([era,row])=>[era,sanitizeLifetime(row)]));}
function mergeModeStats(a,b){
  const out={};for(const mode of ['singleplayer','multiplayer','legacy']){const left=a?.[mode],right=b?.[mode];if(mode==='legacy'&&!left&&!right)continue;out[mode]={totals:mergeLifetimeMonotonic(left?.totals||{},right?.totals),byPeriod:mergeLifetimeByPeriod(left?.byPeriod,right?.byPeriod)};}return out;
}
function computeCombinedStats(profile) {
  const mp=profile.multiplayer||{},L=profile.statsByMode?.multiplayer?.totals||{};
  return {wins:mp.wins||0,defeats:mp.losses||0,gamesPlayed:mp.gamesPlayed||0,kills:(L.enemyTroopKills||0)+(L.enemyMarineKills||0)+(L.enemyTankKills||0)+(L.enemyShipKills||0),losses:(L.ownTroopLosses||0)+(L.ownMarineLosses||0)+(L.ownTankLosses||0)+(L.ownShipLosses||0)};
}

function scheduleSave() {
  if (saveTimer) return;
  saveTimer = setTimeout(() => {
    saveTimer = null;
    void flush().catch(()=>{console.warn('[profiles] durable save will retry');scheduleSave();});
  }, SAVE_DEBOUNCE_MS);
}

async function initialize(){
  await profileStore.initialize();
  const rows=await profileStore.load();
  for(const [id,row]of Object.entries(rows)){const pid=sanitizePlayerId(id);if(pid)profiles.set(pid,hydrateProfile(pid,row));}
  await flush();
}
function flush(){
  if(saveTimer){clearTimeout(saveTimer);saveTimer=null;}
  const run=async()=>{
    const dirty={},serial=new Map();
    for(const [id,p]of profiles){const value=JSON.stringify(p);if(persisted.get(id)!==value){dirty[id]=JSON.parse(value);serial.set(id,value);}}
    // Local saves contain the complete profile set; database writes contain only changes.
    if(!profileStore.pool||serial.size){await profileStore.save(profileStore.pool?dirty:Object.fromEntries(profiles));for(const [id,value]of serial)persisted.set(id,value);}
  };
  saveWork=saveWork.catch(()=>{}).then(run);return saveWork;
}
async function bindBrowser(secret,candidateId){
  if(!/^[a-f0-9]{64}$/.test(String(secret||'')))return null;
  const key='browser:'+crypto.createHash('sha256').update(secret).digest('hex');
  let candidate=sanitizePlayerId(candidateId);if(profiles.has(candidate)&&!profileStore.links.has(key))candidate='';
  const id=await profileStore.bind(key,candidate,defaultProfile);
  await ensureStoredProfile(id);await flush();return {playerId:id,identityKey:key};
}
async function ensureStoredProfile(id){if(!profiles.has(id)){const row=await profileStore.get(id);profiles.set(id,hydrateProfile(id,row));}return profiles.get(id);}
async function steamIdentity(steamId,progress,deviceSecret){
  if(!/^\d{17}$/.test(String(steamId)))throw Error('Invalid Steam account');
  const key='steam:'+steamId,existed=profileStore.links.has(key);
  const device=deviceSecret?await bindBrowser(deviceSecret,progress?.profile?.playerId):null;
  const id=await profileStore.bind(key,device?.playerId||null,defaultProfile,!!device);
  const p=await ensureStoredProfile(id),name=p.profile.mpDisplayName;
  // Linking a new account preserves the device save. An existing account never
  // imports another player's local records just because they sign in here.
  const priorSteam=steamIdForPlayer(progress?.profile?.playerId);
  const canImportNew=!existed&&(!device||id===device.playerId)&&(!priorSteam||priorSteam===steamId);
  if(progress&&typeof progress==='object'&&(canImportNew||progress.profile?.playerId===id))syncProgress(id,progress);
  if(name)p.profile.mpDisplayName=name;
  await flush();
  for(const [token,value]of steamTokens)if(value.expires<Date.now())steamTokens.delete(token);
  const token=crypto.randomBytes(32).toString('hex');steamTokens.set(crypto.createHash('sha256').update(token).digest('hex'),{playerId:id,identityKey:key,expires:Date.now()+8*3600000});
  return {playerId:id,profile:exportProfile(id),profileToken:token};
}
async function steamIdentityToken(token){
  if(!/^[a-f0-9]{64}$/.test(String(token||'')))return null;
  const hash=crypto.createHash('sha256').update(token).digest('hex'),result=steamTokens.get(hash);return result&&result.expires>Date.now()?result:await profileStore.session(hash);
}
async function webSteamIdentity(steamId,progress,secret){
  const result=await steamIdentity(steamId,progress,secret),expires=Date.now()+30*86400000;
  await profileStore.saveSession(crypto.createHash('sha256').update(result.profileToken).digest('hex'),{playerId:result.playerId,identityKey:'steam:'+steamId,expires});await flush();
  return {...result,expires};
}
function playerIdForSteam(steamId){return profileStore.links.get('steam:'+String(steamId||''))||'';}
function steamIdForPlayer(id){return [...profileStore.links].find(([key,pid])=>pid===id&&key.startsWith('steam:'))?.[0].slice(6)||'';}
function applySteamWallet(id,wallet){
  if(!wallet)return;const p=getProfile(id);Object.assign(p.profile,{steamWalletManaged:true,gold:wallet.gold,ownedUnitSkins:wallet.ownedSkins,ownedShopVisuals:wallet.ownedVisuals,supporterPack:wallet.supporter});p.updatedAt=Date.now();scheduleSave();
}
async function close(){await flush();await profileStore.close();}

function loadProfilesFromDisk() {
  try {
    if (!fs.existsSync(PROFILES_FILE)) return;
    const data = JSON.parse(fs.readFileSync(PROFILES_FILE, 'utf8'));
    if (!data || typeof data !== 'object') return;
    for (const [id, row] of Object.entries(data)) {
      const playerId = sanitizePlayerId(id);
      if (!playerId || !row) continue;
      profiles.set(playerId, hydrateProfile(playerId, row));
    }
  } catch (err) {
    console.warn('[profiles] load failed:', err.message);
  }
}

function sanitizeBoolMap(obj) {
  const out = {};
  if (!obj || typeof obj !== 'object') return out;
  for (const [k, v] of Object.entries(obj).slice(0, 4000)) {
    const key = String(k).slice(0, 64);
    if (key && v) out[key] = true;
  }
  return out;
}

function mergeBoolMap(a, b) {
  return Object.assign({}, sanitizeBoolMap(a), sanitizeBoolMap(b));
}

function mergeMpStatsMax(a, b) {
  const out = {
    gamesPlayed: clampInt(a && a.gamesPlayed, 0, 999999),
    wins: clampInt(a && a.wins, 0, 999999),
    losses: clampInt(a && a.losses, 0, 999999),
  };
  if (!b || typeof b !== 'object') return out;
  out.gamesPlayed = Math.max(out.gamesPlayed, clampInt(b.gamesPlayed, 0, 999999));
  out.wins = Math.max(out.wins, clampInt(b.wins, 0, 999999));
  out.losses = Math.max(out.losses, clampInt(b.losses, 0, 999999));
  return out;
}

function mergeMatchGoldClaims(a, b) {
  const claims = {};
  for (const map of [a, b]) for (const [id, value] of Object.entries(map || {})) {
    if (!/^[a-zA-Z0-9:_-]{1,100}$/.test(id)) continue;
    const n = clampInt(value, 0, 50);
    if (n) claims[id] = Math.max(claims[id] || 0, n);
  }
  return Object.fromEntries(Object.entries(claims).slice(-128));
}
function hydrateProfile(playerId, row) {
  const base = defaultProfile(playerId);
  if (!row || typeof row !== 'object') return base;
  const p = row.profile && typeof row.profile === 'object' ? row.profile : {};
  base.progressImported=row.progressImported!==false;
  base.profile.steamWalletManaged=!!p.steamWalletManaged;base.profile.supporterPack=!!p.supporterPack;
  base.profile.gold = p.gold == null ? DEFAULT_GOLD : clampInt(p.gold, 0, 999999999);
  base.profile.unitSkin = sanitizeSkin(p.unitSkin);
  base.profile.aiUnitSkin = sanitizeSkin(p.aiUnitSkin);
  base.profile.gamePeriod = ['modern','ancient','medieval','napoleonic'].includes(p.gamePeriod) ? p.gamePeriod : 'modern';
  base.profile.gamePeriodChangedAt = clampInt(p.gamePeriodChangedAt, 0, Number.MAX_SAFE_INTEGER);
  base.profile.ownedUnitSkins = sanitizeOwnedMap(p.ownedUnitSkins);
  base.profile.ownedShopVisuals = sanitizeOwnedMap(p.ownedShopVisuals);
  if(base.profile.ownedUnitSkins.atlasUnits)base.profile.ownedShopVisuals.map_atlas_hd=true;
  delete base.profile.ownedUnitSkins.nato;
  base.profile.ownedUnitSkins.nato = true;
  base.profile.equippedShopMapId = p.equippedShopMapId ? String(p.equippedShopMapId).slice(0, 64) : null;
  base.profile.mpDisplayName = String(p.mpDisplayName || '').trim().slice(0, 24);
  // (when the player chose or kept their name: the game asks a returning player once)
  base.profile.nameConfirmedAt = clampInt(p.nameConfirmedAt, 0, Number.MAX_SAFE_INTEGER);
  // (an admin renamed this player away from a name, kept as its match key: a game still holding that name is given the
  // admin's instead when it connects, server/admin.js)
  if (p.adminRenamedFrom) base.profile.adminRenamedFrom = String(p.adminRenamedFrom).slice(0, 64);
  base.profile.friends = sanitizeFriendsList(p.friends);
  base.profile.friendRequestsOut = sanitizeFriendRequests(p.friendRequestsOut);
  base.profile.friendRequestsIn = sanitizeFriendRequests(p.friendRequestsIn);
  base.achievements = Object.assign(base.achievements, row.achievements || {});
  base.achievementGoldGranted = sanitizeBoolMap(row.achievementGoldGranted);
  base.matchGoldGranted = mergeMatchGoldClaims({}, row.matchGoldGranted);
  base.secrets = { creditsCoin: clampInt(row.secrets && row.secrets.creditsCoin, 0, 3) };
  base.missions = {
    completed: sanitizeBoolMap(row.missions && row.missions.completed),
  };
  base.storeMissions = {
    completed: sanitizeBoolMap(row.storeMissions && row.storeMissions.completed),
    spent: sanitizeBoolMap(row.storeMissions && row.storeMissions.spent),
  };
  base.statsByMode=row.statsByMode?hydrateModeStats(row.statsByMode):{...base.statsByMode,legacy:{totals:sanitizeLifetime(row.lifetime),byPeriod:hydratePeriodStats(row.lifetimeByPeriod)}};
  base.mpMatchReceipts=sanitizeBoolMap(row.mpMatchReceipts);
  base.multiplayerByPeriod={};for(const [era,value]of Object.entries(row.multiplayerByPeriod||{}))base.multiplayerByPeriod[era]=mergeMpStatsMax({},value);
  base.lifetime = sanitizeLifetime(row.lifetime);
  base.lifetimeByPeriod = hydratePeriodStats(row.lifetimeByPeriod);
  base.multiplayer = {
    gamesPlayed: clampInt(row.multiplayer && row.multiplayer.gamesPlayed, 0, 999999),
    wins: clampInt(row.multiplayer && row.multiplayer.wins, 0, 999999),
    losses: clampInt(row.multiplayer && row.multiplayer.losses, 0, 999999),
  };
  base.updatedAt = Math.max(0, parseInt(row.updatedAt, 10) || 0);
  // (when the profile was made; one saved before profiles kept it is older than any that has it)
  base.createdAt = Math.max(0, parseInt(row.createdAt, 10) || 0);
  // (time with the game open and connected, counted by the relay since 2026-12-11: addPlayTime)
  base.playMs = clampInt(row.playMs, 0, Number.MAX_SAFE_INTEGER);
  base.playSince = clampInt(row.playSince, 0, Number.MAX_SAFE_INTEGER);
  const quest = sanitizeDailyQuest(row.dailyQuest);
  if (quest) base.dailyQuest = quest;
  const prizes = sanitizeQuestPrizes(row.questPrizes);
  if (prizes.length) base.questPrizes = prizes;
  const notes = sanitizeAdminNotes(row.adminNotes);
  if (notes.length) base.adminNotes = notes;
  const battles = sanitizeBattleLog(row.battleLog);
  if (battles.length) base.battleLog = battles;
  recomputeAchievements(base);
  return base;
}

// Daily quests (js/quests.js): a player's best score for each of today's three quests, kept in their profile so the day's
// leaderboard survives a relay restart. Only the latest day is kept.
const QUEST_DAY_RE = /^\d{4}-\d{2}-\d{2}$/, QUEST_ID_RE = /^q[123]_[a-z0-9_]{1,44}$/, QUEST_SCORE_MAX = 50000;
function sanitizeDailyQuest(v) {
  if (!v || typeof v !== 'object' || typeof v.day !== 'string' || !QUEST_DAY_RE.test(v.day)) return null;
  const quests = {};
  for (const [k, s] of Object.entries(v.quests || {}).slice(0, 3)) if (QUEST_ID_RE.test(k)) quests[k] = clampInt(s, 0, QUEST_SCORE_MAX);
  return { day: v.day, quests, at: clampInt(v.at, 0, Number.MAX_SAFE_INTEGER) };
}
let questRowsCache = null;
/** Keeps a quest's best score today: at most three quests a day per player. Returns the day's record, or null. */
function recordQuestScore(playerId, day, questId, score) {
  const p = peekProfile(playerId);
  if (!p || !QUEST_DAY_RE.test(day) || !QUEST_ID_RE.test(questId)) return null;
  // (the day before is settled before this record can replace one of its records; index.js does it first, to pay)
  settleQuestDays(day);
  let d = p.dailyQuest;
  if (!d || d.day !== day) d = p.dailyQuest = { day, quests: {}, at: 0 };
  if (!(questId in d.quests) && Object.keys(d.quests).length >= 3) return d;
  const s = clampInt(score, 0, QUEST_SCORE_MAX);
  if (s > (d.quests[questId] || 0)) { d.quests[questId] = s; d.at = Date.now(); questRowsCache = null; scheduleSave(); }
  return d;
}
/** The day's players by their total (the three quests' best scores added), highest first; ties: who got there first. */
function dailyQuestRows(day) {
  if (questRowsCache && questRowsCache.day === day) return questRowsCache.rows;
  const rows = [];
  for (const [id, p] of profiles) {
    const d = p.dailyQuest;
    if (!d || d.day !== day) continue;
    const total = Object.values(d.quests).reduce((a, b) => a + b, 0);
    if (total > 0) rows.push({ playerId: id, total, at: d.at, quests: { ...d.quests } });
  }
  rows.sort((a, b) => b.total - a.total || a.at - b.at);
  questRowsCache = { day, rows };
  return rows;
}

// The day's prize (since 2026-12-08): when a UTC day ends, the player at the top of its leaderboard wins 100 gold (a tie
// goes to whoever reached the score first). Each profile keeps only its latest day, so a day is settled before the first
// record of the next day replaces any of its records: index.js settles at the first score of a new day, once a minute
// and when the relay starts. Only the latest day anyone scored on is settled, and never once a record of a later day
// exists: a relay without this code may have replaced some of its records. While no later record exists, none of its
// records can have been replaced, so its leaderboard is whole. The prize waits in the winner's profile (questPrizes)
// until it is paid (index.js payQuestPrizes).
const QUEST_PRIZE_GOLD = 100, QUEST_PRIZES_KEPT = 30;
let questSettledFor = '';
function sanitizeQuestPrizes(v) {
  if (!Array.isArray(v)) return [];
  return v.filter((o) => o && typeof o === 'object' && typeof o.day === 'string' && QUEST_DAY_RE.test(o.day))
    .map((o) => ({ day: o.day, gold: clampInt(o.gold, 0, 1000), paid: !!o.paid, at: clampInt(o.at, 0, Number.MAX_SAFE_INTEGER),
      // (a day's prize keeps the winning score: it breaks a tie for the week. A week's prize (week, its Monday in day) keeps
      // how many days its winner topped)
      ...(o.week ? { week: true, wins: clampInt(o.wins, 0, 7) } : { total: clampInt(o.total, 0, QUEST_SCORE_MAX * 3) }) }))
    .slice(-QUEST_PRIZES_KEPT);
}
/** Settles the day before today, once: returns the prize it gave ({ playerId, day, gold }), or null. */
function settleQuestDays(today) {
  if (!QUEST_DAY_RE.test(today) || questSettledFor === today) return null;
  let last = '';
  for (const p of profiles.values()) {
    const d = p.dailyQuest;
    if (!d) continue;
    if (d.day >= today) { questSettledFor = today; return null; }
    if (d.day > last) last = d.day;
  }
  questSettledFor = today;
  if (!last) return null;
  for (const p of profiles.values()) if ((p.questPrizes || []).some((o) => !o.week && o.day === last)) return null;
  const top = dailyQuestRows(last)[0], p = top && peekProfile(top.playerId);
  if (!p) return null;
  p.questPrizes = sanitizeQuestPrizes((p.questPrizes || []).concat({ day: last, gold: QUEST_PRIZE_GOLD, paid: false, at: Date.now(), total: top.total }));
  questWeekCache = null;
  scheduleSave();
  return { playerId: top.playerId, day: last, gold: QUEST_PRIZE_GOLD };
}
/** The day's prizes a player has won and not yet been paid. */
function owedQuestPrizes(playerId) {
  const p = peekProfile(playerId);
  return p && p.questPrizes ? p.questPrizes.filter((o) => !o.paid && o.gold > 0).map((o) => ({ ...o })) : [];
}
function markQuestPrizesPaid(playerId, days, week) {
  const p = peekProfile(playerId);
  if (!p || !p.questPrizes) return;
  for (const o of p.questPrizes) if (days.includes(o.day) && !!o.week === !!week) o.paid = true;
  questWeekCache = null;
  scheduleSave();
}

// Messages and gold an admin leaves a player (server/admin.js admin_note, from the Feedback view; index.js
// deliverAdminNotes hands them over). Each keeps its text, its gold (at most 1,000: one Steam grant), when it was left
// (who left it is in the admin log: a player's own profile goes to their game), whether the gold is paid, whether the player's game has it (sent) and whether the player closed its
// popup (seen). The newest 20 are kept.
const ADMIN_NOTE_GOLD_MAX = 1000, ADMIN_NOTE_TEXT_MAX = 1000, ADMIN_NOTES_KEPT = 20, ADMIN_NOTE_ID_RE = /^[a-f0-9]{12}$/;
function sanitizeAdminNotes(v) {
  if (!Array.isArray(v)) return [];
  return v.filter((o) => o && typeof o === 'object' && ADMIN_NOTE_ID_RE.test(String(o.id || '')))
    .map((o) => ({ id: String(o.id), at: clampInt(o.at, 0, Number.MAX_SAFE_INTEGER), text: String(o.text || '').slice(0, ADMIN_NOTE_TEXT_MAX),
      gold: clampInt(o.gold, 0, ADMIN_NOTE_GOLD_MAX), paid: !!o.paid, sent: !!o.sent, seen: !!o.seen }))
    .filter((o) => o.text || o.gold)
    .slice(-ADMIN_NOTES_KEPT);
}
/** Leaves a note for a player: { text, gold }. Returns the note, or null when there is no such player. */
function addAdminNote(playerId, note) {
  const p = peekProfile(playerId);
  if (!p) return null;
  const n = { id: crypto.randomBytes(6).toString('hex'), at: Date.now(), text: String(note.text || ''), gold: clampInt(note.gold, 0, ADMIN_NOTE_GOLD_MAX), paid: false, sent: false, seen: false };
  p.adminNotes = sanitizeAdminNotes((p.adminNotes || []).concat(n));
  scheduleSave();
  return { ...n };
}
/** A player's notes, oldest first (copies). */
function adminNotesFor(playerId) {
  const p = peekProfile(playerId);
  return p && p.adminNotes ? p.adminNotes.map((o) => ({ ...o })) : [];
}
/** Marks one of a player's notes paid, sent or seen (fields: { paid, sent, seen }, only true ones count). */
function markAdminNote(playerId, id, fields) {
  const p = peekProfile(playerId), n = p && p.adminNotes && p.adminNotes.find((o) => o.id === id);
  if (!n) return false;
  for (const k of ['paid', 'sent', 'seen']) if (fields && fields[k]) n[k] = true;
  scheduleSave();
  return true;
}

// The week's prize (since 2026-12-11): weeks run Monday to Sunday (UTC). When a week ends, the player who won the day's
// prize on the most of its days wins another 100 gold; a tie goes to the higher scores on those days added up, then to
// whoever won a day first. index.js settles it right after the week's last day (settleQuestDays first, then this).
const QUEST_WEEK_GOLD = 100, DAY_MS = 86400000;
const questDayPlus = (day, n) => new Date(Date.parse(day + 'T00:00:00Z') + n * DAY_MS).toISOString().slice(0, 10);
/** The Monday of a day's week. */
function questWeekStart(day) { return questDayPlus(day, -((new Date(day + 'T00:00:00Z').getUTCDay() + 6) % 7)); }
let questWeekCache = null, questWeekSettledFor = '';
/** Each day's winner in a week (Monday) and the players by days won: { days: { day: { playerId, total, at } }, standings }. */
function questWeek(monday) {
  if (questWeekCache && questWeekCache.monday === monday && Date.now() - questWeekCache.at < 60000) return questWeekCache.value;
  const end = questDayPlus(monday, 6), days = {}, by = new Map();
  for (const [id, p] of profiles) for (const o of p.questPrizes || []) {
    if (o.week || o.day < monday || o.day > end || (days[o.day] && days[o.day].at <= o.at)) continue;
    days[o.day] = { playerId: id, total: o.total || 0, at: o.at };
  }
  for (const [day, w] of Object.entries(days)) {
    const s = by.get(w.playerId) || { playerId: w.playerId, wins: 0, total: 0, first: day };
    s.wins++; s.total += w.total; if (day < s.first) s.first = day;
    by.set(w.playerId, s);
  }
  const standings = [...by.values()].sort((a, b) => b.wins - a.wins || b.total - a.total || (a.first < b.first ? -1 : a.first > b.first ? 1 : 0));
  const value = { days, standings };
  questWeekCache = { monday, at: Date.now(), value };
  return value;
}
/** A week's prize, once it is settled: { playerId, wins, gold, paid, at }, or null. */
function questWeekChampion(monday) {
  for (const [id, p] of profiles) for (const o of p.questPrizes || []) if (o.week && o.day === monday) return { playerId: id, wins: o.wins, gold: o.gold, paid: o.paid, at: o.at };
  return null;
}
/** Settles last week once its days are settled (call settleQuestDays first): returns the prize it gave, or null. */
function settleQuestWeek(today) {
  if (!QUEST_DAY_RE.test(today)) return null;
  const monday = questWeekStart(today);
  if (questWeekSettledFor === monday) return null;
  questWeekSettledFor = monday;
  const last = questDayPlus(monday, -7);
  if (questWeekChampion(last)) return null;
  questWeekCache = null;
  const top = questWeek(last).standings[0], p = top && peekProfile(top.playerId);
  if (!p) return null;
  p.questPrizes = sanitizeQuestPrizes((p.questPrizes || []).concat({ day: last, gold: QUEST_WEEK_GOLD, paid: false, at: Date.now(), week: true, wins: top.wins }));
  questWeekCache = null;
  scheduleSave();
  return { playerId: top.playerId, week: last, gold: QUEST_WEEK_GOLD, wins: top.wins };
}
/** The latest day any player has a quest score for ('' when none): its board is whole until a later day's first score. */
function latestQuestDay() {
  let last = '';
  for (const p of profiles.values()) if (p.dailyQuest && p.dailyQuest.day > last) last = p.dailyQuest.day;
  return last;
}
/** Every day's prize: who won it, the gold, and whether it has reached them (the admin tab). */
function questPrizeList() {
  const out = [];
  for (const [id, p] of profiles) for (const o of p.questPrizes || []) out.push({ playerId: id, day: o.day, gold: o.gold, paid: !!o.paid, at: o.at, week: !!o.week, wins: o.wins || 0, total: o.total || 0 });
  return out;
}

// Time played (the admin tab): how long a player's game has been open and connected to the relay, as the relay counts it
// (index.js adds it while they are online). Saved with the next save, and at least every five minutes.
let playSavedAt = 0;
function addPlayTime(playerId, ms) {
  const p = peekProfile(playerId), add = Math.floor(Number(ms) || 0);
  if (!p || !(add > 0)) return;
  if (!p.playSince) p.playSince = Date.now() - add;
  p.playMs = (p.playMs || 0) + add;
  if (Date.now() - playSavedAt > 300000) { playSavedAt = Date.now(); scheduleSave(); }
}

// Battle logs (js/replay.js): the last five battles a player fought, as their game sums them up (the replays stay on the
// player's device). Shown on their public profile; several devices' battles merge, newest first.
const BATTLE_MODES = new Set(['skirmish', 'mission', 'campaign', 'multiplayer']), BATTLE_RESULTS = new Set(['win', 'loss', 'draw']);
const BATTLE_ERAS = ['modern', 'ancient', 'medieval', 'napoleonic'];
function sanitizeBattle(b) {
  if (!b || typeof b !== 'object') return null;
  const str = (v, n) => String(v == null ? '' : v).replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, n);
  const id = str(b.id, 40).replace(/[^\w-]/g, '');
  if (!id) return null;
  const players = (Array.isArray(b.players) ? b.players : []).slice(0, 8).filter((x) => x && typeof x === 'object').map((x) => ({
    name: str(x.name, 24) || '?', color: /^#[0-9a-f]{6}$/i.test(String(x.color || '')) ? String(x.color) : '#888888',
    ai: !!x.ai, me: !!x.me, won: !!x.won, playerId: sanitizePlayerId(x.playerId || '') || undefined,
  }));
  return {
    id, at: clampInt(b.at, 0, Number.MAX_SAFE_INTEGER), mode: BATTLE_MODES.has(b.mode) ? b.mode : 'skirmish',
    result: BATTLE_RESULTS.has(b.result) ? b.result : 'loss', title: str(b.title, 60), era: BATTLE_ERAS.includes(b.era) ? b.era : 'modern',
    seconds: clampInt(b.seconds, 0, 86400), kills: clampInt(b.kills, 0, 999999), losses: clampInt(b.losses, 0, 999999),
    towns: clampInt(b.towns, 0, 9999), players,
  };
}
function sanitizeBattleLog(list) {
  const out = [], seen = new Set();
  for (const b of (Array.isArray(list) ? list : []).slice(0, 30)) {
    const s = sanitizeBattle(b);
    if (s && !seen.has(s.id)) { seen.add(s.id); out.push(s); }
  }
  return out.sort((a, b) => b.at - a.at).slice(0, 5);
}
/** The battles a player's game reports, merged with the ones kept: the newest five. */
function recordBattleLog(playerId, list) {
  const p = peekProfile(playerId);
  if (!p) return null;
  p.battleLog = sanitizeBattleLog([...(Array.isArray(list) ? list.slice(0, 20) : []), ...(p.battleLog || [])]);
  scheduleSave();
  return p.battleLog;
}
// (a stat block summed up for a profile card: kills, losses, battles won, buildings...)
function statSummary(...blocks) {
  const t = {};
  for (const b of blocks) for (const [k, v] of Object.entries(b || {})) t[k] = (t[k] || 0) + (Number(v) || 0);
  const sum = (re) => Object.entries(t).reduce((s, [k, v]) => s + (re.test(k) ? v : 0), 0);
  return {
    matches: t.matchesCompleted | 0, won: t.matchesWon | 0, lost: t.matchesLost | 0, kills: (t.enemyTroopKills | 0) + (t.enemyMarineKills | 0) + (t.enemyTankKills | 0) + (t.enemyShipKills | 0),
    losses: (t.ownTroopLosses | 0) + (t.ownMarineLosses | 0) + (t.ownTankLosses | 0) + (t.ownShipLosses | 0),
    towns: t.citiesCaptured | 0, units: sum(/^unitsBuilt/), buildings: (t.factoriesBuilt | 0) + (t.harborsBuilt | 0) + (t.farmsBuilt | 0) + (t.fortsBuilt | 0) + (t.hospitalsBuilt | 0),
  };
}
/** What any player may see of another (js/profile.js): when they started, their unit skin, single-player and
 *  multiplayer stats, and their last five battles. Never gold, purchases, friends or anything private. */
function publicProfile(playerId) {
  const p = peekProfile(playerId);
  if (!p) return null;
  const mp = p.multiplayer || {}, modes = p.statsByMode || {};
  return {
    playerId: p.playerId, createdAt: p.createdAt || 0, unitSkin: validateEquippedSkin(p, p.profile.unitSkin),
    sp: statSummary(modes.singleplayer && modes.singleplayer.totals, modes.legacy && modes.legacy.totals),
    mp: Object.assign(statSummary(modes.multiplayer && modes.multiplayer.totals), { matches: mp.gamesPlayed | 0, won: mp.wins | 0, lost: mp.losses | 0 }),
    battles: (p.battleLog || []).slice(0, 5),
  };
}

function getProfile(playerId) {
  const id = sanitizePlayerId(playerId);
  if (!id) return null;
  if (!profiles.has(id)) profiles.set(id, defaultProfile(id));
  return profiles.get(id);
}

// A saved profile, or null: unlike getProfile it never makes one (looking up IDs a client sends, the leaderboard's
// friends, must not create a profile for each made-up one).
function peekProfile(playerId) {
  const id = sanitizePlayerId(playerId);
  return id && profiles.has(id) ? profiles.get(id) : null;
}

function getAllPlayerIds() {
  return [...profiles.keys()].filter((id) => sanitizePlayerId(id));
}

function exportProfile(playerId) {
  const p = getProfile(playerId);
  if (!p) return null;
  return JSON.parse(JSON.stringify(p));
}

function ancientCivPackVariants(packId) {
  return ANCIENT_CIV_PACKS[packId] ? ANCIENT_CIV_PACKS[packId].variants.slice() : [];
}

function ancientCivPackCost(packId) {
  return ANCIENT_CIV_PACKS[packId] ? ANCIENT_CIV_PACKS[packId].cost : SHOP_SKIN_COST;
}

function grantAncientCivPack(ownedUnitSkins, packId) {
  if (!ownedUnitSkins || !packId || !ANCIENT_CIV_PACKS[packId]) return;
  ownedUnitSkins[packId] = true;
  for (const variantId of ancientCivPackVariants(packId)) ownedUnitSkins[variantId] = true;
}

function ancientCivPackOwned(profile, packId) {
  const owned = profile.profile.ownedUnitSkins || {};
  if (owned[packId]) return true;
  const variants = ancientCivPackVariants(packId);
  return variants.length > 0 && variants.every((id) => !!owned[id]);
}

function ancientCivVariantOwned(profile, variantId) {
  const owned = profile.profile.ownedUnitSkins || {};
  if (owned[variantId]) return true;
  for (const [packId, pack] of Object.entries(ANCIENT_CIV_PACKS)) {
    if (pack.variants.includes(variantId)) return ancientCivPackOwned(profile, packId);
  }
  return false;
}

function skinIsOwned(profile, skinId) {
  const id = sanitizeSkin(skinId);
  const premium = catalog.premiumBase(id);
  if (premium === 'supporterGold') return !!profile.profile.ownedUnitSkins?.supporterGold;
  if (premium === 'goldenChip') return !!profile.achievements?.goldenChipMaster;
  if (id === 'nato') return true;
  if (id === 'goldenChip') return !!(profile.achievements && profile.achievements.goldenChipMaster);
  if (ANCIENT_CIV_VARIANT_IDS.includes(id)) return ancientCivVariantOwned(profile, id);
  if (ANCIENT_CIV_PACKS[id]) return ancientCivPackOwned(profile, id);
  return !!(profile.profile.ownedUnitSkins && profile.profile.ownedUnitSkins[id]);
}

function validateEquippedSkin(profile, skinId) {
  const id = sanitizeSkin(skinId);
  return skinIsOwned(profile, id) ? id : 'nato';
}

const ACHIEVEMENT_KEYS = new Set([...Object.keys(defaultProfile('WOD-AAAA-AAAA').achievements), ...catalog.achievementIds]);
const PAID_ONLY_SKINS = ['supporterGold', ...catalog.premiumVariants('supporterGold')];
function syncProgress(playerId, payload) {
  const id = sanitizePlayerId(playerId);
  if (!id || !payload || typeof payload !== 'object') {
    return { ok: false, msg: 'Invalid sync payload' };
  }
  const profile = getProfile(id);
  const cur = profile.profile;

  if (payload.secrets && typeof payload.secrets === 'object') {
    profile.secrets = { creditsCoin: Math.max(profile.secrets?.creditsCoin || 0, clampInt(payload.secrets.creditsCoin, 0, 3)) };
  }
  profile.matchGoldGranted = mergeMatchGoldClaims(profile.matchGoldGranted, payload.matchGoldGranted);

  // Multiplayer results are the relay's (recordMpMatchEnd): a game's own multiplayer wins, losses and kills, which the
  // rankings and clan totals show, are not taken from it.
  if(payload.statsByMode&&typeof payload.statsByMode==='object'){
    const incoming={...payload.statsByMode};delete incoming.multiplayer;
    const serverMp=profile.statsByMode?.multiplayer;
    profile.statsByMode=profile.progressImported?mergeModeStats(profile.statsByMode,incoming):hydrateModeStats(incoming);
    profile.statsByMode.multiplayer=serverMp||hydrateModeStats({}).multiplayer;
  }
  if (payload.lifetime && typeof payload.lifetime === 'object') {
    profile.lifetime = profile.progressImported?mergeLifetimeMonotonic(profile.lifetime, payload.lifetime):sanitizeLifetime(payload.lifetime);
  }
  if (payload.lifetimeByPeriod && typeof payload.lifetimeByPeriod === 'object') {
    profile.lifetimeByPeriod = profile.progressImported?mergeLifetimeByPeriod(profile.lifetimeByPeriod, payload.lifetimeByPeriod):Object.fromEntries(Object.entries(payload.lifetimeByPeriod).filter(([era])=>['modern','ancient','medieval','napoleonic'].includes(era)).map(([era,row])=>[era,sanitizeLifetime(row)]));
  }
  if (payload.achievements && typeof payload.achievements === 'object') {
    // (the game's achievements only: any key used to be kept)
    for (const [k, v] of Object.entries(payload.achievements)) {
      if (v && ACHIEVEMENT_KEYS.has(k)) profile.achievements[k] = true;
    }
  }
  if (payload.achievementGoldGranted && typeof payload.achievementGoldGranted === 'object') {
    profile.achievementGoldGranted = mergeBoolMap(profile.achievementGoldGranted, payload.achievementGoldGranted);
  }
  if (payload.missions && typeof payload.missions === 'object') {
    profile.missions = profile.missions || { completed: {} };
    profile.missions.completed = mergeBoolMap(
      profile.missions.completed,
      payload.missions.completed
    );
  }
  if (payload.storeMissions && typeof payload.storeMissions === 'object') {
    profile.storeMissions = profile.storeMissions || { completed: {}, spent: {} };
    profile.storeMissions.completed = mergeBoolMap(
      profile.storeMissions.completed,
      payload.storeMissions.completed
    );
    profile.storeMissions.spent = mergeBoolMap(
      profile.storeMissions.spent,
      payload.storeMissions.spent
    );
  }

  if (payload.profile && typeof payload.profile === 'object') {
    const cp = payload.profile;
    if (cp.gold != null) {
      // Gold only rises via client sync (victories/achievements). Shop spends go through shopPurchase.
      cur.gold = Math.max(cur.gold | 0, clampInt(cp.gold, 0, 999999999));
    }
    if (cp.ownedUnitSkins && typeof cp.ownedUnitSkins === 'object') {
      // (the Supporter Pack's skins come with buying it, never from a game saying it owns them)
      const claimed = { ...cp.ownedUnitSkins };
      for (const id of PAID_ONLY_SKINS) if (!cur.ownedUnitSkins?.[id]) delete claimed[id];
      cur.ownedUnitSkins = sanitizeOwnedMap(Object.assign({}, cur.ownedUnitSkins, claimed));
    }
    if (cp.ownedShopVisuals && typeof cp.ownedShopVisuals === 'object') {
      cur.ownedShopVisuals = sanitizeOwnedMap(Object.assign({}, cur.ownedShopVisuals, cp.ownedShopVisuals));
    }
    if (cp.unitSkin != null) cur.unitSkin = validateEquippedSkin(profile, cp.unitSkin);
    if (cp.aiUnitSkin != null) cur.aiUnitSkin = validateEquippedSkin(profile, cp.aiUnitSkin);
    if (['modern','ancient','medieval','napoleonic'].includes(cp.gamePeriod) &&
        clampInt(cp.gamePeriodChangedAt,0,Number.MAX_SAFE_INTEGER) >= (cur.gamePeriodChangedAt||0) &&
        (cp.gamePeriod === 'modern' || cur.ownedUnitSkins[cp.gamePeriod] || profile.achievements['period' + cp.gamePeriod[0].toUpperCase() + cp.gamePeriod.slice(1)])) {
      cur.gamePeriod = cp.gamePeriod;
      cur.gamePeriodChangedAt = clampInt(cp.gamePeriodChangedAt,0,Number.MAX_SAFE_INTEGER);
    }
    if (cp.equippedShopMapId != null) {
      const mapId = String(cp.equippedShopMapId || '').slice(0, 64);
      const shopKey = mapId ? `shop_map_${mapId}` : '';
      if (!mapId || (cur.ownedShopVisuals && cur.ownedShopVisuals[shopKey])) {
        cur.equippedShopMapId = mapId || null;
      }
    }
    if (Array.isArray(cp.friends)) cur.friends = sanitizeFriendsList(cp.friends);
    if (Array.isArray(cp.friendRequestsOut)) {
      cur.friendRequestsOut = mergeFriendRequestsArrays(cur.friendRequestsOut, cp.friendRequestsOut);
    }
    if (Array.isArray(cp.friendRequestsIn)) {
      cur.friendRequestsIn = mergeFriendRequestsArrays(cur.friendRequestsIn, cp.friendRequestsIn);
    }
    if (cp.mpDisplayName != null) {
      const name = String(cp.mpDisplayName || '').trim().slice(0, 24);
      if (name) cur.mpDisplayName = name;
    }
    if (cp.nameConfirmedAt != null) cur.nameConfirmedAt = Math.max(cur.nameConfirmedAt || 0, clampInt(cp.nameConfirmedAt, 0, Number.MAX_SAFE_INTEGER));
  }

  recomputeAchievements(profile);
  profile.progressImported=true;
  profile.updatedAt = Date.now();
  scheduleSave();
  return { ok: true, profile: exportProfile(id) };
}

function shopPurchase(playerId, req) {
  const id = sanitizePlayerId(playerId);
  if (!id || !req || typeof req !== 'object') return { ok: false, msg: 'Invalid purchase' };
  const profile = getProfile(id);
  const kind = String(req.kind || '').trim();
  const itemId = String(req.itemId || '').trim().slice(0, 64);
  if (!kind || !itemId) return { ok: false, msg: 'Invalid purchase item' };

  const cur = profile.profile;
  if (kind === 'skin') {
    if (itemId === 'nato') return { ok: false, msg: 'Already free' };
    if (itemId === 'goldenChip') return { ok: false, msg: 'Achievement unlock only' };
    if (!PURCHASABLE_SKINS.has(itemId)) return { ok: false, msg: 'Unknown skin' };
    if (ANCIENT_CIV_PACKS[itemId]) {
      if (ancientCivPackOwned(profile, itemId)) return { ok: true, profile: exportProfile(id), alreadyOwned: true };
      const cost = ancientCivPackCost(itemId);
      if ((cur.gold || 0) < cost) return { ok: false, msg: 'Not enough gold' };
      cur.gold -= cost;
      grantAncientCivPack(cur.ownedUnitSkins, itemId);
    } else {
      if (cur.ownedUnitSkins[itemId]) return { ok: true, profile: exportProfile(id), alreadyOwned: true };
      if ((cur.gold || 0) < SHOP_SKIN_COST) return { ok: false, msg: 'Not enough gold' };
      cur.gold -= SHOP_SKIN_COST;
      cur.ownedUnitSkins[itemId] = true;
      if (itemId === 'napoleonic') profile.achievements.periodNapoleonic = true;
      if (itemId === 'medieval') profile.achievements.periodMedieval = true;
      if (itemId === 'ancient') profile.achievements.periodAncient = true;
    }
  } else if (kind === 'visual') {
    if (!SHOP_VISUAL_IDS.has(itemId)) return { ok: false, msg: 'Unknown shop item' };
    if (cur.ownedShopVisuals[itemId]) return { ok: true, profile: exportProfile(id), alreadyOwned: true };
    const cost = catalog.visualCost(itemId);
    if ((cur.gold || 0) < cost) return { ok: false, msg: 'Not enough gold' };
    cur.gold -= cost;
    cur.ownedShopVisuals[itemId] = true;
  } else if (kind === 'map') {
    const shopId = itemId.startsWith('shop_map_') ? itemId : `shop_map_${itemId}`;
    const mapKey = shopId.replace(/^shop_map_/, '');
    if (cur.ownedShopVisuals[shopId]) return { ok: true, profile: exportProfile(id), alreadyOwned: true };
    let price, requiresSkin;
    try { ({ price, requiresSkin } = catalog.shopItems({kind:'map',itemId:shopId},missionManifest)[0]); }
    catch (_) { return { ok:false, msg:'Unknown mission' }; }
    // A mission from an older era also needs that era's army (or the Supporter Pack, which includes every era).
    if (requiresSkin && !cur.ownedUnitSkins?.[requiresSkin] && !cur.supporterPack)
      return { ok: false, msg: 'Unlock the ' + requiresSkin.charAt(0).toUpperCase() + requiresSkin.slice(1) + ' army first' };
    if ((cur.gold || 0) < price) return { ok: false, msg: 'Not enough gold' };
    cur.gold -= price;
    cur.ownedShopVisuals[shopId] = true;
    if (!mapKey) return { ok: false, msg: 'Invalid map' };
  } else if (kind === 'skin_bulk') {
    const section = String(req.section || '').trim();
    const sections = {
      standard: ['napoleonic', 'medieval', 'ancient'],
      ancientCiv: ANCIENT_CIV_PACK_IDS.slice(),
      countryballs: ['usa', 'uk', 'germany', 'france', 'japan', 'ussr', 'italy', 'china'],
      ruse: ['ruseUsa', 'ruseUk', 'ruseFrance', 'ruseGermany', 'ruseUssr', 'ruseJapan', 'ruseItaly', 'ruseChina'],
    };
    const ids = sections[section];
    if (!ids) return { ok: false, msg: 'Unknown section' };
    const toBuy = ids.filter((sid) => PURCHASABLE_SKINS.has(sid) && (
      ANCIENT_CIV_PACKS[sid] ? !ancientCivPackOwned(profile, sid) : !cur.ownedUnitSkins[sid]
    ));
    if (!toBuy.length) return { ok: true, profile: exportProfile(id), alreadyOwned: true };
    const cost = toBuy.reduce((sum, sid) => sum + (ANCIENT_CIV_PACKS[sid] ? ancientCivPackCost(sid) : SHOP_SKIN_COST), 0);
    if ((cur.gold || 0) < cost) return { ok: false, msg: 'Not enough gold' };
    cur.gold -= cost;
    for (const sid of toBuy) {
      if (ANCIENT_CIV_PACKS[sid]) grantAncientCivPack(cur.ownedUnitSkins, sid);
      else {
        cur.ownedUnitSkins[sid] = true;
        if (sid === 'napoleonic') profile.achievements.periodNapoleonic = true;
        if (sid === 'medieval') profile.achievements.periodMedieval = true;
        if (sid === 'ancient') profile.achievements.periodAncient = true;
      }
    }
  } else {
    return { ok: false, msg: 'Unknown purchase kind' };
  }

  recomputeAchievements(profile);
  profile.updatedAt = Date.now();
  scheduleSave();
  return { ok: true, profile: exportProfile(id) };
}

/** Gold spent on something the relay keeps itself (a community map, server/map-library.js), and given back if it could
 * not be kept. For players whose gold the profile keeps (a Steam player's is the Steam wallet's). */
function spendGold(playerId, amount) {
  const id = sanitizePlayerId(playerId), cost = Math.max(0, amount | 0);
  if (!id || !cost) return { ok: false, msg: 'Invalid purchase' };
  const profile = getProfile(id), cur = profile.profile;
  if ((cur.gold || 0) < cost) return { ok: false, msg: 'Not enough gold' };
  cur.gold -= cost;
  profile.updatedAt = Date.now();
  scheduleSave();
  return { ok: true, profile: exportProfile(id) };
}
function refundGold(playerId, amount) {
  const id = sanitizePlayerId(playerId), back = Math.max(0, amount | 0);
  if (!id || !back) return;
  const profile = getProfile(id);
  profile.profile.gold = (profile.profile.gold || 0) + back;
  profile.updatedAt = Date.now();
  scheduleSave();
}

function recordMpMatchEnd(hostPlayerId,room,payload) {
  if(!sanitizePlayerId(hostPlayerId)||!room?.matchStarted||!payload)return {ok:false,msg:'Match not active'};
  room.matchId||=crypto.randomUUID();room._resolvedSlots||={};
  const outcomes=payload.outcomes||{},participants=payload.participants||[],updated=[];
  const era=['modern','ancient','medieval','napoleonic'].includes(room.meta?.gamePeriod)?room.meta.gamePeriod:'modern';
  for(const [slot,oc]of Object.entries(outcomes))if(oc==='won'||oc==='lost')room._resolvedSlots[slot]=oc;
  for(const part of participants){
    const pid=sanitizePlayerId(part?.playerId),slot=clampInt(part?.slot,0,8);if(!pid||!slot)continue;
    if(room.seatByPlayerId&&room.seatByPlayerId[pid]!==slot)continue;
    const outcome=room.forfeitedSlots?.has(slot)?'lost':outcomes[String(slot)];if(outcome!=='won'&&outcome!=='lost')continue;
    const profile=getProfile(pid);profile.mpMatchReceipts||={};if(profile.mpMatchReceipts[room.matchId])continue;
    profile.mpMatchReceipts[room.matchId]=true;profile.mpMatchReceipts=Object.fromEntries(Object.entries(profile.mpMatchReceipts).slice(-256));
    profile.multiplayer.gamesPlayed++;profile.multiplayer[outcome==='won'?'wins':'losses']++;
    profile.multiplayerByPeriod||={};const period=profile.multiplayerByPeriod[era]||={gamesPlayed:0,wins:0,losses:0};period.gamesPlayed++;period[outcome==='won'?'wins':'losses']++;
    profile.statsByMode||=hydrateModeStats({});const block=profile.statsByMode.multiplayer;block.byPeriod[era]||={};
    for(const [target,source]of [[block.totals,profile.multiplayer],[block.byPeriod[era],period]])for(const [key,field]of [['gamesPlayed','matchesCompleted'],['wins','matchesWon'],['losses','matchesLost']])target[field]=Math.max(target[field]||0,source[key]||0);
    profile.updatedAt=Date.now();updated.push(pid);
  }
  const active=room.matchInitPayload?.factionSlots||Object.values(room.seatByPlayerId||{});
  const slots=active.length?active:participants.map(p=>p.slot);
  if(slots.length&&slots.every(slot=>['won','lost'].includes(room._resolvedSlots[String(slot)]))){room.matchStarted=false;room.lastMatchEndedAt=Date.now();}
  scheduleSave();return {ok:true,updatedPlayerIds:updated};
}

function attachClientProfile(client, displayName) {
  if (!client || !client.playerId) return;
  const profile = getProfile(client.playerId);
  if (displayName) profile.profile.mpDisplayName = String(displayName).trim().slice(0, 24);
  client.serverProfile = profile;
  client.unitSkin = validateEquippedSkin(profile, client.unitSkin || profile.profile.unitSkin);
  client.mpStats = {
    gamesPlayed: profile.multiplayer.gamesPlayed || 0,
    wins: profile.multiplayer.wins || 0,
    losses: profile.multiplayer.losses || 0,
  };
  client.combinedStats = computeCombinedStats(profile);
}

module.exports = {
  initialize,flush,close,bindBrowser,steamIdentity,webSteamIdentity,steamIdentityToken,steamIdForPlayer,playerIdForSteam,applySteamWallet,
  loadProfilesFromDisk,
  getProfile,
  peekProfile,
  getAllPlayerIds,
  exportProfile,
  syncProgress,
  shopPurchase,
  spendGold,
  refundGold,
  recordMpMatchEnd,
  recordQuestScore,
  recordBattleLog,
  publicProfile,
  dailyQuestRows,
  settleQuestDays,
  owedQuestPrizes,
  markQuestPrizesPaid,
  addAdminNote,
  adminNotesFor,
  markAdminNote,
  ADMIN_NOTE_GOLD_MAX,
  QUEST_WEEK_GOLD,
  questWeekStart,
  questWeek,
  questWeekChampion,
  settleQuestWeek,
  latestQuestDay,
  questPrizeList,
  addPlayTime,
  QUEST_PRIZE_GOLD,
  recordFriendRequest,
  applyFriendRequestReply,
  attachClientProfile,
  validateEquippedSkin,
  computeCombinedStats,
  skinIsOwned,
  sanitizePlayerId,
};
