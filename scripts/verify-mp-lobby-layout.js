'use strict';
// The host's game lobby at ten screen sizes (a mocked lobby with no relay: three players and an AI, some chat):
//  - under the seats one panel holds the chat and the match settings in two tabs; it never covers the seats (the chat
//    pinned to the column's foot once hid the host's counters on laptop screens and floated over the seats on phones);
//  - in the Match settings tab every seat counter button is on screen and uncovered, once scrolled to; a guest sees the
//    same tab, the counters greyed, with a note that only the host can change them;
//  - on desktop screens from 1024 x 720 up, the seats and the whole panel fit the column without scrolling;
//  - the chat's To list stays readable however narrow the box (it takes its own line in a narrow box), and nothing
//    makes the page scroll sideways;
//  - the Map and Match rules dialogs fit on the screen (scrolling inside when it is short).
// Usage: node scripts/verify-mp-lobby-layout.js
const H = require('./lib/harness'), assert = require('assert/strict'), path = require('path');
const OUT = H.outDir('mp-lobby-layout');
const SIZES = [[1920, 1080], [1440, 900], [1366, 768], [1280, 720], [1024, 768], [1024, 600], [900, 700], [768, 1024], [390, 844], [844, 390]];
const FIT_WITHOUT_SCROLL = new Set(['1920x1080', '1440x900', '1366x768', '1280x720', '1024x768']);
(async() => {
    const server = await H.startServer(), browser = await H.launchBrowser(), out = {};
    try {
        for(const [w, h] of SIZES) {
            const page = await (await browser.newContext({ viewport: { width: w, height: h } })).newPage(), errors = H.collectErrors(page);
            await H.gotoMenu(page, server.url);
            await page.evaluate(() => {
                try { wodDismissChangelogPopup(); } catch(_) {}
                showPanel('multiplayer');
                Object.assign(WodMultiplayer.api, { code: 'K7QX', slot: 1, isHost: true, lobbyName: 'Layout', socketOpen: true, connected: true, chatPrivate: true });
                WodMultiplayer.sendLobbyMeta = () => {};
                // (no map previews here: the host's buttons stay enabled)
                window.wodIsMapPreviewGenerating = () => false; window.wodMpRefreshLobbyMapPreviewAfterMetaChange = () => {}; window.wodMpRefreshLobbyMapPreview = () => {};
                window.wodMpRoomMeta = Object.assign(wodMpBuildInitialHostMeta(), { seatTypes: ['human', 'human', 'human', 'bot'], occupiedSlots: [1, 2, 3], hostSlot: 1, playerColors: { 1: '#ec2922', 2: '#935be1', 3: '#ef9d39', 4: '#298e5c' } });
                document.getElementById('mpLobbyBrowsePhase').classList.add('hidden'); document.getElementById('mpGameLobbyScreen').classList.remove('hidden');
                wodMpSyncLayoutCountFieldsFromMeta(window.wodMpRoomMeta); wodMpRenderGameLobbyScreen();
                for(const [s, id] of [[2, 'p_hello'], [3, 'e_swords'], [1, 'p_gl'], [2, 'e_fire']]) wodMpChatAdd({ slot: s, name: 'Seat ' + s, id, at: Date.now(), to: 0 }, false);
                wodMpChatRenderAll(true);
            });
            await page.waitForTimeout(250);
            const r = await page.evaluate(() => {
                const box = s => { const e = document.querySelector(s), b = e && e.getBoundingClientRect(); return b && b.width ? b : null; };
                wodMpLobbySetTab('chat');
                const col = document.querySelector('.mp-gl-col--players'), panel = box('#mpGlPanel'), seats = box('#mpGlSlots');
                const cross = (a, b) => !!(a && b && a.bottom > b.top + 1 && a.top < b.bottom - 1);
                const c = col.getBoundingClientRect();
                return {
                    overlap: cross(panel, seats),
                    fits: col.scrollHeight <= col.clientHeight + 1 && panel.bottom <= c.bottom + 1,
                    sideways: document.documentElement.scrollWidth > innerWidth,
                    toWidth: Math.round(document.querySelector('#mpGlChat [data-chat-to]').getBoundingClientRect().width),
                    arrows: document.querySelectorAll('#mpGlChat .mp-chat-arrow').length
                };
            });
            // every counter button, scrolled to, is on screen and the topmost thing where it is drawn
            await page.click('#mpGlTabSettings');
            r.panelSteady = await page.evaluate(() => Math.round(document.getElementById('mpGlPanel').getBoundingClientRect().height));
            r.countersReachable = await page.evaluate(() => [...document.querySelectorAll('#mpGlSeatCounters .mp-seg-btn')].every(btn => {
                btn.scrollIntoView({ block: 'center' });
                const b = btn.getBoundingClientRect(), hit = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2);
                return b.left >= 0 && b.right <= innerWidth && b.top >= 0 && b.bottom <= innerHeight && (hit === btn || btn.contains(hit));
            }));
            await page.evaluate(() => document.querySelector('.mp-gl-col--players').scrollTop = 0);
            await page.screenshot({ path: path.join(OUT, 'host-settings-' + w + 'x' + h + '.png') });
            await page.click('#mpGlTabChat');
            r.chatHeight = await page.evaluate(() => Math.round(document.getElementById('mpGlPanel').getBoundingClientRect().height));
            await page.evaluate(() => document.querySelector('.mp-gl-col--players').scrollTop = 0);
            await page.screenshot({ path: path.join(OUT, 'host-' + w + 'x' + h + '.png') });
            for(const [open, id] of [['wodMpOpenHostMapDlg', 'mpHostMapDlg'], ['wodMpOpenHostRulesDlg', 'mpHostRulesDlg']]) {
                r[id] = await page.evaluate(([open, id]) => {
                    window[open]();
                    const p = document.querySelector('#' + id + ' .panel'), b = p.getBoundingClientRect();
                    const ok = b.width > 0 && b.left >= 0 && b.top >= 0 && b.right <= innerWidth && b.bottom <= innerHeight;
                    const d = document.getElementById(id); d.classList.add('hidden'); d.setAttribute('aria-hidden', 'true');
                    return ok;
                }, [open, id]);
            }
            // the same lobby as a guest: the same tabs, the settings to look at, not to change
            r.guest = await page.evaluate(() => {
                Object.assign(WodMultiplayer.api, { slot: 2, isHost: false });
                wodMpRenderGameLobbyScreen(); wodMpLobbySetTab('settings');
                return { off: [...document.querySelectorAll('#mpGlSeatCounters .mp-seg-btn')].every(b => b.disabled), note: !document.getElementById('mpGlSettingsReadonly').hidden,
                    shown: document.getElementById('mpGlSeatCounters').getBoundingClientRect().height > 40, tabs: document.querySelectorAll('#mpGlPanel .mp-gl-panel-tab').length };
            });
            await page.screenshot({ path: path.join(OUT, 'guest-settings-' + w + 'x' + h + '.png') });
            r.errors = errors.pageErrors.length;
            out[w + 'x' + h] = r;
            await page.close();
        }
        console.log(JSON.stringify(out));
        for(const [size, r] of Object.entries(out)) {
            assert.equal(r.overlap, false, size + ': the chat covers nothing');
            assert.equal(r.countersReachable, true, size + ': every seat counter is on screen and uncovered');
            assert.equal(r.panelSteady, r.chatHeight, size + ': the panel keeps its height whichever tab is open');
            assert.ok(r.guest.off && r.guest.note && r.guest.shown && r.guest.tabs === 2, size + ': a guest sees the same tabs and the settings, greyed: ' + JSON.stringify(r.guest));
            assert.equal(r.sideways, false, size + ': nothing scrolls sideways');
            assert.ok(r.toWidth >= 90 && r.arrows === 2, size + ': the chat keeps a readable To list and its arrows: ' + JSON.stringify(r));
            assert.ok(r.mpHostMapDlg && r.mpHostRulesDlg, size + ': both settings dialogs fit on the screen');
            if(FIT_WITHOUT_SCROLL.has(size)) assert.equal(r.fits, true, size + ': the seats and the whole panel fit without scrolling');
            assert.equal(r.errors, 0, size + ': no page errors');
        }
        console.log('verify-mp-lobby-layout: OK');
    } finally { await browser.close(); await server.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
