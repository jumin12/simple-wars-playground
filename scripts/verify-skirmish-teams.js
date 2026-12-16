'use strict';
// Team games in skirmish, the starting money slider and the resource key on the preview (2026-12-15, v18.1).
//  - setup: Players > Game mode is Free for all by default; Teams needs two AI or more (one AI: Teams is off); with three
//    AI, Teams starts as you and AI 1 against AI 2 and AI 3, the roster marks each side's team and your teammate, the
//    map summary says "Teams 2 v 2", a team button moves a side (you alone: 1 v 3) and the last side on a team can't move;
//  - the balanced preview puts your teammate next to you, and the preview shows every deposit with its key;
//  - Starting money, manpower and bricks are sliders with five steps each, the middle one by default ($10,000, 5,000
//    and 600); each notch sits right under the thumb's centre at its step;
//  - the match: the teams are its alliances, a "Team game" banner names your teammate, every side starts with the
//    money, manpower and bricks the sliders chose, the AI teammate does not attack you over a minute of play, and when your teammate takes
//    the last enemy town you win; a free for all match has no alliances.
const H = require('./lib/harness');
const assert = require('assert/strict');
const path = require('path'), fs = require('fs');
const OUT = path.join(__dirname, '..', 'output', 'skirmish-teams'); fs.mkdirSync(OUT, { recursive: true });
const server = H.createStaticServer({});
(async () => {
    await new Promise(r => server.listen(0, '127.0.0.1', r));
    const browser = await H.launchBrowser(), page = await (await browser.newContext({ viewport: { width: 1280, height: 800 } })).newPage(), errors = [];
    page.on('pageerror', e => errors.push(e.stack || e.message));
    page.setDefaultTimeout(240000);
    const res = {};
    try {
        await page.goto('http://127.0.0.1:' + server.address().port + '/');
        await page.waitForFunction(() => typeof wodProgress === 'object' && !window._wodBootBusy && !window._wodMenuBootstrapBusy, null, { timeout: 180000, polling: 250 });
        await page.evaluate(() => {
            try { wodDismissChangelogPopup(); } catch(_) {}
            window.__notes = []; const sn = showNotification;
            showNotification = function(msg, tone, opts) { window.__notes.push({ msg, title: (opts && opts.title) || '' }); return sn.apply(this, arguments); };
            wodOpenSkirmishSetup();
        });
        const idle = () => page.waitForFunction(() => !wodIsMapPreviewGenerating() && !gameData._soloPreviewGenerating && !!gameData._soloPreviewSnapshot, null, { timeout: 240000, polling: 200 });
        await idle();
        const choose = async (id, v) => { await page.evaluate(([id, v]) => { const el = document.getElementById(id); if(el.type === 'checkbox') el.checked = v; else el.value = v; el.dispatchEvent(new Event('change', { bubbles: true })); }, [id, v]); await page.waitForTimeout(300); await idle(); };
        const click = async sel => { await page.evaluate(sel => document.querySelector(sel).click(), sel); await page.waitForTimeout(300); await idle(); };
        const look = () => page.evaluate(() => ({
            mode: [...document.querySelectorAll('#setupTeamMode .mp-seg-btn')].map(b => b.textContent + (b.classList.contains('on') ? '*' : '') + (b.disabled ? '~' : '')),
            roster: [...document.querySelectorAll('#setupOpponentsBrief .wod-roster-line')].map(l => {
                const b = l.querySelector('.wod-roster-team');
                return l.querySelector('.wod-roster-name').textContent + '|' + l.querySelector('.wod-roster-tag').textContent + (b ? '|' + b.textContent + (b.disabled ? '~' : '') : '');
            }),
            summary: document.getElementById('setupMapSummary').textContent, label: document.getElementById('setupAILabel').textContent,
            hint: document.getElementById('setupTeamModeDetail').hidden ? '' : document.getElementById('setupTeamModeDetail').textContent,
            key: !document.getElementById('mapPreviewKey').hidden, keyText: document.getElementById('mapPreviewKey').textContent.replace(/\s+/g, ' ').trim(),
            sites: gameData.resourceSites.length,
            money: { field: document.getElementById('setupMoney').value, step: document.getElementById('setupMoneySlider').value, shown: document.getElementById('setupMoneyValue').textContent },
            manpower: { field: document.getElementById('setupManpower').value, step: document.getElementById('setupManpowerSlider').value, shown: document.getElementById('setupManpowerValue').textContent },
            bricks: { field: document.getElementById('setupBricks').value, step: document.getElementById('setupBricksSlider').value, shown: document.getElementById('setupBricksValue').textContent }
        }));
        // (each side's towns: its centre, and how far its teammate and its rivals are)
        const placement = pairs => page.evaluate(pairs => {
            const by = {};
            for(const t of gameData.cities) if(t.owner > 0) (by[t.owner] = by[t.owner] || []).push(t);
            const cen = {};
            for(const o of Object.keys(by)) cen[o] = { x: by[o].reduce((s, t) => s + t.x, 0) / by[o].length, y: by[o].reduce((s, t) => s + t.y, 0) / by[o].length };
            const mateOf = {}; for(const [a, b] of pairs) { mateOf[a] = b; mateOf[b] = a; }
            const out = {};
            for(const o of Object.keys(cen)) {
                const d = k => Math.round(Math.hypot(cen[o].x - cen[k].x, cen[o].y - cen[k].y));
                const rivals = Object.keys(cen).filter(k => k !== o && +k !== mateOf[o]).map(d);
                out[o] = { mate: mateOf[o] ? d(String(mateOf[o])) : null, nearestRival: Math.min(...rivals), farthestRival: Math.max(...rivals) };
            }
            return out;
        }, pairs);

        // the defaults: free for all, $10,000 on the middle step, deposits and their key on the preview
        res.start = await look();
        assert.deepEqual(res.start.mode, ['Free for all*', 'Teams~'], 'free for all by default; Teams needs two AI ' + JSON.stringify(res.start.mode));
        assert.deepEqual(res.start.money, { field: '10000', step: '3', shown: '$10,000' }, 'starting money: the middle of five steps, $10,000');
        assert.deepEqual(res.start.manpower, { field: '5000', step: '3', shown: '5,000' }, 'starting manpower: the middle step, 5,000');
        assert.deepEqual(res.start.bricks, { field: '600', step: '3', shown: '600' }, 'starting bricks: the middle step, 600');
        // each notch is under the thumb's centre at its step (the thumb is 16px wide: its centre runs from 8px in to 8px from the end)
        res.notches = await page.evaluate(() => ['Money', 'Manpower', 'Bricks'].map(k => {
            const sl = document.getElementById('setup' + k + 'Slider'), b = sl.getBoundingClientRect();
            const thumb = 16;
            return [...sl.parentElement.querySelectorAll('.wod-money-pegs i')].map((i, n) => { const r = i.getBoundingClientRect(); return Math.abs(r.left + r.width / 2 - (b.left + thumb / 2 + (b.width - thumb) * n / 4)); });
        }));
        for(const row of res.notches) assert(row.length === 5 && row.every(d => d < 0.6), 'every notch sits under its stop ' + JSON.stringify(res.notches));
        assert(res.start.key && res.start.keyText === 'Ore Clay Salt', 'the preview shows its resource key ' + res.start.keyText);
        assert.equal(res.start.sites, 6, 'two sides, one of each: six deposits on the preview');

        // three AI, Teams: you and AI 1 against AI 2 and AI 3
        await choose('setupAI', '3');
        await click('#setupTeamMode [data-team-mode="1"]');
        res.teams = await look();
        assert.deepEqual(res.teams.mode, ['Free for all', 'Teams*'], 'Teams is on');
        assert.deepEqual(res.teams.roster, ['Player|You|1', 'AI 1|Teammate · Normal|1', 'AI 2|Opponent 1 · Normal|2', 'AI 3|Opponent 2 · Normal|2'], 'two against two ' + JSON.stringify(res.teams.roster));
        assert.match(res.teams.summary, /4 players · Teams 2 v 2/, 'the summary says so: ' + res.teams.summary);
        assert.equal(res.teams.label, 'AI players', 'the AI count is AI players in a team game');
        assert.match(res.teams.hint, /team number to move it/);
        assert.equal(res.teams.sites, 12, 'four sides, one of each');
        res.island = await placement([[1, 2], [3, 4]]);
        for(const [o, v] of Object.entries(res.island)) assert(v.mate <= v.nearestRival * 1.05 + 1 && v.mate < v.farthestRival, 'balanced preview: side ' + o + "'s teammate is next to it " + JSON.stringify(res.island));
        await page.screenshot({ path: path.join(OUT, 'setup-teams.png') });

        // moving sides: AI 1 to team 2 leaves you alone (1 v 3), and your button is locked; back again
        await click('#setupOpponentsBrief .wod-roster-team[data-side="2"]');
        res.alone = await look();
        assert.deepEqual(res.alone.roster, ['Player|You|1~', 'AI 1|Opponent 1 · Normal|2', 'AI 2|Opponent 2 · Normal|2', 'AI 3|Opponent 3 · Normal|2'], 'you alone against three, the last side on a team stays ' + JSON.stringify(res.alone.roster));
        assert.match(res.alone.summary, /Teams 1 v 3/);
        await click('#setupOpponentsBrief .wod-roster-team[data-side="2"]');
        assert.deepEqual((await look()).roster.map(l => l.split('|')[2]), ['1', '1', '2', '2'], 'AI 1 is back on your team');

        // one AI: no teams (the switch shows free for all and says why)
        await choose('setupAI', '1');
        res.oneAi = await look();
        assert.deepEqual(res.oneAi.mode, ['Free for all*', 'Teams~'], 'one AI: Teams is off ' + JSON.stringify(res.oneAi));
        assert.match(res.oneAi.hint, /at least two AI/);
        await choose('setupAI', '3');
        assert.deepEqual((await look()).mode, ['Free for all', 'Teams*'], 'three AI again: Teams again');

        // the money slider's last step
        await page.evaluate(() => { const s = document.getElementById('setupMoneySlider'); s.value = '5'; s.dispatchEvent(new Event('input', { bubbles: true })); s.dispatchEvent(new Event('change', { bubbles: true })); });
        await page.waitForTimeout(200);
        res.money5 = (await look()).money;
        assert.deepEqual(res.money5, { field: '40000', step: '5', shown: '$40,000' }, 'the last step is $40,000');
        // manpower on its first step, bricks on its last
        await page.evaluate(() => { for(const [id, v] of [['setupManpowerSlider', '1'], ['setupBricksSlider', '5']]) { const s = document.getElementById(id); s.value = v; s.dispatchEvent(new Event('input', { bubbles: true })); } });
        const amounts = await look();
        assert.deepEqual([amounts.manpower, amounts.bricks], [{ field: '2000', step: '1', shown: '2,000' }, { field: '2400', step: '5', shown: '2,400' }], 'manpower 2,000 and bricks 2,400');

        // the match
        await page.evaluate(() => startGame('ai'));
        await page.waitForFunction(() => gameState === 'PLAYING' && gameData._matchReadyForEndChecks, null, { timeout: 240000 });
        res.match = await page.evaluate(() => ({
            alliances: gameData.alliances, mates: [wodAreAllies(1, 2), wodAreAllies(3, 4)], rivals: [wodIsHostileOwner(1, 3), wodIsHostileOwner(2, 4), wodIsHostileOwner(1, 2)],
            // (to the nearest $1,000: the warm-up before the first frame already pays a little income)
            // (plus what each side already spent: an AI with 2,400 bricks may build in its first seconds)
            money: Math.round((gameData.money + ((wodBattleLedger().byOwner[1] || {}).moneySpent || 0)) / 1000) * 1000,
            aiMoney: [2, 3, 4].map(o => Math.round((gameData.aiMoneyByOwner[o] + ((wodBattleLedger().byOwner[o] || {}).moneySpent || 0)) / 1000) * 1000), teams: !!gameData._skirmishTeams,
            // (what each side holds plus what it already spent: an AI may train or build in its first seconds)
            manpower: [1, 2, 3, 4].map(o => Math.round((o === 1 ? gameData.manpower : gameData.aiManpowerByOwner[o]) + ((wodBattleLedger().byOwner[o] || {}).manpowerCommitted || 0))),
            bricks: [1, 2, 3, 4].map(o => Math.round(wodPlayerLumber(o) + ((wodBattleLedger().byOwner[o] || {}).lumberSpent || 0))),
            // (seconds of play before this check: towns pay manpower meanwhile, more of it on a busy machine)
            clock: gameData._aiEconomyClock || 0
        }));
        assert.deepEqual(res.match.alliances, [[1, 2], [3, 4]], 'the teams are the match alliances');
        assert.deepEqual(res.match.mates, [true, true]);
        assert.deepEqual(res.match.rivals, [true, true, false], 'rivals are hostile, teammates are not');
        assert.equal(res.match.money, 40000, 'you start with the money chosen');
        assert.deepEqual(res.match.aiMoney, [40000, 40000, 40000], 'and so does every AI');
        // (each side holds two towns at up to 10 manpower a second each; the bound still tells 2,000 from the next step, 3,500)
        const mpTop = 2300 + 20 * res.match.clock;
        assert(mpTop < 3500, 'the manpower check ran within a minute of the start: ' + res.match.clock);
        assert(res.match.manpower.every(v => v >= 2000 && v <= mpTop), 'every side starts with 2,000 manpower ' + JSON.stringify(res.match.manpower) + ' after ' + res.match.clock + ' s');
        assert(res.match.bricks.every(v => v >= 2400 && v <= 2460), 'every side starts with 2,400 bricks ' + JSON.stringify(res.match.bricks));
        res.live = await placement([[1, 2], [3, 4]]);
        for(const [o, v] of Object.entries(res.live)) assert(v.mate <= v.nearestRival * 1.05 + 1, 'match: side ' + o + "'s teammate is next to it " + JSON.stringify(res.live));
        res.note = await page.waitForFunction(() => (window.__notes || []).find(n => n.title === 'Team game'), null, { timeout: 30000 }).then(h => h.jsonValue());
        assert.equal(res.note.msg, 'Your teammate is AI 1.', 'the match opens with who is on your team');

        // a minute of play: the AI teammate never takes your town or hurts your troops (and you never its)
        res.play = await page.evaluate(() => {
            const hurt = { mate: 0, rival: 0 }, owners0 = gameData.cities.map(c => c.owner), clock0 = gameData._aiEconomyClock || 0;
            const moved0 = gameData.entities.map(u => u.x + ',' + u.y);
            const was = applyDamage;
            applyDamage = function(u, amount, src) {
                // (the source is the attacker's owner)
                const from = typeof src === 'number' ? src : src && src.owner;
                if(u && from != null && from !== u.owner && wodAreAllies(from, u.owner)) hurt.mate++;
                else if(u && from != null && from !== u.owner) hurt.rival++;
                return was.apply(this, arguments);
            };
            try { for(let i = 0; i < 1200; i++) update(0.05); } finally { applyDamage = was; }
            const swaps = gameData.cities.filter((c, i) => owners0[i] !== c.owner && wodAreAllies(owners0[i], c.owner)).length;
            const moved = gameData.entities.filter((u, i) => moved0[i] != null && moved0[i] !== u.x + ',' + u.y).length;
            return { hurt: hurt.mate, rivalHits: hurt.rival, swaps, moved, clock: Math.round((gameData._aiEconomyClock || 0) - clock0) };
        });
        assert(res.play.clock >= 59 && res.play.moved > 0, 'a minute of play ran ' + JSON.stringify(res.play));
        assert.equal(res.play.hurt, 0, 'teammates never hurt each other ' + JSON.stringify(res.play));
        assert.equal(res.play.swaps, 0, 'teammates never take each other\'s towns');

        // your teammate takes the last enemy towns: you win
        await page.evaluate(() => {
            for(const t of gameData.cities) if(t.owner === 3 || t.owner === 4) { const h = gameData.hexes[t.q + ',' + t.r]; t.owner = 2; if(h) h.owner = 2; }
            for(const u of gameData.entities) if(u.owner === 3 || u.owner === 4) u.hp = 0;
            setGameSpeed(1, true);
        });
        await page.waitForFunction(() => gameData._campaignEnded, null, { timeout: 60000 });
        res.end = await page.evaluate(() => ({ title: document.getElementById('campaignSummaryTitle')?.textContent || '', outcome: gameData._lifetimeMatch?.outcome || '' }));
        assert(/victory/i.test(res.end.title), 'your teammate took the last enemy town: you win ' + JSON.stringify(res.end));
        await page.screenshot({ path: path.join(OUT, 'win.png') });

        // a free for all match has no alliances
        await page.evaluate(() => { dismissCampaignSummaryToMenu(); });
        await page.waitForTimeout(1500);
        await page.evaluate(() => wodOpenSkirmishSetup());
        await idle();
        await click('#setupTeamMode [data-team-mode="0"]');
        res.ffa = await look();
        assert.deepEqual(res.ffa.mode, ['Free for all*', 'Teams'], 'back to free for all');
        assert(res.ffa.roster.every(l => l.split('|').length === 2), 'no team buttons in free for all');
        await page.evaluate(() => startGame('ai'));
        await page.waitForFunction(() => gameState === 'PLAYING' && gameData._matchReadyForEndChecks, null, { timeout: 240000 });
        res.ffaMatch = await page.evaluate(() => ({ alliances: gameData.alliances, teams: !!gameData._skirmishTeams, hostile12: wodIsHostileOwner(1, 2) }));
        assert.deepEqual(res.ffaMatch, { alliances: [], teams: false, hostile12: true }, 'free for all: everyone against everyone');
        assert.deepEqual(errors, [], 'no page errors');
        console.log(JSON.stringify(res, null, 1));
        console.log('verify-skirmish-teams: OK');
    } finally {
        await browser.close(); server.close();
    }
})().catch(e => { console.error(e); process.exit(1); });
