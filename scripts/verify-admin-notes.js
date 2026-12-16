'use strict';
// A message and gold an admin leaves a player from the Admin tab's Feedback view (js/admin.js; server/admin.js
// admin_note; server/profiles.js keeps it; server/index.js deliverAdminNotes hands it over; js/feedback.js shows it):
//   - the real relay with bare sockets: only an admin may send one; an unknown player, an empty note and gold that is not
//     a whole number from 0 to 1,000 are refused; a note for a player who is offline waits; a game too old to show it
//     gets nothing; the next game that can show it gets it once (with the gold to add), never again after a reconnect;
//     "read" comes back; the admin's Feedback list shows each player's notes and the log has it; all of it survives a
//     relay restart
//   - the game in a browser: a note that comes while the changelog is open waits for it to close, then shows in a popup
//     on the main menu with the admin's words (markup as text, line breaks kept) and the gold, which is added once (not
//     again after a reload, and the popup does not come back); a note that comes during a match waits for the menu;
//     Esc closes it
//   - the Admin tab: "Message or gold" on a signed-in player's feedback opens a form; a bad amount is refused; Send asks
//     before giving gold, then the relay has it, the row lists it, and the player's game shows it at once
// Usage: node scripts/verify-admin-notes.js
const H = require('./lib/harness');
const http = require('http'), fs = require('fs'), path = require('path'), assert = require('assert/strict'), crypto = require('crypto'), { fork } = require('child_process');
const { WebSocket } = require('../server/node_modules/ws');
const ROOT = path.resolve(__dirname, '..'), OUT = H.outDir('verify-admin-notes');
const sleep = ms => new Promise(r => setTimeout(r, ms));

(async () => {
    const dataDir = fs.mkdtempSync(path.join(OUT, 'relay-'));
    const secret = () => crypto.randomBytes(32).toString('hex'), key = s => 'browser:' + crypto.createHash('sha256').update(s).digest('hex');
    const PA = 'WOD-ADMN-0001', PN = 'WOD-NOTE-0002', PB = 'WOD-PAGE-0003';
    const S = { [PA]: secret(), [PN]: secret(), [PB]: secret() };
    const player = (name, at) => ({ profile: { mpDisplayName: name, nameConfirmedAt: at }, createdAt: at, updatedAt: at });
    fs.writeFileSync(path.join(dataDir, 'player-profiles.json'), JSON.stringify({
        profiles: { [PA]: player('Head Admin', 1000), [PN]: player('Fresh Recruit', 2000), [PB]: player('Page Player', 3000) },
        identities: Object.fromEntries(Object.entries(S).map(([pid, s]) => [key(s), pid])),
    }));
    let relay, relayPort, relayLog = '';
    const harness = path.join(OUT, 'relay.cjs');
    fs.writeFileSync(harness, `const fs=require('fs'),rename=fs.renameSync;fs.renameSync=(a,b)=>{for(let i=0;;i++){try{return rename(a,b);}catch(e){if(i>=20||!/EPERM|EBUSY|EACCES/.test(e.code))throw e;const t=Date.now()+25;while(Date.now()<t);}}};require(${JSON.stringify(path.join(ROOT, 'server/index.js'))});`);
    async function freePort() { const probe = http.createServer(); await new Promise(res => probe.listen(0, '127.0.0.1', res)); const p = probe.address().port; await new Promise(res => probe.close(res)); return p; }
    async function startRelay() {
        relayPort = await freePort();
        relay = fork(harness, [], { cwd: ROOT, env: { ...process.env, PORT: String(relayPort), DATABASE_URL: '', STEAM_PURCHASES_ENABLED: '0', WOD_MIN_MATCH_SECONDS: '0', WOD_DATA_DIR: dataDir,
            WOD_MIN_CLIENT_BUILD: '', WOD_VERSION_GATE: '', WOD_ADMIN_PLAYER_IDS: PA }, stdio: ['ignore', 'pipe', 'pipe', 'ipc'] });
        relay.stdout.on('data', b => relayLog += b); relay.stderr.on('data', b => relayLog += b);
        for(let i = 0; i < 100; i++) { try { const res = await fetch('http://127.0.0.1:' + relayPort + '/health'); if(res.ok) { await sleep(300); return; } } catch(_) {} await sleep(50); }
        throw Error('Relay failed: ' + relayLog);
    }
    async function stopRelay() { if(!relay) return; const gone = new Promise(res => relay.once('exit', res)); relay.kill(); await gone; relay = null; }
    const sockets = [];
    async function connect(label) {
        const socket = new WebSocket('ws://127.0.0.1:' + relayPort), messages = [];
        socket.on('message', raw => messages.push(JSON.parse(raw)));
        socket.on('error', () => {});
        const wait = async (types, pred = () => true, tries = 400) => { types = [].concat(types); for(let i = 0; i < tries; i++) { const at = messages.findIndex(m => types.includes(m.t) && pred(m)); if(at >= 0) return messages.splice(at, 1)[0]; await sleep(25); } throw Error(label + ': no ' + types + ' in ' + JSON.stringify(messages).slice(0, 400)); };
        await wait('welcome');
        const send = m => socket.send(JSON.stringify(m));
        send(H.relayHello());
        const s = { socket, send, wait, messages, label };
        // (notes: a game that can show an admin's message says so when it registers)
        s.register = async (playerId, displayName, notes) => { send({ t: 'register_player', playerId, deviceSecret: S[playerId], displayName, playerNotes: !!notes }); return wait(['registered', 'register_failed']); };
        s.note = async (m) => { send({ t: 'admin_note', ...m }); return wait(['admin_done', 'admin_error']); };
        s.list = async () => { send({ t: 'admin_feedback', limit: 200 }); return wait(['admin_feedback', 'admin_error']); };
        s.close = () => new Promise(res => { if(socket.readyState !== 1) return res(); socket.once('close', res); socket.close(); });
        sockets.push(s);
        return s;
    }
    const noteNone = async (s, ms = 1200) => { await sleep(ms); return !s.messages.some(m => m.t === 'player_note'); };
    let server, browser, boss;
    const res = {};
    await startRelay();
    try {
        // ---------- the relay
        boss = await connect('admin');
        assert.equal((await boss.register(PA, 'Head Admin')).admin, true);
        const other = await connect('other');
        await other.register(PB, 'Page Player', true);
        other.send({ t: 'admin_note', playerId: PN, text: 'hi', gold: 1000 });
        assert.deepEqual(await other.wait(['admin_error', 'admin_done']), { t: 'admin_error', msg: 'Not available.' }, 'only an admin may leave a note');
        assert.equal((await boss.note({ playerId: 'WOD-NONE-0009', text: 'hello' })).msg, 'No player has that ID.');
        assert.equal((await boss.note({ playerId: PN, text: '  \n ', gold: 0 })).msg, 'Write a message or give some gold.');
        for(const gold of [1001, -5, 2.5, 'lots']) assert.equal((await boss.note({ playerId: PN, text: 'x', gold })).msg, 'Gold must be a whole number from 0 to 1,000.', 'refused: ' + gold);
        const words = 'Thanks for the report!\nHere is <b>some</b> gold.';
        let r = await boss.note({ playerId: PN, text: words, gold: 50 });
        assert.equal(r.t, 'admin_done');
        assert.equal(r.msg, 'Sent the message and 50 gold to Fresh Recruit. They see it on the main menu the next time they play online.', 'offline: it waits');
        assert.match(r.noteId, /^[a-f0-9]{12}$/);
        const noteId = r.noteId;
        // (a game too old to show it: nothing; the gold is not paid to it either)
        let fresh = await connect('old game');
        await fresh.register(PN, 'Fresh Recruit', false);
        assert.ok(await noteNone(fresh), 'a game that cannot show a note gets nothing');
        await fresh.close();
        fresh = await connect('new game');
        await fresh.register(PN, 'Fresh Recruit', true);
        const got = await fresh.wait('player_note');
        assert.deepEqual({ id: got.id, text: got.text, gold: got.gold, grant: got.grant }, { id: noteId, text: words, gold: 50, grant: 50 }, 'the next game that can show it gets it, with the gold to add');
        await fresh.close();
        fresh = await connect('again');
        await fresh.register(PN, 'Fresh Recruit', true);
        assert.ok(await noteNone(fresh), 'handed over once: not again after a reconnect');
        // (online: at once; a gift alone)
        r = await boss.note({ playerId: PN, gold: 7 });
        assert.equal(r.msg, 'Sent 7 gold to Fresh Recruit. They see it on the main menu.');
        const gift = await fresh.wait('player_note');
        assert.deepEqual([gift.text, gift.gold, gift.grant], ['', 7, 7], 'an online player gets it at once');
        // (read; the admin sees it under the player's feedback)
        fresh.send({ t: 'player_note_seen', id: noteId });
        fresh.send({ t: 'feedback', cid: 'notecid00001', text: 'The bridges jam.' });
        await fresh.wait('feedback_ok');
        await sleep(200);
        let list = await boss.list();
        const notes = list.notes && list.notes[PN];
        assert.deepEqual(notes && notes.map(o => [o.text, o.gold, o.paid, o.sent, o.seen]), [[words, 50, true, true, true], ['', 7, true, true, false]], 'the admin sees what was sent and what was read: ' + JSON.stringify(list.notes));
        boss.send({ t: 'admin_log' });
        const log = await boss.wait('admin_log');
        assert.ok(log.entries.some(e => e.action === 'sent a message and gold' && e.target === PN && /50 gold: Thanks for the report!/.test(e.detail)) && log.entries.some(e => e.action === 'gave gold'), 'logged');
        // (a player's own profile reaches their game: it never names the admin)
        const prof = await fresh.register(PN, 'Fresh Recruit', true);
        assert.ok(!JSON.stringify(prof.profile || {}).includes(PA), 'the admin\'s ID is not in the player\'s profile');
        for(const s of sockets.splice(0)) await s.close();
        await stopRelay(); await startRelay();
        boss = await connect('admin again');
        await boss.register(PA, 'Head Admin');
        list = await boss.list();
        assert.deepEqual(list.notes[PN].map(o => o.seen), [true, false], 'notes survive a relay restart');
        fresh = await connect('after restart');
        await fresh.register(PN, 'Fresh Recruit', true);
        assert.ok(await noteNone(fresh), 'and are not handed over again');
        console.log('verify-admin-notes: relay checks passed');

        // ---------- the game in a browser
        server = await H.startServer();
        browser = await H.launchBrowser();
        const live = 'ws://127.0.0.1:' + relayPort, pageErrors = [];
        const watch = (page, label) => {
            page.on('pageerror', e => pageErrors.push(label + ': ' + e.message));
            page.on('console', m => { if(m.type() === 'error' && !/WebSocket|ERR_CONNECTION_REFUSED|Failed to load resource/i.test(m.text())) pageErrors.push(label + ' console: ' + m.text()); });
        };
        const as = async (pid, size) => {
            const ctx = await browser.newContext({ viewport: size || { width: 1280, height: 800 } });
            await ctx.addInitScript(([liveUrl, id, sec]) => { window.WOD_MP_WS_URL = liveUrl; localStorage.setItem('simplewars-player-identity-v1', JSON.stringify({ playerId: id, secret: sec })); }, [live, pid, S[pid]]);
            return ctx;
        };
        const pctx = await as(PB, { width: 960, height: 600 });
        const page = await pctx.newPage();
        watch(page, 'player');
        await H.gotoMenu(page, server.url);
        await page.waitForFunction(() => WodMultiplayer.api.registered, null, { timeout: 40000 });
        const popup = () => page.evaluate(() => { const d = document.getElementById('wodPlayerNoteDlg'); return !!d && !d.classList.contains('hidden'); });
        const changelogOpen = () => page.evaluate(() => !document.getElementById('wodChangelogPopup').classList.contains('hidden'));
        assert.equal(await changelogOpen(), true, 'the changelog is open at the start');
        const gold0 = await page.evaluate(() => gameData.gold | 0);
        const pageWords = 'Hello Page Player.\nThanks for the <i>feedback</i>.';
        r = await boss.note({ playerId: PB, text: pageWords, gold: 120 });
        assert.equal(r.t, 'admin_done');
        await page.waitForFunction(g => (gameData.gold | 0) === g + 120, gold0, { timeout: 10000 });
        await sleep(3500);
        res.waited = { popup: await popup(), changelog: await changelogOpen() };
        assert.deepEqual(res.waited, { popup: false, changelog: true }, 'the gold is added at once, the popup waits for the changelog');
        await H.closeChangelog(page);
        await page.waitForSelector('#wodPlayerNoteDlg:not(.hidden)', { timeout: 6000 });
        res.shown = await page.evaluate(() => {
            const d = document.getElementById('wodPlayerNoteDlg'), p = d.querySelector('.panel').getBoundingClientRect(), t = d.querySelector('.wod-note-text');
            return { title: d.querySelector('h3').textContent, text: t.textContent, markup: t.querySelectorAll('i').length, white: getComputedStyle(t).whiteSpace, gold: d.querySelector('.wod-note-gold').textContent,
                button: document.activeElement && document.activeElement.id, fits: p.top >= 0 && p.bottom <= innerHeight && p.left >= 0 && p.right <= innerWidth };
        });
        await page.screenshot({ path: path.join(OUT, 'note-popup-960x600.png') });
        assert.deepEqual(res.shown, { title: 'A message from the developer', text: pageWords, markup: 0, white: 'pre-wrap', gold: 'You received 120 gold.', button: 'wodPlayerNoteOk', fits: true }, 'the popup: ' + JSON.stringify(res.shown));
        await page.click('#wodPlayerNoteOk');
        assert.equal(await popup(), false, 'OK closes it');
        await sleep(400);
        list = await boss.list();
        // (no feedback from this player in the list yet: the relay's record is checked through a feedback message)
        await page.evaluate(() => WodMultiplayer.sendFeedback({ cid: 'pagecid00001', text: 'Nice game.' }));
        await sleep(400);
        list = await boss.list();
        assert.deepEqual(list.notes[PB].map(o => [o.gold, o.sent, o.seen]), [[120, true, true]], 'the relay knows it was read');
        // (a reload: the gold stays added once, the popup does not come back)
        const gold1 = await page.evaluate(() => gameData.gold | 0);
        await page.reload();
        await H.waitForMenu(page);
        await H.closeChangelog(page);
        await page.waitForFunction(() => WodMultiplayer.api.registered, null, { timeout: 40000 });
        await sleep(4500);
        assert.deepEqual([await popup(), await page.evaluate(() => gameData.gold | 0)], [false, gold1], 'after a reload: no popup, the gold added once');
        // (a gift during a match waits for the main menu; Esc closes it)
        await page.evaluate(() => wodStartTutorial());
        await page.waitForFunction(() => gameState === 'PLAYING', null, { timeout: 120000 });
        r = await boss.note({ playerId: PB, gold: 30 });
        await page.waitForFunction(g => (gameData.gold | 0) === g + 30, gold1, { timeout: 10000 });
        await sleep(3000);
        assert.equal(await popup(), false, 'not during a match');
        await page.evaluate(() => { wodTutorialExit(); });
        await page.waitForFunction(() => gameState === 'MENU' && !document.getElementById('mainMenu').classList.contains('hidden'), null, { timeout: 60000 });
        // (quitting the tutorial may show other boxes first: those close before the popup comes)
        await page.waitForSelector('#wodPlayerNoteDlg:not(.hidden)', { timeout: 15000 });
        res.gift = await page.evaluate(() => { const d = document.getElementById('wodPlayerNoteDlg'); return { title: d.querySelector('h3').textContent, textShown: !d.querySelector('.wod-note-text').hidden, gold: d.querySelector('.wod-note-gold').textContent }; });
        assert.deepEqual(res.gift, { title: 'A gift from the developer', textShown: false, gold: 'You received 30 gold.' }, 'a gift alone');
        await page.keyboard.press('Escape');
        assert.equal(await popup(), false, 'Esc closes it');
        assert.equal(await page.evaluate(() => gameState), 'MENU', 'and nothing else saw the key');

        // ---------- the Admin tab
        for(const s of sockets.splice(0)) await s.close();
        await sleep(300);
        const actx = await as(PA);
        const ap = await actx.newPage();
        watch(ap, 'admin');
        await H.gotoMenu(ap, server.url);
        await H.closeChangelog(ap);
        await ap.waitForFunction(() => WodMultiplayer.api.registered && WodMultiplayer.api.admin, null, { timeout: 40000 });
        await ap.evaluate(() => showPanel('multiplayer'));
        await ap.click('#mpTabAdmin');
        await ap.click('[data-adm-view="feedback"]');
        await ap.waitForSelector('.adm-fb li', { timeout: 10000 });
        const row = ap.locator('.adm-fb > li').filter({ hasText: 'Nice game.' });
        res.history = await row.locator('.adm-fb-notes li').allTextContents();
        assert.equal(res.history.length, 2, 'the row lists what was sent: ' + JSON.stringify(res.history));
        assert.match(res.history[0], /30 gold · reached their game, not read yet|30 gold · read/);
        assert.match(res.history[1], /120 gold · read/);
        assert.equal(await ap.locator('.adm-fb > li').filter({ hasText: 'The bridges jam.' }).locator('[data-adm-fb-note]').count(), 1, 'every signed-in player\'s message has the button');
        await row.locator('[data-adm-fb-note]').click();
        await ap.waitForSelector('[data-adm-note-form] textarea');
        assert.equal(await ap.evaluate(() => document.activeElement && document.activeElement.tagName), 'TEXTAREA', 'the form opens with the message box ready');
        const status = () => ap.evaluate(() => (document.querySelector('#mpPaneAdmin .adm-status') || {}).textContent || '');
        await ap.fill('[data-adm-note-form] textarea', 'Fixed in the next update.');
        await ap.fill('[data-adm-note-form] input', '5000');
        await ap.click('[data-adm-note-form] button[type="submit"]');
        assert.equal(await status(), 'Gold must be a whole number from 0 to 1,000.', 'too much gold is refused');
        assert.equal(await ap.inputValue('[data-adm-note-form] textarea'), 'Fixed in the next update.', 'what was typed is kept');
        await ap.fill('[data-adm-note-form] input', '25');
        await ap.click('[data-adm-note-form] button[type="submit"]');
        await ap.waitForSelector('#wodConfirmDlg:not(.hidden)');
        res.confirm = await ap.evaluate(() => document.getElementById('wodConfirmDlgTitle').textContent);
        assert.equal(res.confirm, 'Give 25 gold to Page Player?', 'giving gold asks first');
        await ap.screenshot({ path: path.join(OUT, 'admin-confirm.png') });
        await ap.click('#wodConfirmDlgOk');
        await ap.waitForFunction(() => /^Sent the message and 25 gold to Page Player\. They see it on the main menu\.$/.test((document.querySelector('#mpPaneAdmin .adm-status') || {}).textContent || ''), null, { timeout: 10000 });
        await ap.waitForFunction(() => !document.querySelector('[data-adm-note-form]') && [...document.querySelectorAll('.adm-fb > li')].some(li => li.textContent.includes('Nice game.') && li.querySelectorAll('.adm-fb-notes li').length === 3), null, { timeout: 10000 });
        await ap.screenshot({ path: path.join(OUT, 'admin-feedback-notes.png'), fullPage: false });
        // (the player's game, on the menu, shows it within a few seconds)
        await page.waitForSelector('#wodPlayerNoteDlg:not(.hidden)', { timeout: 10000 });
        assert.equal(await page.evaluate(() => document.querySelector('#wodPlayerNoteDlg .wod-note-text').textContent), 'Fixed in the next update.');
        await page.click('#wodPlayerNoteOk');
        await actx.close();
        await pctx.close();
        assert.deepEqual(pageErrors, [], 'no page errors');
        console.log(JSON.stringify(res));
        console.log('verify-admin-notes: OK');
    } catch(e) {
        console.error(e);
        console.error(relayLog.slice(-2000));
        process.exitCode = 1;
    } finally {
        for(const s of sockets) try { s.socket.terminate(); } catch(_) {}
        if(browser) await browser.close().catch(() => {});
        if(server) await server.close();
        await stopRelay();
        if(!process.exitCode) fs.rmSync(dataDir, { recursive: true, force: true, maxRetries: 5 });
    }
})().catch(e => { console.error(e); process.exitCode = 1; });
