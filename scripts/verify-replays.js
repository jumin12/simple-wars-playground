'use strict';
// Battle log and replays (js/replay.js, js/profile.js). A skirmish is recorded while it is played; surrendering puts it in
// the battle log with its replay (gzip in IndexedDB); the profile card lists it with a Replay button; the replay plays in
// the watcher's view with its own bar (no spectator bar), seeks, changes speed, pauses, and Exit goes back to the menu
// with the card open and nothing of the replay left behind. Only the last five battles and their replays are kept. A
// match quit within its first half minute is not logged. Screenshots go to output/replays.
// Usage: node scripts/verify-replays.js
const H = require('./lib/harness');
const fs = require('fs'), path = require('path'), assert = require('assert/strict');
const OUT = path.join(path.resolve(__dirname, '..'), 'output/replays'); fs.mkdirSync(OUT, { recursive: true });
const onMenu = page => page.waitForFunction(() => gameState === 'MENU' && !document.getElementById('mainMenu').classList.contains('hidden'), null, { timeout: 60000 });

(async () => {
    const { url, close } = await H.startServer();
    const browser = await H.launchBrowser();
    const res = {};
    try {
        const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
        const errs = H.collectErrors(page);
        // a battle of about two minutes, recorded as it is played
        await H.gotoAutostart(page, url);
        for(let i = 0; i < 40; i++) { await H.stepGame(page, 3); await page.waitForTimeout(130); }
        res.rec = await page.evaluate(() => wodReplay.rec && { frames: wodReplay.rec.lines.length, lastT: Math.round(wodReplay.rec.lastT) });
        await page.evaluate(() => confirmSurrender());
        await page.waitForTimeout(500);
        await page.evaluate(() => dismissCampaignSummaryToMenu());
        await onMenu(page);
        await page.waitForFunction(async () => { const l = wodBattleLogList(); return l.length && await wodReplayHas(l[0].id); }, null, { timeout: 20000 });
        res.log = await page.evaluate(() => wodBattleLogList().map(b => ({ mode: b.mode, result: b.result, seconds: b.seconds, players: b.players.length, replay: b.replay })));
        res.stored = await page.evaluate(async () => { const r = await wodReplayStore('readonly', s => s.get(wodBattleLogList()[0].id)); return { start: r.start.size, frames: r.frames.size, type: r.frames.type }; });
        // the card, and the replay
        await page.evaluate(() => wodProfileOpenSelf());
        await page.waitForSelector('#wodProfileDlg:not(.hidden) .wod-profile-replay:not([disabled])', { timeout: 15000 });
        await page.screenshot({ path: path.join(OUT, 'card.png') });
        await page.click('#wodProfileDlg .wod-profile-replay');
        await page.waitForSelector('#wodReplayBar:not(.hidden)', { timeout: 60000 });
        await page.waitForTimeout(1500);
        res.playing = await page.evaluate(() => ({ state: gameState, units: gameData.entities.length, t: wodReplay.play.time, end: wodReplay.play.end, card: !document.getElementById('wodProfileDlg').classList.contains('hidden'),
            spectatorBar: getComputedStyle(document.getElementById('wodSpectatorBar')).display, replaying: document.body.classList.contains('wod-replaying') }));
        await page.screenshot({ path: path.join(OUT, 'replay-start.png') });
        await page.click('[data-replay-speed="4"]');
        await page.evaluate(() => wodReplaySeek(wodReplay.play.end * 0.6));
        await page.waitForTimeout(1500);
        res.seek = await page.evaluate(() => ({ t: wodReplay.play.time, end: wodReplay.play.end, speed: wodReplay.play.speed, units: gameData.entities.length, label: document.querySelector('.wod-replay-time').textContent }));
        await page.screenshot({ path: path.join(OUT, 'replay-mid.png') });
        await page.click('.wod-replay-play');
        const t1 = await page.evaluate(() => wodReplay.play.time); await page.waitForTimeout(700);
        res.paused = t1 === await page.evaluate(() => wodReplay.play.time);
        await page.click('.wod-replay-back');
        res.back = await page.evaluate(t => Math.round(t - wodReplay.play.time), t1);
        await page.click('.wod-replay-exit');
        await onMenu(page);
        await page.waitForTimeout(400);
        res.exit = await page.evaluate(() => ({ mp: gameData.mp, replaying: document.body.classList.contains('wod-replaying'), bar: document.getElementById('wodReplayBar').classList.contains('hidden'),
            card: !document.getElementById('wodProfileDlg').classList.contains('hidden'), play: wodReplay.play }));
        // only five are kept: six more battles (made up, with replays) push the oldest out
        res.keep = await page.evaluate(async () => {
            const first = wodBattleLogList()[0].id;
            for(let i = 0; i < 5; i++) {
                const id = 'bfake' + i, summary = { id, at: Date.now() + i, mode: 'skirmish', result: 'win', title: 'Skirmish', era: 'modern', seconds: 60, kills: 1, losses: 0, towns: 0, players: [], replay: true };
                wodBattleLogSave([summary, ...wodBattleLogList()].slice(0, WOD_REPLAY_KEEP));
                await wodReplayStore('readwrite', s => s.put({ id, v: 1, summary, start: new Blob(['{}']), frames: new Blob(['']) }));
            }
            const ids = wodBattleLogList().map(b => b.id);
            return { count: ids.length, firstKept: ids.includes(first) };
        });
        // a quick quit is not logged
        await H.gotoAutostart(page, url);
        await H.stepGame(page, 6); await page.waitForTimeout(400);
        const before = await page.evaluate(() => wodBattleLogList().map(b => b.id).join());
        await page.evaluate(() => returnToMenu());
        await page.waitForTimeout(800);
        res.quickQuit = before === await page.evaluate(() => wodBattleLogList().map(b => b.id).join());
        res.errors = errs.all();
    } finally { await browser.close(); await close(); }
    console.log(JSON.stringify(res, null, 1));
    assert.ok(res.rec && res.rec.frames > 20 && res.rec.lastT > 100, 'the battle is recorded');
    assert.ok(res.log.length === 1 && res.log[0].mode === 'skirmish' && res.log[0].result === 'loss' && res.log[0].seconds > 100 && res.log[0].players === 2 && res.log[0].replay, 'the log has it');
    assert.ok(res.stored.start > 1000 && res.stored.frames > 1000 && res.stored.type === 'application/gzip', 'its replay is stored, compressed');
    assert.ok(res.playing.state === 'PLAYING' && res.playing.units > 5 && !res.playing.card && res.playing.spectatorBar === 'none' && res.playing.replaying, 'the replay plays: ' + JSON.stringify(res.playing));
    assert.ok(res.seek.t > res.seek.end * 0.55 && res.seek.speed === 4 && res.seek.units > 5, 'seek and speed: ' + JSON.stringify(res.seek));
    assert.ok(res.paused && res.back >= 14, 'pause, and back 15 s');
    assert.ok(res.exit.mp === null && !res.exit.replaying && res.exit.bar && res.exit.card && res.exit.play === null, 'Exit cleans up and reopens the card');
    assert.ok(res.keep.count === 5 && !res.keep.firstKept, 'five kept');
    assert.ok(res.quickQuit, 'a quick quit is not logged');
    assert.deepEqual(res.errors, [], 'no page errors');
    console.log('verify-replays: OK');
})().catch(e => { console.error(e); process.exit(1); });
