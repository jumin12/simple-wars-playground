'use strict';
// Opens the game in a headless browser and, if the page stops answering, pauses it and prints where the script is stuck.
//   node scripts/probe-hang.js [query]          e.g. node scripts/probe-hang.js autostart=1
const H = require('./lib/harness');
(async () => {
    const { url, close } = await H.startServer();
    const browser = await H.launchBrowser();
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    const errors = H.collectErrors(page);
    const cdp = await page.context().newCDPSession(page);
    const scripts = new Map();
    cdp.on('Debugger.scriptParsed', ev => scripts.set(ev.scriptId, ev.url));
    await cdp.send('Debugger.enable');
    let stack = null;
    cdp.on('Debugger.paused', ev => {
        stack = ev.callFrames.slice(0, 25).map(f => f.functionName + ' @ ' + (f.url || scripts.get(f.location.scriptId) || '#' + f.location.scriptId).split('/').pop() + ':' + (f.location.lineNumber + 1));
        cdp.send('Debugger.resume').catch(() => {});
    });
    const q = process.argv[2] || '';
    page.goto(url + '/' + (q ? '?' + q : '')).catch(() => {});
    let seenGame = false;
    for (let i = 0; i < 40; i++) {
        await new Promise(r => setTimeout(r, 3000));
        const alive = await Promise.race([
            page.evaluate(() => ({ state: typeof gameState !== 'undefined' ? gameState : null, t: Math.round(performance.now()) })).catch(e => 'ERR ' + e.message),
            new Promise(r => setTimeout(() => r(null), 4000)),
        ]);
        console.log('check', i, JSON.stringify(alive));
        if (alive && alive.state) seenGame = true;
        // (the first seconds are the scripts loading: not a hang)
        if (alive === null && !seenGame) continue;
        if (alive === null) {
            // (several samples: a slow frame and a loop that never ends look different)
            for (let k = 0; k < 5; k++) {
                stack = null;
                await cdp.send('Debugger.pause');
                await new Promise(r => setTimeout(r, 1200));
                console.log('HUNG sample ' + k + ':\n  ' + (stack || ['(no pause)']).join('\n  '));
            }
            break;
        }
        if (alive && alive.state === "PLAYING" && i > 38) break;
    }
    console.log('errors', JSON.stringify(errors.list ? errors.list() : errors).slice(0, 2000));
    await browser.close();
    await close();
    process.exit(0);
})();
