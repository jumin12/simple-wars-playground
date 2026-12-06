'use strict';
// What players buy with their gold, for the admin's Shop tab, and supporters' names in the credits:
//   - the name filter for the credits (server/name-filter.js): player names and first and last names pass, at most 32
//     characters; links, markup, offensive words (also spelt with numbers or symbols) and staff titles are refused,
//     while real names that merely contain such letters (Dick Van Dyke, Nazir, Cocker) pass
//   - who may put a name in the credits (server/steam-commerce.js creditsEligible): the Supporter Pack bought and not
//     refunded; never a gold pack, the $10 one included; and the gold packs counted per product for the Shop tab (orderStats)
//   - the credits list itself (server/credits.js): one name per player, changed but not twice within seconds, oldest
//     supporter first, kept across a restart
//   - against the real relay with bare sockets: a skin and a map bought with gold are counted (count, gold, buyer), a
//     second request for an owned item is not; admin_shop shows them with owner counts from every profile, and the gold
//     packs as unavailable without the Steam records (no Postgres here); a player without the Supporter Pack is told
//     so and cannot add a name; credits_list is open to anyone; the admin sees the credits and can take a name out; a
//     player who is not an admin learns nothing; and the counts survive a relay restart
// Usage: node scripts/verify-shop-stats-credits.js
const H = require('./lib/harness');
const http = require('http'), fs = require('fs'), path = require('path'), assert = require('assert/strict'), crypto = require('crypto'), { fork } = require('child_process');
const { WebSocket } = require('../server/node_modules/ws');
const { checkCreditName, CREDIT_NAME_MAX } = require('../server/name-filter');
const { creditsEligible, orderStats } = require('../server/steam-commerce');
const { createCredits } = require('../server/credits');
const ROOT = path.resolve(__dirname, '..'), OUT = path.join(ROOT, 'output/shop-stats-credits');
fs.mkdirSync(OUT, { recursive: true });
const sleep = ms => new Promise(r => setTimeout(r, ms));

// ---------- the name filter
for(const ok of ['Andy', 'Jean-Luc Picard', "Conan O'Brien", 'Zoë Kravitz', 'Dick Van Dyke', 'Nazir Ahmed', 'Joe Cocker', 'Charles Dickens',
    'Dev Patel', 'Toshitaka', 'x_Sniper_99', 'Mr. Smith', 'Ana María López', '李小龙', 'Łukasz Żak'])
    assert.ok(checkCreditName(ok).ok, 'a real name passes: ' + ok + ' ' + JSON.stringify(checkCreditName(ok)));
assert.equal(checkCreditName("Conan O’Brien").name, "Conan O'Brien", 'a curly apostrophe becomes a plain one');
assert.equal(checkCreditName('  Two   Spaces  ').name, 'Two Spaces', 'spaces are tidied');
for(const bad of ['', 'a', '12345', 'x'.repeat(CREDIT_NAME_MAX + 1), 'www.example.com', 'join discord gg', 'visit http//spam', 'cheap.net',
    '<b>bold</b>', 'Fuck You', 'fuk', 'f.u.c.k', 'Sh1t Head', 'b1tch', 'Big Cunt', 'Hitler', 'Nazis Rule', 'Shitting Bull', 'Game Admin', 'Official Dev',
    'motherfucker', 'xXfuckXx', 'a$$hole'])
    assert.equal(checkCreditName(bad).ok, false, 'refused: ' + JSON.stringify(bad));
assert.equal(checkCreditName('x'.repeat(CREDIT_NAME_MAX)).ok, true, 'exactly the longest name passes');
assert.equal(CREDIT_NAME_MAX, 32);

// ---------- who may add a name, and the gold packs counted
const order = (sku, usd, extra) => ({ sku, product: { usdCents: usd, gold: usd * 1.5, ...(sku === 'supporter' ? { supporter: true } : {}) }, granted: true, reversed: false, created: 1000, ...extra });
assert.equal(creditsEligible(null), false);
assert.equal(creditsEligible({ orders: {} }), false, 'nothing bought');
assert.equal(creditsEligible({ orders: { a: order('gold1000', 100), b: order('gold6000', 500) } }), false, 'only the smaller packs');
assert.equal(creditsEligible({ orders: { a: order('gold15000', 1000) } }), false, 'the 15,000 gold pack ($10) does not count');
assert.equal(creditsEligible({ orders: { a: order('supporter', 1000) } }), true, 'the Supporter Pack');
assert.equal(creditsEligible({ orders: { a: order('gold15000', 1000), b: order('supporter', 1000) } }), true, 'the Supporter Pack beside gold packs');
assert.equal(creditsEligible({ orders: { a: order('supporter', 1000, { reversed: true }) } }), false, 'a refunded pack does not count');
assert.equal(creditsEligible({ orders: { a: order('supporter', 1000, { granted: false }) } }), false, 'an unfinished purchase does not count');
const products = { gold1000: { name: '1,000 Gold', usdCents: 100, gold: 1000 }, gold6000: { name: '6,000 Gold', usdCents: 500, gold: 6000 },
    gold15000: { name: '15,000 Gold', usdCents: 1000, gold: 15000 }, supporter: { name: 'Supporter Pack', usdCents: 1000, gold: 15000 } };
const stats = orderStats([
    { steamId: '1', data: { orders: { a: order('gold1000', 100, { created: 10 }), b: order('gold1000', 100, { created: 20 }), c: order('gold15000', 1000, { created: 30 }) } } },
    { steamId: '2', data: { orders: { a: order('gold1000', 100, { created: 40 }), b: order('supporter', 1000, { created: 50, reversed: true }), c: order('gold6000', 500, { granted: false }) } } },
], products);
const row = id => stats.products.find(p => p.id === id);
assert.deepEqual([row('gold1000').count, row('gold1000').buyers, row('gold1000').revenueCents, row('gold1000').last], [3, 2, 300, 40], 'small pack: three bought by two players');
assert.deepEqual([row('gold6000').count, row('gold15000').count, row('gold15000').revenueCents], [0, 1, 1000], 'an unfinished order is not counted');
assert.deepEqual([row('supporter').count, row('supporter').refunded, row('supporter').revenueCents], [0, 1, 0], 'a refund is counted apart');
assert.deepEqual(stats.recent.map(o => o.at), [50, 40, 30, 20, 10], 'newest purchases first');

(async () => {
    // ---------- the credits list
    const creditsDir = fs.mkdtempSync(path.join(OUT, 'credits-'));
    let clock = 1000;
    const c1 = createCredits({ dataDir: creditsDir, now: () => clock });
    await c1.init();
    assert.equal((await c1.set('WOD-AAAA-0001', '111', 'Fuck it')).ok, false, 'the list uses the filter');
    assert.deepEqual(await c1.set('WOD-AAAA-0001', '111', ' Andy  Pandy '), { ok: true, name: 'Andy Pandy' });
    clock += 5000;
    assert.deepEqual(await c1.set('WOD-BBBB-0002', '222', 'Second Supporter'), { ok: true, name: 'Second Supporter' });
    assert.equal((await c1.set('WOD-AAAA-0001', '111', 'Andy P')).ok, false, 'not changed again within seconds');
    clock += 30000;
    assert.deepEqual(await c1.set('WOD-AAAA-0001', '111', 'Andy P'), { ok: true, name: 'Andy P' });
    assert.deepEqual(c1.list(), ['Andy P', 'Second Supporter'], 'one name each, the first supporter first');
    c1.flush();
    const c2 = createCredits({ dataDir: creditsDir });
    await c2.init();
    assert.deepEqual(c2.list(), ['Andy P', 'Second Supporter'], 'kept across a restart');
    assert.equal((await c2.remove('WOD-BBBB-0002')).name, 'Second Supporter');
    assert.deepEqual(c2.list(), ['Andy P']);

    // ---------- the relay
    const dataDir = fs.mkdtempSync(path.join(OUT, 'relay-'));
    const secret = () => crypto.randomBytes(32).toString('hex'), key = s => 'browser:' + crypto.createHash('sha256').update(s).digest('hex');
    const PA = 'WOD-ADMN-0001', PB = 'WOD-BUYR-0002', PC = 'WOD-CCCC-0003';
    const S = { [PA]: secret(), [PB]: secret(), [PC]: secret() };
    const player = (name, extra, at) => ({ profile: { mpDisplayName: name, ...extra }, createdAt: at, updatedAt: at });
    fs.writeFileSync(path.join(dataDir, 'player-profiles.json'), JSON.stringify({
        profiles: { [PA]: player('Head Admin', {}, 1000), [PB]: player('Big Spender', { gold: 5000 }, 2000),
            [PC]: player('Old Buyer', { gold: 0, ownedUnitSkins: { nato: true, usa: true }, ownedShopVisuals: { map_atlas_hd: true } }, 3000) },
        identities: Object.fromEntries(Object.entries(S).map(([pid, s]) => [key(s), pid])),
    }));
    // (a supporter added before: the admin sees it and can take it out)
    fs.writeFileSync(path.join(dataDir, 'credits.json'), JSON.stringify({ entries: [{ playerId: PC, steamId: '76561190000000001', name: 'Old Buyer Name', at: 5000, changedAt: 5000 }] }));

    let relay, relayPort, relayLog = '';
    const harness = path.join(OUT, 'relay.cjs');
    fs.writeFileSync(harness, `const fs=require('fs'),rename=fs.renameSync;fs.renameSync=(a,b)=>{for(let i=0;;i++){try{return rename(a,b);}catch(e){if(i>=20||!/EPERM|EBUSY|EACCES/.test(e.code))throw e;const t=Date.now()+25;while(Date.now()<t);}}};require(${JSON.stringify(path.join(ROOT, 'server/index.js'))});`);
    async function startRelay() {
        const probe = http.createServer(); await new Promise(r => probe.listen(0, '127.0.0.1', r)); relayPort = probe.address().port; await new Promise(r => probe.close(r));
        relay = fork(harness, [], { cwd: ROOT, env: { ...process.env, PORT: String(relayPort), DATABASE_URL: '', STEAM_PURCHASES_ENABLED: '0', WOD_MIN_MATCH_SECONDS: '0', WOD_DATA_DIR: dataDir,
            WOD_MIN_CLIENT_BUILD: '', WOD_VERSION_GATE: '', WOD_ADMIN_PLAYER_IDS: PA }, stdio: ['ignore', 'pipe', 'pipe', 'ipc'] });
        relay.stdout.on('data', b => relayLog += b); relay.stderr.on('data', b => relayLog += b);
        for(let i = 0; i < 100; i++) { try { const r = await fetch('http://127.0.0.1:' + relayPort + '/health'); if(r.ok) { await sleep(300); return; } } catch(_) {} await sleep(50); }
        throw Error('Relay failed: ' + relayLog);
    }
    async function stopRelay() { if(!relay) return; const gone = new Promise(r => relay.once('exit', r)); relay.kill(); await gone; relay = null; }
    const sockets = [];
    async function connect(label) {
        const socket = new WebSocket('ws://127.0.0.1:' + relayPort), messages = [];
        socket.on('message', raw => messages.push(JSON.parse(raw)));
        const wait = async (types, pred = () => true) => { types = [].concat(types); for(let i = 0; i < 400; i++) { const at = messages.findIndex(m => types.includes(m.t) && pred(m)); if(at >= 0) return messages.splice(at, 1)[0]; await sleep(25); } throw Error(label + ': missing ' + types + ': ' + JSON.stringify(messages).slice(-600)); };
        await wait('welcome');
        const send = m => socket.send(JSON.stringify(m));
        send(H.relayHello());
        const s = { socket, send, wait, messages, label };
        s.register = async (playerId, displayName) => { messages.length = 0; send({ t: 'register_player', playerId, deviceSecret: S[playerId], displayName }); return wait(['registered', 'register_failed']); };
        s.admin = async msg => { send(msg); return wait(['admin_shop', 'admin_credits', 'admin_done', 'admin_error']); };
        s.buy = async msg => { send({ t: 'shop_purchase', ...msg }); return wait(['shop_purchase_ok', 'shop_failed']); };
        s.credits = async msg => { send(msg); return wait(['credits_list', 'credits_status', 'credits_saved', 'credits_error']); };
        s.close = () => new Promise(r => { socket.once('close', r); socket.close(); });
        sockets.push(s);
        return s;
    }

    await startRelay();
    try {
        const boss = await connect('admin'), buyer = await connect('buyer'), stranger = await connect('stranger');
        assert.equal((await boss.register(PA, 'Head Admin')).admin, true);
        assert.equal((await buyer.register(PB, 'Big Spender')).t, 'registered');
        // ---- anyone may read the credits; only registered players may ask to be in them
        assert.deepEqual(await stranger.credits({ t: 'credits_list' }), { t: 'credits_list', names: ['Old Buyer Name'] }, 'the credits are open to anyone');
        assert.equal((await stranger.credits({ t: 'credits_set', name: 'Sneaky' })).t, 'credits_error', 'not registered: refused');
        const st = await buyer.credits({ t: 'credits_status' });
        assert.deepEqual(st, { t: 'credits_status', eligible: false, entry: null }, 'no Supporter Pack');
        const refused = await buyer.credits({ t: 'credits_set', name: 'Big Spender' });
        assert.deepEqual(refused, { t: 'credits_error', msg: 'Names in the credits come with the Supporter Pack.' });
        assert.deepEqual((await stranger.credits({ t: 'credits_list' })).names, ['Old Buyer Name'], 'nothing was added');

        // ---- purchases with gold are counted
        let r = await buyer.buy({ kind: 'skin', itemId: 'usa' });
        assert.equal(r.t, 'shop_purchase_ok', JSON.stringify(r)); assert.equal(r.alreadyOwned, false);
        r = await buyer.buy({ kind: 'skin', itemId: 'usa' });
        assert.equal(r.alreadyOwned, true, 'owned already');
        r = await buyer.buy({ kind: 'visual', itemId: 'map_atlas_hd' });
        assert.equal(r.t, 'shop_purchase_ok', JSON.stringify(r));
        r = await buyer.buy({ kind: 'skin', itemId: 'napoleonic' });
        assert.equal(r.t, 'shop_purchase_ok', JSON.stringify(r));
        const goldLeft = r.profile.profile ? r.profile.profile.gold : r.profile.gold;
        r = await buyer.buy({ kind: 'skin', itemId: 'medieval' });
        if(goldLeft < 500) assert.equal(r.t, 'shop_failed', 'not enough gold is not counted');
        // ---- the admin's Shop tab
        const notAdmin = await buyer.admin({ t: 'admin_shop' });
        assert.deepEqual(notAdmin, { t: 'admin_error', msg: 'Not available.' }, 'only the admin sees the shop stats');
        const shop = await boss.admin({ t: 'admin_shop' });
        assert.equal(shop.t, 'admin_shop', JSON.stringify(shop).slice(0, 300));
        const item = id => shop.items.find(i => i.id === id) || {};
        assert.deepEqual([item('usa').kind, item('usa').count, item('usa').gold, item('usa').buyers], ['skin', 1, 500, 1], 'usa bought once for 500 gold (the repeat is not counted) ' + JSON.stringify(item('usa')));
        assert.equal(item('map_atlas_hd').kind, 'visual'); assert.equal(item('map_atlas_hd').count, 1);
        assert.ok(item('map_atlas_hd').gold > 0, 'the visual cost gold');
        assert.equal(item('napoleonic').count, 1);
        assert.equal(shop.purchases, shop.items.reduce((n, i) => n + i.count, 0), 'total purchases');
        assert.equal(shop.gold, shop.items.reduce((n, i) => n + i.gold, 0), 'total gold');
        assert.equal(shop.log[0].playerId, PB); assert.equal(shop.log[0].name, 'Big Spender', 'the log names the buyer');
        assert.equal(shop.owners.skins.usa, 2, 'owners counted from every profile (Old Buyer had it before the stats)');
        assert.equal(shop.owners.visuals.map_atlas_hd, 2);
        assert.equal(shop.owners.players, 3);
        assert.equal(shop.packs.available, false, 'no Steam records without Postgres');
        // ---- the admin's Credits tab
        assert.deepEqual((await buyer.admin({ t: 'admin_credits' })).msg, 'Not available.');
        const cr = await boss.admin({ t: 'admin_credits' });
        assert.deepEqual(cr.entries.map(e => [e.playerId, e.name, e.steam]), [[PC, 'Old Buyer Name', true]]);
        assert.equal((await buyer.admin({ t: 'admin_credit_remove', playerId: PC })).t, 'admin_error');
        const gone = await boss.admin({ t: 'admin_credit_remove', playerId: PC });
        assert.equal(gone.t, 'admin_done', JSON.stringify(gone));
        assert.deepEqual((await stranger.credits({ t: 'credits_list' })).names, [], 'taken out of the credits');
        assert.equal((await boss.admin({ t: 'admin_credit_remove', playerId: PC })).t, 'admin_error', 'nothing to take out the second time');
        boss.send({ t: 'admin_log' });
        const log = await boss.wait('admin_log');
        assert.ok(log.entries.some(e => /credits/.test(e.action) && e.target === PC), 'the removal is in the admin log ' + JSON.stringify(log.entries).slice(0, 300));
        for(const s of sockets.splice(0)) await s.close();

        // ---- after a restart
        // (the relay saves within a couple of seconds; on Windows kill() gives it no chance to flush on the way out)
        await sleep(2500);
        await stopRelay(); await startRelay();
        const boss2 = await connect('admin again');
        await boss2.register(PA, 'Head Admin');
        const shop2 = await boss2.admin({ t: 'admin_shop' });
        assert.equal(shop2.items.find(i => i.id === 'usa').count, 1, 'the counts survive a restart');
        assert.equal(shop2.purchases, shop.purchases);
        assert.deepEqual((await boss2.credits({ t: 'credits_list' })).names, [], 'and the removal too');
        for(const s of sockets.splice(0)) await s.close();
        console.log('verify-shop-stats-credits: OK (' + shop.purchases + ' purchases, ' + shop.gold + ' gold counted)');
    } catch(e) {
        console.error(e);
        console.error(relayLog.slice(-2000));
        process.exitCode = 1;
    } finally {
        for(const s of sockets) try { s.socket.terminate(); } catch(_) {}
        await stopRelay();
    }
})().catch(e => { console.error(e); process.exitCode = 1; });
