'use strict';
// Faction colours. The eight colours players and AI seats pick from are far apart (CIEDE2000 at least 20 between any two
// for normal vision), and with Settings > Accessibility > Colour-blind colours on, the map draws each faction in its
// colour-blind counterpart, a set that stays apart under simulated protanopia, deuteranopia and tritanopia (Machado 2009,
// full severity). The setting changes only what this player sees (a faction keeps its colour), redraws the map, the lobby
// swatches and the shop previews, and is remembered after a reload.
// Usage: node scripts/verify-color-blind.js
const H = require('./lib/harness');
const fs = require('fs'), path = require('path'), assert = require('assert/strict'), vm = require('vm');
const ROOT = path.resolve(__dirname, '..'), OUT = path.join(ROOT, 'output/color-blind'); fs.mkdirSync(OUT, { recursive: true });

// ---- colour science (sRGB -> CIELAB, CIEDE2000; Machado 2009 colour-blindness simulation, severity 1)
const hex2rgb = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255);
const lin = c => c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4), unlin = c => c <= 0.0031308 ? 12.92 * c : 1.055 * Math.pow(c, 1 / 2.4) - 0.055;
const M = { prot: [[0.152286, 1.052583, -0.204868], [0.114503, 0.786281, 0.099216], [-0.003882, -0.048116, 1.051998]],
    deut: [[0.367322, 0.860646, -0.227968], [0.280085, 0.672501, 0.047413], [-0.011820, 0.042940, 0.968881]],
    trit: [[1.255528, -0.076749, -0.178779], [-0.078411, 0.930809, 0.147602], [0.004733, 0.691367, 0.303900]] };
const sim = (rgb, k) => { if(!k) return rgb; const l = rgb.map(lin); return M[k].map(r => unlin(Math.min(1, Math.max(0, r[0] * l[0] + r[1] * l[1] + r[2] * l[2])))); };
function lab(rgb) {
    const [r, g, b] = rgb.map(lin), f = t => t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116;
    const x = f((r * 0.4124 + g * 0.3576 + b * 0.1805) / 0.95047), y = f(r * 0.2126 + g * 0.7152 + b * 0.0722), z = f((r * 0.0193 + g * 0.1192 + b * 0.9505) / 1.08883);
    return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
}
function de00([L1, a1, b1], [L2, a2, b2]) {
    const rad = Math.PI / 180, C1 = Math.hypot(a1, b1), C2 = Math.hypot(a2, b2), Cb = (C1 + C2) / 2, G = 0.5 * (1 - Math.sqrt(Cb ** 7 / (Cb ** 7 + 25 ** 7)));
    const a1p = (1 + G) * a1, a2p = (1 + G) * a2, C1p = Math.hypot(a1p, b1), C2p = Math.hypot(a2p, b2);
    const hue = (b, a) => { const v = Math.atan2(b, a) / rad; return v < 0 ? v + 360 : v; }, h1p = hue(b1, a1p), h2p = hue(b2, a2p);
    const dLp = L2 - L1, dCp = C2p - C1p; let dhp = h2p - h1p;
    if(C1p * C2p === 0) dhp = 0; else if(dhp > 180) dhp -= 360; else if(dhp < -180) dhp += 360;
    const dHp = 2 * Math.sqrt(C1p * C2p) * Math.sin(dhp * rad / 2), Lbp = (L1 + L2) / 2, Cbp = (C1p + C2p) / 2;
    let hbp = h1p + h2p; if(C1p * C2p !== 0) { if(Math.abs(h1p - h2p) > 180) hbp += h1p + h2p < 360 ? 360 : -360; hbp /= 2; }
    const T = 1 - 0.17 * Math.cos((hbp - 30) * rad) + 0.24 * Math.cos(2 * hbp * rad) + 0.32 * Math.cos((3 * hbp + 6) * rad) - 0.20 * Math.cos((4 * hbp - 63) * rad);
    const dth = 30 * Math.exp(-(((hbp - 275) / 25) ** 2)), RC = 2 * Math.sqrt(Cbp ** 7 / (Cbp ** 7 + 25 ** 7));
    const SL = 1 + 0.015 * (Lbp - 50) ** 2 / Math.sqrt(20 + (Lbp - 50) ** 2), SC = 1 + 0.045 * Cbp, SH = 1 + 0.015 * Cbp * T, RT = -Math.sin(2 * dth * rad) * RC;
    return Math.sqrt((dLp / SL) ** 2 + (dCp / SC) ** 2 + (dHp / SH) ** 2 + RT * (dCp / SC) * (dHp / SH));
}
const closest = (cols, k) => { let m = Infinity, pair = ''; for(let i = 0; i < cols.length; i++) for(let j = i + 1; j < cols.length; j++) { const d = de00(lab(sim(hex2rgb(cols[i]), k)), lab(sim(hex2rgb(cols[j]), k))); if(d < m) { m = d; pair = cols[i] + '/' + cols[j]; } } return { d: +m.toFixed(1), pair }; };

// ---- the palettes, read from the game's own code
const core = fs.readFileSync(path.join(ROOT, 'js/core.js'), 'utf8');
const ctx = vm.createContext({});
vm.runInContext(core.match(/const WOD_MP_LOBBY_PALETTE = \[[\s\S]*?\];/)[0] + core.match(/const WOD_CVD_FACTION_COLORS = \{[\s\S]*?\};/)[0] +
    ';this.P = WOD_MP_LOBBY_PALETTE; this.C = WOD_CVD_FACTION_COLORS;', ctx);
const palette = ctx.P.map(p => p[0]), cvd = palette.map(h => ctx.C[h]);
const res = { normal: closest(palette, null), cvd: Object.fromEntries(['prot', 'deut', 'trit'].map(k => [k, closest(cvd, k)])), plainUnderCvd: Object.fromEntries(['prot', 'deut', 'trit'].map(k => [k, closest(palette, k)])) };

const server = H.createStaticServer();
(async() => {
    await new Promise(r => server.listen(0, '127.0.0.1', r)); const browser = await H.launchBrowser(), errors = [];
    try {
        const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
        await context.routeWebSocket(/.*/, socket => { socket.onMessage(() => {}); socket.send(JSON.stringify({ t: 'welcome', online: 1, lobbies: [] })); });
        const page = await context.newPage(); page.on('pageerror', e => errors.push(e.message));
        const url = 'http://127.0.0.1:' + server.address().port + '/?autostart=1';
        await page.goto(url);
        await page.waitForFunction(() => gameState === 'PLAYING' && gameData._matchReadyForEndChecks && !window._wodBootBusy, null, { timeout: 180000 });
        await page.evaluate(() => { setGameSpeed(0, true); try { wodDismissChangelogPopup(); } catch(_) {} gameData.layers.territory = true; });
        res.off = await page.evaluate(() => ({ on: !!gameData.uiSettings.colorBlind, owners: [1, 2].map(o => [factionColors[o], wodFactionColor(o)]) }));
        await page.screenshot({ path: path.join(OUT, 'normal.png') });
        // the Settings checkbox turns it on (the pause menu's settings section has one too)
        await page.evaluate(() => { const box = document.getElementById('optColorBlind'); box.checked = true; box.dispatchEvent(new Event('change', { bubbles: true })); });
        await page.waitForTimeout(600);
        res.on = await page.evaluate(() => ({ on: !!gameData.uiSettings.colorBlind, owners: [1, 2].map(o => [factionColors[o], wodFactionColor(o)]),
            synced: [...document.querySelectorAll('.opt-color-blind-sync')].every(b => b.checked), shown: wodShowColor('#ec2922'), offPalette: wodShowColor('#e74c3c') }));
        await page.screenshot({ path: path.join(OUT, 'colour-blind.png') });
        // remembered after a reload
        await page.goto(url);
        await page.waitForFunction(() => gameState === 'PLAYING' && gameData._matchReadyForEndChecks && !window._wodBootBusy, null, { timeout: 180000 });
        res.reloaded = await page.evaluate(() => ({ on: !!gameData.uiSettings.colorBlind, checked: document.getElementById('optColorBlind').checked }));
        // and off again: the faction colours themselves never changed
        await page.evaluate(() => { const box = document.getElementById('optColorBlind'); box.checked = false; box.dispatchEvent(new Event('change', { bubbles: true })); });
        res.offAgain = await page.evaluate(() => ({ on: !!gameData.uiSettings.colorBlind, owners: [1, 2].map(o => [factionColors[o], wodFactionColor(o)]) }));
    } finally { await browser.close(); server.close(); }
    console.log(JSON.stringify(res, null, 1));
    assert.equal(new Set(palette).size, 8, 'eight colours');
    assert.ok(res.normal.d >= 20, 'the eight faction colours are far apart for normal vision: ' + JSON.stringify(res.normal));
    for(const [k, v] of Object.entries(res.cvd)) assert.ok(v.d >= 15, 'the colour-blind set stays apart under ' + k + ': ' + JSON.stringify(v));
    assert.ok(Object.keys(res.cvd).every(k => res.cvd[k].d > res.plainUnderCvd[k].d), 'and further apart than the normal set is for colour-blind players');
    assert.ok(!res.off.on && res.off.owners.every(([raw, shown]) => raw === shown), 'off by default: factions drawn in their own colours');
    assert.ok(res.on.on && res.on.synced && res.on.owners.every(([raw, shown]) => shown === ctx.C[String(raw).toLowerCase()]), 'on: each faction is drawn in its counterpart: ' + JSON.stringify(res.on));
    assert.equal(res.on.shown, ctx.C['#ec2922']);
    assert.ok(Object.values(ctx.C).includes(res.on.offPalette), 'a colour from outside the palette takes the counterpart of the nearest palette colour');
    assert.ok(res.reloaded.on && res.reloaded.checked, 'remembered after a reload');
    assert.ok(!res.offAgain.on && res.offAgain.owners.every(([raw, shown]) => raw === shown), 'and off again');
    assert.deepEqual(res.offAgain.owners.map(o => o[0]), res.off.owners.map(o => o[0]), 'the faction colours themselves never change');
    assert.equal(errors.length, 0, errors.join('\n'));
    console.log('verify-color-blind: OK');
    process.exit(0);
})().catch(e => { console.error(e); console.log(JSON.stringify(res)); server.close(); process.exit(1); });
