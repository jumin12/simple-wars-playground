'use strict';
// Feedback when a player quits the game (js/feedback.js), kept on the relay (server/feedback.js) for the admin's
// Feedback view (js/admin.js):
//   - the relay's store on a test clock: the text trimmed, cut to 1,000 characters with control characters and direction
//     marks taken out and line breaks kept; an empty text refused; one message every 30 seconds on a connection, five a
//     day from one player (or one address when not signed in) and twenty from one address, a new day starting over; a
//     message sent again (same cid) kept once; only the newest 2,000 kept; delete one, clear all or only those up to a
//     time; everything kept across a restart
//   - Electron's close button (desktop/main.js in a sandbox): closes at once until the game page says it handles it,
//     then asks the page (once while it waits); an answer keeps the window open for the player, no answer in two seconds
//     quits anyway; the game's own Quit, and Windows signing out, close at once
//   - the real relay with bare sockets: it offers feedback; a game that is not signed in and a signed-in player both get
//     feedback_ok, the player's with their ID and name and the text cut to 1,000; a second message within 30 seconds is
//     refused (wait); nobody but the admin can list, delete or clear; the admin lists newest first, deletes one and
//     clears all; the messages survive a relay restart
//   - the game in a browser (960x600) against the relay: the main menu's Quit shows the box (it fits, the text box has
//     the keys, the counter counts), Esc goes back, Send and quit sends it (the relay has it, with the build, language
//     and platform) and quits, an empty box just quits, "Don't ask me again" quits and the next Quit goes straight
//     through; a message written offline is kept and sent at the next start; on Steam (bridge mocked, touch, phone size)
//     the window's close button shows the box, which taps back or sends with platform steam
//   - the Admin tab's Feedback view: the messages newest first with their facts, markup shown as text and line breaks
//     kept, the text selectable there (and nowhere else), Copy and Copy all put plain text on the clipboard (a stand-in
//     one: the machine's own is never touched), also without the clipboard API, Delete and Clear all (after its
//     confirm) empty the relay
// Usage: node scripts/verify-feedback.js
const H = require('./lib/harness');
const http = require('http'), fs = require('fs'), path = require('path'), vm = require('vm'), assert = require('assert/strict'), crypto = require('crypto'), { fork } = require('child_process');
const { WebSocket } = require('../server/node_modules/ws');
const { createFeedback } = require('../server/feedback');
const ROOT = path.resolve(__dirname, '..'), OUT = path.join(ROOT, 'output/feedback');
fs.mkdirSync(OUT, { recursive: true });
const sleep = ms => new Promise(r => setTimeout(r, ms));
const ch = (...codes) => String.fromCharCode(...codes);
// (a control character other than the line break, or an invisible mark: none may be kept)
const hasJunk = s => [...s].some(c => { const n = c.charCodeAt(0); return (n < 32 && n !== 10) || (n >= 0x7f && n <= 0x9f) || (n >= 0x200b && n <= 0x200f) || (n >= 0x202a && n <= 0x202e); });

async function storeChecks() {
    const dir = fs.mkdtempSync(path.join(OUT, 'unit-'));
    let clock = Date.parse('2026-12-14T10:00:00Z');
    const fb = createFeedback({ dataDir: dir, now: () => clock, log: () => {} });
    await fb.init();
    const conn = {}, A = 'WOD-AAAA-0001';
    const long = '  Hello\r\nworld\t!' + ch(0, 7, 0x202e, 0x200b, 0x7f) + '\n\n\n\nmore ' + 'x'.repeat(2000) + '  ';
    let r = fb.add({ text: long, cid: 'aaaaaaaa01', build: '2026-12-14T09:00:00.000Z', version: '18.0', lang: 'fr', platform: 'steam', minutes: 12.345 }, { playerId: A, name: 'Ada', ip: '', conn });
    assert.equal(r.ok, true, 'a message is kept');
    let e = fb.list().entries[0];
    assert.equal(e.text.length, 1000, 'cut to 1,000 characters');
    assert.ok(e.text.startsWith('Hello\nworld !\n\nmore xxx'), 'trimmed, line breaks kept, tabs as spaces, at most one empty line: ' + JSON.stringify(e.text.slice(0, 30)));
    assert.ok(!hasJunk(e.text), 'no control characters or direction marks');
    assert.deepEqual({ playerId: e.playerId, name: e.name, build: e.build, version: e.version, lang: e.lang, platform: e.platform, minutes: e.minutes },
        { playerId: A, name: 'Ada', build: '2026-12-14T09:00:00.000Z', version: '18.0', lang: 'fr', platform: 'steam', minutes: 12.3 });
    assert.ok(!('cid' in e) && /^[a-f0-9]{12}$/.test(e.id) && e.at === clock, 'an id and the time it came; the cid stays on the relay');
    const pair = fb.add({ text: 'x'.repeat(999) + ch(0xd83d, 0xde00), cid: 'emojiemoji' }, { playerId: 'WOD-EMOJ-0001' });
    assert.equal(fb.list().entries.find(x => x.id === pair.id).text.length, 999, 'a character is never cut in half');
    assert.deepEqual(fb.add({ text: '  \n\t ' + ch(0x200b, 0) }, { conn: {} }), { ok: false, reason: 'empty' }, 'nothing left: refused');
    assert.deepEqual(fb.add({ text: 'odd fields', lang: 'english!!', platform: 'toaster', minutes: -4, build: '<script>' }, { playerId: 'WOD-ODDS-0001' }).ok, true);
    e = fb.list().entries[0];
    assert.deepEqual([e.lang, e.platform, e.minutes, e.build], ['', 'other', 0, 'script'], 'odd fields are cleaned');
    // (one every 30 seconds on a connection)
    assert.deepEqual(fb.add({ text: 'second', cid: 'bbbbbbbb02' }, { playerId: A, conn }), { ok: false, reason: 'wait' }, 'too soon on the same connection');
    clock += 30000;
    assert.equal(fb.add({ text: 'second', cid: 'bbbbbbbb02' }, { playerId: A, conn }).ok, true, '30 seconds later it goes');
    const before = fb.list().total;
    r = fb.add({ text: 'second', cid: 'bbbbbbbb02' }, { playerId: A, conn: {} });
    assert.ok(r.ok && r.again, 'the same message again (no answer reached its game) is answered ok');
    assert.equal(fb.list().total, before, 'and kept once');
    // (five a day from one player)
    for(let i = 3; i <= 5; i++) assert.equal(fb.add({ text: 'note ' + i }, { playerId: A, conn: {} }).ok, true);
    assert.deepEqual(fb.add({ text: 'note 6' }, { playerId: A, conn: {} }), { ok: false, reason: 'limit' }, 'a sixth message from one player in a day is refused');
    // (a game not signed in: five a day from its address; twenty a day from one address in all)
    for(let i = 1; i <= 5; i++) assert.equal(fb.add({ text: 'anon ' + i }, { ip: '203.0.113.7', conn: {} }).ok, true);
    assert.equal(fb.add({ text: 'anon 6' }, { ip: '203.0.113.7', conn: {} }).reason, 'limit', 'five a day from an address when not signed in');
    for(let i = 1; i <= 20; i++) assert.equal(fb.add({ text: 'family ' + i }, { playerId: 'WOD-FAM' + String(i).padStart(2, '0') + '-0001', ip: '198.51.100.9', conn: {} }).ok, true);
    assert.equal(fb.add({ text: 'family 21' }, { playerId: 'WOD-FAM21-0001', ip: '198.51.100.9', conn: {} }).reason, 'limit', 'twenty a day from one address');
    clock = Date.parse('2026-12-15T00:00:05Z');
    assert.equal(fb.add({ text: 'a new day' }, { playerId: A, conn: {} }).ok, true, 'a new UTC day starts over');
    assert.equal(fb.add({ text: 'a new day' }, { ip: '203.0.113.7', conn: {} }).ok, true);
    // (the newest 2,000 kept)
    clock = Date.parse('2026-12-16T00:00:00Z');
    for(let i = 0; i < 2005; i++) { clock += 1000; fb.add({ text: 'bulk ' + i }, { playerId: 'WOD-BULK-' + String(i).padStart(4, '0') }); }
    let all = fb.list(99999);
    assert.equal(all.total, 2000, 'only the newest 2,000 are kept');
    assert.equal(all.entries.length, 2000);
    assert.equal(all.entries[0].text, 'bulk 2004', 'newest first');
    assert.equal(all.entries[1999].text, 'bulk 5');
    assert.equal(fb.list().entries.length, 200, '200 at a time unless asked for more');
    assert.equal(fb.list(3).entries.length, 3);
    // (delete one, clear up to a time)
    const gone = all.entries[10].id;
    assert.equal(fb.remove(gone), true);
    assert.equal(fb.remove(gone), false, 'already gone');
    assert.equal(fb.list(99999).total, 1999);
    const cut = all.entries[100].at;
    let c = fb.clear(cut);
    assert.deepEqual(c, { removed: 1999 - 99, left: 99 }, 'clear up to a time keeps the newer ones ' + JSON.stringify(c));
    await fb.flush();
    const fb2 = createFeedback({ dataDir: dir, now: () => clock, log: () => {} });
    await fb2.init();
    assert.deepEqual(fb2.list(99999), fb.list(99999), 'kept across a restart');
    c = fb2.clear();
    assert.deepEqual(c, { removed: 99, left: 0 }, 'clear all');
    await fb2.flush();
    assert.deepEqual(JSON.parse(fs.readFileSync(path.join(dir, 'feedback.json'), 'utf8')).entries, [], 'cleared on disk too');
    fs.rmSync(dir, { recursive: true, force: true });
}

// desktop/main.js with a pretend Electron: the window's close button.
function electronChecks() {
    const src = fs.readFileSync(path.join(ROOT, 'desktop/main.js'), 'utf8');
    function boot() {
        const s = { ipc: {}, appOn: {}, timers: new Map(), quits: 0, win: null }, fire = (map, name, ...a) => (map[name] || []).forEach(f => f(...a));
        let timerId = 0;
        class FakeWindow {
            constructor() {
                s.win = this; this.events = {}; this.sent = [];
                const self = this;
                this.webContents = { mainFrame: { url: 'http://127.0.0.1:0/index.html' }, send: name => self.sent.push(name), on() {}, setWindowOpenHandler() {}, isDestroyed: () => false, isCrashed: () => false };
            }
            on(n, f) { (this.events[n] = this.events[n] || []).push(f); }
            once(n, f) { this.on(n, f); }
            loadURL() {}
            isFullScreen() { return true; }
            /** The close button: true when the window closes. */
            close() { let prevented = false; fire(this.events, 'close', { preventDefault: () => { prevented = true; } }); return !prevented; }
        }
        const app = { isPackaged: false, getPath: () => OUT, on: (n, f) => (s.appOn[n] = s.appOn[n] || []).push(f), whenReady: () => new Promise(() => {}),
            quit: () => { s.quits++; fire(s.appOn, 'before-quit', {}); } };
        const electron = { app, BrowserWindow: FakeWindow, shell: { openExternal() {} }, ipcMain: { on: (n, f) => { s.ipc[n] = f; }, handle() {} } };
        const sandbox = {
            require: m => { if(m === 'electron') return electron; if(m === './commerce') return { createDesktopCommerce: () => ({ close() {}, onAuthorized() {}, action: async () => ({}) }) }; if(m === 'steamworks.js') throw Error('no Steam here'); return require(m); },
            __dirname: path.join(ROOT, 'desktop'), process: { platform: 'win32', resourcesPath: '' }, console: { log() {}, warn() {}, error() {} }, URL,
            setTimeout: fn => { const id = ++timerId; s.timers.set(id, fn); return id; }, clearTimeout: id => { s.timers.delete(id); },
        };
        vm.runInNewContext(src, sandbox);
        sandbox.createWindow();
        s.page = { sender: s.win.webContents, senderFrame: s.win.webContents.mainFrame };
        s.runTimers = () => { const fns = [...s.timers.values()]; s.timers.clear(); fns.forEach(f => f()); };
        return s;
    }
    let s = boot();
    assert.equal(s.win.close(), true, 'before the game page says it handles it, the close button closes at once');
    s.ipc['simple-wars-close-handler']({ sender: {}, senderFrame: { url: 'http://example.com/index.html' } });
    assert.equal(s.win.close(), true, 'another page cannot hold the window open');
    s.ipc['simple-wars-close-handler'](s.page);
    assert.equal(s.win.close(), false, 'the game is asked first');
    assert.deepEqual(s.win.sent, ['simple-wars-close-request']);
    assert.equal(s.win.close(), false);
    assert.equal(s.win.sent.length, 1, 'asked once while it waits for the answer');
    s.ipc['simple-wars-close-answer'](s.page);
    assert.equal(s.timers.size, 0, 'answered: the window stays open for the player');
    s.runTimers();
    assert.equal(s.quits, 0);
    assert.equal(s.win.close(), false, 'the close button again asks again');
    assert.equal(s.win.sent.length, 2);
    s.runTimers();
    assert.equal(s.quits, 1, 'no answer in two seconds: the game quits anyway');
    assert.equal(s.win.close(), true, 'and the window closes');
    s = boot();
    s.ipc['simple-wars-close-handler'](s.page);
    s.ipc['simple-wars-quit'](s.page);
    assert.equal(s.quits, 1, 'the game\'s own Quit');
    assert.equal(s.win.close(), true, 'closes without asking again');
    assert.deepEqual(s.win.sent, []);
    s = boot();
    s.ipc['simple-wars-close-handler'](s.page);
    (s.win.events['session-end'] || []).forEach(f => f());
    assert.equal(s.win.close(), true, 'Windows signing out or shutting down is never held up');
}

(async () => {
    await storeChecks();
    electronChecks();
    console.log('verify-feedback: store and Electron close checks passed');

    // ---------- the relay
    const dataDir = fs.mkdtempSync(path.join(OUT, 'relay-'));
    const secret = () => crypto.randomBytes(32).toString('hex'), key = s => 'browser:' + crypto.createHash('sha256').update(s).digest('hex');
    const PA = 'WOD-ADMN-0001', PN = 'WOD-NEWP-0002';
    const S = { [PA]: secret(), [PN]: secret() };
    const player = (name, at) => ({ profile: { mpDisplayName: name }, createdAt: at, updatedAt: at });
    fs.writeFileSync(path.join(dataDir, 'player-profiles.json'), JSON.stringify({
        profiles: { [PA]: player('Head Admin', 1000), [PN]: player('Fresh Recruit', 2000) },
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
        const wait = async (types, pred = () => true) => { types = [].concat(types); for(let i = 0; i < 400; i++) { const at = messages.findIndex(m => types.includes(m.t) && pred(m)); if(at >= 0) return messages.splice(at, 1)[0]; await sleep(25); } throw Error(label + ': no ' + types + ' in ' + JSON.stringify(messages).slice(0, 400)); };
        const welcome = await wait('welcome');
        const send = m => socket.send(JSON.stringify(m));
        send(H.relayHello());
        const s = { socket, send, wait, messages, label, welcome };
        s.register = async (playerId, displayName) => { send({ t: 'register_player', playerId, deviceSecret: S[playerId], displayName }); return wait(['registered', 'register_failed']); };
        s.feedback = async (m) => { send({ t: 'feedback', ...m }); return wait(['feedback_ok', 'feedback_error'], x => x.cid === m.cid); };
        s.list = async (limit) => { send({ t: 'admin_feedback', limit }); return wait(['admin_feedback', 'admin_error']); };
        s.close = () => new Promise(res => { if(socket.readyState !== 1) return res(); socket.once('close', res); socket.close(); });
        sockets.push(s);
        return s;
    }
    let boss;
    // (the admin's list, until it shows what a test waits for)
    async function relayHas(pred, label, tries = 120) {
        let r;
        for(let i = 0; i < tries; i++) { r = await boss.list(2000); if(r.t === 'admin_feedback' && pred(r.entries)) return r; await sleep(250); }
        throw Error('the relay never had ' + label + ': ' + JSON.stringify(r).slice(0, 600));
    }
    let server, browser;
    const res = {};
    await startRelay();
    try {
        boss = await connect('admin');
        const fresh = await connect('player'), stranger = await connect('stranger');
        assert.ok(boss.welcome.features.includes('feedback'), 'the relay offers feedback');
        assert.equal((await boss.register(PA, 'Head Admin')).admin, true);
        assert.equal((await fresh.register(PN, 'Fresh Recruit')).t, 'registered');
        const hello = H.relayHello();
        let a = await stranger.feedback({ cid: 'strangercid01', text: 'Not signed in, still fine.', platform: 'browser', lang: 'de', minutes: 3 });
        assert.equal(a.t, 'feedback_ok', 'a game that is not signed in may send feedback');
        a = await fresh.feedback({ cid: 'playercid0001', text: 'Line one\nLine two ' + 'y'.repeat(1500) + ch(0, 0x202e), build: hello.build, version: '18.0', lang: 'fr', platform: 'steam', minutes: 42 });
        assert.equal(a.t, 'feedback_ok');
        a = await fresh.feedback({ cid: 'playercid0002', text: 'Too soon' });
        assert.deepEqual([a.t, a.reason], ['feedback_error', 'wait'], 'one message every 30 seconds on a connection');
        a = await fresh.feedback({ cid: 'playercid0001', text: 'Line one again' });
        assert.equal(a.t, 'feedback_ok', 'the same message again is answered ok');
        for(const [who, m] of [[fresh, { t: 'admin_feedback' }], [fresh, { t: 'admin_feedback_delete', id: 'abcdefabcdef' }], [fresh, { t: 'admin_feedback_clear' }], [stranger, { t: 'admin_feedback' }], [stranger, { t: 'admin_feedback_clear' }]]) {
            who.send(m);
            assert.deepEqual(await who.wait(['admin_error', 'admin_feedback', 'admin_done']), { t: 'admin_error', msg: 'Not available.' }, who.label + ' may not ' + m.t);
        }
        let list = await boss.list();
        assert.equal(list.t, 'admin_feedback');
        assert.equal(list.total, 2, 'two messages, the repeat kept once');
        const [mine, anon] = list.entries;
        assert.deepEqual({ playerId: mine.playerId, name: mine.name, lang: mine.lang, platform: mine.platform, version: mine.version, build: mine.build, minutes: mine.minutes },
            { playerId: PN, name: 'Fresh Recruit', lang: 'fr', platform: 'steam', version: '18.0', build: hello.build, minutes: 42 }, 'newest first, with the player and the game\'s facts');
        assert.equal(mine.text.length, 1000, 'the text is cut to 1,000 characters');
        assert.ok(mine.text.startsWith('Line one\nLine two') && !hasJunk(mine.text));
        assert.deepEqual([anon.playerId, anon.name, anon.text, anon.lang], [null, null, 'Not signed in, still fine.', 'de'], 'a game not signed in is anonymous');
        for(const s of sockets.splice(0)) await s.close();
        await stopRelay(); await startRelay();
        boss = await connect('admin again');
        await boss.register(PA, 'Head Admin');
        list = await boss.list();
        assert.deepEqual(list.entries.map(e => e.id), [mine.id, anon.id], 'the messages survive a relay restart');
        boss.send({ t: 'admin_feedback_delete', id: anon.id });
        assert.equal((await boss.wait(['admin_done', 'admin_error'])).t, 'admin_done', 'the admin deletes one');
        boss.send({ t: 'admin_feedback_delete', id: anon.id });
        assert.equal((await boss.wait(['admin_done', 'admin_error'])).msg, 'That message is already gone.');
        boss.send({ t: 'admin_feedback_clear', until: mine.at });
        assert.match((await boss.wait(['admin_done', 'admin_error'])).msg, /^Deleted 1 message\.$/, 'and clears all');
        assert.equal((await boss.list()).total, 0);
        boss.send({ t: 'admin_log' });
        const log = await boss.wait('admin_log');
        assert.ok(log.entries.some(e => e.action === 'deleted feedback') && log.entries.some(e => e.action === 'cleared feedback'), 'deletes are logged');
        console.log('verify-feedback: relay checks passed');

        // ---------- the game in a browser
        server = await H.startServer();
        browser = await H.launchBrowser();
        const live = 'ws://127.0.0.1:' + relayPort, dead = 'ws://127.0.0.1:' + await freePort();
        const pageErrors = [];
        const watch = (page, label) => {
            page.on('pageerror', e => pageErrors.push(label + ': ' + e.message));
            page.on('console', m => { if(m.type() === 'error' && !/WebSocket|ERR_CONNECTION_REFUSED|Failed to load resource/i.test(m.text())) pageErrors.push(label + ' console: ' + m.text()); });
        };
        const stubQuit = page => page.evaluate(() => { window.__quits = 0; window.wodQuitApplicationNow = () => { window.__quits++; }; });
        const dlgOpen = page => page.evaluate(() => { const d = document.getElementById('wodFeedbackDlg'); return !!d && !d.classList.contains('hidden'); });
        const ready = async page => { await H.closeChangelog(page); await page.waitForFunction(() => WodMultiplayer.api.registered && WodMultiplayer.api.feedback, null, { timeout: 40000 }); };
        // A player at 960x600. Their relay: the live one unless the page was told otherwise (to play offline).
        const ctx = await browser.newContext({ viewport: { width: 960, height: 600 } });
        await ctx.addInitScript(([liveUrl]) => { window.WOD_MP_WS_URL = localStorage.getItem('fbTestRelay') || liveUrl; }, [live]);
        const page = await ctx.newPage();
        watch(page, 'player');
        await H.gotoMenu(page, server.url);
        await ready(page);
        await stubQuit(page);
        await page.click('#wodQuitBtn');
        await page.waitForSelector('#wodFeedbackDlg:not(.hidden)', { timeout: 5000 });
        await page.mouse.move(4, 590);
        await sleep(250);
        res.box = await page.evaluate(() => {
            const d = document.getElementById('wodFeedbackDlg'), p = d.querySelector('.panel'), r = p.getBoundingClientRect();
            const btns = [...d.querySelectorAll('button')].map(b => { const q = b.getBoundingClientRect(); return { text: b.textContent, h: Math.round(q.height), inside: q.top >= 0 && q.bottom <= innerHeight && q.left >= 0 && q.right <= innerWidth }; });
            return { title: d.querySelector('h3').textContent, lead: d.querySelector('.wod-feedback-lead').textContent, note: d.querySelector('.wod-feedback-note').textContent,
                noAsk: d.querySelector('.wod-feedback-noask').textContent.trim(), placeholder: d.querySelector('textarea').placeholder, max: d.querySelector('textarea').maxLength,
                fits: r.top >= 0 && r.bottom <= innerHeight && r.left >= 0 && r.right <= innerWidth && p.scrollHeight <= p.clientHeight + 1, focus: document.activeElement && document.activeElement.id,
                btns, quits: window.__quits, count: d.querySelector('.wod-feedback-count').textContent };
        });
        await page.screenshot({ path: path.join(OUT, 'box-960x600.png') });
        assert.equal(res.box.title, 'Before you go');
        assert.equal(res.box.lead, 'What did you like, and what should we fix?');
        assert.equal(res.box.note, 'When you are online, your player name is sent with your message.');
        assert.equal(res.box.noAsk, 'Don\'t ask me again');
        assert.deepEqual(res.box.btns.map(b => b.text), ['Send and quit', 'Quit without feedback', 'Cancel']);
        assert.ok(res.box.fits && res.box.btns.every(b => b.inside && b.h >= 40), 'the box fits 960x600 with every button on screen ' + JSON.stringify(res.box));
        assert.deepEqual([res.box.focus, res.box.max, res.box.quits, res.box.count], ['wodFeedbackText', 1000, 0, '0 / 1000'], 'the text box has the keys; nothing has quit yet');
        // (keys go to the box, not the game: Esc goes back)
        await page.keyboard.type('Hi');
        assert.equal(await page.evaluate(() => document.querySelector('.wod-feedback-count').textContent), '2 / 1000', 'the counter counts');
        await page.keyboard.press('Escape');
        assert.equal(await dlgOpen(page), false, 'Esc goes back');
        assert.equal(await page.evaluate(() => window.__quits), 0, 'without quitting');
        // (Send and quit)
        await page.click('#wodQuitBtn');
        await page.waitForSelector('#wodFeedbackDlg:not(.hidden)');
        const text = 'Loved the supply lines.\nPlease fix the bridge jams.';
        await page.fill('#wodFeedbackText', text);
        await page.evaluate(() => { WodFeedback.startedAt = Date.now() - 5 * 60000; });
        await page.click('#wodFeedbackSend');
        await page.waitForFunction(() => window.__quits === 1, null, { timeout: 5000 });
        const me = await page.evaluate(() => ({ id: WodMultiplayer.api.playerId, build: wodClientBuild(), version: wodClientVersion(), outbox: localStorage.getItem('wodFeedbackOutbox'), open: !document.getElementById('wodFeedbackDlg').classList.contains('hidden') }));
        assert.equal(me.open, false);
        assert.equal(me.outbox, null, 'sent: nothing left to send later');
        let r = await relayHas(es => es.some(e => e.text === text), 'the sent message');
        const sent = r.entries.find(e => e.text === text);
        assert.deepEqual({ playerId: sent.playerId, platform: sent.platform, lang: sent.lang, build: sent.build, version: sent.version }, { playerId: me.id, platform: 'browser', lang: 'en', build: me.build, version: me.version },
            'the relay has it with the player and the game\'s facts');
        assert.ok(sent.minutes >= 5 && sent.minutes <= 5.5, 'and how long the game was open: ' + sent.minutes);
        await sleep(700);
        assert.ok(await page.evaluate(() => document.body.innerText.includes('Thanks for your feedback!')), 'a browser tab stays open, so it says thanks');
        // (an empty box just quits)
        await page.click('#wodQuitBtn');
        await page.waitForSelector('#wodFeedbackDlg:not(.hidden)');
        await page.click('#wodFeedbackSend');
        await page.waitForFunction(() => window.__quits === 2, null, { timeout: 3000 });
        // (Don't ask me again)
        await page.click('#wodQuitBtn');
        await page.waitForSelector('#wodFeedbackDlg:not(.hidden)');
        await page.check('#wodFeedbackNoAsk');
        await page.click('#wodFeedbackQuit');
        await page.waitForFunction(() => window.__quits === 3, null, { timeout: 3000 });
        assert.equal(await page.evaluate(() => localStorage.getItem('wodFeedbackNoAsk')), '1', 'remembered');
        await page.click('#wodQuitBtn');
        await sleep(200);
        assert.deepEqual([await dlgOpen(page), await page.evaluate(() => window.__quits)], [false, 4], 'the next Quit goes straight through');
        // (offline: kept, and sent at the next start)
        await page.evaluate(dead => { localStorage.removeItem('wodFeedbackNoAsk'); localStorage.setItem('fbTestRelay', dead); }, dead);
        await page.reload();
        await H.waitForMenu(page);
        await H.closeChangelog(page);
        await sleep(500);
        assert.equal(await page.evaluate(() => !!WodMultiplayer.api.registered), false, 'offline now');
        await stubQuit(page);
        await page.click('#wodQuitBtn');
        await page.waitForSelector('#wodFeedbackDlg:not(.hidden)');
        const offline = 'Written offline: the tutorial was clear.';
        await page.fill('#wodFeedbackText', offline);
        const t0 = Date.now();
        await page.click('#wodFeedbackSend');
        await page.waitForFunction(() => window.__quits === 1, null, { timeout: 5000 });
        res.offlineMs = Date.now() - t0;
        const box = JSON.parse(await page.evaluate(() => localStorage.getItem('wodFeedbackOutbox')) || '[]');
        assert.deepEqual(box.map(e => e.text), [offline], 'the message is kept for later');
        await page.evaluate(() => localStorage.removeItem('fbTestRelay'));
        await page.reload();
        await H.waitForMenu(page);
        await ready(page);
        await page.waitForFunction(() => !localStorage.getItem('wodFeedbackOutbox'), null, { timeout: 20000 });
        r = await relayHas(es => es.some(e => e.text === offline), 'the offline message');
        assert.equal(r.entries.find(e => e.text === offline).playerId, me.id, 'sent at the next start, as the same player');
        await ctx.close();

        // Steam (the bridge mocked), a touch screen at phone size: the window's close button.
        const sctx = await browser.newContext({ viewport: { width: 390, height: 700 }, hasTouch: true });
        await sctx.addInitScript(([liveUrl]) => {
            window.WOD_MP_WS_URL = liveUrl;
            window.__desktopQuits = 0;
            window.simpleWarsDesktop = { quit() { window.__desktopQuits++; }, onCloseRequest(cb) { window.__closeRequest = cb; } };
        }, [live]);
        const sp = await sctx.newPage();
        watch(sp, 'steam');
        await H.gotoMenu(sp, server.url);
        await ready(sp);
        assert.equal(await sp.evaluate(() => typeof window.__closeRequest), 'function', 'the game tells the window it handles the close button');
        await sp.evaluate(() => window.__closeRequest());
        await sp.waitForSelector('#wodFeedbackDlg:not(.hidden)');
        res.phone = await sp.evaluate(() => {
            const d = document.getElementById('wodFeedbackDlg'), p = d.querySelector('.panel'), r = p.getBoundingClientRect();
            return { fits: r.top >= 0 && r.bottom <= innerHeight + 1 && r.left >= 0 && r.right <= innerWidth + 1, minButton: Math.min(...[...d.querySelectorAll('button')].map(b => b.getBoundingClientRect().height)) };
        });
        await sp.screenshot({ path: path.join(OUT, 'box-phone.png') });
        assert.ok(res.phone.fits && res.phone.minButton >= 40, 'the box fits a phone with buttons big enough to tap ' + JSON.stringify(res.phone));
        await sp.evaluate(() => window.__closeRequest());
        assert.equal(await sp.evaluate(() => document.querySelectorAll('#wodFeedbackDlg').length), 1, 'closing again while it is open keeps one box');
        await sp.tap('#wodFeedbackCancel');
        assert.deepEqual([await dlgOpen(sp), await sp.evaluate(() => window.__desktopQuits)], [false, 0], 'Cancel goes back to the game');
        await sp.evaluate(() => window.__closeRequest());
        await sp.waitForSelector('#wodFeedbackDlg:not(.hidden)');
        await sp.tap('#wodFeedbackText');
        await sp.fill('#wodFeedbackText', 'Steam note: <b>bold</b> & co\nsecond line');
        await sp.tap('#wodFeedbackSend');
        await sp.waitForFunction(() => window.__desktopQuits === 1, null, { timeout: 5000 });
        r = await relayHas(es => es.some(e => e.text.startsWith('Steam note')), 'the Steam message');
        assert.equal(r.entries.find(e => e.text.startsWith('Steam note')).platform, 'steam', 'sent as Steam, then the game quits');
        await sctx.close();

        // The Admin tab's Feedback view.
        for(const s of sockets.splice(0)) await s.close();
        await sleep(300);
        const actx = await browser.newContext({ viewport: { width: 1280, height: 860 } });
        await actx.addInitScript(([liveUrl, pid, sec]) => { window.WOD_MP_WS_URL = liveUrl; localStorage.setItem('simplewars-player-identity-v1', JSON.stringify({ playerId: pid, secret: sec })); }, [live, PA, S[PA]]);
        // (a stand-in clipboard, so the test never touches the machine's own; the fallback's copy command is caught too)
        await actx.addInitScript(() => {
            window.__clip = null;
            window.__clipFails = false;
            Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async t => { if(window.__clipFails) throw Error('not allowed'); window.__clip = t; } } });
            const exec = document.execCommand.bind(document);
            document.execCommand = (cmd, ...rest) => {
                if(cmd !== 'copy') return exec(cmd, ...rest);
                const el = document.activeElement;
                window.__clip = el && 'value' in el ? el.value.slice(el.selectionStart, el.selectionEnd) : null;
                return true;
            };
        });
        const ap = await actx.newPage();
        watch(ap, 'admin');
        await H.gotoMenu(ap, server.url);
        await ready(ap);
        await ap.waitForFunction(() => WodMultiplayer.api.admin, null, { timeout: 20000 });
        await ap.evaluate(() => showPanel('multiplayer'));
        await ap.click('#mpTabAdmin');
        await ap.click('[data-adm-view="feedback"]');
        await ap.waitForSelector('.adm-fb li', { timeout: 10000 });
        res.view = await ap.evaluate(() => {
            const rows = [...document.querySelectorAll('.adm-fb li')], steam = rows.find(li => li.querySelector('.adm-fb-text').textContent.startsWith('Steam note'));
            const t = steam.querySelector('.adm-fb-text');
            return { rows: rows.length, count: document.querySelector('.adm-fb-bar .adm-count').textContent, first: rows[0].querySelector('.adm-fb-text').textContent,
                markup: t.querySelectorAll('b').length, text: t.textContent, lines: t.getBoundingClientRect().height > 30, white: getComputedStyle(t).whiteSpace,
                facts: steam.querySelector('.adm-row-main + .adm-row-meta').textContent, selectable: getComputedStyle(t).userSelect, menuSelect: getComputedStyle(document.getElementById('mainMenu')).userSelect,
                bodySelect: getComputedStyle(document.body).userSelect };
        });
        await ap.screenshot({ path: path.join(OUT, 'admin-feedback.png') });
        assert.equal(res.view.rows, 3, 'three messages: sent, offline and Steam ' + JSON.stringify(res.view));
        assert.equal(res.view.count, '3 messages');
        assert.ok(res.view.first.startsWith('Steam note'), 'newest first');
        assert.ok(res.view.markup === 0 && res.view.text === 'Steam note: <b>bold</b> & co\nsecond line' && res.view.white === 'pre-wrap' && res.view.lines, 'markup shows as text, line breaks kept');
        assert.ok(/Steam/.test(res.view.facts) && /English \(en\)/.test(res.view.facts) && /version /.test(res.view.facts) && /in the game/.test(res.view.facts), 'the facts: ' + res.view.facts);
        assert.deepEqual([res.view.selectable, res.view.bodySelect], ['text', 'none'], 'the admin panel\'s text can be selected, the rest of the game cannot');
        const status = () => ap.evaluate(() => (document.querySelector('#mpPaneAdmin .adm-status') || {}).textContent || '');
        await ap.click('.adm-fb li:first-child [data-adm-fb-copy]');
        res.copied = await ap.evaluate(() => window.__clip);
        assert.ok(res.copied && res.copied.endsWith('\n\nSteam note: <b>bold</b> & co\nsecond line') && /Steam/.test(res.copied), 'Copy puts the message on the clipboard as plain text: ' + JSON.stringify(res.copied));
        assert.equal(await status(), 'Copied the message.');
        await ap.click('[data-adm-fb-copy-all]');
        res.copiedAll = await ap.evaluate(() => window.__clip);
        assert.ok([text, offline, 'Steam note'].every(t => res.copiedAll.includes(t)), 'Copy all copies every message');
        assert.ok(res.copiedAll.includes(me.id) && res.copiedAll.split('-'.repeat(40)).length === 3, 'each with its player, apart');
        assert.equal(await status(), 'Copied 3 messages.');
        const boxes = () => ap.evaluate(() => document.querySelectorAll('textarea').length);
        const boxesBefore = await boxes();
        await ap.evaluate(() => { window.__clipFails = true; window.__clip = null; });
        await ap.click('.adm-fb li:first-child [data-adm-fb-copy]');
        assert.equal(await ap.evaluate(() => window.__clip), res.copied, 'without the clipboard API the copy command copies it');
        assert.equal(await boxes(), boxesBefore, 'and its hidden text box is gone');
        await ap.click('.adm-fb li:last-child [data-adm-fb-delete]');
        await ap.waitForFunction(() => document.querySelectorAll('.adm-fb li').length === 2, null, { timeout: 10000 });
        await ap.click('[data-adm-fb-clear]');
        await ap.waitForSelector('#wodConfirmDlg:not(.hidden)');
        await ap.click('#wodConfirmDlgOk');
        await ap.waitForFunction(() => /No feedback yet/.test(document.getElementById('mpPaneAdmin').textContent), null, { timeout: 10000 });
        await actx.close();
        boss = await connect('admin check');
        await boss.register(PA, 'Head Admin');
        assert.equal((await boss.list()).total, 0, 'Delete and Clear all emptied the relay');
        assert.deepEqual(pageErrors, [], 'no page errors');
        console.log(JSON.stringify({ box: res.box.btns.map(b => b.h), phone: res.phone, offlineMs: res.offlineMs }));
        console.log('verify-feedback: OK');
    } catch(e) {
        console.error(e);
        console.error(relayLog.slice(-2000));
        process.exitCode = 1;
    } finally {
        for(const s of sockets) try { s.socket.terminate(); } catch(_) {}
        if(browser) await browser.close().catch(() => {});
        if(server) await server.close();
        await stopRelay();
        // (the relay's data folder goes; on a failure it stays to look at)
        if(!process.exitCode) fs.rmSync(dataDir, { recursive: true, force: true, maxRetries: 5 });
    }
})().catch(e => { console.error(e); process.exitCode = 1; });
