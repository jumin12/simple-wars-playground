'use strict';
// The Steam game's page bridge (desktop/preload.js, desktop/main.js) gives the page what js/ui.js and js/i18n.js ask it for:
//   - setZoom / getZoom for Settings > Accessibility > Interface size (80% to 200%, Auto by screen size);
//   - steamLanguage, the game's language in Steam, for the first-run language.
// Both were missing from every Steam build until 2026-12-14, so the size setting was hidden and Steam's language unused.
// Part 1 runs main.js and preload.js with a pretend Electron and Steam. Part 2 starts the real Electron from the Steam
// wrapper with these desktop files and this folder as the game (Steam itself is not loaded), and zooms the live page.
const assert = require('assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const vm = require('vm');
const ROOT = path.resolve(__dirname, '..');
const WRAPPER = path.resolve(ROOT, '../simple wars steam');
const ELECTRON = path.join(WRAPPER, 'node_modules/electron/dist/electron.exe');

// ---------- part 1: main.js and preload.js with a pretend Electron ----------
function windowArgsFor(steam) {
    const src = fs.readFileSync(path.join(ROOT, 'desktop/main.js'), 'utf8');
    let options = null;
    class FakeWindow {
        constructor(o) { options = o; this.webContents = { on() {}, setWindowOpenHandler() {}, mainFrame: {} }; }
        on() {} once() {} loadURL() {} isFullScreen() { return true; }
    }
    const app = { isPackaged: false, getPath: () => os.tmpdir(), on() {}, whenReady: () => new Promise(() => {}), quit() {} };
    const electron = { app, BrowserWindow: FakeWindow, shell: { openExternal() {} }, ipcMain: { on() {}, handle() {} } };
    const sandbox = {
        require: m => {
            if(m === 'electron') return electron;
            if(m === './commerce') return { createDesktopCommerce: () => ({ close() {}, onAuthorized() {}, action: async() => ({}) }) };
            if(m === 'steamworks.js') { if(!steam) throw Error('no Steam here'); return steam; }
            return require(m);
        },
        __dirname: path.join(ROOT, 'desktop'), process: { platform: 'win32', resourcesPath: '' }, console: { log() {}, warn() {}, error() {} }, URL,
        setTimeout, clearTimeout,
    };
    vm.runInNewContext(src, sandbox);
    sandbox.initSteam();
    sandbox.createWindow();
    return Array.from(options.webPreferences.additionalArguments || [], String);
}
function fakeSteam(language) {
    return {
        electronEnableSteamOverlay() {}, SteamCallback: {},
        init: () => ({ apps: { currentGameLanguage: () => { if(language instanceof Error) throw language; return language; } }, callback: { register: () => ({ disconnect() {} }) } }),
    };
}
function preloadBridge(argv) {
    const src = fs.readFileSync(path.join(ROOT, 'desktop/preload.js'), 'utf8');
    let bridge = null, zoom = 1;
    const electron = {
        contextBridge: { exposeInMainWorld: (name, api) => { assert.equal(name, 'simpleWarsDesktop'); bridge = api; } },
        ipcRenderer: { send() {}, on() {}, removeAllListeners() {}, invoke: async() => ({}) },
        webFrame: { setZoomFactor: z => { zoom = z; }, getZoomFactor: () => zoom },
    };
    vm.runInNewContext(src, { require: m => { assert.equal(m, 'electron'); return electron; }, process: { argv }, window: { addEventListener() {} } });
    return bridge;
}
function fakeChecks() {
    assert.deepEqual(windowArgsFor(fakeSteam('german')), ['--simple-wars-steam-language=german'], 'Steam\'s game language goes on the page\'s command line');
    assert.deepEqual(windowArgsFor(fakeSteam('schinese')), ['--simple-wars-steam-language=schinese']);
    assert.deepEqual(windowArgsFor(null), [], 'without Steam the page gets no language');
    assert.deepEqual(windowArgsFor(fakeSteam('')), []);
    assert.deepEqual(windowArgsFor(fakeSteam('ger man --x')), [], 'only a plain lowercase Steam language name is passed on');
    assert.deepEqual(windowArgsFor(fakeSteam(new Error('Steam API off'))), [], 'a Steam error leaves the language out');

    let b = preloadBridge(['electron.exe', '--type=renderer', '--simple-wars-steam-language=german']);
    assert.equal(b.steamLanguage, 'german', 'the preload reads the language from its command line');
    assert.equal(typeof b.quit, 'function', 'the older bridge calls are still there');
    assert.equal(typeof b.onCloseRequest, 'function');
    assert.equal(b.getZoom(), 1);
    b.setZoom(1.25); assert.equal(b.getZoom(), 1.25);
    b.setZoom(5); assert.equal(b.getZoom(), 2, 'zoom is kept to 200% at most');
    b.setZoom(0.1); assert.equal(b.getZoom(), 0.8, 'and 80% at least');
    b.setZoom('big'); assert.equal(b.getZoom(), 0.8, 'a value that is not a number changes nothing');
    b = preloadBridge(['electron.exe', '--type=renderer']);
    assert.equal(b.steamLanguage, '', 'no language without Steam');

    // js/i18n.js turns the Steam name into the game's language code on a first run
    const i18n = fs.readFileSync(path.join(ROOT, 'js/i18n.js'), 'utf8');
    const table = vm.runInNewContext('(' + /const WOD_STEAM_LANGS = (\{[\s\S]*?\});/.exec(i18n)[1] + ')');
    assert.equal(table.german, 'de');
    assert.equal(table.schinese, 'zh-CN');
    assert.equal(table.latam, 'es-419');
}

// ---------- part 2: the real Electron with these desktop files ----------
async function realElectron() {
    if(!fs.existsSync(ELECTRON)) throw Error('Electron not found at ' + ELECTRON + ' (run npm install in "simple wars steam")');
    const { _electron } = require('playwright');
    // A throwaway app folder: the desktop files as electron/, a package.json, and this folder linked in as game/
    // (main.js serves ../game when not packaged). Removed afterwards without following the link.
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sw-desktop-bridge-'));
    const gameLink = path.join(tmp, 'game');
    fs.mkdirSync(path.join(tmp, 'electron'));
    for(const f of ['main.js', 'preload.js', 'commerce.js']) fs.copyFileSync(path.join(ROOT, 'desktop', f), path.join(tmp, 'electron', f));
    fs.writeFileSync(path.join(tmp, 'package.json'), JSON.stringify({ name: 'simple-wars-bridge-test', version: '1.0.0', main: 'electron/main.js' }));
    fs.symlinkSync(ROOT, gameLink, 'junction');
    const errors = [];
    let app = null;
    try {
        // A dead proxy keeps the test profile off the live relay; the game's own files are on loopback.
        app = await _electron.launch({ executablePath: ELECTRON, args: [tmp, '--proxy-server=http://127.0.0.1:9', '--user-data-dir=' + path.join(tmp, 'profile')], timeout: 45000 });
        const page = await app.firstWindow();
        page.on('pageerror', e => errors.push(e.message));
        await page.waitForFunction(() => typeof wodUiScaleSupported === 'function' && document.readyState === 'complete' && typeof gameData === 'object', null, { timeout: 60000 });
        await page.waitForTimeout(800);
        const bridge = await page.evaluate(() => ({
            setZoom: typeof window.simpleWarsDesktop.setZoom, getZoom: typeof window.simpleWarsDesktop.getZoom,
            steamLanguage: window.simpleWarsDesktop.steamLanguage, supported: wodUiScaleSupported(),
            rowShown: [...document.querySelectorAll('.wod-ui-scale-row')].every(el => !el.hidden),
            noteHidden: [...document.querySelectorAll('.wod-ui-scale-browser')].every(el => el.hidden),
        }));
        console.log('bridge', JSON.stringify(bridge));
        assert.equal(bridge.setZoom, 'function', 'the Steam page has setZoom');
        assert.equal(bridge.getZoom, 'function');
        assert.equal(bridge.steamLanguage, '', 'no Steam loaded here, so no Steam language');
        assert.equal(bridge.supported, true, 'Interface size is offered in the Steam game');
        assert.equal(bridge.rowShown, true, 'its Settings rows are shown');
        assert.equal(bridge.noteHidden, true, 'and the browser note is hidden');

        // (the game puts its own setting back whenever the window resizes, a zoom change included, so the zoom is
        // read in the same step as it is set)
        const clamp = await page.evaluate(() => { const b = window.simpleWarsDesktop, r = []; b.setZoom(9); r.push(b.getZoom()); b.setZoom(0.2); r.push(b.getZoom()); return r; });
        assert.deepEqual(clamp, [2, 0.8], 'the real window keeps the zoom between 80% and 200%');

        // The setting itself: 100%, then a bigger size the window has room for, then Auto
        const at = async p => { await page.evaluate(v => wodSetUiScale(v), p); await page.waitForTimeout(500); return page.evaluate(() => ({ zoom: window.simpleWarsDesktop.getZoom(), w: window.innerWidth, h: window.innerHeight, max: wodUiScaleMax() })); };
        const at100 = await at(100);
        const pick = [110, 125, 150].filter(p => p <= at100.max).pop() || 100;
        const atPick = await at(pick);
        console.log('setting', JSON.stringify({ at100, pick, atPick }));
        assert.ok(Math.abs(at100.zoom - 1) < 0.001, '100% in Settings is no zoom');
        assert.ok(Math.abs(atPick.zoom - pick / 100) < 0.001, 'choosing ' + pick + '% in Settings zooms the window to it');
        assert.ok(Math.abs(atPick.w - at100.w * 100 / pick) <= 2 && Math.abs(atPick.h - at100.h * 100 / pick) <= 2, 'the page lays out smaller, so everything is drawn bigger');
        await page.evaluate(() => wodSetUiScale(WOD_UI_SCALE_AUTO));
        await page.waitForTimeout(400);
        const auto = await page.evaluate(() => ({ zoom: window.simpleWarsDesktop.getZoom(), want: Math.min(wodUiScaleTarget(), wodUiScaleMax()) / 100 }));
        console.log('auto', JSON.stringify(auto));
        assert.ok(Math.abs(auto.zoom - auto.want) < 0.001, 'Auto zooms to the size for this screen');
        fs.mkdirSync(path.join(ROOT, 'output/desktop-bridge'), { recursive: true });
        await page.evaluate(p => wodSetUiScale(p), pick);
        await page.waitForTimeout(400);
        await page.screenshot({ path: path.join(ROOT, 'output/desktop-bridge/zoom-' + pick + '.png') });
        assert.deepEqual(errors, [], 'no page errors');
    } finally {
        if(app) await app.close().catch(() => {});
        try { fs.unlinkSync(gameLink); } catch(_) { try { fs.rmdirSync(gameLink); } catch(_) {} }
        if(!fs.existsSync(gameLink)) { try { fs.rmSync(tmp, { recursive: true, force: true }); } catch(_) {} }
    }
}

(async() => {
    fakeChecks();
    await realElectron();
    console.log('verify-desktop-bridge: OK');
})().catch(e => { console.error(e); process.exit(1); });
