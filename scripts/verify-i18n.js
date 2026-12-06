'use strict';
// Languages (js/i18n.js). With a test dictionary made from scripts/i18n-source.json (every text wrapped in ⟪ ⟫), the
// whole game is translated: the main menu, panels, a match's HUD and the text drawn on the map; numbers and values
// carried into "{0}" texts land where the translation puts them; switching back to English restores every text, and
// English never loads a dictionary or watches the page. Arabic turns on right-to-left text. The choice is remembered
// after a reload. Every shipped dictionary in lang/ is checked against the source: valid JSON, only known texts, and
// each translation keeps the {0}, {1}... of its English text.
// Usage: node scripts/verify-i18n.js [--coverage]   (--coverage lists the visible English left on each screen)
const H = require('./lib/harness');
const fs = require('fs'), path = require('path'), assert = require('assert/strict');
const ROOT = path.resolve(__dirname, '..'), OUT = H.outDir('i18n');
const COVERAGE = process.argv.includes('--coverage');

const source = JSON.parse(fs.readFileSync(path.join(__dirname, 'i18n-source.json'), 'utf8'));
const marks = s => (s.match(/\{\d+\}/g) || []).sort().join('');

// ---- the shipped dictionaries
const LANGS = (() => { const src = /const WOD_LANGS = \[[\s\S]*?\];/.exec(fs.readFileSync(path.join(ROOT, 'js/i18n.js'), 'utf8'))[0]; return [...src.matchAll(/\['([\w-]+)', '/g)].map(m => m[1]).filter(c => c !== 'en'); })();
assert.equal(LANGS.length, 29, 'every Steam language but English is offered');
const srcSet = new Set(source);
const shipped = {};
for(const code of LANGS) {
    const file = path.join(ROOT, 'lang', code + '.json');
    if(!fs.existsSync(file)) continue;
    const dict = JSON.parse(fs.readFileSync(file, 'utf8'));
    let bad = [];
    for(const [k, v] of Object.entries(dict)) {
        if(typeof v !== 'string' || !v.trim()) bad.push('empty: ' + k);
        else if(marks(k) !== marks(v)) bad.push('values: ' + k + ' -> ' + v);
        else if(!srcSet.has(k)) bad.push('unknown: ' + k);
    }
    assert.deepEqual(bad.slice(0, 5), [], code + ' dictionary problems (' + bad.length + ')');
    shipped[code] = Object.keys(dict).length / source.length;
}

// ---- the test dictionary
const pseudo = {};
for(const k of source) pseudo[k] = '⟪' + k.split(/(\{\d+\})/).map((p, i) => i % 2 ? p : p.replace(/[aeiou]/g, c => ({ a: 'á', e: 'é', i: 'í', o: 'ó', u: 'ú' })[c])).join('') + '⟫';

(async() => {
    const { url, close } = await H.startServer();
    const browser = await H.launchBrowser();
    const res = { shipped };
    try {
        const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
        let fetched = [];
        await context.route(/\/lang\/[\w-]+\.json/, route => {
            const code = /\/lang\/([\w-]+)\.json/.exec(route.request().url())[1];
            fetched.push(code);
            route.fulfill({ contentType: 'application/json', body: JSON.stringify(pseudo) });
        });
        const page = await context.newPage();
        const errors = H.collectErrors(page);
        // (English: no dictionary, nothing watching the page)
        await H.gotoMenu(page, url);
        await H.closeChangelog(page);
        res.english = await page.evaluate(() => ({ lang: wodI18n.lang, dict: !!wodI18n.dict, observer: !!wodI18n.observer, play: document.querySelector('#mainMenu .menu-btn')?.textContent.trim() }));
        assert.deepEqual([res.english.lang, res.english.dict, res.english.observer], ['en', false, false]);
        assert.deepEqual(fetched, []);

        // (the picker: French, from the main menu's language button)
        await page.click('#wodLangBtn');
        await page.click('#wodLangDlg [data-lang="fr"]');
        await page.waitForFunction(() => wodI18n.lang === 'fr' && document.getElementById('wodLangDlg').classList.contains('hidden'));
        assert.deepEqual(fetched, ['fr']);
        const leftovers = () => page.evaluate(() => {
            const out = new Set();
            const vis = el => { for(let e = el; e && e.nodeType === 1; e = e.parentElement) { const s = getComputedStyle(e); if(s.display === 'none' || s.visibility === 'hidden') return false; } return true; };
            const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
            for(let n = walker.nextNode(); n; n = walker.nextNode()) {
                const t = n.nodeValue.trim();
                if(!t || !/[a-zA-Z]{2}/.test(t) || t.includes('⟪') || n.parentElement.closest('time') || wodI18nSkip(n.parentElement) || !vis(n.parentElement)) continue;
                out.add(t.replace(/\s+/g, ' ').slice(0, 100));
            }
            return [...out];
        });
        res.menu = await page.evaluate(() => ({ play: document.querySelector('#mainMenu .menu-btn')?.textContent.trim(), langBtn: document.querySelector('#wodLangBtn .wod-lang-current').textContent, htmlLang: document.documentElement.lang }));
        assert.match(res.menu.play, /^⟪.*⟫$/, 'menu buttons are translated');
        assert.equal(res.menu.langBtn, 'Français');
        assert.equal(res.menu.htmlLang, 'fr');
        res.menuLeft = await leftovers();
        await page.screenshot({ path: path.join(OUT, 'menu-pseudo.png') });

        // (texts the game writes later, a value inside a text, tooltips and dialogs)
        res.dynamic = await page.evaluate(() => {
            const d = document.createElement('div');
            d.id = 'i18nProbe';
            document.body.appendChild(d);
            d.innerHTML = '<span class="a">Close</span><span class="b">Seat 3 reconnected.</span><button title="Close">x</button>';
            return new Promise(r => setTimeout(() => {
                const out = { a: d.querySelector('.a').textContent, b: d.querySelector('.b').textContent, title: d.querySelector('button').title };
                d.querySelector('.a').textContent = 'Cancel';
                setTimeout(() => { out.a2 = d.querySelector('.a').textContent; d.remove(); r(out); }, 50);
            }, 50));
        });
        assert.equal(res.dynamic.a, pseudo['Close']);
        assert.equal(res.dynamic.b, pseudo['Seat {0} reconnected.'].replace('{0}', '3'));
        assert.equal(res.dynamic.title, pseudo['Close']);
        assert.equal(res.dynamic.a2, pseudo['Cancel']);

        // (panels)
        res.panels = {};
        for(const p of ['setup', 'settings', 'missions', 'shop', 'campaign', 'multiplayer']) {
            await page.evaluate(id => showPanel(id), p);
            await page.waitForTimeout(500);
            res.panels[p] = await leftovers();
            if(p === 'setup' || p === 'settings') await page.screenshot({ path: path.join(OUT, p + '-pseudo.png') });
            await page.evaluate(() => returnToMenu());
        }

        // (a match: the HUD and the map's own text)
        // (a fresh page: the language chosen above loads as the game starts)
        await H.gotoAutostart(page, url);
        await page.evaluate(() => wodI18n.ready);
        assert.equal(await page.evaluate(() => wodI18n.lang), 'fr');
        await H.closeChangelog(page);
        await H.stepGame(page, 20, { draw: true });
        await page.waitForTimeout(600);
        res.match = await leftovers();
        res.canvas = await page.evaluate(() => {
            const c = document.createElement('canvas').getContext('2d'), drawn = [];
            const f = CanvasRenderingContext2D.prototype.fillText;
            return { patched: !/native code/.test(String(f)) };
        });
        assert.ok(res.canvas.patched, 'map text goes through the dictionary');
        await page.screenshot({ path: path.join(OUT, 'match-pseudo.png') });

        // (back to English: every text as it was)
        await page.evaluate(() => wodSetLanguage('en'));
        res.backToEnglish = await page.evaluate(() => document.body.innerText.includes('⟪'));
        assert.equal(res.backToEnglish, false, 'English restores every text');

        // (Arabic: right to left; remembered after a reload)
        await page.evaluate(() => wodSetLanguage('ar'));
        assert.equal(await page.evaluate(() => document.documentElement.classList.contains('wod-rtl')), true);
        fetched = [];
        await H.gotoMenu(page, url);
        res.reload = await page.evaluate(async() => { await wodI18n.ready; return { lang: wodI18n.lang, rtl: document.documentElement.classList.contains('wod-rtl'), select: document.getElementById('optLanguage')?.value }; });
        assert.deepEqual(res.reload, { lang: 'ar', rtl: true, select: 'ar' });
        await page.evaluate(() => wodSetLanguage('en'));
        assert.equal(await page.evaluate(() => document.documentElement.classList.contains('wod-rtl')), false);
        errors.assertNone();

        // (first run: the Steam build's game language, else the browser's; a choice made in the game wins after that)
        const firstRun = async(steamLanguage, locale) => {
            const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, locale });
            await ctx.route(/\/lang\/[\w-]+\.json/, route => route.fulfill({ contentType: 'application/json', body: JSON.stringify(pseudo) }));
            if(steamLanguage != null) await ctx.addInitScript(l => { window.simpleWarsDesktop = { steamLanguage: l }; }, steamLanguage);
            const p = await ctx.newPage();
            await H.gotoMenu(p, url);
            const lang = await p.evaluate(async() => { await wodI18n.ready; return wodI18n.lang; });
            await ctx.close();
            return lang;
        };
        res.firstRun = { steamGerman: await firstRun('german', 'en-US'), steamEnglishFrenchPc: await firstRun('english', 'fr-FR'), brazil: await firstRun(null, 'pt-BR'), english: await firstRun(null, 'en-GB') };
        assert.deepEqual(res.firstRun, { steamGerman: 'de', steamEnglishFrenchPc: 'fr', brazil: 'pt-BR', english: 'en' });
    } finally {
        await browser.close();
        await close();
    }
    if(COVERAGE) {
        for(const k of ['menuLeft', 'match']) console.log('\n== ' + k + ' (' + res[k].length + ')\n' + res[k].join('\n'));
        for(const [p, list] of Object.entries(res.panels)) console.log('\n== ' + p + ' (' + list.length + ')\n' + list.join('\n'));
    } else {
        const n = Object.values(res.panels).reduce((s, l) => s + l.length, 0) + res.menuLeft.length + res.match.length;
        console.log('Visible English left with the test dictionary: ' + n + ' (run with --coverage to list)');
    }
    console.log('Shipped dictionaries: ' + (Object.keys(shipped).length ? Object.entries(shipped).map(([c, f]) => c + ' ' + Math.round(f * 100) + '%').join(', ') : 'none yet'));
    console.log('OK');
})().catch(e => { console.error(e); process.exit(1); });
