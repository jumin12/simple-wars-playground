'use strict';
// A destroyed unit falls where it stood (js/world.js wodEmitUnitFall / wodDrawUnitFall) instead of vanishing:
//   - a unit killed in a fight leaves a 'fall' effect at its drawn position that lasts WOD_UNIT_FALL_SECONDS and is drawn
//     (flash, the counter tipping over and fading, smoke), then ends
//   - a disbanded unit, a convoy that arrived and a convoy that gave up its road leave none; a convoy shot to pieces does
//   - under fog an enemy falls unseen unless its cell is in sight; your own units always fall where you can see
//   - the host's snapshot carries the falls (unitFalls) and a guest draws each one once
//   - one of yours gives a red banner ("Your 10th Infantry was destroyed."), clicked to go there; losses while it shows are
//     counted into the next ("3 of your units were destroyed."); enemy losses and convoys give none
// A filmstrip of a fall goes to output/unit-falls.
// Usage: node scripts/verify-unit-falls.js
const assert = require('assert/strict');
const path = require('path');
const H = require('./lib/harness');
const OUT = H.outDir('unit-falls');

(async () => {
    const server = await H.startServer();
    const browser = await H.launchBrowser();
    try {
        const page = await (await browser.newContext({ viewport: { width: 1280, height: 800 } })).newPage();
        const errors = H.collectErrors(page);
        await H.gotoAutostart(page, server.url);
        const r = await page.evaluate(() => {
            setGameSpeed(0, true);
            window.checkCampaignEndConditions = () => {};
            gameData.fogOfWar = false;
            const me = wodLocalPlayerOwner(), foe = gameData.entities.find(u => u.owner > 0 && wodIsHostileOwner(u.owner, me)).owner;
            const clear = h => getHexesInRadius(h.q, h.r, 3).every(c => { const x = wodHexAt(c.q, c.r); return x && isClaimableLand(x) && canUnitEnterHex({ type: 'light' }, x); })
                && gameData.entities.every(u => Math.hypot(u.x - h.x, u.y - h.y) > 300);
            const land = gameData.hexList.find(clear);
            const make = (type, owner, x, y) => { const u = createUnitAt(type, x, y, owner); u.x = u._drawX = x; u.y = u._drawY = y; u.spawnFx = 0; u.target = null; u.path = null; return u; };
            const falls = () => (gameData._combatFx || []).filter(f => f.kind === 'fall');
            const step = s => { for(let i = 0; i < Math.round(s / 0.05); i++) update(0.05); };
            const out = {};
            wodCombatFxClear();
            // a unit killed in a fight
            const u = make('light', me, land.x, land.y);
            applyDamage(u, u.hp, foe);
            step(0.05);
            const f = falls().find(x => x.unit === u);
            out.killed = { gone: !gameData.entities.includes(u), fall: !!f, at: f ? Math.hypot(f.x - land.x, f.y - land.y) : null, life: f && +f.life.toFixed(2), max: f && f.maxLife };
            // drawn at every stage of its life
            out.drawn = [0.02, 0.15, 0.4, 0.7, 0.95].map(t => { f.life = f.maxLife * (1 - t); return wodDrawUnitFall(ctx, f, false); });
            f.life = f.maxLife;
            step(WOD_UNIT_FALL_SECONDS + 0.1);
            out.ended = !falls().includes(f);
            // left by none of these
            wodCombatFxClear();
            const d = make('light', me, land.x + 40, land.y);
            out.disbanded = wodDisbandUnit(d);
            step(0.05);
            const c1 = make('convoy', me, land.x - 40, land.y); c1._convoyDelivered = true; c1.hp = 0;
            const c2 = make('convoy', me, land.x - 80, land.y); c2.hp = 0;
            step(0.05);
            out.none = { count: falls().length, gone: [d, c1, c2].every(x => !gameData.entities.includes(x)) };
            // a convoy shot to pieces does fall
            const c3 = make('convoy', me, land.x - 120, land.y);
            applyDamage(c3, c3.hp, foe);
            step(0.05);
            out.convoyShot = falls().some(x => x.unit === c3);
            // fog: an enemy falls unseen unless its cell is in sight; your own always shows
            wodCombatFxClear();
            const e = make('light', foe, land.x, land.y + 60), o = make('light', me, land.x, land.y - 60);
            applyDamage(e, e.hp, me); applyDamage(o, o.hp, foe);
            step(0.05);
            const fe = falls().find(x => x.unit === e), fo = falls().find(x => x.unit === o);
            gameData.fogOfWar = true;
            const fogOn = wodFogActive(), seen = gameData._fogVisible;
            gameData._fogVisible = new Set();
            out.fog = { fogOn, enemyHidden: wodDrawUnitFall(ctx, fe, false), ownHidden: wodDrawUnitFall(ctx, fo, false) };
            gameData._fogVisible = new Set([getHexKey(getNearestHexToPoint(fe.x, fe.y))]);
            out.fog.enemyInSight = wodDrawUnitFall(ctx, fe, false);
            gameData._fogVisible = seen; gameData.fogOfWar = false;
            // a guest: the host's snapshot field, applied twice, draws one fall
            const net = falls().map(wodUnitFallForNet);
            wodCombatFxClear(); gameData._unitFallSeen = new Set();
            wodApplyUnitFalls(JSON.parse(JSON.stringify(net)));
            wodApplyUnitFalls(JSON.parse(JSON.stringify(net)));
            const g = falls();
            out.guest = { sent: net.length, made: g.length, types: g.map(x => x.unit.type + ':' + x.unit.owner).sort(),
                drawn: g.every(x => wodDrawUnitFall(ctx, x, false)) };
            window.__land = land;
            return out;
        });
        console.log(JSON.stringify(r, null, 1));
        assert(r.killed.gone && r.killed.fall, 'a unit killed in a fight leaves a fall: ' + JSON.stringify(r.killed));
        assert(r.killed.at < 1 && r.killed.max === 1.6 && r.killed.life > 1.5, 'the fall is where it stood and lasts 1.6 s: ' + JSON.stringify(r.killed));
        assert(r.drawn.every(Boolean), 'drawn at every stage: ' + r.drawn);
        assert(r.ended, 'the fall ends');
        assert(r.disbanded && r.none.gone && r.none.count === 0, 'no fall for a disbanded unit or a convoy that arrived or gave up: ' + JSON.stringify(r.none));
        assert(r.convoyShot, 'a convoy shot to pieces falls');
        assert(r.fog.fogOn && r.fog.enemyHidden === false && r.fog.ownHidden === true && r.fog.enemyInSight === true, 'fog: ' + JSON.stringify(r.fog));
        assert(r.guest.sent === 2 && r.guest.made === 2 && r.guest.drawn, 'a guest draws each fall once: ' + JSON.stringify(r.guest));

        // a banner when one of yours is destroyed (js/ui.js wodNoteUnitLost / wodFlushUnitLossBanner): one loss names the
        // unit; losses while it shows are counted into the next one; enemy losses and convoys give none; a click goes there
        const note = () => page.evaluate(() => { const e = document.querySelector('#wodToastStack .wod-toast-note'); return e && wodBanners.cur ? { txt: e.textContent.trim(), tone: e.dataset.tone, link: e.classList.contains('is-link') } : null; });
        const waitNote = async (not) => { for(let i = 0; i < 40; i++) { const n = await note(); if(n && n.txt !== not) return n; await page.waitForTimeout(100); } return null; };
        const kill = (list) => page.evaluate((list) => {
            const me = wodLocalPlayerOwner(), foe = gameData.entities.find(u => u.owner > 0 && wodIsHostileOwner(u.owner, me)).owner, land = window.__land, names = [];
            for(const [type, mine, dx, dy] of list) {
                const u = createUnitAt(type, land.x + dx, land.y + dy, mine ? me : foe); u.x = u._drawX = land.x + dx; u.y = u._drawY = land.y + dy; u.spawnFx = 0;
                names.push(u.name); applyDamage(u, u.hp, mine ? foe : me);
            }
            update(0.05);
            return names;
        }, list);
        await page.evaluate(() => { wodClearBanners(); Object.assign(wodUnitLoss, { n: 0, at: null, msg: '' }); });
        const ban = {};
        ban.name = (await kill([['light', true, 0, 0]]))[0];
        ban.one = await waitNote();
        await kill([['light', true, 40, 0], ['heavy', true, 80, 0], ['light', true, 120, 40], ['light', false, 0, 80], ['convoy', true, -40, 0]]);
        await page.waitForTimeout(1500);
        ban.held = { note: await note(), waiting: await page.evaluate(() => wodUnitLoss.n) };
        await page.evaluate(() => { gameData.camera.x += 1500; gameData.camera.y += 900; });
        await page.locator('#wodToastStack .wod-toast-note').click();
        ban.centred = await page.evaluate(() => { const z = gameData.camera.zoom || 1, l = window.__land; return Math.hypot(gameData.camera.x + canvas.clientWidth / 2 - l.x * z, gameData.camera.y + canvas.clientHeight / 2 - l.y * z) < 2 && !!wodBanners.mark; });
        ban.next = await waitNote(ban.one && ban.one.txt);
        ban.nextAt = await page.evaluate(() => { const a = wodBanners.cur && wodBanners.cur.item.at, l = window.__land; return a && Math.round(Math.min(...[[40, 0], [80, 0], [120, 40]].map(([dx, dy]) => Math.hypot(a.x - l.x - dx, a.y - l.y - dy)))); });
        await page.evaluate(() => { wodClearBanners(); Object.assign(wodUnitLoss, { n: 0, at: null, msg: '' }); });
        await kill([['light', false, 0, 0], ['heavy', false, 40, 0]]);
        await page.waitForTimeout(1500);
        ban.enemyOnly = await note();
        console.log(JSON.stringify(ban));
        assert(ban.name && ban.one && ban.one.txt === 'Your ' + ban.name + ' was destroyed.' && ban.one.tone === 'warning' && ban.one.link, 'one loss: a red banner naming the unit, clickable: ' + JSON.stringify(ban.one));
        assert(ban.held.note && ban.held.note.txt === ban.one.txt && ban.held.waiting === 3, 'losses while it shows wait for the next banner (enemy and convoy not counted): ' + JSON.stringify(ban.held));
        assert(ban.centred, 'clicking the banner centres the camera where the unit fell');
        assert(ban.next && ban.next.txt === '3 of your units were destroyed.' && ban.nextAt === 0, 'then one banner for the three, pointing at one of them: ' + JSON.stringify(ban.next) + ' at ' + ban.nextAt);
        assert(ban.enemyOnly === null, 'no banner for enemy losses: ' + JSON.stringify(ban.enemyOnly));
        await page.evaluate(() => { wodClearBanners(); Object.assign(wodUnitLoss, { n: 0, at: null, msg: '' }); });

        // a filmstrip of one fall, at twice the size
        const strip = await page.evaluate(async () => {
            const me = wodLocalPlayerOwner(), foe = gameData.entities.find(u => u.owner > 0 && wodIsHostileOwner(u.owner, me)).owner, land = window.__land;
            UI.mainMenu.classList.add('hidden'); UI.panels.forEach(p => p.classList.add('hidden'));
            wodCombatFxClear();
            const z = gameData.camera.zoom = 2.2; gameData.camera.x = land.x * z - canvas.clientWidth / 2; gameData.camera.y = land.y * z - canvas.clientHeight / 2;
            const u = createUnitAt('light', land.x, land.y, me); u.x = u._drawX = land.x; u.y = u._drawY = land.y; u.spawnFx = 0;
            applyDamage(u, u.hp, foe); update(0.05);
            const f = gameData._combatFx.find(x => x.kind === 'fall' && x.unit === u);
            const ts = [0, 0.05, 0.1, 0.18, 0.3, 0.45, 0.6, 0.75, 0.9], W = 110, k = canvas.width / canvas.clientWidth;
            const c = document.createElement('canvas'); c.width = W * 2 * ts.length; c.height = W * 2; const g = c.getContext('2d');
            const raf = () => new Promise(res => requestAnimationFrame(() => requestAnimationFrame(res)));
            for(let i = 0; i < ts.length; i++) {
                f.life = f.maxLife * (1 - ts[i]); await raf();
                const sx = (f.x * z - gameData.camera.x) * k, sy = (f.y * z - gameData.camera.y) * k;
                g.drawImage(canvas, sx - W / 2 * k, sy - W / 2 * k, W * k, W * k, i * W * 2, 0, W * 2, W * 2);
            }
            return c.toDataURL('image/png');
        });
        require('fs').writeFileSync(path.join(OUT, 'fall.png'), Buffer.from(strip.split(',')[1], 'base64'));
        assert.deepEqual(errors.pageErrors, [], 'no page errors');
        console.log('unit falls OK; filmstrip in ' + path.join(OUT, 'fall.png'));
    } finally {
        await browser.close();
        await server.close();
    }
})().catch(e => { console.error(e); process.exitCode = 1; });
