'use strict';
// Multiplayer lobby colours and room chat, over a local relay with three player pages (A hosts, B and C join).
// Colours: every player and AI seat has its own colour, always. A joiner whose seat's default colour someone already
// picked gets a free one (it used to get the default, so two factions could start alike); an AI seat the host opens
// never takes a colour a player has; an open seat blocks nobody. In the picker a colour another seat has is greyed out
// and its tooltip names the holder; the relay refuses taken colours and colours outside the palette.
// Chat: emoji and preset phrases only. Clicked presets reach every player with the sender's name and colour; the relay
// passes on preset ids only (anything else is dropped), limits how fast one player can send, and gives a late joiner
// the room's recent lines; Mute hides other players' lines. To picks one player for a private line: only they and the
// sender see it (marked Private), and a private line to a seat nobody is in is refused. The presets sit in one row with
// arrows (greyed at the ends; every emoji reachable), and the lobby box and the open chat in the match stay inside
// their place on desktop and phone. A log shows the last three lines and scrolls up for the rest. Alone with AI seats
// the chat is shut (the presets greyed in the lobby, no chat in the match): an AI reads nothing, and no line, public
// or private, goes to one. A fourth player browsing games sees the room among the lobbies, then among the ongoing
// matches once it launches: shown, not joinable. The chat shares a panel with the match settings: a host alone opens on
// Match settings, a guest on Chat; a line said while Match settings is open shows as unread on the Chat tab; a guest
// can look at the settings and change none of them. In the match a chat button sits over the map: lines from
// others show in a short feed, and Escape closes the chat without opening the pause menu. The players keep their lobby
// colours in the match, also when a profile update arrives mid-match (it used to repaint faction 1 in the player's own
// single-player colour).
// Usage: node scripts/verify-mp-lobby-chat.js
const H = require('./lib/harness');
const http = require('http'), fs = require('fs'), path = require('path'), assert = require('assert/strict'), { fork } = require('child_process');
const ROOT = path.resolve(__dirname, '..'), OUT = path.join(ROOT, 'output/mp-lobby-chat'); fs.mkdirSync(OUT, { recursive: true });
const dataDir = fs.mkdtempSync(path.join(OUT, 'relay-')); let relay, relayPort, relayLog = '';
const server = H.createStaticServer({ rewrite: (p, b) => p === '/index.html' ? H.injectHead(b, "<script>window.WOD_MP_WS_URL='ws://127.0.0.1:" + relayPort + "';</script>") : undefined });
const harness = path.join(OUT, 'relay.cjs'); fs.writeFileSync(harness, `require(${JSON.stringify(path.join(ROOT, 'server/index.js'))});`);
async function startRelay() {
    const probe = http.createServer(); await new Promise(r => probe.listen(0, '127.0.0.1', r)); relayPort = probe.address().port; await new Promise(r => probe.close(r));
    relay = fork(harness, [], { cwd: ROOT, env: { ...process.env, PORT: String(relayPort), DATABASE_URL: '', STEAM_PURCHASES_ENABLED: '0', WOD_MIN_MATCH_SECONDS: '0', WOD_DATA_DIR: dataDir }, stdio: ['ignore', 'pipe', 'pipe', 'ipc'] });
    relay.stdout.on('data', b => relayLog += b); relay.stderr.on('data', b => relayLog += b);
    for(let i = 0; i < 100 && !/listening|ws:\/\/|port/i.test(relayLog); i++) await new Promise(r => setTimeout(r, 100));
}
const errors = []; let browser, url;
async function client(name, viewport = { width: 1280, height: 860 }) {
    const context = await browser.newContext({ viewport }); await context.addInitScript(ws => window.WOD_MP_WS_URL = ws, 'ws://127.0.0.1:' + relayPort);
    const page = await context.newPage(); page.on('pageerror', e => errors.push(name + ': ' + e.message));
    await page.goto(url + '/'); await page.waitForFunction(() => typeof wodProgress === 'object' && WodMultiplayer.api.registered, null, { timeout: 60000 });
    await page.evaluate(name => { wodDismissChangelogPopup(); showPanel('multiplayer'); wodMpWireLobbyUi(); document.getElementById('mpDisplayName').value = name; wodProgress.profile.mpDisplayName = name; void wodMpRegisterWithServer(); }, name);
    await page.waitForFunction(name => wodProgress.profile.mpDisplayName === name && WodMultiplayer.api.registered, name);
    await page.evaluate(() => { window.__notes = []; const sn = showNotification; showNotification = function(m) { window.__notes.push(String(m).slice(0, 160)); return sn.apply(this, arguments); }; });
    return { context, page, name };
}
// the room's colours as one page sees them: seat -> colour, for players and AI seats
const colours = c => c.page.evaluate(() => {
    const m = window.wodMpRoomMeta || {}, st = m.seatTypes || [], occ = new Set(m.occupiedSlots || []), out = {};
    for(let s = 1; s <= st.length; s++) if(st[s - 1] === 'bot' || (st[s - 1] === 'human' && occ.has(s))) out[s] = wodMpLobbyEffectiveSlotColor(m, s);
    return out;
});
const distinct = cols => new Set(Object.values(cols)).size === Object.keys(cols).length;
// what the colour menu of my seat shows: every swatch, whether it is greyed out, and its tooltip
const picker = c => c.page.evaluate(() => {
    const slot = WodMultiplayer.api.slot, trig = document.querySelector('#mpGlSlots .mp-gl-color-trigger[data-slot="' + slot + '"]');
    trig.click();
    const btns = [...document.querySelectorAll('#mpGlSlots .mp-gl-color-wrap.open .mp-gl-color-btn')].map(b => ({ c: b.dataset.color, off: b.disabled && b.classList.contains('taken'), tip: b.title, grey: getComputedStyle(b).filter }));
    wodMpCloseLobbyColorMenus();
    return btns;
});
const pick = (c, hex) => c.page.evaluate(hex => {
    const slot = WodMultiplayer.api.slot;
    document.querySelector('#mpGlSlots .mp-gl-color-trigger[data-slot="' + slot + '"]').click();
    document.querySelector('#mpGlSlots .mp-gl-color-wrap.open .mp-gl-color-btn[data-color="' + hex + '"]').click();
}, hex);
const settle = (ms = 700) => new Promise(r => setTimeout(r, ms));
const lobbyLog = c => c.page.evaluate(() => [...document.querySelectorAll('#mpGlChat .mp-chat-log .mp-chat-line')].map(li => li.querySelector('.mp-chat-who').textContent + ': ' + (li.querySelector('.mp-chat-emoji,.mp-chat-text') || {}).textContent));
const sendPreset = (c, id, tab) => c.page.evaluate(([id, tab]) => {
    const box = document.getElementById('mpGlChat');
    if(tab) box.querySelector('[data-chat-tab="' + tab + '"]').click();
    box.querySelector('[data-chat-id="' + id + '"]').click();
}, [id, tab]);

(async() => {
    await startRelay(); await new Promise(r => server.listen(0, '127.0.0.1', r)); url = 'http://127.0.0.1:' + server.address().port; browser = await H.launchBrowser();
    const res = {};
    try {
        const A = await client('Host Ada'), B = await client('Guest Bo'), C = await client('Guest Cy', { width: 390, height: 844 });
        const code = await A.page.evaluate(async () => { await WodMultiplayer.createLobby({ name: 'Colours', meta: { seatTypes: ['human', 'human', 'human', 'closed'], gamePeriod: 'modern' } }); return WodMultiplayer.api.code; });
        await A.page.waitForSelector('#mpGlSlots .mp-gl-color-trigger[data-slot="1"]');await settle();
        const chatState = c => c.page.evaluate(() => ({ empty: (document.querySelector('#mpGlChat .mp-chat-empty') || {}).textContent || '', off: [...document.querySelectorAll('#mpGlChat [data-chat-id]')].every(b => b.disabled), to: !!document.querySelector('#mpGlChat [data-chat-to]') }));
        res.aloneA = await chatState(A);
        res.startTabA = await A.page.evaluate(() => document.querySelector('#mpGlPanel [aria-selected="true"]').dataset.glTab);
        // ---- colours
        // A takes red, seat 2's default colour, while seat 2 is still open (an open seat blocks nobody)
        res.openSeatFree = (await picker(A)).find(b => b.c === '#ec2922');
        await pick(A, '#ec2922'); await settle();
        await B.page.evaluate(code => WodMultiplayer.joinLobby(code, { playerId: wodEnsurePlayerId() }), code); await settle(1200);
        res.afterB = await colours(A);
        res.notAloneA = await chatState(A);
        res.startTabB = await B.page.evaluate(() => document.querySelector('#mpGlPanel [aria-selected="true"]').dataset.glTab);
        // B looks at the match settings: the counters greyed, the note; pressing one changes nothing
        res.guestSettings = await B.page.evaluate(() => { document.getElementById('mpGlTabSettings').click();
            const btns = [...document.querySelectorAll('#mpGlSeatCounters .mp-seg-btn')]; btns.forEach(b => b.click());
            return { off: btns.length > 0 && btns.every(b => b.disabled), note: !document.getElementById('mpGlSettingsReadonly').hidden, seats: window.wodMpRoomMeta.seatTypes.join(',') }; });
        await B.page.screenshot({ path: path.join(OUT, 'guest-settings.png') });
        await B.page.evaluate(() => document.getElementById('mpGlTabChat').click());
        // B's menu: A's red greyed out and named; B takes purple, seat 3's default
        res.pickerB = await picker(B);
        await pick(B, '#935be1'); await settle();
        // the relay refuses a taken colour and one off the palette, whatever a game sends
        await B.page.evaluate(() => { WodMultiplayer.sendLobbyColor(2, '#ec2922'); WodMultiplayer.sendLobbyColor(2, '#935be2'); }); await settle();
        res.afterRefusals = await colours(A);
        // ---- chat, before C arrives: an emoji from B, a phrase from A
        await sendPreset(B, 'e_swords'); await settle(900);
        // A is still on Match settings: B's line shows as unread on the Chat tab, cleared by opening it
        res.unreadA = await A.page.evaluate(() => { const b = document.querySelector('#mpGlTabChat .mp-gl-panel-unread'); return b.hidden ? '' : b.textContent; });
        await A.page.evaluate(() => document.getElementById('mpGlTabChat').click());
        res.unreadAfter = await A.page.evaluate(() => document.querySelector('#mpGlTabChat .mp-gl-panel-unread').hidden);
        await sendPreset(A, 'p_gl', 'phrases'); await settle(900);
        res.logA = await lobbyLog(A); res.logB = await lobbyLog(B);
        // nothing but preset ids gets through, and a flood is cut off
        await B.page.evaluate(() => { WodMultiplayer.sendChat('<b>hi</b>'); WodMultiplayer.sendChat('a'.repeat(40)); });
        await settle(900);
        await B.page.evaluate(async () => { for(let i = 0; i < 8; i++) { WodMultiplayer.sendChat('e_fire'); await new Promise(r => setTimeout(r, 120)); } });
        await settle(1200);
        res.flood = await A.page.evaluate(() => wodMpChat.log.filter(l => l.id === 'e_fire').length);
        res.junk = await A.page.evaluate(() => wodMpChat.log.filter(l => !WOD_MP_CHAT_BY_ID[l.id]).length);
        res.slowNote = await B.page.evaluate(() => document.querySelector('#mpGlChat .mp-chat-note').textContent);
        // ---- C joins seat 3, whose default (purple) B has: a free colour, and the room's recent lines
        await C.page.evaluate(code => WodMultiplayer.joinLobby(code, { playerId: wodEnsurePlayerId() }), code); await settle(1500);
        res.afterC = await colours(A);
        res.historyC = await lobbyLog(C);
        await pick(C, '#ef9d39'); await settle(); // orange: seat 4's default
        // A opens seat 4 as an AI: it must not take C's orange
        await A.page.evaluate(() => { window.wodMpRoomMeta.seatTypes = ['human', 'human', 'human', 'bot']; WodMultiplayer.sendLobbyMeta(window.wodMpRoomMeta); }); await settle(1000);
        res.afterBot = await colours(A); res.afterBotSeenByC = await colours(C);
        res.pickerC = await picker(C);
        // a private line from B to C: C sees it marked Private, B sees "You → Guest Cy", A sees nothing
        res.toOptionsB = await B.page.evaluate(() => [...document.querySelectorAll('#mpGlChat [data-chat-to] option')].map(o => o.textContent));
        await B.page.selectOption('#mpGlChat [data-chat-to]', '3');
        await sendPreset(B, 'e_skull', 'emoji'); await settle(900);
        res.privateC = (await lobbyLog(C)).slice(-1)[0];
        res.privateB = await B.page.evaluate(() => { const li = [...document.querySelectorAll('#mpGlChat .mp-chat-line')].pop(); return li.querySelector('.mp-chat-who').textContent + '|' + !!li.querySelector('.mp-chat-private'); });
        res.privateTagC = await C.page.evaluate(() => !![...document.querySelectorAll('#mpGlChat .mp-chat-line')].pop().querySelector('.mp-chat-private'));
        res.privateSeenByA = await A.page.evaluate(() => wodMpChat.log.some(l => l.id === 'e_skull'));
        await B.page.selectOption('#mpGlChat [data-chat-to]', '0');
        // a private line to a seat nobody is in (the AI's) is refused
        await B.page.evaluate(() => WodMultiplayer.sendChat('e_fire', 4)); await settle(900);
        res.goneNote = await B.page.evaluate(() => document.querySelector('#mpGlChat .mp-chat-note').textContent);
        // the arrows: one row of emoji, prev greyed at the start, next greyed at the end, the last emoji reachable
        res.strip = await A.page.evaluate(async () => {
            const box = document.getElementById('mpGlChat'), track = box.querySelector('.mp-chat-track'), [prev, next] = box.querySelectorAll('.mp-chat-arrow');
            const out = { overflow: track.scrollWidth > track.clientWidth, start: [prev.disabled, next.disabled], rows: (tops => Math.max(...tops) - Math.min(...tops) < 20 ? 1 : 2)([...track.children].map(b => b.getBoundingClientRect().top)) };
            next.click(); await new Promise(r => setTimeout(r, 600));
            out.afterNext = [Math.round(track.scrollLeft) > 0, prev.disabled];
            for(let i = 0; i < 10; i++) { next.click(); await new Promise(r => setTimeout(r, 450)); }
            const last = track.lastElementChild.getBoundingClientRect(), tr = track.getBoundingClientRect();
            out.end = { nextOff: next.disabled, lastVisible: last.right <= tr.right + 1 && last.left >= tr.left - 1 };
            const col = box.closest('.mp-gl-col'), b = box.getBoundingClientRect(), c = col.getBoundingClientRect();
            out.box = { noSideOverflow: box.scrollWidth <= box.clientWidth + 1, insideColumn: b.left >= c.left - 1 && b.right <= c.right + 1 };
            return out;
        });
        res.stripPhone = await C.page.evaluate(() => {
            const box = document.getElementById('mpGlChat'), track = box.querySelector('.mp-chat-track'), b = box.getBoundingClientRect();
            return { arrows: box.querySelectorAll('.mp-chat-arrow').length, overflow: track.scrollWidth > track.clientWidth, fits: b.left >= 0 && b.right <= innerWidth, page: document.documentElement.scrollWidth <= innerWidth };
        });
        await C.page.evaluate(() => wodMpCloseLobbyColorMenus());
        await C.page.locator('#mpGlChat').scrollIntoViewIfNeeded(); await C.page.waitForTimeout(200);
        await C.page.screenshot({ path: path.join(OUT, 'lobby-phone.png') });
        // Mute: C stops seeing other players' lines, then sees them again
        // (the menu stays open while ticking; opened only when it is closed)
        const muteMenu = (c, what) => c.page.evaluate(what => { if(!document.querySelector('#mpGlChat .mp-chat-mute-menu')) document.querySelector('#mpGlChat [data-chat-mute-menu]').click();
            const item = what === 'all' ? document.querySelector('#mpGlChat [data-chat-mute-all]') : document.querySelector('#mpGlChat [data-chat-mute-name="' + what + '"]');
            const names = [...document.querySelectorAll('#mpGlChat .mp-chat-mute-item .mp-chat-mute-name')].map(e => e.textContent);
            item.click(); return names; }, what);
        res.muteMenuC = await muteMenu(C, 'all');
        await sendPreset(A, 'p_ready', 'phrases'); await settle(900);
        res.mutedC = await lobbyLog(C);
        await muteMenu(C, 'all'); await settle(200);
        res.unmutedC = await lobbyLog(C);
        // one player muted: C hides the host's lines only, and the button says so
        await muteMenu(C, 'Host Ada');
        await sendPreset(A, 'p_wp', 'phrases'); await settle(900);
        await sendPreset(B, 'p_hf', 'phrases'); await settle(900);
        res.mutedOne = { log: await lobbyLog(C), label: await C.page.evaluate(() => document.querySelector('#mpGlChat [data-chat-mute-menu]').textContent) };
        await muteMenu(C, 'Host Ada'); await settle(200);
        res.unmutedOne = await lobbyLog(C);
        res.logView = await C.page.evaluate(() => {
            const log = document.querySelector('#mpGlChat .mp-chat-log'), h = log.firstElementChild.getBoundingClientRect().height;
            return { lines: log.children.length, inView: Math.round(log.clientHeight / h), scrolls: log.scrollHeight > log.clientHeight + 2, atNewest: log.scrollHeight - log.scrollTop - log.clientHeight < 3 };
        });
        await A.page.evaluate(() => { document.querySelector('#mpGlChat [data-chat-tab="emoji"]').click(); });
        await B.page.evaluate(() => document.querySelector('#mpGlSlots .mp-gl-color-trigger[data-slot="2"]').click());
        await B.page.screenshot({ path: path.join(OUT, 'lobby-guest.png') });
        await B.page.evaluate(() => wodMpCloseLobbyColorMenus());
        // ---- the match
        await A.page.evaluate(() => { const built = wodMpBuildLobbyMetaFromSetup(); Object.assign(window.wodMpRoomMeta, built); wodMpEnsureDefaultSeatTypes(window.wodMpRoomMeta); window.wodMpRoomMeta.seatTypes = ['human', 'human', 'human', 'bot']; WodMultiplayer.sendLobbyMeta(window.wodMpRoomMeta); });
        await settle(1500);
        await A.page.evaluate(() => wodMpRefreshLobbyMapPreview({ force: true }));
        await A.page.waitForFunction(() => !wodIsMapPreviewGenerating() && wodMpCommittedIsCurrentForMeta(window.wodMpRoomMeta), null, { timeout: 180000, polling: 500 });
        const lobbyColours = await colours(A);
        const D = await client('Watcher Di');
        const browse = () => D.page.evaluate(() => [...document.querySelectorAll('#mpLobbyList .mp-lobby-row')].filter(r => r.textContent.includes('Colours')).map(r => ({
            ongoing: r.classList.contains('mp-lobby-row--match'), join: !!r.querySelector('.mp-join-btn'), status: (r.querySelector('.mp-lobby-status') || {}).textContent || '', players: (r.querySelector('.mp-lobby-players') || {}).textContent || '' })));
        await D.page.waitForFunction(() => [...document.querySelectorAll('#mpLobbyList .mp-lobby-row')].some(r => r.textContent.includes('Colours')), null, { timeout: 20000 });
        res.watchBefore = await browse();
        await A.page.evaluate(() => document.getElementById('mpBtnGlLaunch').click());
        let playing = false;
        for(let i = 0; i < 60 && !playing; i++) {
            await settle(2000);
            const s = await Promise.all([A, B, C].map(c => c.page.evaluate(() => gameState === 'PLAYING' && !!gameData.mp?.enabled && wodMpMatchCanPlay())));
            playing = s.every(Boolean);
        }
        res.playing = playing;
        await D.page.waitForFunction(() => [...document.querySelectorAll('#mpLobbyList .mp-lobby-row--match')].some(r => r.textContent.includes('Colours')), null, { timeout: 20000 }).catch(() => {});
        res.watchAfter = await browse();
        await D.page.screenshot({ path: path.join(OUT, 'browse-ongoing.png') });
        if(playing) {
            res.matchColours = await A.page.evaluate(() => [1, 2, 3, 4].map(s => String(factionColors[s]).toLowerCase()));
            res.lobbyColours = lobbyColours;
            // (a profile update from the server mid-match used to repaint faction 1 in the player's single-player colour)
            res.afterProfileSync = await Promise.all([A, B].map(c => c.page.evaluate(() => { applyWodProfileToGame(); return String(factionColors[1]).toLowerCase(); })));
            await settle(1200);
            res.dock = await B.page.evaluate(() => { const d = document.getElementById('wodMpChatDock'); return d && !d.hidden && d.getBoundingClientRect().width > 20; });
            // B opens the chat over the map and sends a phrase; A sees it in the feed
            await B.page.evaluate(() => document.querySelector('#wodMpChatDock [data-chat-toggle]').click());
            await settle(200);
            await B.page.screenshot({ path: path.join(OUT, 'match-chat-open.png') });
            await B.page.evaluate(() => { document.querySelector('#wodMpChatDock [data-chat-tab="phrases"]').click(); document.querySelector('#wodMpChatDock [data-chat-id="p_attack"]').click(); });
            await settle(900);
            res.feedA = await A.page.evaluate(() => [...document.querySelectorAll('#wodMpChatDock .mp-chat-feed .mp-chat-line')].map(li => li.textContent));
            await A.page.screenshot({ path: path.join(OUT, 'match-feed.png') });
            // Escape closes an open chat, not the match: no pause menu
            await A.page.evaluate(() => document.querySelector('#wodMpChatDock [data-chat-toggle]').click());
            await A.page.keyboard.press('Escape'); await settle(300);
            res.escape = await A.page.evaluate(() => ({ open: wodMpChat.open, pause: typeof wodEscMenuOpen === 'function' ? wodEscMenuOpen() : null }));
            await C.page.screenshot({ path: path.join(OUT, 'match-phone.png') });
            res.popFits = await Promise.all([B, C].map(c => c.page.evaluate(async () => {
                if(!wodMpChat.open) document.querySelector('#wodMpChatDock [data-chat-toggle]').click();
                await new Promise(r => setTimeout(r, 300));
                const pop = document.querySelector('#wodMpChatDock .mp-chat-pop'), r = pop.getBoundingClientRect(), track = pop.querySelector('.mp-chat-track');
                const log = pop.querySelector('.mp-chat-log'), h = log.firstElementChild.getBoundingClientRect().height;
                return { inside: r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight, arrows: pop.querySelectorAll('.mp-chat-arrow').length === 2, oneRow: track.scrollHeight <= 48, to: !!pop.querySelector('[data-chat-to]'),
                    inView: Math.round(log.clientHeight / h), scrolls: log.scrollHeight > log.clientHeight + 2, toAi: [...pop.querySelectorAll('[data-chat-to] option')].some(o => o.value === '4') };
            })));
            await C.page.screenshot({ path: path.join(OUT, 'match-phone-open.png') });
        }
        console.log(JSON.stringify(res, null, 1));
        // colours
        assert.ok(res.openSeatFree && !res.openSeatFree.off, 'an open seat blocks nobody: the host can take its default colour');
        assert.ok(distinct(res.afterB) && res.afterB[1] === '#ec2922' && res.afterB[2] !== '#ec2922', 'a joiner whose default colour is taken gets a free one: ' + JSON.stringify(res.afterB));
        const redB = res.pickerB.find(b => b.c === '#ec2922');
        assert.ok(redB.off && /taken by Host Ada/.test(redB.tip) && /grayscale/.test(redB.grey), 'the host\'s colour is greyed out in the guest\'s menu and names the host: ' + JSON.stringify(redB));
        assert.equal(res.pickerB.filter(b => b.off).length, 1, 'only colours other seats have are greyed out');
        assert.deepEqual(res.afterRefusals, { 1: '#ec2922', 2: '#935be1' }, 'the relay refuses a taken colour and one off the palette');
        assert.ok(distinct(res.afterC) && res.afterC[3] !== '#935be1', 'the third player also gets a free colour: ' + JSON.stringify(res.afterC));
        assert.ok(distinct(res.afterBot) && res.afterBot[3] === '#ef9d39' && res.afterBot[4] && res.afterBot[4] !== '#ef9d39', 'an AI seat the host opens takes a free colour: ' + JSON.stringify(res.afterBot));
        assert.deepEqual(res.afterBotSeenByC, res.afterBot, 'every player sees the same colours');
        assert.equal(res.pickerC.filter(b => b.off).length, 3, 'three colours are taken for the third player: the host\'s, B\'s and the AI\'s');
        // chat
        assert.deepEqual(res.logA, ['Guest Bo: ⚔️', 'You: Good luck!'], 'the host sees the guest\'s emoji and its own phrase');
        assert.deepEqual(res.logB, ['You: ⚔️', 'Host Ada: Good luck!'], 'the guest sees the same, from its side');
        assert.equal(res.junk, 0, 'nothing but preset ids reaches anyone');
        // (8 lines in about a second: the relay lets one through per 0.7 s)
        assert.ok(res.flood >= 1 && res.flood <= 3, 'a flood of lines is cut off by the relay: ' + res.flood);
        assert.ok(/Wait a moment/.test(res.slowNote), 'the sender is told to wait: ' + res.slowNote);
        assert.ok(res.historyC.length >= 2 && res.historyC[0] === 'Guest Bo: ⚔️', 'a late joiner sees the room\'s recent lines: ' + JSON.stringify(res.historyC));
        assert.ok(!res.mutedC.some(l => /Ready!/.test(l)) && res.unmutedC.some(l => /Ready!/.test(l)), 'Mute everyone else hides other players\' lines until it is turned off');
        assert.deepEqual(res.muteMenuC, ['Everyone else', 'Host Ada', 'Guest Bo'], 'the Mute menu offers everyone else and each other player');
        assert.ok(!res.mutedOne.log.some(l => /Well played!/.test(l)) && res.mutedOne.log.some(l => /Have fun!/.test(l)) && res.mutedOne.label === 'Muted 1',
            'muting one player hides only their lines: ' + JSON.stringify(res.mutedOne));
        assert.ok(res.unmutedOne.some(l => /Well played!/.test(l)), 'and unmuting brings them back');
        // the panel's tabs
        assert.deepEqual([res.startTabA, res.startTabB], ['settings', 'chat'], 'a host alone opens on Match settings, a guest on Chat');
        assert.ok(res.guestSettings.off && res.guestSettings.note && res.guestSettings.seats === 'human,human,human,closed', 'a guest can look at the settings and change none: ' + JSON.stringify(res.guestSettings));
        assert.ok(res.unreadA === '1' && res.unreadAfter, 'a line said while Match settings is open shows as unread on Chat until it is opened: ' + res.unreadA);
        // alone with AI: no chat
        assert.ok(/another player joins/.test(res.aloneA.empty) && res.aloneA.off && !res.aloneA.to, 'alone with AI seats the chat is shut: ' + JSON.stringify(res.aloneA));
        assert.ok(!res.notAloneA.off && res.notAloneA.to, 'it opens when another player joins: ' + JSON.stringify(res.notAloneA));
        assert.ok(res.logView.lines > 3 && res.logView.inView === 3 && res.logView.scrolls && res.logView.atNewest, 'the log shows the last three lines and scrolls up for the rest: ' + JSON.stringify(res.logView));
        // private lines
        assert.deepEqual(res.toOptionsB, ['Everyone', 'Host Ada (private)', 'Guest Cy (private)'], 'To offers everyone or each other player');
        assert.ok(res.privateC === 'Guest Bo: 💀' && res.privateTagC, 'the chosen player gets the private line, marked Private: ' + res.privateC);
        assert.equal(res.privateB, 'You → Guest Cy|true', 'the sender sees whom it went to');
        assert.equal(res.privateSeenByA, false, 'nobody else gets a private line');
        assert.ok(/has left/.test(res.goneNote), 'a private line to an empty seat is refused: ' + res.goneNote);
        // the row of presets
        assert.ok(res.strip.overflow && res.strip.rows === 1 && res.strip.start[0] && !res.strip.start[1], 'one row of emoji, more than fits: prev greyed at the start: ' + JSON.stringify(res.strip));
        assert.deepEqual(res.strip.afterNext, [true, false], 'next scrolls the row on');
        assert.ok(res.strip.end.nextOff && res.strip.end.lastVisible, 'the last emoji is reachable, and next is greyed there: ' + JSON.stringify(res.strip.end));
        assert.ok(res.strip.box.noSideOverflow && res.strip.box.insideColumn, 'the lobby box stays inside its column: ' + JSON.stringify(res.strip.box));
        assert.ok(res.stripPhone.arrows === 2 && res.stripPhone.overflow && res.stripPhone.fits && res.stripPhone.page, 'on a phone too: ' + JSON.stringify(res.stripPhone));
        // the match
        assert.ok(res.playing, 'the match starts for all three players');
        assert.equal(new Set(res.matchColours).size, 4, 'four factions, four colours: ' + res.matchColours);
        assert.deepEqual(res.matchColours.slice(0, 3), [1, 2, 3].map(s => res.lobbyColours[s]), 'the players keep their lobby colours in the match');
        assert.deepEqual(res.afterProfileSync, [res.lobbyColours[1], res.lobbyColours[1]], 'a profile update mid-match leaves the colour of the host alone, on every screen');
        assert.ok(res.dock, 'the chat button is shown in the match');
        assert.ok(res.feedA.some(t => /Guest Bo/.test(t) && /Attack!/.test(t)), 'a line sent in the match shows in the other players\' feed: ' + JSON.stringify(res.feedA));
        assert.deepEqual(res.escape, { open: false, pause: false }, 'Escape closes the chat and does not open the pause menu');
        assert.ok(res.popFits.every(p => p.inside && p.arrows && p.oneRow && p.to), 'the open chat fits the screen on desktop and phone, one row with arrows, To included: ' + JSON.stringify(res.popFits));
        assert.ok(res.popFits.every(p => p.inView === 3 && p.scrolls && !p.toAi), 'in the match too: three lines in view, older ones above, no AI to write to: ' + JSON.stringify(res.popFits));
        // the game browser
        assert.ok(res.watchBefore.length === 1 && !res.watchBefore[0].ongoing, 'a player browsing games sees the lobby: ' + JSON.stringify(res.watchBefore));
        assert.ok(res.watchAfter.length === 1 && res.watchAfter[0].ongoing && !res.watchAfter[0].join && /Match in progress/.test(res.watchAfter[0].status) && /Host Ada/.test(res.watchAfter[0].players),
            'once it launches, the match is listed among the ongoing ones, with its players, and cannot be joined: ' + JSON.stringify(res.watchAfter));
        assert.equal(errors.length, 0, errors.join('\n'));
        console.log('verify-mp-lobby-chat: OK');
    } finally { await browser.close(); relay.kill(); server.close(); }
    process.exit(0);
})().catch(e => { console.error(e); console.log(relayLog.slice(-800)); process.exit(1); });
