'use strict';
// Community maps cost gold (store-catalog.js communityMap: 100 gold, 5 of it to the map's maker):
//   - the Steam wallet (server/steam-commerce.js, on PGlite): spendGold takes the gold once per key and refuses without
//     enough, refundGold gives it back once, earnGold pays each sale once and leaves an account whose game never signed in
//     alone
//   - the map library's ledger on Postgres (PGlite): who bought which map and what each maker is owed, kept across a
//     restart, paid once, and kept after the map is deleted
//   - against the real relay with bare sockets (file store): a map not bought cannot be downloaded (not_owned, with its
//     price); buying takes 100 gold once (asking again charges nothing) and lets the player download it, and its maker is
//     paid 5 gold at once while online; a player without the gold is refused (no_gold) and keeps it; a maker who is
//     offline, or whose game is too old to take the gold, is paid at their next sign-in with a game that does, once; the
//     maker sees the sales and the gold; an admin downloads without buying and is not counted; the admin's Shop tab counts
//     community maps by name; purchases and payments survive a relay restart
// Usage: node scripts/verify-map-purchases.js
const H = require('./lib/harness');
const http = require('http'), fs = require('fs'), path = require('path'), zlib = require('zlib'), assert = require('assert/strict'), crypto = require('crypto'), { fork } = require('child_process');
const { WebSocket } = require('../server/node_modules/ws');
const { PGlite } = require('../server/node_modules/@electric-sql/pglite');
const { CommerceStore } = require('../server/commerce-store');
const { SteamCommerce } = require('../server/steam-commerce');
const { createMapLibrary } = require('../server/map-library');
const catalog = require('../store-catalog');
const ROOT = path.resolve(__dirname, '..'), OUT = path.join(ROOT, 'output/map-purchases');
fs.mkdirSync(OUT, { recursive: true });
const sleep = ms => new Promise(r => setTimeout(r, ms));
const mapGz = (name) => zlib.gzipSync(JSON.stringify({ hexList: [{ q: 0, r: 0 }, { q: 1, r: 0 }], cities: [{ owner: 1 }, { owner: 2 }], name }));
function makePool(db) {
    let tail = Promise.resolve();
    const query = (sql, values) => db.query(sql, values);
    return { query, on() {}, async connect() { const previous = tail; let release; tail = new Promise(r => release = r); await previous; return { query, release }; }, end: () => db.close() };
}

(async () => {
    assert.deepEqual({ ...catalog.communityMap }, { price: 100, makerShare: 5 }, 'a community map costs 100 gold, 5 of it to its maker');
    assert.deepEqual({ ...require('../server/store-catalog').communityMap }, { price: 100, makerShare: 5 }, 'the relay has the same prices');

    // ---------- the Steam wallet
    const store = new CommerceStore('', 'sandbox', makePool(new PGlite()));
    await store.initialize();
    const steam = new SteamCommerce({ store, steam: null });
    const SA = { steamId: '76561198000000201' }, SB = { steamId: '76561198000000202' };
    await store.transaction(SA.steamId, d => { Object.assign(d, { version: 1, gold: 250, revision: 0, ownedSkins: { nato: true }, ownedVisuals: {}, grants: {}, spends: {}, orders: {}, migrated: true }); });
    let r = await steam.spendGold(SA, 100, 'cmap:m1');
    assert.deepEqual([r.cost, r.alreadyPaid, r.wallet.gold], [100, false, 150], 'Steam: the map is paid for');
    r = await steam.spendGold(SA, 100, 'cmap:m1');
    assert.deepEqual([r.cost, r.alreadyPaid, r.wallet.gold], [0, true, 150], 'Steam: asking again for the same map charges nothing');
    r = await steam.spendGold(SA, 100, 'cmap:m2');
    assert.equal(r.wallet.gold, 50);
    await assert.rejects(steam.spendGold(SA, 100, 'cmap:m3'), /Not enough gold/, 'Steam: not enough gold');
    r = await steam.refundGold(SA, 'cmap:m2');
    assert.deepEqual([r.refunded, r.wallet.gold], [100, 150], 'Steam: a purchase the relay could not keep is given back');
    r = await steam.refundGold(SA, 'cmap:m2');
    assert.deepEqual([r.refunded, r.wallet.gold], [0, 150], 'Steam: and only once');
    r = await steam.earnGold(SA, 5, ['cmapsale:m9:b1', 'cmapsale:m9:b2']);
    assert.deepEqual([r.paid, r.gold, r.wallet.gold], [2, 10, 160], 'Steam: a maker is paid for each sale');
    r = await steam.earnGold(SA, 5, ['cmapsale:m9:b1', 'cmapsale:m9:b2', 'cmapsale:m9:b3']);
    assert.deepEqual([r.paid, r.gold, r.wallet.gold], [1, 5, 165], 'Steam: each sale once');
    assert.equal(await steam.earnGold(SB, 5, ['cmapsale:m9:b1']), null, 'Steam: an account whose game never signed in is left alone');
    assert.equal((await store.transaction(SB.steamId, d => d.version)) || 0, 0, 'Steam: and stays new, for its first sign-in');

    // ---------- the map library's ledger on Postgres
    const mdb = new PGlite(), mpool = { query: (s, v) => mdb.query(s, v) }, pgDir = fs.mkdtempSync(path.join(OUT, 'pg-'));
    const MK = 'WOD-MAKR-0001', BY = 'WOD-BUYR-0002';
    let lib = createMapLibrary({ dataDir: pgDir, pool: mpool });
    await lib.init();
    const pub = await lib.publish(MK, { name: 'Pg Plains' }, mapGz('pg'));
    assert.ok(pub.ok, 'published: ' + pub.msg);
    const id = pub.meta.id;
    assert.deepEqual([lib.owns(id, MK), lib.owns(id, BY)], [true, false], 'its maker owns it, a buyer not yet');
    assert.equal((await lib.recordPurchase(id, BY)).id, id);
    assert.deepEqual([lib.owns(id, BY), lib.unpaidFor(MK).length, lib.view(lib.get(id), MK).sales, lib.view(lib.get(id), MK).earned], [true, 1, 1, 5], 'bought: owned, and its maker is owed 5 gold');
    assert.deepEqual([lib.view(lib.get(id), BY).price, lib.view(lib.get(id), BY).owned, lib.view(lib.get(id), BY).sales], [100, true, undefined], 'a buyer sees the price and that they own it, not the sales');
    lib = createMapLibrary({ dataDir: pgDir, pool: mpool });
    await lib.init();
    assert.deepEqual([lib.owns(id, BY), lib.unpaidFor(MK).length], [true, 1], 'Postgres: kept across a restart');
    await lib.markPaid(lib.unpaidFor(MK));
    assert.equal(lib.unpaidFor(MK).length, 0, 'paid');
    await lib.recordPurchase(id, 'WOD-SECD-0003');
    assert.equal((await lib.remove(id, MK)).ok, true);
    lib = createMapLibrary({ dataDir: pgDir, pool: mpool });
    await lib.init();
    assert.deepEqual(lib.unpaidFor(MK).map(s => [s.buyerId, s.name]), [['WOD-SECD-0003', 'Pg Plains']], 'Postgres: a deleted map\'s maker is still owed for its sales, and only those not paid');
    assert.equal((await mdb.query('SELECT COUNT(*)::int AS n FROM game_map_purchases')).rows[0].n, 2, 'the sales stay after the map is deleted');

    // ---------- the relay
    const dataDir = fs.mkdtempSync(path.join(OUT, 'relay-'));
    const secret = () => crypto.randomBytes(32).toString('hex'), key = s => 'browser:' + crypto.createHash('sha256').update(s).digest('hex');
    const PM = 'WOD-MAKR-0101', PB = 'WOD-BUYR-0102', PP = 'WOD-POOR-0103', PA = 'WOD-ADMN-0104';
    const S = { [PM]: secret(), [PB]: secret(), [PP]: secret(), [PA]: secret() };
    const player = (name, gold, at) => ({ profile: { mpDisplayName: name, gold }, createdAt: at, updatedAt: at });
    fs.writeFileSync(path.join(dataDir, 'player-profiles.json'), JSON.stringify({
        profiles: { [PM]: player('Map Maker', 100, 1000), [PB]: player('Map Buyer', 250, 2000), [PP]: player('Poor Pat', 40, 3000), [PA]: player('Head Admin', 0, 4000) },
        identities: Object.fromEntries(Object.entries(S).map(([pid, s]) => [key(s), pid])),
    }));
    let relay, relayPort, relayLog = '';
    const harness = path.join(OUT, 'relay.cjs');
    fs.writeFileSync(harness, `const fs=require('fs'),rename=fs.renameSync;fs.renameSync=(a,b)=>{for(let i=0;;i++){try{return rename(a,b);}catch(e){if(i>=20||!/EPERM|EBUSY|EACCES/.test(e.code))throw e;const t=Date.now()+25;while(Date.now()<t);}}};require(${JSON.stringify(path.join(ROOT, 'server/index.js'))});`);
    async function startRelay() {
        const probe = http.createServer(); await new Promise(r => probe.listen(0, '127.0.0.1', r)); relayPort = probe.address().port; await new Promise(r => probe.close(r));
        relay = fork(harness, [], { cwd: ROOT, env: { ...process.env, PORT: String(relayPort), DATABASE_URL: '', STEAM_PURCHASES_ENABLED: '0', WOD_MIN_MATCH_SECONDS: '0', WOD_DATA_DIR: dataDir,
            WOD_MIN_CLIENT_BUILD: '', WOD_VERSION_GATE: '', WOD_ADMIN_PLAYER_IDS: PA, WOD_MAP_PUBLISH_GAP_MS: '0' }, stdio: ['ignore', 'pipe', 'pipe', 'ipc'] });
        relay.stdout.on('data', b => relayLog += b); relay.stderr.on('data', b => relayLog += b);
        for(let i = 0; i < 100; i++) { try { const res = await fetch('http://127.0.0.1:' + relayPort + '/health'); if(res.ok) { await sleep(300); return; } } catch(_) {} await sleep(50); }
        throw Error('Relay failed: ' + relayLog);
    }
    async function stopRelay() { if(!relay) return; const gone = new Promise(res => relay.once('exit', res)); relay.kill(); await gone; relay = null; }
    async function connect(label) {
        const socket = new WebSocket('ws://127.0.0.1:' + relayPort), messages = [];
        socket.on('message', raw => messages.push(JSON.parse(raw)));
        const wait = async (types, pred = () => true, tries = 400) => { types = [].concat(types); for(let i = 0; i < tries; i++) { const at = messages.findIndex(m => types.includes(m.t) && pred(m)); if(at >= 0) return messages.splice(at, 1)[0]; await sleep(25); } throw Error(label + ': missing ' + types + ': ' + JSON.stringify(messages.map(m => m.t))); };
        const none = async (type, ms) => { await sleep(ms); return !messages.some(m => m.t === type); };
        await wait('welcome');
        const send = m => socket.send(JSON.stringify(m));
        send(H.relayHello());
        let req = 0;
        const s = { send, wait, none, messages, label };
        s.register = async (playerId, displayName, mapEarnings = true) => { messages.length = 0; send({ t: 'register_player', playerId, deviceSecret: S[playerId], displayName, ...(mapEarnings ? { mapEarnings: true } : {}) }); return wait(['registered', 'register_failed']); };
        s.map = async (t, fields) => { const n = ++req; send({ t, req: n, ...fields }); return wait(['maps_list', 'map_data', 'map_bought', 'map_error', 'map_deleted', 'map_published'], m => m.req === n); };
        s.publish = async (name) => { const n = ++req; send({ t: 'map_upload', req: n, uploadId: 'u' + n + Date.now(), part: 0, parts: 1, chunk: mapGz(name).toString('base64'), name, description: '', thumb: '' }); return wait('map_published', m => m.req === n); };
        s.gold = async () => { send({ t: 'get_profile' }); return ((await wait('profile')).profile.profile.gold) | 0; };
        s.close = () => new Promise(res => { socket.once('close', res); socket.close(); });
        return s;
    }

    const res = {};
    await startRelay();
    try {
        let maker = await connect('maker');
        const buyer = await connect('buyer'), poor = await connect('poor'), boss = await connect('admin');
        assert.equal((await maker.register(PM, 'Map Maker')).t, 'registered');
        assert.equal((await buyer.register(PB, 'Map Buyer')).t, 'registered');
        assert.equal((await poor.register(PP, 'Poor Pat')).t, 'registered');
        assert.equal((await boss.register(PA, 'Head Admin')).admin, true);
        const gold = await maker.publish('Gold Coast'), silver = await maker.publish('Silver Lake');
        assert.ok(gold.ok && silver.ok, 'the maker publishes two maps: ' + (gold.msg || silver.msg));
        const G = gold.item.id, L = silver.item.id;
        assert.deepEqual([gold.item.price, gold.item.owned, gold.item.mine, gold.item.sales, gold.item.earned], [100, true, true, 0, 0], 'the maker owns their map and sees its sales');

        // ---- a map not bought cannot be downloaded
        const listed = (await buyer.map('maps_list', {})).items.find(i => i.id === G);
        assert.deepEqual([listed.price, listed.owned, listed.mine, 'sales' in listed], [100, false, false, false], 'the list shows the price, not owned');
        const refused = await buyer.map('map_get', { id: G });
        assert.deepEqual([refused.t, refused.code, refused.item && refused.item.price, refused.item && refused.item.author], ['map_error', 'not_owned', 100, 'Map Maker'], 'not bought: no download, but the price and maker');

        // ---- bought: 100 gold, once; the maker is paid 5 at once
        const bought = await buyer.map('map_buy', { id: G });
        assert.deepEqual([bought.t, bought.alreadyOwned, bought.item.owned, bought.profile.profile.gold], ['map_bought', false, true, 150], 'bought for 100 gold');
        const paid = await maker.wait('map_earnings');
        assert.deepEqual([paid.gold, paid.count, paid.names, 'wallet' in paid], [5, 1, ['Gold Coast'], false], 'the maker, online, is paid 5 gold at once');
        const again = await buyer.map('map_buy', { id: G });
        assert.deepEqual([again.t, again.alreadyOwned, again.profile.profile.gold], ['map_bought', true, 150], 'buying it again charges nothing');
        assert.ok(await maker.none('map_earnings', 600), 'and pays nobody');
        const got = await buyer.map('map_get', { id: G });
        assert.equal(got.t, 'map_data', 'bought: it downloads');
        assert.equal(JSON.parse(zlib.gunzipSync(Buffer.from(got.gz, 'base64'))).name, 'Gold Coast');

        // ---- not enough gold
        const poorBuy = await poor.map('map_buy', { id: G });
        assert.deepEqual([poorBuy.t, poorBuy.code], ['map_error', 'no_gold'], 'without 100 gold the purchase is refused: ' + poorBuy.msg);
        assert.equal(await poor.gold(), 40, 'and the gold is kept');
        assert.equal((await poor.map('map_get', { id: G })).code, 'not_owned', 'and the map is not theirs');

        // ---- the maker sees the sales
        let mine = (await maker.map('maps_list', { mine: true, sort: 'new' })).items;
        assert.deepEqual(mine.map(i => [i.name, i.sales, i.earned]).sort(), [['Gold Coast', 1, 5], ['Silver Lake', 0, 0]], 'the maker sees each map\'s sales and gold');

        // ---- a maker who is offline is paid at their next sign-in, by a game that takes the gold, once
        await maker.close();
        const bought2 = await buyer.map('map_buy', { id: L });
        assert.equal(bought2.profile.profile.gold, 50, 'the second map: 50 gold left');
        maker = await connect('maker-old');
        await maker.register(PM, 'Map Maker', false);
        res.oldGameUnpaid = await maker.none('map_earnings', 1200);
        assert.ok(res.oldGameUnpaid, 'a game too old to take the gold is not paid');
        await maker.close();
        maker = await connect('maker-back');
        await maker.register(PM, 'Map Maker');
        const late = await maker.wait('map_earnings');
        assert.deepEqual([late.gold, late.count, late.names], [5, 1, ['Silver Lake']], 'paid at the next sign-in');
        await maker.close();
        maker = await connect('maker-again');
        await maker.register(PM, 'Map Maker');
        assert.ok(await maker.none('map_earnings', 1200), 'and only once');

        // ---- an admin downloads without buying, uncounted; the Shop tab counts community maps by name
        assert.equal((await boss.map('map_get', { id: L })).t, 'map_data', 'an admin downloads without buying');
        const after = (await buyer.map('maps_list', {})).items.find(i => i.id === L);
        assert.equal(after.downloads, 0, 'an admin\'s look is not a download');
        boss.send({ t: 'admin_shop' });
        const shop = await boss.wait('admin_shop');
        const row = shop.items.find(i => i.kind === 'cmap' && i.id === G), log = shop.log.find(e => e.kind === 'cmap' && e.id === L);
        assert.deepEqual(row && [row.label, row.count, row.gold, row.buyers], ['Gold Coast', 1, 100, 1], 'the Shop tab counts the map by name: ' + JSON.stringify(shop.items));
        assert.deepEqual(log && [log.label, log.cost, log.name], ['Silver Lake', 100, 'Map Buyer'], 'and logs each purchase with the map\'s name');

        // ---- kept across a restart
        // (the file store writes within 1.5 s of a change; a kill on Windows skips the shutdown flush)
        await sleep(2000);
        await stopRelay();
        await startRelay();
        const b2 = await connect('buyer-2'), m2 = await connect('maker-2');
        await b2.register(PB, 'Map Buyer');
        assert.equal((await b2.map('map_get', { id: G })).t, 'map_data', 'after a restart the buyer still owns the map');
        assert.equal(await b2.gold(), 50, 'and has their gold');
        await m2.register(PM, 'Map Maker');
        assert.ok(await m2.none('map_earnings', 1200), 'after a restart the maker is not paid again');
        mine = (await m2.map('maps_list', { mine: true })).items;
        assert.deepEqual(mine.map(i => [i.name, i.sales]).sort(), [['Gold Coast', 1], ['Silver Lake', 1]], 'the sales survive a restart');
    } finally { await stopRelay(); }
    console.log(JSON.stringify(res));
    console.log('verify-map-purchases: OK');
    process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
