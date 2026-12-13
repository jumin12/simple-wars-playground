// Languages: the game in any of Steam's languages. Loaded first of the game's scripts (see the list in index.html).
//
// The game is written in English. A translation is a dictionary, lang/<code>.json: { "English text": "translated text" }
// (made by scripts/i18n-extract.js and the translation step; English needs none). Everything the player reads goes
// through it as it appears: the page's text and its tooltips, placeholders and labels (a MutationObserver translates
// whatever the game writes later, menus, panels, notifications), alert and confirm, and text drawn on the map. A text
// with numbers in it is also looked up with each number as {0}, {1}... ("3 factions remain" finds "{0} factions
// remain"), the numbers put back in the translation. A text the dictionary lacks stays in English. The English
// original of each translated piece is remembered, so switching language translates from the English again.
// Arabic reads right to left: each line of text takes its direction from its own letters (the layout stays as it is).

const WOD_LANGS = [
    ['en', 'English'], ['ar', 'العربية'], ['bg', 'Български'], ['zh-CN', '简体中文'], ['zh-TW', '繁體中文'], ['cs', 'Čeština'],
    ['da', 'Dansk'], ['nl', 'Nederlands'], ['fi', 'Suomi'], ['fr', 'Français'], ['de', 'Deutsch'], ['el', 'Ελληνικά'],
    ['hu', 'Magyar'], ['id', 'Bahasa Indonesia'], ['it', 'Italiano'], ['ja', '日本語'], ['ko', '한국어'], ['no', 'Norsk'],
    ['pl', 'Polski'], ['pt-PT', 'Português'], ['pt-BR', 'Português (Brasil)'], ['ro', 'Română'], ['ru', 'Русский'],
    ['es-ES', 'Español (España)'], ['es-419', 'Español (Latinoamérica)'], ['sv', 'Svenska'], ['th', 'ไทย'], ['tr', 'Türkçe'],
    ['uk', 'Українська'], ['vi', 'Tiếng Việt']
];
const WOD_LANG_RTL = new Set(['ar']);

const wodI18n = { lang: 'en', dict: null, cache: new Map(), templates: null, observer: null, applying: false, originals: new WeakMap(), attrOriginals: new WeakMap(), collect: null, ready: null };

// Steam's names for its languages (ISteamApps::GetCurrentGameLanguage).
const WOD_STEAM_LANGS = { english: 'en', arabic: 'ar', bulgarian: 'bg', schinese: 'zh-CN', tchinese: 'zh-TW', czech: 'cs', danish: 'da', dutch: 'nl',
    finnish: 'fi', french: 'fr', german: 'de', greek: 'el', hungarian: 'hu', indonesian: 'id', italian: 'it', japanese: 'ja', koreana: 'ko',
    norwegian: 'no', polish: 'pl', portuguese: 'pt-PT', brazilian: 'pt-BR', romanian: 'ro', russian: 'ru', spanish: 'es-ES', latam: 'es-419',
    swedish: 'sv', thai: 'th', turkish: 'tr', ukrainian: 'uk', vietnamese: 'vi' };
/** The language chosen on this device; on a first run the game's language in Steam (when not English), else the
 *  browser's language when the game has it. */
function wodI18nPickLang() {
    let saved = '';
    try { saved = localStorage.getItem('wodLang') || ''; } catch(_) {}
    if(WOD_LANGS.some(l => l[0] === saved)) return saved;
    const steam = typeof window !== 'undefined' && window.simpleWarsDesktop && WOD_STEAM_LANGS[String(window.simpleWarsDesktop.steamLanguage || '').toLowerCase()];
    if(steam && steam !== 'en') return steam;
    const nav = (navigator.languages && navigator.languages[0]) || navigator.language || 'en';
    const exact = WOD_LANGS.find(l => l[0].toLowerCase() === nav.toLowerCase());
    if(exact) return exact[0];
    const base = nav.toLowerCase().split('-')[0];
    if(base === 'zh') return /tw|hk|hant/i.test(nav) ? 'zh-TW' : 'zh-CN';
    if(base === 'pt') return /br/i.test(nav) ? 'pt-BR' : 'pt-PT';
    if(base === 'es') return /es-es/i.test(nav) ? 'es-ES' : 'es-419';
    if(base === 'nb' || base === 'nn') return 'no';
    const b = WOD_LANGS.find(l => l[0].toLowerCase() === base);
    return b ? b[0] : 'en';
}

// ---------- looking a text up ----------
// A text is found as it is (spaces and tabs as one space), then with every run of whitespace as one space (the page's
// own text, wrapped over lines in index.html), then with its numbers as {0}, {1}..., then by the dictionary's texts
// with values in them ("{0} joined the room" finds "Ana joined the room"; a value that is itself in the dictionary is
// translated too).
const WOD_I18N_NUM = /\d+(?:[.,]\d+)*/g;
const wodI18nHas = (dict, k) => Object.prototype.hasOwnProperty.call(dict, k);
/** The dictionary's texts with values in them, longest first: [{ key, re, order, lit }]. */
function wodI18nPatterns() {
    if(wodI18n.templates) return wodI18n.templates;
    const list = [];
    for(const key of Object.keys(wodI18n.dict || {})) {
        if(key.indexOf('{') < 0) continue;
        const pieces = key.split(/\{(\d+)\}/);
        if(pieces.length < 3) continue;
        const lits = pieces.filter((_, i) => i % 2 === 0), litText = lits.join('');
        if((litText.match(/\p{L}/gu) || []).length < 4) continue;   // ("{0} {1}" would match anything)
        let re = '^';
        const order = [];
        for(let i = 0; i < pieces.length; i++) {
            if(i % 2 === 0) re += pieces[i].replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
            else { re += '([\\s\\S]+?)'; order.push(+pieces[i]); }
        }
        list.push({ key, re: new RegExp(re + '$'), order, lit: lits.reduce((a, b) => b.length > a.length ? b : a, ''), weight: litText.length });
    }
    list.sort((a, b) => b.weight - a.weight);
    return (wodI18n.templates = list);
}
function wodI18nCore(core, depth) {
    const dict = wodI18n.dict;
    const k1 = core.indexOf('\n') < 0 && core.indexOf('\t') < 0 && core.indexOf('  ') < 0 ? core : core.replace(/[ \t]+/g, ' ').replace(/ *\n */g, '\n');
    if(wodI18nHas(dict, k1)) return dict[k1];
    const k2 = /\s\s|[\n\t \r]/.test(k1) ? k1.replace(/\s+/g, ' ') : k1;
    if(k2 !== k1 && wodI18nHas(dict, k2)) return dict[k2];
    if(/\d/.test(core)) {
        for(const k of k2 !== k1 ? [k1, k2] : [k1]) {
            const nums = [];
            const key = k.replace(WOD_I18N_NUM, n => '{' + (nums.push(n) - 1) + '}');
            if(wodI18nHas(dict, key)) return dict[key].replace(/\{(\d+)\}/g, (s, i) => nums[i | 0] != null ? nums[i | 0] : s);
        }
    }
    // (a text the game put together from lines or paragraphs: each line on its own, before a pattern can take several
    // lines as one of its values)
    if(depth === 0 && core.indexOf('\n') >= 0) { const t = wodI18nParts(core, /(\s*\n\s*)/, 0); if(t != null) return t; }
    // (a value that is a list of facts, "3-5 infantry · 1-2 armor": each fact first, or "{0} armor" would take the rest)
    if(depth === 1 && core.indexOf('·') >= 0) { const t = wodI18nParts(core, /(\s*·\s*)/, depth); if(t != null) return t; }
    // (a numbered unit: "10th Infantry" is the dictionary's "{0}th {1}" with the unit's own name in it)
    const om = depth <= 1 && wodI18nHas(dict, '{0}th {1}') ? /^(\d+)(?:st|nd|rd|th) (\p{L}[\s\S]*)$/u.exec(k2) : null;
    if(om) {
        const kind = wodI18nCore(om[2], depth + 1);
        if(kind != null) return dict['{0}th {1}'].replace('{0}', om[1]).replace('{1}', kind);
    }
    for(const p of wodI18nPatterns()) {
        if(p.lit && k2.indexOf(p.lit) < 0) continue;
        const m = p.re.exec(k2);
        if(!m) continue;
        const vals = [];
        for(let j = 0; j < p.order.length; j++) vals[p.order[j]] = m[j + 1];
        return dict[p.key].replace(/\{(\d+)\}/g, (s, i) => {
            const v = vals[i | 0];
            if(v == null) return s;
            const tv = depth < 1 && /\p{L}/u.test(v) ? wodI18nCore(v.trim(), depth + 1) : null;
            return tv != null ? v.replace(v.trim(), tv) : v;
        });
    }
    // (a line of short facts joined by " · ", such as a date, an era and a difficulty: each fact on its own)
    if(depth === 0 && core.indexOf('·') >= 0) { const t = wodI18nParts(core, /(\s*·\s*)/, 0); if(t != null) return t; }
    if(depth === 0 && wodI18n.collect) wodI18n.collect.add(core);
    return null;
}
/** A text cut at sep (a regex with one group: the separators are kept), each part translated on its own; null when no
 *  part has a translation. */
function wodI18nParts(core, sep, depth) {
    const parts = core.split(sep);
    if(parts.length < 2) return null;
    let found = false;
    for(let i = 0; i < parts.length; i += 2) {
        const p = parts[i];
        if(!p || !/\p{L}/u.test(p)) continue;
        const t = wodI18nCore(p, depth);
        if(t != null) { parts[i] = t; found = true; }
    }
    return found ? parts.join('') : null;
}
/** The translation of a piece of text, or null. Leading and trailing spaces are kept as they were. */
function wodI18nLookup(text) {
    if(!wodI18n.dict || typeof text !== 'string' || !text) return null;
    const hit = wodI18n.cache.get(text);
    if(hit !== undefined) return hit;
    let out = null;
    const m = /^(\s*)([\s\S]*?)(\s*)$/.exec(text), core = m[2];
    if(core && /\p{L}/u.test(core)) { const t = wodI18nCore(core, 0); if(t != null) out = m[1] + t + m[3]; }
    if(wodI18n.cache.size > 20000) wodI18n.cache.clear();
    wodI18n.cache.set(text, out);
    return out;
}
/** For code that builds text itself: the translation, or the text as it is. */
function wodT(text) { const t = wodI18nLookup(text); return t == null ? text : t; }
/** The English an element's text was written in (the page may show it translated). Code that builds a text from
 *  what an element shows uses this, so the text it builds is English and is translated whole. */
function wodEnglishText(el) {
    if(!el) return '';
    if(!wodI18n.dict) return el.textContent;
    let s = '';
    const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    for(let n = w.nextNode(); n; n = w.nextNode()) { const o = wodI18n.originals.get(n); s += o && n.nodeValue === o.out ? o.en : n.nodeValue; }
    return s;
}

// ---------- the page ----------
const WOD_I18N_ATTRS = ['title', 'placeholder', 'aria-label', 'alt', 'data-label'];
const WOD_I18N_SKIP = new Set(['SCRIPT', 'STYLE', 'TEXTAREA', 'CODE', 'PRE', 'svg', 'CANVAS']);
function wodI18nSkip(el) {
    for(let e = el; e && e.nodeType === 1; e = e.parentElement) if(WOD_I18N_SKIP.has(e.nodeName) || e.hasAttribute('data-no-i18n') || e.isContentEditable) return true;
    return false;
}
function wodI18nText(node) {
    const orig = wodI18n.originals.get(node), cur = node.nodeValue;
    // (the game wrote a new text since: that is the English now)
    const english = orig && cur === orig.out ? orig.en : cur;
    const t = wodI18n.lang === 'en' ? null : wodI18nLookup(english);
    const want = t == null ? english : t;
    if(cur !== want) node.nodeValue = want;
    if(t == null) wodI18n.originals.delete(node); else wodI18n.originals.set(node, { en: english, out: want });
}
function wodI18nAttrs(el) {
    let store = wodI18n.attrOriginals.get(el);
    for(const a of WOD_I18N_ATTRS) {
        if(!el.hasAttribute(a)) continue;
        const cur = el.getAttribute(a), prev = store && store[a];
        const english = prev && cur === prev.out ? prev.en : cur;
        const t = wodI18n.lang === 'en' ? null : wodI18nLookup(english);
        const want = t == null ? english : t;
        if(cur !== want) el.setAttribute(a, want);
        if(t != null) { if(!store) wodI18n.attrOriginals.set(el, store = {}); store[a] = { en: english, out: want }; }
        else if(store) delete store[a];
    }
    // (a date: <time datetime="..."> shows it the way the language writes dates)
    if(el.nodeName === 'TIME' && el.getAttribute('datetime') && el.childNodes.length === 1 && el.firstChild.nodeType === 3) {
        const prev = store && store.time, cur = el.firstChild.nodeValue, english = prev && cur === prev.out ? prev.en : cur;
        let want = english;
        const when = new Date(el.getAttribute('datetime'));
        if(wodI18n.lang !== 'en' && wodI18n.dict && !isNaN(when.getTime())) {
            try {
                if(!wodI18n.dateFormat || wodI18n.dateFormat.lang !== wodI18n.lang) wodI18n.dateFormat = { lang: wodI18n.lang, f: new Intl.DateTimeFormat(wodI18n.lang, { dateStyle: 'medium', timeStyle: 'short' }) };
                want = wodI18n.dateFormat.f.format(when);
            } catch(_) {}
        }
        if(cur !== want) el.firstChild.nodeValue = want;
        if(want !== english) { if(!store) wodI18n.attrOriginals.set(el, store = {}); store.time = { en: english, out: want }; }
        else if(store) delete store.time;
    }
    // (an input button's caption is its value)
    if(el.nodeName === 'INPUT' && (el.type === 'button' || el.type === 'submit') && el.value) {
        const prev = store && store.value, cur = el.value, english = prev && cur === prev.out ? prev.en : cur;
        const t = wodI18n.lang === 'en' ? null : wodI18nLookup(english);
        if(t != null && cur !== t) { el.value = t; if(!store) wodI18n.attrOriginals.set(el, store = {}); store.value = { en: english, out: t }; }
    }
}
/** Translates root and everything in it. parentChecked: root's parent is known to be translated (not skipped). */
function wodI18nWalk(root, parentChecked) {
    if(!root) return;
    if(root.nodeType === 3) { if(parentChecked || !wodI18nSkip(root.parentElement)) wodI18nText(root); return; }
    if(root.nodeType !== 1 && root.nodeType !== 9 && root.nodeType !== 11) return;
    if(root.nodeType === 1 && (parentChecked ? WOD_I18N_SKIP.has(root.nodeName) || root.hasAttribute('data-no-i18n') || root.isContentEditable : wodI18nSkip(root))) return;
    if(root.nodeType === 1) wodI18nAttrs(root);
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, {
        acceptNode: n => n.nodeType === 1 && WOD_I18N_SKIP.has(n.nodeName) || n.nodeType === 1 && n.hasAttribute('data-no-i18n') ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT
    });
    for(let n = walker.nextNode(); n; n = walker.nextNode()) { if(n.nodeType === 3) wodI18nText(n); else wodI18nAttrs(n); }
}
function wodI18nObserve() {
    if(wodI18n.observer || typeof MutationObserver === 'undefined') return;
    wodI18n.observer = new MutationObserver(list => {
        if(wodI18n.applying) return;
        wodI18n.applying = true;
        try {
            for(const m of list) {
                if(m.type === 'childList') {
                    if(!m.addedNodes.length || wodI18nSkip(m.target)) continue;
                    for(const n of m.addedNodes) if(n.isConnected) wodI18nWalk(n, true);
                }
                else if(m.type === 'characterData') { if(!wodI18nSkip(m.target.parentElement)) wodI18nText(m.target); }
                else if(m.type === 'attributes' && m.target.nodeType === 1 && !wodI18nSkip(m.target)) wodI18nAttrs(m.target);
            }
        } finally { wodI18n.observer.takeRecords(); wodI18n.applying = false; }
    });
    wodI18n.observer.observe(document.documentElement, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: WOD_I18N_ATTRS });
}

// ---------- text drawn on the map, and the browser's own dialogs ----------
function wodI18nPatchNative() {
    if(wodI18nPatchNative.done) return;
    wodI18nPatchNative.done = true;
    const P = CanvasRenderingContext2D.prototype;
    for(const name of ['fillText', 'strokeText', 'measureText']) {
        const f = P[name];
        P[name] = function(text, ...rest) { return f.call(this, wodI18n.dict && typeof text === 'string' ? wodT(text) : text, ...rest); };
    }
    for(const name of ['alert', 'confirm', 'prompt']) {
        const f = window[name];
        if(typeof f === 'function') window[name] = function(msg, ...rest) { return f.call(window, wodI18n.dict && typeof msg === 'string' ? wodT(msg) : msg, ...rest); };
    }
}

// ---------- choosing ----------
async function wodI18nLoad(lang) {
    if(lang === 'en') return null;
    const res = await fetch('lang/' + lang + '.json', { cache: 'no-cache' });
    if(!res.ok) throw new Error('No translation for ' + lang);
    const dict = await res.json();
    return dict && typeof dict === 'object' ? dict : null;
}
/** Switches the game's language (remembered on this device). */
async function wodSetLanguage(lang) {
    if(!WOD_LANGS.some(l => l[0] === lang)) lang = 'en';
    let dict = null;
    try { dict = await wodI18nLoad(lang); } catch(e) { console.warn('[i18n]', e.message); lang = 'en'; }
    wodI18n.lang = lang; wodI18n.dict = dict; wodI18n.cache.clear(); wodI18n.templates = null;
    try { localStorage.setItem('wodLang', lang); } catch(_) {}
    document.documentElement.lang = lang;
    document.documentElement.classList.toggle('wod-rtl', WOD_LANG_RTL.has(lang));
    if(dict) { wodI18nPatchNative(); wodI18nObserve(); }
    wodI18n.applying = true;
    try { wodI18nWalk(document.body); } finally { if(wodI18n.observer) wodI18n.observer.takeRecords(); wodI18n.applying = false; }
    wodI18nFillSelects();
    window.dispatchEvent(new CustomEvent('wod-language', { detail: { lang } }));
    return lang;
}

/** The language picker: a list of every language, each in its own name. */
function wodOpenLanguagePicker() {
    let dlg = document.getElementById('wodLangDlg');
    if(!dlg) {
        dlg = document.createElement('div');
        dlg.id = 'wodLangDlg';
        dlg.className = 'wod-lang-dialog hidden';
        dlg.setAttribute('role', 'dialog'); dlg.setAttribute('aria-modal', 'true'); dlg.setAttribute('aria-label', 'Language');
        dlg.innerHTML = '<div class="wod-lang-card"><h2>Language</h2><div class="wod-lang-list" data-no-i18n>' +
            WOD_LANGS.map(([code, name]) => '<button type="button" data-lang="' + code + '" lang="' + code + '">' + name + '</button>').join('') +
            '</div><button type="button" class="wod-editor-btn wod-lang-close">Close</button></div>';
        document.body.appendChild(dlg);
        dlg.addEventListener('click', ev => {
            const b = ev.target.closest('[data-lang]');
            if(b) { void wodSetLanguage(b.dataset.lang).then(() => dlg.classList.add('hidden')); return; }
            if(ev.target === dlg || ev.target.closest('.wod-lang-close')) dlg.classList.add('hidden');
        });
        dlg.addEventListener('keydown', ev => { if(ev.key === 'Escape') { ev.stopPropagation(); dlg.classList.add('hidden'); } });
    }
    dlg.querySelectorAll('[data-lang]').forEach(b => b.classList.toggle('active', b.dataset.lang === wodI18n.lang));
    dlg.classList.remove('hidden');
    dlg.querySelector('[data-lang].active, [data-lang]')?.focus();
}

function wodI18nFillSelects() {
    document.querySelectorAll('select.wod-lang-select').forEach(sel => {
        if(!sel.options.length) for(const [code, name] of WOD_LANGS) { const o = document.createElement('option'); o.value = code; o.textContent = name; o.lang = code; sel.appendChild(o); }
        sel.value = wodI18n.lang === 'xx' ? 'en' : wodI18n.lang;
    });
    document.querySelectorAll('.wod-lang-current').forEach(e => { e.textContent = (WOD_LANGS.find(l => l[0] === wodI18n.lang) || WOD_LANGS[0])[1]; });
    document.querySelectorAll('.wod-lang-code').forEach(e => { e.textContent = (wodI18n.lang || 'en').toUpperCase(); });
}
if(document.readyState === 'loading') document.addEventListener('DOMContentLoaded', wodI18nFillSelects, { once: true }); else wodI18nFillSelects();

// (collecting: ?i18nCollect=1 records every text the dictionary lacks, for scripts/i18n-extract.js)
try { if(/[?&]i18nCollect=1/.test(location.search)) wodI18n.collect = new Set(); } catch(_) {}

wodI18n.ready = (async () => {
    const lang = wodI18n.collect ? 'xx' : wodI18nPickLang();
    if(wodI18n.collect) {
        // (collecting: an empty dictionary, so every text is looked up and recorded)
        wodI18n.dict = {}; wodI18n.lang = 'xx';
        if(document.readyState === 'loading') await new Promise(r => document.addEventListener('DOMContentLoaded', r, { once: true }));
        wodI18nPatchNative(); wodI18nObserve(); wodI18nWalk(document.body);
        return 'xx';
    }
    if(lang === 'en') { document.documentElement.lang = 'en'; return 'en'; }
    if(document.readyState === 'loading') await new Promise(r => document.addEventListener('DOMContentLoaded', r, { once: true }));
    return wodSetLanguage(lang);
})();
