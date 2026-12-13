'use strict';
// Daily quests (js/quests.js) over a local relay, two players.
// Picking: three quests a day, easy/medium/hard paying 50/100/150 gold, the same for a player all day and different for
// another; over 400 days none ever asks for something locked (an era not owned, a mission not unlocked, a store mission or
// campaign stage not bought), and once one is unlocked it turns up.
// Doing: a won battle that meets a quest completes it once (its gold paid once), keeps the best score of the day (faster,
// more enemy units destroyed, fewer lost: higher), and a surrender, a loss or the tutorial never counts; a "win on
// several difficulties" quest counts each one. The state survives a reload.
// Leaderboard: scores go to the relay, the menu banner on the left shows the day's top score and the top five with your
// place, Full leaderboard lists them all; the relay keeps three quests a day per player and refuses a score for another
// day. How scores work opens the rules, and the banner names the day's prize. When a day ends while the relay is off, its
// restart pays the day's top player 100 gold (handed to their game when it signs in), once, and nobody else.
// The week: the banner lists Monday to Sunday with each day's winner (today's leader "so far") and who leads the week,
// and last week's champion (seeded here, so a Monday run gives no second prize) is congratulated above it.
// Play opens the battle a quest needs, set up for it. The banner fits a phone screen too.
// Usage: node scripts/verify-daily-quests.js
const H = require('./lib/harness');
const http = require('http'), fs = require('fs'), path = require('path'), assert = require('assert/strict'), { fork } = require('child_process');
const ROOT = path.resolve(__dirname, '..'), OUT = path.join(ROOT, 'output/daily-quests'); fs.mkdirSync(OUT, { recursive: true });
const sleep = ms => new Promise(r => setTimeout(r, ms));
const dataDir = fs.mkdtempSync(path.join(OUT, 'relay-')); let relay, relayPort, relayLog = '';
const harness = path.join(OUT, 'relay.cjs'); fs.writeFileSync(harness, `require(${JSON.stringify(path.join(ROOT, 'server/index.js'))});`);
async function startRelay(port) {
    if(port) relayPort = port;
    else { const probe = http.createServer(); await new Promise(r => probe.listen(0, '127.0.0.1', r)); relayPort = probe.address().port; await new Promise(r => probe.close(r)); }
    relay = fork(harness, [], { cwd: ROOT, env: { ...process.env, PORT: String(relayPort), DATABASE_URL: '', STEAM_PURCHASES_ENABLED: '0', WOD_MIN_MATCH_SECONDS: '0', WOD_DATA_DIR: dataDir }, stdio: ['ignore', 'pipe', 'pipe', 'ipc'] });
    relay.stdout.on('data', b => relayLog += b); relay.stderr.on('data', b => relayLog += b);
    for(let i = 0; i < 100; i++) { try { if((await fetch('http://127.0.0.1:' + relayPort + '/health')).ok) { await sleep(300); return; } } catch(_) {} await sleep(50); }
    throw Error('relay did not start: ' + relayLog);
}
const errors = []; let browser, url;
async function client(name, viewport = { width: 1440, height: 900 }) {
    const context = await browser.newContext({ viewport }); await context.addInitScript(ws => window.WOD_MP_WS_URL = ws, 'ws://127.0.0.1:' + relayPort);
    const page = await context.newPage(); page.on('pageerror', e => errors.push(name + ': ' + e.message));
    await page.goto(url + '/'); await page.waitForFunction(() => typeof wodProgress === 'object' && WodMultiplayer.api.registered && gameState === 'MENU', null, { timeout: 90000 });
    await page.evaluate(name => { wodDismissChangelogPopup(); document.getElementById('mpDisplayName').value = name; wodProgress.profile.mpDisplayName = name; void wodMpRegisterWithServer(); }, name);
    await page.waitForFunction(name => wodProgress.profile.mpDisplayName === name && WodMultiplayer.api.registered && wodQuestsToday(), name, { timeout: 30000 });
    return { context, page, name };
}
const server = H.createStaticServer({ rewrite: (p, b) => p === '/index.html' ? H.injectHead(b, "<script>window.WOD_MP_WS_URL='ws://127.0.0.1:" + relayPort + "';</script>") : undefined });

(async() => {
    await startRelay(); await new Promise(r => server.listen(0, '127.0.0.1', r)); url = 'http://127.0.0.1:' + server.address().port; browser = await H.launchBrowser();
    const res = {};
    try {
        const A = await client('Quest Ada'), B = await client('Quest Bo');
        // ---- picking
        res.pick = await A.page.evaluate(() => {
            const today = wodQuestsToday(), ctx = wodQuestContext();
            const again = wodQuestGenerate(today.day, wodProgress.profile.playerId, ctx), other = wodQuestGenerate(today.day, 'WOD-OTHR-9999', ctx);
            const locked = { eras: [], missions: [] };
            // 400 days with nothing bought and only the first mission open: nothing locked is ever asked for
            const bare = { eras: ['modern'], missions: [{ id: wodMissionCatalog[0].id, name: 'First', store: false }], packStages: [] };
            const seen = new Set(), bad = [];
            for(let d = 0; d < 400; d++) {
                const day = new Date(Date.UTC(2026, 0, 1) + d * 864e5).toISOString().slice(0, 10), qs = wodQuestGenerate(day, 'WOD-TEST-0001', bare);
                if(qs.map(q => q.tier).join() !== '1,2,3' || qs.map(q => q.gold).join() !== '50,100,150' || new Set(qs.map(q => q.key)).size !== 3) bad.push(day + ' shape');
                for(const q of qs) {
                    seen.add(q.key);
                    if(!/^q[123]_[a-z0-9_]{1,44}$/.test(q.id)) bad.push(q.id);
                    if(q.era && q.era !== 'modern') bad.push(day + ' era ' + q.era);
                    if(q.mission && q.mission !== bare.missions[0].id) bad.push(day + ' mission ' + q.mission);
                    if(q.key === 'pack_stage') bad.push(day + ' pack');
                }
            }
            // and with the Napoleonic era and a bought pack's stage, those turn up
            const rich = { eras: ['modern', 'napoleonic'], missions: bare.missions.concat([{ id: 'qa-pack-1', name: 'QA Stage', store: true, packId: 'qa-pack', packName: 'QA Pack' }]), packStages: [{ id: 'qa-pack-1', name: 'QA Stage', store: true, packId: 'qa-pack', packName: 'QA Pack' }] };
            const richSeen = new Set();
            for(let d = 0; d < 400; d++) for(const q of wodQuestGenerate(new Date(Date.UTC(2026, 0, 1) + d * 864e5).toISOString().slice(0, 10), 'WOD-TEST-0001', rich)) { if(q.era) richSeen.add('era:' + q.era); if(q.key === 'pack_stage') richSeen.add('pack'); if(q.mission === 'qa-pack-1') richSeen.add('store-mission'); }
            return { today: today.quests.map(q => ({ id: q.id, tier: q.tier, gold: q.gold, text: wodQuestText(q) })), same: JSON.stringify(again) === JSON.stringify(today.quests),
                differs: JSON.stringify(other) !== JSON.stringify(today.quests), bad: bad.slice(0, 5), keys: [...seen].sort(), rich: [...richSeen].sort(),
                ctxEras: ctx.eras, ctxStore: ctx.missions.filter(m => m.store).length };
        });
        // ---- doing: a fixed set of three, then match ends with chosen numbers
        const endMatch = (page, over) => page.evaluate(over => {
            gameData.mp = null; gameData._campaignRun = null; gameData._selectedMissionEntry = null; gameData.mission = null;
            Object.assign(gameData, { aiDifficulty: 'normal', mapShape: 'island', aiCount: 1, victoryMode: 'domination' }, over.game || {});
            gameData._battleLedger = { id: 'qa-' + Math.random(), seconds: over.seconds, activeSeconds: over.seconds, byOwner: { 1: { unitsDestroyed: over.kills, unitsLost: over.losses, citiesCaptured: over.towns || 0, unitsBuiltLight: over.built || 0 } } };
            gameData._battleLedgerMap = gameData.hexes;
            const gold = gameData.gold; wodQuestsOnMatchEnd(over.outcome || 'victory', over.reason || null);
            const s = wodProgress.dailyQuests;
            return { gold: gameData.gold - gold, done: { ...s.done }, best: { ...s.best }, progress: JSON.parse(JSON.stringify(s.progress)) };
        }, over);
        await A.page.evaluate(() => { const s = wodProgress.dailyQuests;
            s.quests = [{ id: 'q1_normal_normal', key: 'normal', tier: 1, gold: 50, difficulty: 'normal' }, { id: 'q2_kills_12', key: 'kills', tier: 2, gold: 100, n: 12 },
                { id: 'q3_every_diff_easy', key: 'every_diff', tier: 3, gold: 150, set: ['easy', 'normal', 'hard'] }];
            s.done = {}; s.best = {}; s.progress = {}; s.sent = {}; wodQuestsRender(); });
        res.loss = await endMatch(A.page, { outcome: 'defeat', seconds: 600, kills: 20, losses: 2 });
        res.surrender = await endMatch(A.page, { outcome: 'victory', reason: 'surrender', seconds: 600, kills: 20, losses: 2 });
        res.win1 = await endMatch(A.page, { seconds: 900, kills: 8, losses: 4 });   // normal: q1 + every_diff 1/3
        res.win2 = await endMatch(A.page, { seconds: 480, kills: 14, losses: 2 });  // normal again, 14 kills: q1 better, q2 done
        res.win3 = await endMatch(A.page, { seconds: 1200, kills: 5, losses: 9, game: { aiDifficulty: 'easy' } });
        res.win4 = await endMatch(A.page, { seconds: 1000, kills: 6, losses: 6, game: { aiDifficulty: 'hard' } }); // every_diff done
        res.score = await A.page.evaluate(() => [wodQuestScore({ seconds: 900, kills: 8, losses: 4 }), wodQuestScore({ seconds: 480, kills: 14, losses: 2 })]);
        res.tutorial = await A.page.evaluate(() => { wodTutorial = { steps: [], index: 0 }; const g = gameData.gold; wodQuestsOnMatchEnd('victory', null); const out = gameData.gold - g; wodTutorial = null; return out; });
        await sleep(1500);
        // ---- B scores lower on its own quests
        await B.page.evaluate(() => { const s = wodProgress.dailyQuests; s.quests[0] = { id: 'q1_normal_normal', key: 'normal', tier: 1, gold: 50, difficulty: 'normal' }; s.done = {}; s.best = {}; s.sent = {}; });
        await endMatch(B.page, { seconds: 1700, kills: 3, losses: 6 });
        await sleep(1500);
        for(const c of [A, B]) await c.page.evaluate(() => wodQuestsRequestBoard());
        await sleep(1200);
        res.banner = await A.page.evaluate(() => {
            const box = document.getElementById('wodQuests'), r = box.getBoundingClientRect(), menu = document.querySelector('#mainMenu .main-menu-btns').getBoundingClientRect();
            return { quests: [...box.querySelectorAll('.wod-quest')].map(li => ({ text: li.querySelector('.wod-quest-text').textContent, done: li.classList.contains('wod-quest--done') })),
                top: (box.querySelector('.wod-quests-top strong') || {}).textContent, topName: (box.querySelector('.wod-quests-top-name') || {}).textContent,
                rows: [...box.querySelectorAll('.wod-quests-rows li')].map(li => li.textContent), me: (box.querySelector('.wod-quests-me') || {}).textContent,
                week: [...box.querySelectorAll('.wod-quests-week li')].map(li => li.className + ': ' + li.textContent), champ: (box.querySelector('.wod-quests-champ') || {}).textContent || '',
                left: r.left < 40 && r.right <= menu.left, inView: r.bottom <= innerHeight + 1, total: wodProgress.dailyQuests.quests.reduce((n, q) => n + (wodProgress.dailyQuests.best[q.id] || 0), 0) };
        });
        await A.page.screenshot({ path: path.join(OUT, 'menu-banner.png') });
        await A.page.evaluate(() => document.querySelector('#wodQuests [data-quest-board]').click()); await sleep(1200);
        res.full = await A.page.evaluate(() => [...document.querySelectorAll('#wodQuestBoardDlg .wod-quests-rows li')].map(li => li.textContent));
        await A.page.screenshot({ path: path.join(OUT, 'full-board.png') });
        await A.page.evaluate(() => document.querySelector('#wodQuestBoardDlg [data-quest-close]').click());
        // ---- How scores work: the rules in a popup; the prize under the leaderboard's heading
        await A.page.evaluate(() => document.querySelector('#wodQuests [data-quest-help]').click()); await sleep(400);
        await A.page.screenshot({ path: path.join(OUT, 'how-scores-work.png') });
        res.help = await A.page.evaluate(() => {
            const dlg = document.getElementById('wodQuestHelpDlg'), shown = !!dlg && !dlg.classList.contains('hidden') && dlg.getBoundingClientRect().height > 0;
            const rules = dlg ? [...dlg.querySelectorAll('.wod-quests-rules li')].map(li => li.textContent) : [];
            if(dlg) dlg.querySelector('[data-quest-close]').click();
            return { shown, rules, closed: !!dlg && dlg.classList.contains('hidden'), prize: (document.querySelector('#wodQuests .wod-quests-prize:not(.wod-quests-week-prize)') || {}).textContent || '',
                weekPrize: (document.querySelector('#wodQuests .wod-quests-week-prize') || {}).textContent || '',
                fullPrize: (document.querySelector('#wodQuestBoardDlg .wod-quests-prize') || {}).textContent || '', fullRules: document.querySelectorAll('#wodQuestBoardDlg .wod-quests-rules li').length };
        });
        // ---- the relay: three quests a day, today only
        res.relay = await A.page.evaluate(async () => { const d = wodQuestDay();
            WodMultiplayer.sendQuestScore(d, 'q1_extra_one', 9000); WodMultiplayer.sendQuestScore('2001-01-01', 'q1_normal_normal', 40000);
            await new Promise(r => setTimeout(r, 1200)); return { mine: wodQuestBoard.me && wodQuestBoard.me.quests, total: wodQuestBoard.me && wodQuestBoard.me.total }; });
        // ---- the day ends while the relay is off: its restart pays the day's top player (Quest Ada) 100 gold when their game signs in
        await A.context.addInitScript(() => window.addEventListener('wod-mp-QuestPrize', ev => { (window.__questPrizes = window.__questPrizes || []).push(ev.detail); window.__questPrize = ev.detail; setTimeout(() => { window.__questPrizeToast = (document.querySelector('.wod-toast-note') || {}).textContent || ''; }, 0); }));
        res.goldBefore = await A.page.evaluate(() => gameData.gold);
        await sleep(2500); const stopped = new Promise(r => relay.once('exit', r)); relay.kill(); await stopped;
        const dataFile = path.join(dataDir, 'player-profiles.json'), saved = JSON.parse(fs.readFileSync(dataFile, 'utf8'));
        const today = new Date().toISOString().slice(0, 10), yesterday = new Date(Date.now() - 864e5).toISOString().slice(0, 10);
        for(const p of Object.values(saved.profiles)) if(p.dailyQuest && p.dailyQuest.day === today) p.dailyQuest.day = yesterday;
        // (last week's champion: Quest Bo, paid. On a Monday this also keeps the relay from giving Quest Ada the week just ended)
        const dow = (new Date(today + 'T00:00:00Z').getUTCDay() + 6) % 7, lastMonday = new Date(Date.parse(today + 'T00:00:00Z') - (dow + 7) * 864e5).toISOString().slice(0, 10);
        const bo = Object.values(saved.profiles).find(p => p.profile.mpDisplayName === 'Quest Bo');
        bo.questPrizes = [{ day: lastMonday, gold: 100, paid: true, at: Date.now() - 864e5, week: true, wins: 3 }];
        res.monday = dow === 0; res.lastMonday = lastMonday;
        fs.writeFileSync(dataFile, JSON.stringify(saved));
        await startRelay(relayPort);
        // ---- kept over a reload; Play opens the battle set up
        await A.page.reload(); await A.page.waitForFunction(() => typeof wodProgress === 'object' && gameState === 'MENU' && wodQuestsToday() && !window._wodBootBusy && !window._wodMenuBootstrapBusy, null, { timeout: 90000 });
        res.reload = await A.page.evaluate(() => ({ done: Object.keys(wodProgress.dailyQuests.done).sort(), ids: wodProgress.dailyQuests.quests.map(q => q.id) }));
        await A.page.waitForFunction(() => window.__questPrize, null, { timeout: 30000 }).catch(() => {}); await sleep(500);
        await A.page.waitForFunction(() => wodQuestBoard.week && wodQuestBoard.week.champion && document.querySelector('#wodQuests .wod-quests-champ'), null, { timeout: 30000 }).catch(() => {});
        res.week = await A.page.evaluate(() => { const box = document.getElementById('wodQuests');
            return { rows: [...box.querySelectorAll('.wod-quests-week li')].map(li => li.className + ': ' + li.textContent), champ: (box.querySelector('.wod-quests-champ') || {}).textContent || '',
                lead: (box.querySelector('.wod-quests-week-lead') || {}).textContent || '', inView: box.getBoundingClientRect().bottom <= innerHeight + 1,
                mine: (() => { const el = document.createElement('div'); el.innerHTML = wodQuestsWeekHtml({ days: wodQuestBoard.week.days, champion: { name: 'Quest Ada', wins: 1, gold: 100, me: true }, leader: { name: 'Quest Ada', wins: 2, me: true } }); return el.textContent; })() }; });
        await A.page.screenshot({ path: path.join(OUT, 'menu-week.png') });
        res.prize = await A.page.evaluate(() => ({ all: window.__questPrizes || [], detail: window.__questPrize || null, toast: window.__questPrizeToast || '', gold: gameData.gold }));
        res.prizeSaved = Object.values(JSON.parse(fs.readFileSync(dataFile, 'utf8')).profiles).filter(p => (p.questPrizes || []).length).map(p => ({ name: p.profile.mpDisplayName, prizes: p.questPrizes.map(o => [o.day, o.gold, o.paid]) }));
        res.yesterday = yesterday;
        res.play = await A.page.evaluate(async () => {
            const s = wodProgress.dailyQuests; s.quests[2] = { id: 'q3_large_hard', key: 'large_hard', tier: 3, gold: 150 };
            try { wodDismissChangelogPopup(); } catch(_) {}
            await wodQuestGo('q3_large_hard'); await new Promise(r => setTimeout(r, 300));
            return { panel: !document.getElementById('setupPanel').classList.contains('hidden'), diff: document.getElementById('setupAiDifficulty').value, size: document.getElementById('setupMapSize').value, ai: document.getElementById('setupAI').value };
        });
        // ---- a phone
        const P = await client('Quest Cy', { width: 390, height: 844 });
        res.phone = await P.page.evaluate(() => { const box = document.getElementById('wodQuests'), r = box.getBoundingClientRect(); return { fits: r.left >= 0 && r.right <= innerWidth + 1, page: document.documentElement.scrollWidth <= innerWidth, below: r.top > document.querySelector('#mainMenu .main-menu-btns').getBoundingClientRect().bottom - 2 }; });
        await P.page.locator('#wodQuests').scrollIntoViewIfNeeded(); await P.page.screenshot({ path: path.join(OUT, 'phone.png') });
    } finally { if(browser) await browser.close(); relay.kill(); server.close(); }
    console.log(JSON.stringify(res, null, 1));
    const p = res.pick;
    assert.ok(p.today.length === 3 && p.today.map(q => q.gold).join() === '50,100,150', 'three quests, 50/100/150 gold: ' + JSON.stringify(p.today));
    assert.ok(p.same && p.differs, 'the same quests all day for a player, others for another player');
    assert.deepEqual(p.bad, [], 'over 400 days nothing locked is asked for, and every day is easy, medium and hard: ' + JSON.stringify(p.bad));
    assert.ok(p.keys.length >= 12, 'many kinds of quest come up: ' + p.keys);
    assert.deepEqual(p.rich, ['era:modern', 'era:napoleonic', 'pack', 'store-mission'], 'an owned era, a bought mission and a bought pack\'s stage turn up once unlocked');
    assert.ok(p.ctxEras.length === 1 && p.ctxEras[0] === 'modern' && p.ctxStore === 0, 'a new player owns only the modern era and no store missions: ' + JSON.stringify(p));
    assert.ok(res.loss.gold === 0 && !Object.keys(res.loss.done).length, 'a lost battle completes nothing');
    assert.ok(res.surrender.gold === 0 && !Object.keys(res.surrender.done).length, 'nor does a surrender');
    assert.ok(res.win1.gold === 50 && res.win1.done.q1_normal_normal && !res.win1.done.q2_kills_12 && res.win1.progress.q3_every_diff_easy.join() === 'normal', 'a win on Normal completes the Normal quest and counts towards every difficulty: ' + JSON.stringify(res.win1));
    assert.equal(res.win1.best.q1_normal_normal, res.score[0], 'with its score');
    assert.ok(res.win2.gold === 100 && res.win2.best.q1_normal_normal === res.score[1] && res.score[1] > res.score[0] && res.win2.best.q2_kills_12 === res.score[1],
        'a faster win with more kills and fewer losses scores higher and becomes the best; the gold for a quest is paid once: ' + JSON.stringify(res.win2));
    assert.ok(res.win3.gold === 0 && res.win3.progress.q3_every_diff_easy.length === 2 && res.win4.gold === 150 && res.win4.done.q3_every_diff_easy, 'easy, then hard, completes the every-difficulty quest: ' + JSON.stringify([res.win3, res.win4]));
    assert.equal(res.tutorial, 0, 'the tutorial never counts');
    const b = res.banner;
    assert.ok(b.quests.length === 3 && b.quests.every(q => q.done), 'the banner shows the three quests, done: ' + JSON.stringify(b.quests));
    assert.ok(b.top === b.total.toLocaleString('en-US') && b.topName === 'Quest Ada' && b.rows.length === 2 && /Quest Ada/.test(b.rows[0]) && /Quest Bo/.test(b.rows[1]), 'the day\'s top score and the top rows: ' + JSON.stringify(b));
    assert.ok(/#1 of 2/.test(b.me) && b.left && b.inView, 'with your place, on the left of the menu: ' + JSON.stringify(b));
    assert.ok(res.full.length === 2, 'Full leaderboard lists everyone who scored today');
    assert.ok(res.relay.mine && Object.keys(res.relay.mine).length === 3 && !('q1_extra_one' in res.relay.mine) && res.relay.total === b.total, 'the relay keeps three quests a day and no score for another day: ' + JSON.stringify(res.relay));
    assert.deepEqual(res.reload.done, ['q1_normal_normal', 'q2_kills_12', 'q3_every_diff_easy'], 'kept over a reload');
    assert.ok(res.help.shown && res.help.closed && res.help.rules.length === 9 && /enemy unit you destroy adds 50/.test(res.help.rules.join(' ')) && /wins 100 gold/.test(res.help.rules[7]) && /Monday to Sunday.*most days wins another 100 gold/.test(res.help.rules[8]), 'How scores work opens the rules in a popup: ' + JSON.stringify(res.help));
    assert.ok(/when the day ends wins 100 gold/.test(res.help.prize) && /Most days on top by Sunday wins 100 gold/.test(res.help.weekPrize) && /wins 100 gold/.test(res.help.fullPrize) && res.help.fullRules === 9, 'the banner and the full leaderboard name the day\'s prize, and the full leaderboard lists the rules: ' + JSON.stringify(res.help));
    const wk = res.banner.week, todayRow = wk.find(r => /^today/.test(r));
    assert.ok(wk.length === 7 && todayRow && /Quest Ada/.test(todayRow) && /so far/.test(todayRow) && /^today me/.test(todayRow) && !res.banner.champ, 'the banner lists the week, today\'s leader so far, and no champion before any week has ended: ' + JSON.stringify(res.banner));
    const yRow = res.week.rows.find(r => /^done/.test(r) && /Quest Ada/.test(r));
    assert.ok(res.week.rows.length === 7 && /Congratulations to Quest Bo!/.test(res.week.champ) && /top score on 3 days\. They won 100 gold/.test(res.week.champ) && res.week.inView, 'last week\'s champion is congratulated above the week: ' + JSON.stringify(res.week));
    if(res.monday) assert.ok(!yRow && !res.week.lead, 'on a Monday the week starts empty: ' + JSON.stringify(res.week));
    else assert.ok(yRow && /me/.test(yRow) && res.week.lead === 'You lead with 1 day', 'yesterday\'s winner is on the week, leading it: ' + JSON.stringify(res.week));
    assert.ok(/Congratulations, you are last week's champion!/.test(res.week.mine) && /top score on 1 day and won 100 gold/.test(res.week.mine) && /You lead with 2 days/.test(res.week.mine), 'the champion\'s own banner: ' + res.week.mine);
    assert.ok(res.prize.all.length === 1 && !res.prize.all[0].week, 'only the day\'s prize is paid, the week was won already: ' + JSON.stringify(res.prize.all));
    assert.ok(res.prize.detail && res.prize.detail.gold === 100 && res.prize.detail.count === 1 && res.prize.gold === res.goldBefore + 100, 'the day\'s top player is paid 100 gold when their game signs in: ' + JSON.stringify([res.goldBefore, res.prize]));
    assert.ok(/top of the daily quest leaderboard\. You won 100 gold/.test(res.prize.toast), 'and told so: ' + res.prize.toast);
    assert.deepEqual(res.prizeSaved, [{ name: 'Quest Ada', prizes: [[res.yesterday, 100, true]] }, { name: 'Quest Bo', prizes: [[res.lastMonday, 100, true]] }], 'only the top player wins, once, and the relay keeps it as paid (and last week\'s champion)');
    assert.deepEqual(res.play, { panel: true, diff: 'hard', size: '80', ai: '3' }, 'Play opens the battle set up for the quest');
    assert.ok(res.phone.fits && res.phone.page && res.phone.below, 'on a phone the banner sits under the menu and fits: ' + JSON.stringify(res.phone));
    assert.equal(errors.length, 0, errors.join('\n'));
    console.log('verify-daily-quests: OK');
    process.exit(0);
})().catch(e => { console.error(e); console.log(relayLog.slice(-800)); try { relay.kill(); } catch(_) {} process.exit(1); });
