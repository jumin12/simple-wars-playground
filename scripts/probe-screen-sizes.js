'use strict';
// Every menu and in-game panel at many screen sizes: a screenshot of each, and a list of what looks broken.
// Sizes run from phones to 4K, plus the page sizes the Interface size setting makes (125% on a Steam Deck is a
// 1024x640 page; 150% on a 1440x900 laptop is the 960x600 floor). For each view it reports, inside that view's panel:
//   off screen   a button or text that runs past the edge of the screen with nothing to scroll it into view
//   clipped      a button or text cut by a box around it that hides overflow and doesn't scroll
//   text cut     a label too long for its own box (the end is hidden or replaced by "...")
//   overlap      two buttons or labels drawn over each other
//   small        a button smaller than 24 px on a touch screen
// The views come in four lists, each opened its own way: MENU_VIEWS from the main menu (panels, tabs, popups; the
// multiplayer ones filled with made-up players, clans and lobbies, as no relay runs here), GAME_VIEWS in a skirmish
// against the AI, CAMPAIGN_VIEWS in the first battle of a new campaign, TUTORIAL_VIEWS in the guided tutorial.
// Screenshots go to output/screen-sizes/<size>/<view>.png, the findings to output/screen-sizes/report.json, and a
// contact sheet per view (every size side by side) to output/screen-sizes/sheets/<view>.png.
// Usage: node scripts/probe-screen-sizes.js [--sizes a,b] [--views a,b] [-j N] [--no-shots] [--css extra.css] [--out dir]
const H = require('./lib/harness');
const fs = require('fs'), path = require('path');
let OUT = path.join(path.resolve(__dirname, '..'), 'output/screen-sizes');

const SIZES = {
    'phone': { viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true },
    'phone-wide': { viewport: { width: 844, height: 390 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true },
    'phone-small': { viewport: { width: 360, height: 740 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true },
    'phone-small-wide': { viewport: { width: 667, height: 375 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true },
    'tablet': { viewport: { width: 768, height: 1024 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true },
    'tablet-wide': { viewport: { width: 1024, height: 768 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true },
    'floor-960x600': { viewport: { width: 960, height: 600 }, deviceScaleFactor: 1.5 },
    'deck-125': { viewport: { width: 1024, height: 640 }, deviceScaleFactor: 1.25 },
    'deck': { viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 },
    '1280x720': { viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 },
    '1366x768': { viewport: { width: 1366, height: 768 }, deviceScaleFactor: 1 },
    '1920x1080': { viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 },
    '2560x1440': { viewport: { width: 2560, height: 1440 }, deviceScaleFactor: 1 },
    '4k': { viewport: { width: 3840, height: 2160 }, deviceScaleFactor: 1 },
};

// Made-up players, clans, lobbies, maps and battles for the views that only fill in with data (no relay runs during the
// probe). Some names are as long as the game allows (24 characters), to show where text gets cut.
const FAKE = (() => {
    const ago = h => Date.now() - h * 3600000;
    const P = ['Stormbreaker of the West', 'Swift Falcon 42', 'Grey Lancer', 'Northern Warden 17', 'Bold Hussar', 'Captain Raven',
        'Lucky Fox 88', 'Silent Bear', 'Golden Tiger 51', 'Night Gunner'].map((name, i) => ({ name, playerId: 'WOD-' + (4100 + i * 37) + '-KQ' + (10 + i), unitSkin: 'nato' }));
    const stats = i => ({ wins: 64 - i * 5, kills: 4210 - i * 330, losses: 2630 - i * 170, defeats: 12 + i, gamesPlayed: 81 - i * 4 });
    const mine = { id: 'clan-north', name: 'Northern Lancers', emblem: 'p:swords', members: 8 };
    const rivals = [['clan-wolf', 'Iron Wolves of the East', 'p:wolf'], ['clan-tide', 'Red Tide Brigade', 'p:anchor'], ['clan-grey', 'Order of the Grey Coast', 'p:tower'],
        ['clan-sun', 'Sunrise', 'p:sun'], ['clan-axe', 'Axemen', 'p:axe']].map(([id, name, emblem], i) => ({ id, name, emblem, visibility: i % 2 ? 'private' : 'public',
        description: i ? '' : 'Serious clan wars every weekend. Apply with at least 20 multiplayer wins and a good attitude.', members: 30 - i * 5, online: 7 - i,
        wins: 40 - i * 7, leaderName: P[9 - i].name, createdAt: ago(24 * (300 - i * 40)),
        stats: { wins: 40 - i * 7, defeats: 9 + i, kills: 31200 - i * 4000, losses: 22000 - i * 3000, played: 49 - i * 6, byTier: { '1v1': { wins: 25 - i * 4, defeats: 5 }, '2v2': { wins: 15 - i * 3, defeats: 4 + i } } },
        totals: { wins: 410 - i * 60, kills: 152000 - i * 20000, losses: 98000 - i * 12000, defeats: 140 + i * 10 } }));
    const war = (outcome, tier, r, h) => ({ outcome, tier, opponent: rivals[r], players: tier === '2v2' ? [P[0].name, P[1].name] : [P[2].name], kills: 840 + r * 77, losses: 610 + r * 41, at: ago(h) });
    const clan = Object.assign({}, mine, { visibility: 'private', youAreMember: true, youAreLeader: true, code: 'LNC-7Q2K', leaderName: P[0].name, createdAt: ago(24 * 120),
        description: 'Friendly clan for evening 2v2 wars. Be polite, play to the end, and help new members learn the ropes.',
        queue: { fromSearch: 1, maxFromSearch: 5, invited: 1, maxInvited: 5 },
        applications: [{ playerId: P[8].playerId, name: P[8].name, kind: 'random', stats: { wins: 14, kills: 2210 }, at: ago(5) },
            { playerId: P[9].playerId, name: P[9].name, invitedBy: 'code', stats: { wins: 3, kills: 380 }, at: ago(30) }],
        stats: { wins: 23, defeats: 11, kills: 18450, losses: 12999, played: 34, byTier: { '1v1': { wins: 15, defeats: 6 }, '2v2': { wins: 8, defeats: 5 } } },
        totals: { wins: 212, kills: 98220, losses: 70110, defeats: 97 }, invited: [],
        history: [war('won', '2v2', 0, 3), war('lost', '1v1', 1, 20), war('won', '1v1', 2, 30), war('won', '2v2', 1, 50), war('lost', '2v2', 0, 75)],
        memberList: P.slice(0, 8).map((p, i) => ({ playerId: p.playerId, name: p.name, rank: i + 1, online: i % 3 !== 2, role: i ? 'member' : 'leader', warWins: 12 - i, warsPlayed: 18 - i, wins: 60 - i * 6, lastSeenAt: ago(i * 9) })),
        chat: [{ system: true, text: P[7].name + ' joined the clan.', at: ago(26) }, { playerId: P[1].playerId, name: P[1].name, text: 'Anyone up for a 2v2 war tonight?', at: ago(3) },
            { playerId: P[0].playerId, name: P[0].name, text: 'Yes, after dinner. Meet in the lobby around eight and we can queue together.', at: ago(2.5) },
            { playerId: P[3].playerId, name: P[3].name, text: 'gg on the last one, their navy never had a chance', at: ago(1) }] });
    const seats = (...idx) => Object.fromEntries(idx.map((pi, s) => [String(s + 1), { displayName: P[pi].name, playerId: P[pi].playerId, unitSkin: 'nato', clan: pi < 3 ? mine : rivals[0], combinedStats: stats(pi) }]));
    const me = { name: 'You', color: '#2f7de1', me: true }, ai = { name: 'Computer', color: '#935be1' };
    const battle = (id, result, mode, era, title, h, players) => ({ id, result, mode, era, title, seconds: 600 + h * 37, at: ago(h), kills: 12 + h, losses: 30 - h % 20, towns: h % 7, replay: true, players });
    return {
        players: P, mine, clan, rivals,
        cwCounts: { '1v1': { players: 3, clans: 2 }, '2v2': { players: 4, clans: 2, parties: 2 } },
        lobbies: [
            { id: 'K7QX', name: 'Friday night islands 2v2, all welcome', players: 2, max: 4, locked: false, meta: { mapSizeLabel: 'Large', mapShapeLabel: 'Archipelago', aiCount: 1, victoryLabel: 'Domination', fogOfWar: true, aiDifficulty: 'normal', seatTypes: ['human', 'human', 'human', 'bot'], playerPublic: seats(0, 1) } },
            { id: 'M2PL', name: 'Clan practice', players: 1, max: 2, locked: true, meta: { mapSizeLabel: 'Small', mapShapeLabel: 'Island', aiCount: 0, victoryLabel: 'Annihilation', seatTypes: ['human', 'human'], playerPublic: seats(2) } },
            { id: 'Z9RT', name: 'Napoleonic marathon', players: 3, max: 4, inProgress: true, startedAgoSec: 2710, watchable: true, watchers: 2, disconnectedCount: 1, meta: { mapSizeLabel: 'Large', mapShapeLabel: 'Continent', aiCount: 1, victoryLabel: 'Domination', fogOfWar: true, aiDifficulty: 'normal', seatTypes: ['human', 'human', 'human', 'bot'], playerPublic: seats(3, 4, 5) } },
        ],
        lobbySeats: seats(0, 1, 5),
        leaderboard: P.map((p, i) => ({ playerId: p.playerId, displayName: p.name, unitSkin: 'nato', online: i % 2 === 0, clan: i < 3 ? mine : i < 6 ? rivals[0] : null, stats: stats(i) })),
        clanBoard: [Object.assign({}, rivals[0]), Object.assign({}, clan, { stats: clan.stats }), ...rivals.slice(1)],
        friends: P.slice(1, 6).map(p => ({ playerId: p.playerId, displayName: p.name, unitSkin: 'nato' })),
        friendIn: [{ playerId: P[6].playerId, fromName: P[6].name, unitSkin: 'nato', receivedAt: ago(1) }],
        friendOut: [{ playerId: P[7].playerId }],
        presence: Object.fromEntries([1, 2, 4].map(i => [P[i].playerId, { playerId: P[i].playerId, displayName: P[i].name, unitSkin: 'nato', inLobby: i === 1 }])),
        battles: [battle('b1', 'win', 'multiplayer', 'modern', 'Friday night islands 2v2, all welcome', 2, [me, { name: P[1].name, color: '#298e5c', playerId: P[1].playerId }, { name: P[0].name, color: '#ec2922', playerId: P[0].playerId }, { name: P[5].name, color: '#ef9d39', playerId: P[5].playerId }]),
            battle('b2', 'loss', 'skirmish', 'napoleonic', '', 26, [me, ai]), battle('b3', 'win', 'campaign', 'modern', 'Battle for Morren Pass', 50, [me, ai, { name: 'Computer', color: '#ef9d39' }]),
            battle('b4', 'draw', 'mission', 'medieval', 'Operation Tidewater', 75, [me, ai]), battle('b5', 'win', 'skirmish', 'ancient', '', 99, [me, ai])],
        profileMp: { matches: 61, won: 42, lost: 19, kills: 1830, losses: 977 },
        profileSp: { matches: 140, won: 101, lost: 39, kills: 12840, towns: 512, units: 3310 },
        questBoard: { top: P.map((p, i) => ({ rank: i + 1, name: p.name, total: 98400 - i * 7300, me: i === 4 })), count: 57, me: { rank: 5, total: 69200 } },
        maps: [
            { id: 'cm1', name: 'The Thousand Islands of the Northern Sea', author: P[0].name, kind: 'map', era: 'modern', players: 4, cells: 5120, rating: 4.6, ratingCount: 128, downloads: 2210, price: 100,
                description: 'Four even starts on a broken archipelago. Docks and transports decide everything; the middle islands hold the richest mines.' },
            { id: 'cm2', name: 'Siege of Redwater', author: P[3].name, kind: 'scenario', era: 'napoleonic', players: 2, cells: 2400, rating: 4.1, ratingCount: 37, downloads: 640, price: 100, description: 'Hold the town for twenty minutes against waves from the hills.' },
            { id: 'cm3', name: 'Twin Rivers', author: P[5].name, kind: 'map', era: 'medieval', players: 3, cells: 3100, rating: 3.8, ratingCount: 12, downloads: 210, price: 100, owned: true },
            { id: 'cm4', name: 'Desert Crossing', author: 'You', kind: 'map', era: 'ancient', players: 2, cells: 1800, rating: 0, ratingCount: 0, downloads: 3, price: 100, mine: true, sales: 2, earned: 10 },
        ],
    };
})();

// runs in the page before each new menu view: closes the dialogs and overlays the views before it opened, and with
// toMenu shows the bare main menu (for a popup over it)
const CLOSE_MENU_EXTRAS = toMenu => {
    const t = f => { try { f(); } catch(e) {} };
    const open = id => { const el = document.getElementById(id); return !!el && !el.classList.contains('hidden') && !el.hidden; };
    const hide = el => { if(el) { el.classList.add('hidden'); el.setAttribute('aria-hidden', 'true'); } };
    t(() => wodDismissChangelogPopup());
    t(() => { if(open('wodConfirmDlg')) document.getElementById('wodConfirmDlgCancel').click(); });
    t(() => { if(open('wodNameInputDlg')) document.getElementById('wodNameInputCancel').click(); });
    t(() => { if(open('wodWelcomeNameDlg')) wodProfileNameClose(null); });
    t(() => wodCreditsCloseName());
    t(() => wodProfileClose());
    t(() => hide(document.getElementById('wodLangDlg')));
    t(() => document.querySelectorAll('.wod-quest-dlg').forEach(hide));
    t(() => hide(document.getElementById('wodCmPublishDlg')));
    t(() => wodCloseCampResearchDlg());
    t(() => wodShopMapPickerBack());
    t(() => { if(document.getElementById('mapEditorApp')?.classList.contains('visible')) closeMapEditor(); });
    t(() => { if(wodMatchLoadActive()) { wodMatchLoadHide(); hide(document.getElementById('wodMatchLoadOverlay')); } });
    t(() => wodHideMapGenOverlay());
    t(() => hide(document.getElementById('wodBootOverlay')));
    t(() => { const b = document.getElementById('wodMpUpdateBanner'); if(b) b.hidden = true; });
    for(const f of ['wodMpCloseHostMapDlg', 'wodMpCloseHostRulesDlg', 'wodMpClosePlayerProfileDlg', 'wodMpCloseFriendInviteDlg', 'wodMpCloseFriendRequestDlg',
        'wodMpCloseStatsDetailDlg', 'wodMpCloseSeatInviteDlg', 'wodCwClosePicker']) t(() => window[f]());
    t(() => { const d = document.getElementById('clanViewDlg'); if(d) d.hidden = true; });
    t(() => { window._wodMpPendingLobbyFromUrl = null; });
    t(() => document.querySelectorAll('.wod-toast-note').forEach(el => el.remove()));
    if(toMenu) { UI.panels.forEach(x => x.classList.add('hidden')); UI.mainMenu.classList.remove('hidden'); }
};
// a popup over the main menu, or a view inside a panel: fn(arg, by default FAKE) runs in the page after the clean-up
// (return nothing from fn for a dialog that resolves only when closed, or the probe waits for it)
const overMenu = (fn, arg = FAKE) => async p => { await p.evaluate(CLOSE_MENU_EXTRAS, true); await p.evaluate(fn, arg); };
const inPanel = (fn, arg = FAKE) => async p => { await p.evaluate(CLOSE_MENU_EXTRAS, false); await p.evaluate(fn, arg); };
// a multiplayer hub tab; fill(FAKE) then puts in made-up data (after the mocked relay's first empty answers)
const mpTab = (tab, fill) => async p => {
    await p.evaluate(CLOSE_MENU_EXTRAS, false);
    await p.evaluate(tab => { if(document.getElementById('multiplayerPanel').classList.contains('hidden')) showPanel('multiplayer'); wodMpSwitchHubTab(tab); }, tab);
    await p.waitForTimeout(250);
    if(fill) await p.evaluate(fill, FAKE);
};
// The page functions below are also put in the page under their own names (PAGE_HELPERS), so openers can call them there.
// runs in the page: friends, requests and who is online
const FILL_FRIENDS = F => {
    wodMpEnsureFriendRequestArrays();
    Object.assign(wodProgress.profile, { friends: F.friends.slice(), friendRequestsIn: F.friendIn.slice(), friendRequestsOut: F.friendOut.slice() });
    window._wodMpFriendPresence = F.presence;
    wodMpRenderFriendsList();
};
// runs in the page: the player's clan, as the relay sends it
const FILL_CLAN = F => { wodClanOnMessage({ t: 'clan_info', mine: F.mine, clan: F.clan }); WodClans.cw.counts = F.cwCounts; wodCwRenderPane(); };
// runs in the page: the host's (or with guest, a guest's) game lobby for four seats, three players and an AI, some chat;
// with war, a 2v2 clan war still waiting for its fourth player
// (the relay mocked as in scripts/verify-mp-lobby-layout.js)
const MP_LOBBY = ([F, guest, war]) => {
    if(document.getElementById('multiplayerPanel').classList.contains('hidden')) showPanel('multiplayer');
    Object.assign(WodMultiplayer.api, { code: 'K7QX', slot: guest ? 2 : 1, isHost: !guest, lobbyName: F.lobbies[0].name, socketOpen: true, connected: true, chatPrivate: true });
    WodMultiplayer.sendLobbyMeta = () => {};
    window.wodIsMapPreviewGenerating = () => false; window.wodMpRefreshLobbyMapPreviewAfterMetaChange = () => {}; window.wodMpRefreshLobbyMapPreview = () => {};
    window.wodMpRoomMeta = Object.assign(wodMpBuildInitialHostMeta(), { seatTypes: ['human', 'human', 'human', 'bot'], occupiedSlots: [1, 2, 3], hostSlot: 1,
        playerColors: { 1: '#ec2922', 2: '#935be1', 3: '#ef9d39', 4: '#298e5c' }, playerPublic: F.lobbySeats,
        cw: war ? { tier: '2v2', sides: [{ clan: F.mine, slots: [1, 2] }, { clan: F.rivals[0], slots: [3, 4] }] } : null });
    if(war) window.wodMpRoomMeta.seatTypes = ['human', 'human', 'human', 'human'];
    wodMpLobbyCount = 3;
    document.getElementById('mpLobbyBrowsePhase').classList.add('hidden'); document.getElementById('mpGameLobbyScreen').classList.remove('hidden');
    wodMpSyncLayoutCountFieldsFromMeta(window.wodMpRoomMeta); wodMpRenderGameLobbyScreen();
    if(!window._probeLobbyChat) { window._probeLobbyChat = true; for(const [s, id] of [[2, 'p_hello'], [3, 'e_swords'], [1, 'p_gl'], [2, 'e_fire']]) wodMpChatAdd({ slot: s, name: 'Seat ' + s, id, at: Date.now(), to: 0 }, false); }
    wodMpChatRenderAll(true);
    wodMpLobbySetTab('chat');
};

// menu views: [name, root selector, open(page)]
const PANELS = ['playMode', 'setup', 'campaign', 'missions', 'saves', 'multiplayer', 'communityMaps', 'mapLibrary', 'shop',
    'achievements', 'helpGuide', 'tutorialHelp', 'credits', 'settings'];
const MENU_VIEWS = [
    ['menu', '#mainMenu', async p => p.evaluate(() => { UI.panels.forEach(x => x.classList.add('hidden')); UI.mainMenu.classList.remove('hidden'); })],
    ...PANELS.map(n => [n, '#' + n + 'Panel', async p => {
        await p.evaluate(n => showPanel(n), n);
        // (the mission list fills in once the catalog loads)
        if(n === 'missions') await p.waitForSelector('#wodMissionList [data-mission-id]', { timeout: 8000 }).catch(() => {});
    }]),
    ['settings-controls', '#settingsPanel', async p => { await p.evaluate(() => showPanel('settings')); await scrollTo(p, '#settingsPanel .wod-keybind-section'); }],
    ['settings-access', '#settingsPanel', async p => { await p.evaluate(() => showPanel('settings')); await scrollTo(p, '#settingsPanel .wod-ui-scale-browser, #settingsPanel #optColorBlind'); }],
    ['achievements-stats', '#achievementsPanel', inPanel(() => { showPanel('achievements'); switchAchTab('stats'); })],
    // popups over the main menu
    ['changelog', '#wodChangelogPopup .wod-changelog-popup-card', overMenu(() => wodShowChangelogPopup())],
    ['language', '#wodLangDlg .wod-lang-card', overMenu(() => wodOpenLanguagePicker())],
    ['welcome-name', '#wodWelcomeNameDlg .wod-welcome-card', overMenu(() => { void wodProfileAskName({}); })],
    ['profile', '#wodProfileDlg .wod-profile-card', overMenu(F => { wodProfileOpenSelf(); wodProfileRender(Object.assign(wodProfileSelfData(), { mp: F.profileMp, sp: F.profileSp, clan: F.mine, battles: F.battles })); })],
    ['confirm', '#wodConfirmDlg .panel', overMenu(F => { void wodShowConfirmDialog({ title: 'Buy the map "' + F.maps[0].name + '"?', confirmLabel: 'Buy for 100 gold', cancelLabel: 'Not now',
        body: 'It costs 100 gold, paid once. Then you can play it, open it in the editor and save it as often as you like. 5 gold goes to its maker, ' + F.maps[0].author + '. You have 340 gold.' }); })],
    ['name-input', '#wodNameInputDlg .panel', overMenu(() => { void wodShowNameInputDialog({ title: 'Private game', label: 'Lobby password', hint: 'Enter the password set by the host.', confirmLabel: 'Join game', inputType: 'password', maxLength: 80 }); })],
    ['credits-name', '#wodCreditsNameDlg .wod-welcome-card', overMenu(() => wodCreditsAskName())],
    ['quest-board', '#wodQuestBoardDlg .wod-changelog-popup-card', overMenu(F => { Object.assign(wodQuestBoard, F.questBoard, { day: wodQuestDay(), at: Date.now() }); wodQuestsShowBoardDialog(); })],
    ['quest-help', '#wodQuestHelpDlg .wod-changelog-popup-card', overMenu(() => wodQuestsShowHelpDialog())],
    ['match-loading', '#wodMatchLoadOverlay .wod-match-load-panel', overMenu(() => { wodMatchLoadBegin('Preparing battle', 80); document.getElementById('wodMatchLoadCaption').textContent = 'Readying the battlefield'; wodMatchLoadSetBar(64, 0); })],
    ['mapgen-overlay', '#wodMapGenOverlay .wod-load-panel', overMenu(() => { document.getElementById('wodMapGenOverlay').classList.remove('hidden'); })],
    // the loading screen when the game starts
    ['boot', '#wodBootOverlay .wod-load-panel', overMenu(() => {
        document.getElementById('wodBootOverlay').classList.remove('hidden');
        document.getElementById('wodBootCaption').textContent = 'Preparing menu…'; document.getElementById('wodBootBarInner').style.width = '40%';
    })],
    // more panels, their tabs and their dialogs
    // (with two campaigns and a battle from the shop owned, so the list fills)
    ['missions-store', '#missionsPanel', async p => {
        await p.evaluate(CLOSE_MENU_EXTRAS, false);
        await p.evaluate(async () => {
            await wodLoadShopMapCatalog(); wodEnsureOwnedShopVisuals();
            const packs = wodShopMapCatalog.filter(e => e.stages && e.stages.length).slice(0, 2), single = wodShopMapCatalog.find(e => !e.stages || !e.stages.length);
            for(const e of [...packs, single].filter(Boolean)) gameData.ownedShopVisuals[wodShopMapShopId(e.id)] = true;
            showPanel('missions'); document.getElementById('wodMissionTabStore').click();
        });
        await p.waitForSelector('#wodMissionList [data-mission-id]', { timeout: 8000 }).catch(() => {});
    }],
    ['missions-custom', '#missionsPanel', inPanel(() => { showPanel('missions'); document.getElementById('wodMissionTabCustom').click(); })],
    ['campaign-map', '#campaignPanel', inPanel(() => { showPanel('playMode'); showPanel('campaign'); if(!wodRogueLoad()) document.getElementById('wodCampBeginBtn').click(); })],
    ['campaign-research', '#wodCampResearchDlg .panel', inPanel(() => {
        if(document.getElementById('campaignPanel').classList.contains('hidden')) showPanel('campaign');
        if(!wodRogueLoad()) document.getElementById('wodCampBeginBtn').click();
        wodOpenCampResearchDlg();
    })],
    ...['missions', 'mapSkins', 'command', 'gold'].map(tab => ['shop-' + tab.replace(/[A-Z]/g, c => '-' + c.toLowerCase()), '#shopPanel', inPanel(tab => { showPanel('shop'); switchShopTab(tab); }, tab)]),
    ['shop-map-picker', '#shopMapPickerPanel .panel', inPanel(async () => {
        showPanel('setup');
        await wodLoadShopMapCatalog();
        wodEnsureOwnedShopVisuals();
        for(const e of wodShopMapCatalog.slice(0, 8)) gameData.ownedShopVisuals[wodShopMapShopId(e.id)] = true;
        await wodOpenSetupShopMapPicker();
    })],
    ...['controls', 'economy', 'combat', 'supply'].map(s => ['help-' + s, '#helpGuidePanel', inPanel(s => wodOpenHelpGuide('', s), s)]),
    ['cm-community', '#communityMapsPanel', async p => {
        await p.evaluate(CLOSE_MENU_EXTRAS, false);
        await p.evaluate(() => wodCustomMapsOpen('community'));
        await p.waitForTimeout(250);
        await p.evaluate(F => { Object.assign(wodCm, { items: F.maps, selected: F.maps[0], total: 31, pages: 3, page: 0, busy: false, note: '' }); wodCmRenderList(); wodCmRenderDetail(); }, FAKE);
    }],
    ['cm-editor', '#communityMapsPanel', inPanel(() => wodCustomMapsOpen('editor'))],
    ['editor', '#mapEditorApp', async p => {
        await p.evaluate(CLOSE_MENU_EXTRAS, false);
        await p.evaluate(() => openMapEditor());
        await p.waitForTimeout(600);
    }],
    ['editor-publish', '#wodCmPublishDlg .wod-cm-dialog-card', async p => {
        await p.evaluate(() => { if(!document.getElementById('mapEditorApp')?.classList.contains('visible')) openMapEditor(); });
        await p.evaluate(() => { void wodCmPublishFromEditor(); });
    }],
    // the multiplayer hub's tabs and dialogs, with made-up data
    ['mp-browse', '#multiplayerPanel', mpTab('browse', F => wodMpRenderLobbyList(F.lobbies))],
    ['mp-host', '#multiplayerPanel', mpTab('host')],
    ['mp-friends', '#multiplayerPanel', mpTab('friends', FILL_FRIENDS)],
    ['mp-clan', '#multiplayerPanel', mpTab('clan', FILL_CLAN)],
    ['mp-wars', '#multiplayerPanel', mpTab('wars', FILL_CLAN)],
    ['mp-clans', '#multiplayerPanel', mpTab('clans', F => {
        // (the browser shows "Connecting…" while offline: the made-up list goes in as if online)
        const real = window.wodClanOnline; window.wodClanOnline = () => true;
        try { wodClanOnMessage({ t: 'clan_list', browse: true, clans: [F.clan, ...F.rivals], page: 0, pages: 3, total: 31, allClans: 31 }); } finally { window.wodClanOnline = real; }
    })],
    ['mp-rankings', '#multiplayerPanel', mpTab('rankings', F => wodMpRenderLeaderboard(F.leaderboard, 'wins', 'global'))],
    ['mp-rankings-clans', '#multiplayerPanel', mpTab('rankings', F => {
        WodClans.lbKind = 'clans'; wodClanSyncLbKind();
        wodClanOnMessage({ t: 'clan_leaderboard', kind: 'war', sort: 'wins', rows: F.clanBoard });
    })],
    ['mp-clan-view', '#clanViewDlg .clan-view-card', mpTab('clans', F => wodClanShowView(Object.assign({}, F.rivals[0], { memberList: F.clan.memberList, history: F.clan.history, youAreMember: false })))],
    ['mp-cw-pick', '#cwPickDlg .clan-view-card', mpTab('wars', F => { wodClanOnMessage({ t: 'clan_info', mine: F.mine, clan: F.clan }); WodClans.picker = true; wodCwRenderPicker(); })],
    ['mp-friend-invite', '#mpFriendInviteDlg .panel', mpTab('friends', F => wodMpShowFriendInviteDlg({ lobbyId: 'K7QX', lobbyName: F.lobbies[0].name, fromName: F.players[1].name, fromPlayerId: F.players[1].playerId, locked: true }))],
    ['mp-friend-request', '#mpFriendRequestDlg .panel', mpTab('friends', F => wodMpShowFriendRequestDlg({ fromPlayerId: F.players[8].playerId, fromName: F.players[8].name, unitSkin: 'nato' }))],
    ['mp-stats', '#mpStatsDetailDlg .panel', mpTab('browse', () => wodMpOpenStatsDetailDlg())],
    // the bar a game older than the relay's newest build shows
    ['mp-update', '#multiplayerPanel', mpTab('browse', () => {
        const a = WodMultiplayer.api, was = [a.outdated, a.latestVersion];
        a.outdated = true; a.latestVersion = '17.9';
        try { wodSyncUpdateBanner(); } finally { [a.outdated, a.latestVersion] = was; }
    })],
    // the game lobby (last: it leaves the page "in a lobby", with the relay's sending mocked)
    ['mp-lobby', '#mpGameLobbyScreen', inPanel(F => MP_LOBBY([F, false]))],
    ['mp-lobby-settings', '#mpGameLobbyScreen', inPanel(F => { MP_LOBBY([F, false]); wodMpLobbySetTab('settings'); })],
    ['mp-lobby-map', '#mpHostMapDlg .panel', inPanel(F => { MP_LOBBY([F, false]); wodMpOpenHostMapDlg(); })],
    ['mp-lobby-rules', '#mpHostRulesDlg .panel', inPanel(F => { MP_LOBBY([F, false]); wodMpOpenHostRulesDlg(); })],
    ['mp-seat-invite', '#mpSeatInviteDlg .panel', inPanel(F => { MP_LOBBY([F, false]); FILL_FRIENDS(F); wodMpOpenSeatInviteDlg(4); })],
    ['mp-player-profile', '#mpPlayerProfileDlg .panel', inPanel(F => { MP_LOBBY([F, false]); wodMpOpenPlayerProfileDlg(2); })],
    ['mp-lobby-guest', '#mpGameLobbyScreen', inPanel(F => { MP_LOBBY([F, true]); wodMpLobbySetTab('settings'); })],
    ['mp-lobby-war', '#mpGameLobbyScreen', inPanel(F => MP_LOBBY([F, true, true]))],
];
const RESET_GAME = () => {
    try { if(wodGameSavesOpen()) wodCloseGameSaves(); } catch(e) {}
    try { if(UI.escMenu && !UI.escMenu.classList.contains('hidden')) toggleEscMenu(false); } catch(e) {}
    try { toggleWodTradePanel(false); toggleWodStatsPanel(false); toggleWodCitiesPanel(false); } catch(e) {}
    try { wodCloseDockCard(); wodResetEndCountdowns(); hideCampaignSummaryOverlay(); } catch(e) {}
    const d = document.getElementById('wodRecruitInfo'); if(d && d.open) d.close();
    for(const s of gameData.selection || []) if(s) s.selected = false;
    gameData.selection = []; try { _infoCardUiThrottle.s = null; wodResetInfoCardPage(); syncInfoCardPanel(); } catch(e) {}
    const root = document.getElementById('wodPcProdRoot');
    if(root && !root.classList.contains('wod-pc-collapsed') && wodKeyShown(root)) { const t = document.querySelector('.wod-pc-prod-tab.active'); if(t) t.click(); }
    document.querySelectorAll('.wod-m-tab.active, .wod-m-tab[aria-selected="true"]').forEach(b => { if(/build|units|map/.test(b.dataset.wodMtab)) b.click(); });
    // (the Layers panel the 'layers' view opened, and the phone speed menu)
    const lt = document.querySelector('#inGameUI .layer-toggles');
    if(lt && lt.dataset.probeOpened) { delete lt.dataset.probeOpened; toggleLayerPanel(); }
    const sp = document.getElementById('wodSpeedPop'); if(sp && !sp.hidden) document.getElementById('wodSpeedTrigger').click();
};
// runs in the page: one of the player's regiments selected
const SELECT_UNIT = () => {
    const u = gameData.entities.find(u => u.owner === wodLocalPlayerOwner() && !u.dead && !u.isStructure && !u.id && u.type !== 'convoy');
    if(!u) return; u.selected = true; gameData.selection = [u]; _infoCardUiThrottle.s = null; syncInfoCardPanel();
};
// runs in the page: the tutorial's step with this id
const TUTORIAL_STEP = id => { const t = wodTutorial; t.result = null; t.finished = false; wodTutorialGoTo(t, t.steps.findIndex(s => s.id === id)); };
const PAGE_HELPERS = { FILL_FRIENDS, FILL_CLAN, MP_LOBBY, SELECT_UNIT, TUTORIAL_STEP };
const GAME_VIEWS = [
    ['hud', '#inGameUI', async () => {}],
    ['build', '#wodPcProdRoot, .wod-m-sheet--build', async p => p.evaluate(() => wodKeyToggleProductionMenu('structures'))],
    ['units', '#wodPcProdRoot, .wod-m-sheet--units', async p => p.evaluate(() => wodKeyToggleProductionMenu('units'))],
    ['build-info', '#wodRecruitInfo', async p => p.evaluate(() => wodOpenBuildingInfo('lumbercamp'))],
    ['trade', '#tradeMenu', async p => p.evaluate(() => toggleWodTradePanel(true))],
    ['trade-exchange', '#tradeMenu', async p => { await p.evaluate(() => toggleWodTradePanel(true)); await scrollTo(p, '#tradeMenu .trade-exchange'); }],
    ['stats', '#statsMenu', async p => p.evaluate(() => toggleWodStatsPanel(true))],
    ['cities', '#citiesMenu', async p => p.evaluate(() => toggleWodCitiesPanel(true))],
    ['town', '#infoCard', async p => p.evaluate(() => { const c = gameData.cities.find(c => c.owner === wodLocalPlayerOwner()); if(c) wodFocusOwnedCityFromList(c.id); })],
    ['unit', '#infoCard', async p => p.evaluate(() => {
        const u = gameData.entities.find(u => u.owner === wodLocalPlayerOwner() && !u.dead && !u.isStructure);
        if(!u) return; u.selected = true; gameData.selection = [u]; _infoCardUiThrottle.s = null; syncInfoCardPanel();
    })],
    ['pause', '#escMenu', async p => p.evaluate(() => toggleEscMenu(true))],
    ['pause-help', '#escMenu', async p => p.evaluate(() => { toggleEscMenu(true); showEscSection('helpSection'); })],
    ['pause-settings', '#escMenu', async p => p.evaluate(() => { toggleEscMenu(true); showEscSection('settingsSection'); })],
    ['pause-controls', '#escMenu', async p => { await p.evaluate(() => { toggleEscMenu(true); showEscSection('settingsSection'); }); await scrollTo(p, '#settingsSection .wod-keybind-section'); }],
    ['pause-access', '#escMenu', async p => { await p.evaluate(() => { toggleEscMenu(true); showEscSection('settingsSection'); }); await scrollTo(p, '#settingsSection .wod-settings-access'); }],
    ['pause-saves', '#savesPanel', async p => {
        await p.evaluate(() => { toggleEscMenu(true); wodOpenGameSavesFromGame(); });
        await p.waitForSelector('#wodSavesSlots .wod-save-slot', { timeout: 8000 }).catch(() => {});
    }],
    ...['economy', 'forces', 'combat'].map(page => ['stats-' + page, '#statsMenu', async p => p.evaluate(page => { toggleWodStatsPanel(true); wodShowStatsPage(page); }, page)]),
    ['unit-stats', '#infoCard', async p => { await p.evaluate(SELECT_UNIT); await p.evaluate(() => wodOpenInfoStatsPage()); }],
    ['unit-terrain', '#infoCard', async p => { await p.evaluate(SELECT_UNIT); await p.evaluate(() => wodOpenInfoTerrainPage()); }],
    // the Map tab's sheet on touch screens; on others the Layers panel, opened if it starts collapsed
    ['layers', '.layer-toggles, .wod-m-sheet--map', async p => p.evaluate(() => {
        const tab = document.querySelector('.wod-m-tab[data-wod-mtab="map"]');
        if(tab && tab.getClientRects().length) { tab.click(); return; }
        const lt = document.querySelector('#inGameUI .layer-toggles');
        if(lt && lt.classList.contains('collapsed')) { toggleLayerPanel(); lt.dataset.probeOpened = '1'; }
    })],
    // the phone's speed menu (other screens show the speed buttons in the top bar)
    ['speed', '#wodSpeedPop, #inGameUI .speed-controls', async p => p.evaluate(() => { const t = document.getElementById('wodSpeedTrigger'); if(t && t.getClientRects().length) t.click(); })],
    // a dock on the player's coast (built at once, as a finished build does) and its card
    ['dock', '#wodDockCard', async p => p.evaluate(() => {
        const lo = wodLocalPlayerOwner();
        let dock = wodOwnerDocks(lo)[0];
        if(!dock) {
            const hex = gameData.hexList.find(h => h.owner === lo && !wodDockPlacementError(h, lo, { prepaid: true }));
            if(hex) { wodCompleteDock({ q: hex.q, r: hex.r, owner: lo }, { quiet: true }); dock = wodDockAtHex(hex.q, hex.r); }
        }
        if(dock) wodOpenDockCard(dock);
    })],
    // the countdown once a side holds every town (its own key, so the paused game's end checks leave it up)
    ['end-countdown', '#wodEndCountdownBanner', async p => p.evaluate(() => {
        gameData._endCountdowns = { probe: { left: 15, label: 'All enemy cities captured! Victory in', danger: false } };
        wodUpdateEndCountdownBanner();
    })],
    // last: these end the match
    ['victory', '#campaignSummaryPanel', async p => p.evaluate(() => triggerCampaignVictory('Victory — domination: all enemy cities captured.', false))],
    ['defeat', '#campaignSummaryPanel', async p => p.evaluate(() => { gameData._campaignEnded = false; triggerCampaignDefeat('Defeat — all cities lost.'); })],
];
// campaign battle views: [name, root selector, open(page)], in order (no reset between them)
const CAMPAIGN_VIEWS = [
    ['camp-briefing', '#wodMissionPopupPanel', async () => {}],
    ['camp-deploy', '#wodDeployBanner', async p => {
        await p.evaluate(() => { if(wodMissionPopupOpen()) document.getElementById('wodMissionPopupOk').click(); });
        await p.waitForFunction(() => wodCampaignDeployActive(), null, { timeout: 8000 });
    }],
    ['camp-units', '#wodPcProdRoot, .wod-m-sheet--units', async p => p.evaluate(() => {
        if(wodMissionPopupOpen()) document.getElementById('wodMissionPopupOk').click();
        if(wodCampaignDeployActive()) wodFinishCampaignDeployPhase();
        setGameSpeed(0, true);
        document.querySelectorAll('.wod-toast-note').forEach(el => el.remove());
        wodKeyToggleProductionMenu('units');
        document.querySelectorAll('details.campaign-reserves').forEach(d => { d.open = true; });
    })],
];
async function startCampaignBattle(page, url) {
    await H.gotoMenu(page, url); await H.closeChangelog(page);
    await page.evaluate(() => {
        showPanel('playMode'); showPanel('campaign');
        if(!wodRogueLoad()) document.getElementById('wodCampBeginBtn').click();
        for(let i = 0; i < 4; i++) wodRogueRosterAdd('light');
        wodRogueRosterAdd('heavy');
        void wodRogueStartBattle(wodRogueNodes().find(n => wodRogueNodePlayable(n.id)).id);
    });
    await page.waitForFunction(() => gameState === 'PLAYING' && !!gameData._campaignRun && wodMissionPopupOpen(), null, { timeout: 180000 });
}
// tutorial views: [name, root selector, open(page)]; RESET_GAME runs before each
const TUTORIAL_VIEWS = [
    ['tut-welcome', '#wodTutPanel', async p => p.evaluate(TUTORIAL_STEP, 'welcome')],
    ['tut-card', '#wodTutPanel', async p => { await p.evaluate(SELECT_UNIT); await p.evaluate(TUTORIAL_STEP, 'card'); }],
    ['tut-economy', '#wodTutPanel', async p => p.evaluate(TUTORIAL_STEP, 'economy')],
    ['tut-recruit', '#wodTutPanel', async p => p.evaluate(TUTORIAL_STEP, 'recruit')],
    ['tut-trade', '#wodTutPanel', async p => p.evaluate(TUTORIAL_STEP, 'trade')],
    ['tut-supply', '#wodTutPanel', async p => p.evaluate(TUTORIAL_STEP, 'supply')],
    // the end card, as the battle's end brings it up (then shown as won)
    ['tut-end', '#wodTutPanel', async p => p.evaluate(() => {
        const t = wodTutorial; gameData._campaignEnded = true; wodTutorialFinish(t);
        t.result = 'won'; wodTutorialRenderPanel(t);
    })],
];
async function startTutorial(page, url) {
    await H.gotoMenu(page, url); await H.closeChangelog(page);
    await page.evaluate(() => { void wodStartTutorial(); });
    await page.waitForFunction(() => typeof wodTutorial !== 'undefined' && wodTutorial && wodTutorial.ready && gameState === 'PLAYING' &&
        !!document.getElementById('wodTutPanel') && !document.getElementById('wodTutPanel').classList.contains('hidden'), null, { timeout: 180000 });
}
// the four lists, each with its start (and the reset run before each of its views)
const FLOWS = [
    { views: MENU_VIEWS, start: async (page, url) => { await H.gotoMenu(page, url); await H.closeChangelog(page); } },
    { views: GAME_VIEWS, reset: RESET_GAME, start: async (page, url) => {
        await H.gotoAutostart(page, url);
        await page.evaluate(() => { try { setGameSpeed && setGameSpeed(0); } catch(e) {} });
    } },
    { views: CAMPAIGN_VIEWS, start: startCampaignBattle },
    { views: TUTORIAL_VIEWS, reset: RESET_GAME, start: startTutorial },
];

async function scrollTo(page, sel) {
    await page.evaluate(sel => { const el = [...document.querySelectorAll(sel)].find(e => e.getClientRects().length); if(el) el.scrollIntoView({ block: 'start' }); }, sel);
}

// runs in the page: what looks broken inside the view's root
const CHECK = ({ rootSel, touch }) => {
    const W = innerWidth, H = innerHeight;
    const shown = el => {
        if(!el.getClientRects().length) return false;
        for(let e = el; e && e !== document.documentElement; e = e.parentElement) {
            const cs = getComputedStyle(e);
            if(cs.display === 'none' || cs.visibility === 'hidden' || +cs.opacity < 0.05) return false;
        }
        return true;
    };
    const name = el => {
        let s = el.tagName.toLowerCase();
        if(el.id) s += '#' + el.id; else if(typeof el.className === 'string' && el.className.trim()) s += '.' + el.className.trim().split(/\s+/).slice(0, 2).join('.');
        const t = (el.innerText || el.value || el.getAttribute('aria-label') || '').trim().replace(/\s+/g, ' ').slice(0, 48);
        return s + (t ? ' "' + t + '"' : '');
    };
    const scrolls = e => { const cs = getComputedStyle(e); return /(auto|scroll)/.test(cs.overflowY + ' ' + cs.overflowX); };
    const scrollAnc = el => { for(let e = el.parentElement; e; e = e.parentElement) if(scrolls(e) && (e.scrollHeight > e.clientHeight + 1 || e.scrollWidth > e.clientWidth + 1)) return e; return null; };
    const roots = rootSel.split(',').map(s => [...document.querySelectorAll(s.trim())]).flat().filter(shown);
    if(!roots.length) return { missing: true, issues: [] };
    const issues = [], seen = new Set();
    const add = (kind, el, extra) => { const k = kind + ' ' + name(el) + (extra ? ' ' + extra : ''); if(seen.has(k) || issues.length > 60) return; seen.add(k); issues.push(k); };
    const interactive = el => /^(BUTTON|A|INPUT|SELECT|TEXTAREA|SUMMARY)$/.test(el.tagName) || /^(button|tab|checkbox|switch)$/.test(el.getAttribute('role') || '');
    const ownText = el => [...el.childNodes].some(n => n.nodeType === 3 && n.textContent.trim().length > 0);
    const items = [];
    // the box the text itself fills (an element's box can be much wider than its words)
    const textBox = el => {
        if(interactive(el) || !ownText(el) || scrolls(el)) return el.getBoundingClientRect();
        const rg = document.createRange(); let L = Infinity, T = Infinity, R = -Infinity, B = -Infinity;
        for(const n of el.childNodes) if(n.nodeType === 3 && n.textContent.trim()) { rg.selectNodeContents(n); for(const q of rg.getClientRects()) { L = Math.min(L, q.left); T = Math.min(T, q.top); R = Math.max(R, q.right); B = Math.max(B, q.bottom); } }
        return L < R ? { left: L, top: T, right: R, bottom: B, width: R - L, height: B - T } : el.getBoundingClientRect();
    };
    // a bar that stays put while the rest scrolls under it (sticky header/footer, fixed button)
    const pinned = el => { for(let e = el; e && e !== document.body; e = e.parentElement) { const p = getComputedStyle(e).position; if(p === 'sticky' || p === 'fixed') return e; if(scrolls(e)) return null; } return null; };
    // the part of a box left after every box around it that hides or scrolls overflow (null: none of it shows)
    const seenPart = (el, r) => {
        let L = r.left, T = r.top, R = r.right, B = r.bottom;
        // (from the element itself: a label cut short with "..." hides the rest of its own text)
        for(let a = el; a && a !== document.body; a = a.parentElement) {
            const cs = getComputedStyle(a);
            const cx = !/visible/.test(cs.overflowX), cy = !/visible/.test(cs.overflowY);
            if(!cx && !cy) continue;
            const ar = a.getBoundingClientRect();
            if(cx) { L = Math.max(L, ar.left); R = Math.min(R, ar.right); }
            if(cy) { T = Math.max(T, ar.top); B = Math.min(B, ar.bottom); }
        }
        return R - L > 1 && B - T > 1 ? { left: L, top: T, right: R, bottom: B, width: R - L, height: B - T } : null;
    };
    // each line of an element's own text (a sentence that wraps has one box per line, not one box around all of them)
    const lineRects = el => {
        if(interactive(el) || !ownText(el) || scrolls(el)) return null;
        const rg = document.createRange(), out = [];
        for(const n of el.childNodes) if(n.nodeType === 3 && n.textContent.trim()) { rg.selectNodeContents(n); for(const q of rg.getClientRects()) if(q.width > 1 && q.height > 1) out.push(q); }
        return out.length > 1 ? out : null;
    };
    // (only the part of each line that is seen: a list that scrolls hides lines under its own edge)
    const clipLines = (lines, v) => {
        if(!lines) return null;
        const out = [];
        for(const q of lines) {
            const L = Math.max(q.left, v.left), T = Math.max(q.top, v.top), R = Math.min(q.right, v.right), B = Math.min(q.bottom, v.bottom);
            if(R - L > 1 && B - T > 1) out.push({ left: L, top: T, right: R, bottom: B, width: R - L, height: B - T });
        }
        return out.length ? out : null;
    };
    const srOnly = el => el.classList.contains('sr-only') || el.closest('.sr-only, .visually-hidden');
    for(const root of roots) {
        const rr = root.getBoundingClientRect();
        if((rr.right > W + 2 || rr.bottom > H + 2 || rr.left < -2 || rr.top < -2) && !scrolls(root) && !scrollAnc(root)) add('panel bigger than screen', root, Math.round(rr.width) + 'x' + Math.round(rr.height));
        for(const el of [root, ...root.querySelectorAll('*')]) {
            if(!(interactive(el) || ownText(el)) || !shown(el) || srOnly(el)) continue;
            const r = textBox(el);
            if(r.width < 1 || r.height < 1) continue;
            const vis = seenPart(el, r);
            if(!vis && scrollAnc(el)) continue;   // scrolled out of its list: not on screen now
            if(vis) items.push({ el, r: vis, lines: clipLines(lineRects(el), vis) });
            // off the screen (partly; something wholly off screen is a closed slide-out)
            const inView = r.right > 0 && r.bottom > 0 && r.left < W && r.top < H;
            if(inView && (r.right > W + 1.5 || r.bottom > H + 1.5 || r.left < -1.5 || r.top < -1.5)) {
                const sa = scrollAnc(el);
                if(!sa) add('off screen', el, Math.round(r.left) + ',' + Math.round(r.top) + ' ' + Math.round(r.width) + 'x' + Math.round(r.height));
                else { const sr = sa.getBoundingClientRect(); if((sr.right > W + 1.5 || sr.bottom > H + 1.5) && !scrollAnc(sa)) add('scroll box runs off screen', sa); }   // (a box that scrolls inside a page that scrolls is fine)
            }
            // cut by a box that hides overflow (and doesn't scroll)
            for(let a = el.parentElement; a && a !== document.body; a = a.parentElement) {
                const cs = getComputedStyle(a);
                if(scrolls(a)) break;
                if(!/(hidden|clip)/.test(cs.overflowX + ' ' + cs.overflowY)) continue;
                const ar = a.getBoundingClientRect();
                const outX = /(hidden|clip)/.test(cs.overflowX) && (r.left < ar.left - 1.5 || r.right > ar.right + 1.5);
                const outY = /(hidden|clip)/.test(cs.overflowY) && (r.top < ar.top - 1.5 || r.bottom > ar.bottom + 1.5);
                const meets = r.right > ar.left && r.left < ar.right && r.bottom > ar.top && r.top < ar.bottom;
                if((outX || outY) && meets) add('clipped', el, 'by ' + name(a).slice(0, 60));
                if(outX || outY) break;
            }
            // a label too long for its own box
            if(ownText(el)) {
                const cs = getComputedStyle(el);
                if(!/visible/.test(cs.overflowX) && el.scrollWidth > el.clientWidth + 1) add(cs.textOverflow === 'ellipsis' ? 'text cut (...)' : 'text cut', el);
                else if(!/visible/.test(cs.overflowY) && !scrolls(el) && el.scrollHeight > el.clientHeight + 2) add('text cut (lines)', el);
            }
            if(touch && interactive(el) && (r.height < 24 || r.width < 24) && !/^(INPUT)$/.test(el.tagName)) add('small', el, Math.round(r.width) + 'x' + Math.round(r.height));
        }
    }
    // overlaps between buttons/labels that aren't inside each other
    for(let i = 0; i < items.length; i++) for(let j = i + 1; j < items.length; j++) {
        const a = items[i], b = items[j];
        if(a.el.contains(b.el) || b.el.contains(a.el)) continue;
        // one scrolls under a pinned bar: that is how a sticky header or footer works
        if(!!pinned(a.el) !== !!pinned(b.el)) continue;
        // a badge or button placed wholly inside a card button (the "i", a key chip) is meant to sit there
        const inside = (p, q) => q.left >= p.left - 1 && q.right <= p.right + 1 && q.top >= p.top - 1 && q.bottom <= p.bottom + 1;
        if((interactive(a.el) && inside(a.r, b.r)) || (interactive(b.el) && inside(b.r, a.r))) continue;
        // the worst overlap between any line of one and any line of the other
        let best = null;
        for(const ra of a.lines || [a.r]) for(const rb of b.lines || [b.r]) {
            const w = Math.min(ra.right, rb.right) - Math.max(ra.left, rb.left), h = Math.min(ra.bottom, rb.bottom) - Math.max(ra.top, rb.top);
            if(w <= 2 || h <= 2) continue;
            if(w * h < 0.15 * Math.min(ra.width * ra.height, rb.width * rb.height)) continue;
            if(!best || w * h > best.w * best.h) best = { w, h, x: Math.max(ra.left, rb.left), y: Math.max(ra.top, rb.top) };
        }
        if(!best) continue;
        // the one on top must actually be drawn there (skip things hidden under an opaque panel)
        const cx = best.x + best.w / 2, cy = best.y + best.h / 2;
        const top = document.elementFromPoint(cx, cy);
        if(!top || !(a.el.contains(top) || b.el.contains(top) || top.contains(a.el) || top.contains(b.el))) continue;
        add('overlap', a.el, 'with ' + name(b.el));
    }
    return { issues, docOverflow: document.documentElement.scrollWidth > W + 1 };
};

(async () => {
    const args = process.argv.slice(2);
    const opt = (k, d) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : d; };
    const sizes = opt('--sizes', Object.keys(SIZES).join(',')).split(',');
    const views = opt('--views', null);
    const jobs = +opt('-j', 3), shots = !args.includes('--no-shots');
    const extraCss = opt('--css', null) ? fs.readFileSync(opt('--css'), 'utf8') : null;
    if(opt('--out', null)) OUT = path.resolve(opt('--out'));
    const addCss = async page => { if(extraCss) await page.addStyleTag({ content: extraCss }); };
    const want = n => !views || views.split(',').includes(n);
    fs.mkdirSync(OUT, { recursive: true });
    const { url, close } = await H.startServer();
    const browser = await H.launchBrowser();
    const report = {};
    const runSize = async size => {
        const spec = SIZES[size]; if(!spec) throw new Error('unknown size ' + size);
        const dir = path.join(OUT, size); fs.mkdirSync(dir, { recursive: true });
        const ctx = await browser.newContext(spec);
        const page = await ctx.newPage();
        const errs = H.collectErrors(page);
        const res = report[size] = {};
        const look = async (view, rootSel) => {
            await page.waitForTimeout(450);
            res[view] = await page.evaluate(CHECK, { rootSel, touch: !!spec.hasTouch });
            if(shots) await page.screenshot({ path: path.join(dir, view + '.png') });
        };
        // the page functions the openers call by name, put in the page after each start
        const helpers = Object.fromEntries(Object.entries(PAGE_HELPERS).map(([k, f]) => [k, String(f)]));
        for(const flow of FLOWS) {
            if(!flow.views.some(([v]) => want(v))) continue;
            try {
                await flow.start(page, url); await addCss(page);
                await page.evaluate(src => { for(const [k, f] of Object.entries(src)) window[k] = (0, eval)('(' + f + ')'); }, helpers);
                for(const [view, rootSel, open] of flow.views) {
                    if(!want(view)) continue;
                    try { if(flow.reset) await page.evaluate(flow.reset); await open(page); await look(view, rootSel); } catch(e) { res[view] = { error: String(e).slice(0, 300) }; }
                }
            } catch(e) { res._error = (res._error ? res._error + ' | ' : '') + String(e).slice(0, 400); }
        }
        res._errors = errs.all();
        await ctx.close();
        const n = Object.values(res).reduce((s, v) => s + ((v && v.issues) ? v.issues.length : 0), 0);
        console.log(size.padEnd(14), n + ' findings');
    };
    try {
        const queue = sizes.slice();
        await Promise.all(Array.from({ length: Math.min(jobs, queue.length) }, async () => { while(queue.length) await runSize(queue.shift()); }));
        fs.writeFileSync(path.join(OUT, 'report.json'), JSON.stringify(report, null, 1));
        // contact sheets: one per view, every size scaled into a grid
        if(shots) {
            const sheetDir = path.join(OUT, 'sheets'); fs.mkdirSync(sheetDir, { recursive: true });
            const page = await browser.newPage({ viewport: { width: 1800, height: 1000 } });
            const allViews = FLOWS.flatMap(f => f.views).map(v => v[0]).filter(want);
            for(const view of allViews) {
                const cells = sizes.map(s => ({ s, f: path.join(OUT, s, view + '.png') })).filter(c => fs.existsSync(c.f));
                if(!cells.length) continue;
                const html = '<body style="margin:0;background:#222;font:13px sans-serif;color:#ddd;display:flex;flex-wrap:wrap;gap:6px;padding:6px">' + cells.map(c =>
                    `<figure style="margin:0;width:440px"><img style="width:440px;height:280px;object-fit:contain;background:#000" src="data:image/png;base64,${fs.readFileSync(c.f).toString('base64')}"><figcaption>${c.s}</figcaption></figure>`).join('') + '</body>';
                await page.setContent(html);
                await page.screenshot({ path: path.join(sheetDir, view + '.png'), fullPage: true });
            }
        }
    } finally { await browser.close(); await close(); }
    console.log('report: ' + path.join(OUT, 'report.json'));
})().catch(e => { console.error(e); process.exit(1); });
