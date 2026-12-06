'use strict';
// Checks the shipped translations (lang/<code>.json) for mistakes a reader would see at once: letters from the wrong
// alphabet inside a word (a Latin "p" in a Cyrillic word), another language's letters (Russian ы in Ukrainian,
// simplified Chinese in Traditional), broken encodings (Ã©, â€™, �), English left untranslated, missing or extra
// {0} values, doubled or stray spaces, unbalanced brackets and quotes.
//
//   node scripts/i18n-lint.js [codes] [--list N]     prints a count per check and per language (--list: N examples each)
//   node scripts/i18n-lint.js [codes] --json FILE    writes every finding as { code: [[check, english, translation]] }
//   node scripts/i18n-lint.js [codes] --fix          fixes what is safe to fix by itself (spaces, encodings) in place
const fs = require('fs'), path = require('path');
const ROOT = path.resolve(__dirname, '..');
const SOURCE = JSON.parse(fs.readFileSync(path.join(__dirname, 'i18n-source.json'), 'utf8'));
const LANGS = (() => { const src = /const WOD_LANGS = \[[\s\S]*?\];/.exec(fs.readFileSync(path.join(ROOT, 'js/i18n.js'), 'utf8'))[0]; return [...src.matchAll(/\['([\w-]+)', '/g)].map(m => m[1]).filter(c => c !== 'en'); })();
const args = process.argv.slice(2);
const argOf = name => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : null; };
const codes = (() => { const c = args.filter((a, i) => !a.startsWith('--') && !(i > 0 && args[i - 1].startsWith('--') && args[i - 1] !== '--fix')); return c.length ? c : LANGS; })();

const CYRILLIC = new Set(['ru', 'uk', 'bg']), GREEK = new Set(['el']), CJK = new Set(['zh-CN', 'zh-TW', 'ja']);
const NON_LATIN = new Set([...CYRILLIC, ...GREEK, ...CJK, 'ko', 'th', 'ar']);
// (letters that look alike across alphabets: inside a word of the other alphabet they are a mistake)
const LATIN_LOOKALIKE = /[aceopxyABCEHKMOPTXy]/;
// (each language's own letters, beyond the basic ones: a word with letters of a neighbouring language is suspect)
const FOREIGN_LETTERS = {
    uk: /[ыэъЫЭЪёЁ]/, ru: /[іїєґІЇЄҐ]/, bg: /[ыэЫЭёЁіїєІЇЄ]/,
    'pt-BR': /[ñÑ]/, 'pt-PT': /[ñÑ]/, 'es-ES': /[ãõÃÕçÇ]/, 'es-419': /[ãõÃÕçÇ]/, it: /[ñÑãõ]/,
    de: /[ñãõçåøæ]/, fr: /[ñãõåøæäöß]/, nl: /[ñãõçåøæß]/, sv: /[ñãõçøæß]/, da: /[ñãõçäöß]/, no: /[ñãõçäöß]/,
    fi: /[ñãõçåøæß]/, pl: /[ñãõçåøæäöüß]/, cs: /[ñãõçåøæäöüßąęł]/, ro: /[ñãõçåøæäöüßąęł]/, hu: /[ñãõçåøæßąęł]/,
    tr: /[ñãõåøæßąęł]/, id: /[ñãõçåøæäöüßąęł]/, vi: /[ñçåøæäüßąęł]/
};
// (simplified-only and traditional-only forms of common characters: the wrong set in a Chinese dictionary)
const SIMPLIFIED_ONLY = '这个们来时会说对没开关进过还样发经问题点战军队击败胜负设选择单国际敌镇资钱币种数据线络连载图让请总术机门间实现应该电视读写听话语认识记忆为办务动态产业农营养斗结继续帮声乐显隐状级场损员输赢复页张处边岛陆湾桥舰炮枪弹补给医厂钢铁马骑车轮头楼区联';
const TRADITIONAL_ONLY = '這個們來時會說對沒開關進過還樣發經問題點戰軍隊擊敗勝負設選擇單國際敵鎮資錢幣種數據線絡連載圖讓請總術機門間實現應該電視讀寫聽話語認識記憶為辦務動態產業農營養鬥結繼續幫聲樂顯隱狀級場損員輸贏復頁張處邊島陸灣橋艦砲槍彈補給醫廠鋼鐵馬騎車輪頭樓區聯';
const MOJIBAKE = /Ã[\u0080-¿]|â€|Â[ -¿]|�|ï¿½|Ð[\u0080-¿]/;
const marks = s => (s.match(/\{\d+\}/g) || []).sort().join('');
const pairs = { '(': ')', '[': ']', '«': '»', '「': '」', '『': '』', '（': '）', '【': '】' };

function check(code, en, t) {
    const out = [];
    if(typeof t !== 'string') return out;
    if(MOJIBAKE.test(t)) out.push('broken encoding');
    if(marks(t) !== marks(en)) out.push('values {n} differ');
    if(t !== t.trim() && en === en.trim()) out.push('space at start or end');
    if(/ {2,}/.test(t) && !/ {2,}/.test(en)) out.push('double space');
    if(/[​‌‍⁠﻿]/.test(t) && code !== 'th' && code !== 'ar') out.push('invisible character');
    // (another alphabet's look-alike letter inside a word)
    if(CYRILLIC.has(code) && /[Ѐ-ӿ][A-Za-z]|[A-Za-z][Ѐ-ӿ]/.test(t)) {
        const bad = t.split(/[^\p{L}]+/u).filter(w => /[Ѐ-ӿ]/.test(w) && LATIN_LOOKALIKE.test(w));
        if(bad.length) out.push('Latin letter in a Cyrillic word: ' + bad.slice(0, 3).join(', '));
    }
    if(GREEK.has(code)) {
        const bad = t.split(/[^\p{L}]+/u).filter(w => /[Ͱ-Ͽ]/.test(w) && /[A-Za-z]/.test(w));
        if(bad.length) out.push('Latin letter in a Greek word: ' + bad.slice(0, 3).join(', '));
    }
    if(FOREIGN_LETTERS[code] && FOREIGN_LETTERS[code].test(t.replace(/\{\d+\}/g, '')) && !FOREIGN_LETTERS[code].test(en)) out.push('letter from another language');
    if(code === 'zh-TW' || code === 'zh-CN') {
        const wrong = code === 'zh-TW' ? SIMPLIFIED_ONLY : TRADITIONAL_ONLY, hits = [...t].filter(ch => wrong.includes(ch));
        if(hits.length) out.push((code === 'zh-TW' ? 'simplified' : 'traditional') + ' characters: ' + [...new Set(hits)].join(''));
    }
    if(code === 'ja' && /[这个们时说对开关进过还样发经问题战军队击败胜负设选择际敌镇资钱币种线络连载让请总术门间实现应该电视读听话语认识记忆办务动态产业农营养斗结继续帮显隐级场损员输赢复页张处边岛陆桥舰炮枪弹补给厂钢铁马骑车轮头楼联]/.test(t)) out.push('simplified Chinese characters');
    if(code === 'ko' && /[぀-ヿ]/.test(t)) out.push('Japanese kana in Korean');
    if(code === 'ar' && /[پچژگڤ]/.test(t)) out.push('Persian/Urdu letters in Arabic');
    if(code === 'th' && /[฀-๿]/.test(t) === false && /[A-Za-z]{4,}/.test(en.replace(/\{\d+\}/g, '')) && /[A-Za-z]{4,}/.test(t)) out.push('no Thai letters');
    // (English left as it was: a text of real words that comes back the same)
    const words = en.replace(/\{\d+\}/g, '').match(/[A-Za-z]{3,}/g) || [];
    if(t === en && words.length >= 2 && !/^[A-Z][\w-]*( [A-Z][\w-]*)*$/.test(en.trim())) out.push('untranslated');
    else if(NON_LATIN.has(code) && words.length >= 3) {
        const latin = (t.replace(/\{\d+\}/g, '').match(/[A-Za-z]{3,}/g) || []).filter(w => !/^(AI|MP|HP|XP|FPS|Steam|Simple|Wars|NATO|JSON|HTTP|HTTPS|LAN|URL|ID|OK|Alt|Ctrl|Shift|Esc|Space|Tab|Enter|WASD|Discord)$/i.test(w));
        if(latin.length >= 3) out.push('English words left: ' + latin.slice(0, 4).join(' '));
    }
    // (brackets and quotes opened and never closed)
    for(const [o, c] of Object.entries(pairs)) {
        const no = t.split(o).length - 1, nc = t.split(c).length - 1, eo = en.split(o).length - 1, ec = en.split(c).length - 1;
        if(no !== nc && eo === ec) { out.push('unbalanced ' + o + c); break; }
    }
    // („ opens and “ or ” closes)
    if((t.split('„').length - 1) > (t.split('“').length - 1) + (t.split('”').length - 1)) out.push('unbalanced „');
    return out;
}

const all = {}, counts = {};
let total = 0;
for(const code of codes) {
    const file = path.join(ROOT, 'lang', code + '.json'), d = JSON.parse(fs.readFileSync(file, 'utf8'));
    const found = [];
    let fixed = 0;
    for(const en of SOURCE) {
        let t = d[en];
        if(typeof t !== 'string') continue;
        if(args.includes('--fix')) {
            let f = t;
            if(en === en.trim()) f = f.trim();
            if(!/ {2,}/.test(en)) f = f.replace(/ {2,}/g, ' ');
            if(code !== 'th' && code !== 'ar') f = f.replace(/[​⁠﻿]/g, '');
            if(f !== t && marks(f) === marks(en)) { d[en] = t = f; fixed++; }
        }
        for(const c of check(code, en, t)) { found.push([c, en, t]); const k = c.replace(/:.*$/, ''); counts[k] = counts[k] || {}; counts[k][code] = (counts[k][code] || 0) + 1; }
    }
    if(fixed) {
        const lines = SOURCE.filter(k => Object.prototype.hasOwnProperty.call(d, k)).map(k => JSON.stringify(k) + ': ' + JSON.stringify(d[k]));
        fs.writeFileSync(file, '{\n' + lines.join(',\n') + '\n}\n');
        console.log(code + ': fixed ' + fixed);
    }
    all[code] = found; total += found.length;
}
const n = +argOf('--list') || 0;
for(const [k, by] of Object.entries(counts)) console.log(k.padEnd(34) + Object.entries(by).map(([c, v]) => c + ' ' + v).join(', '));
if(n) for(const code of codes) for(const [c, en, t] of all[code].slice(0, n)) console.log(code + ' | ' + c + ' | ' + JSON.stringify(en.slice(0, 70)) + ' -> ' + JSON.stringify(t.slice(0, 90)));
if(argOf('--json')) fs.writeFileSync(argOf('--json'), JSON.stringify(all, null, 1) + '\n');
console.log(total + ' findings in ' + codes.length + ' languages');
