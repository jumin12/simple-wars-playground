'use strict';
// Gathers every English text the player can read, for the translations (js/i18n.js explains how they are used).
//
//   node scripts/i18n-extract.js            writes scripts/i18n-source.json: the list of texts to translate
//   node scripts/i18n-extract.js --stats    also prints how many texts each file gave, and a sample of each
//
// Sources:
//   index.html      every text between tags, and the title / placeholder / aria-label / alt / data-label attributes
//   the scripts     string literals and template literals, joined across + into one text with {0}, {1}... where the
//                   game puts a value; HTML inside them is cut into its texts the way the page will show them.
//                   Code-like strings (ids, classes, selectors, CSS, file names, event names) are left out, and so
//                   are strings given to console, querySelector, addEventListener, classList and the like.
//   missions        the briefings, objectives and descriptions of the built-in missions, the shop's historical
//                   battles and their manifests, and the names of the units, towns, places and events on their maps
//   scripts/i18n-runtime.json: texts seen while playing (scripts/i18n-collect.js), with each number
//                   turned into {0}, {1}...
//   extra           texts the game builds that the rules above leave out (EXTRA_KEYS below)
// Not translated: the developer and admin tools.
const fs = require('fs'), path = require('path');
const ROOT = path.resolve(__dirname, '..');
const STATS = process.argv.includes('--stats');

const SKIP_SCRIPTS = new Set(['js/admin.js', 'js/dev.js', 'ancient-civ-svg-bundle.js',
    'hd-relief.js', 'map-gen-worker.js', 'diorama-3d.js', 'premium-unit-art.js', 'js/workers.js']);
// (short number forms the game shows, too short for the rules in keyOf, and a numbered unit: js/i18n.js reads
// "10th Infantry" as "{0}th {1}" with the unit's own name in {1})
const EXTRA_KEYS = ['{0}th {1}', '+${0}/s', '-${0}/s', '−${0}/s', '${0}/s', '+{0}/s', '~{0}/s', '~{0}-{1}/s', '{0}g', '{0} s', '{0}s', '{0}k',
    '{0} / {1}k', '{0} / {1} XP', '{0}x', '{0}v{1}', '+${0}/min', '+{0}/min',
    // (the mission list's trigger summary, js/missions.js wodMissionTriggerSummary: since 2026-12-14 every mission shows
    // just this one)
    'timer'];

// ---------------------------------------------------------------- reading JavaScript
const KEYWORDS_BEFORE_REGEX = new Set(['return', 'typeof', 'instanceof', 'in', 'of', 'new', 'delete', 'void', 'throw', 'case', 'do', 'else', 'yield', 'await']);
const PUNCT = ['>>>=', '...', '===', '!==', '**=', '<<=', '>>=', '>>>', '&&=', '||=', '??=', '=>', '==', '!=', '<=', '>=', '&&', '||', '??', '?.',
    '++', '--', '+=', '-=', '*=', '/=', '%=', '&=', '|=', '^=', '**', '<<', '>>'];
function readEscape(src, j) {
    const c = src[j + 1];
    const simple = { n: '\n', t: '\t', r: '\r', b: '\b', f: '\f', v: '\v', 0: '\0' };
    if(c in simple && !(c === '0' && /[0-9]/.test(src[j + 2]))) return { v: simple[c], end: j + 2 };
    if(c === 'x') return { v: String.fromCharCode(parseInt(src.substr(j + 2, 2), 16)), end: j + 4 };
    if(c === 'u') {
        if(src[j + 2] === '{') { const e = src.indexOf('}', j); return { v: String.fromCodePoint(parseInt(src.slice(j + 3, e), 16)), end: e + 1 }; }
        return { v: String.fromCharCode(parseInt(src.substr(j + 2, 4), 16)), end: j + 6 };
    }
    if(c === '\r' && src[j + 2] === '\n') return { v: '', end: j + 3 };
    if(c === '\n' || c === '\r') return { v: '', end: j + 2 };
    return { v: c, end: j + 2 };
}
function readStr(src, i, q) {
    let j = i + 1, v = '';
    while(j < src.length && src[j] !== q) {
        if(src[j] === '\\') { const e = readEscape(src, j); v += e.v; j = e.end; continue; }
        if(src[j] === '\n') break;  // (not a string after all)
        v += src[j++];
    }
    return { v, end: j + 1 };
}
function readTpl(src, i) {
    let j = i + 1, cur = '';
    const parts = [], exprs = [];
    while(j < src.length) {
        const c = src[j];
        if(c === '\\') { const e = readEscape(src, j); cur += e.v; j = e.end; continue; }
        if(c === '`') { j++; break; }
        if(c === '$' && src[j + 1] === '{') {
            parts.push(cur); cur = '';
            const inner = lex(src, j + 2, true);
            exprs.push(inner.tokens); j = inner.end; continue;
        }
        cur += c; j++;
    }
    parts.push(cur);
    return { parts, exprs, end: j };
}
function readRegex(src, i) {
    let j = i + 1, inClass = false;
    while(j < src.length) {
        const c = src[j];
        if(c === '\\') { j += 2; continue; }
        if(c === '\n') return i + 1;
        if(inClass) { if(c === ']') inClass = false; }
        else if(c === '[') inClass = true;
        else if(c === '/') { j++; break; }
        j++;
    }
    while(/[a-z]/i.test(src[j] || '')) j++;
    return j;
}
function regexAllowed(prev) {
    if(!prev) return true;
    if(prev.t === 'id') return KEYWORDS_BEFORE_REGEX.has(prev.v);
    if(prev.t !== 'p') return false;
    return !(prev.v === ')' || prev.v === ']' || prev.v === '}' || prev.v === '++' || prev.v === '--');
}
/** Tokens of src from i (up to the } that closes a template's ${ when untilBrace). */
function lex(src, i, untilBrace) {
    const toks = [], n = src.length;
    let depth = 0;
    while(i < n) {
        const c = src[i];
        if(c === ' ' || c === '\t' || c === '\n' || c === '\r' || c === '﻿' || c === ' ') { i++; continue; }
        if(c === '/' && src[i + 1] === '/') { const e = src.indexOf('\n', i); i = e < 0 ? n : e; continue; }
        if(c === '/' && src[i + 1] === '*') { const e = src.indexOf('*/', i + 2); i = e < 0 ? n : e + 2; continue; }
        if(c === '\'' || c === '"') { const r = readStr(src, i, c); toks.push({ t: 'str', v: r.v, s: i }); i = r.end; continue; }
        if(c === '`') { const r = readTpl(src, i); toks.push({ t: 'tpl', parts: r.parts, exprs: r.exprs, s: i }); i = r.end; continue; }
        if(/[A-Za-z_$\u0080-￿]/.test(c)) {
            let j = i + 1; while(j < n && /[\w$\u0080-￿]/.test(src[j])) j++;
            toks.push({ t: 'id', v: src.slice(i, j), s: i }); i = j; continue;
        }
        if(/[0-9]/.test(c) || c === '.' && /[0-9]/.test(src[i + 1])) {
            let j = i + 1; while(j < n && (/[\w.]/.test(src[j]) || (src[j] === '+' || src[j] === '-') && /[eE]/.test(src[j - 1]) && !/^0x/i.test(src.slice(i, j)))) j++;
            toks.push({ t: 'num', v: src.slice(i, j), s: i }); i = j; continue;
        }
        if(c === '/' && regexAllowed(toks[toks.length - 1])) { const e = readRegex(src, i); toks.push({ t: 're', s: i }); i = e; continue; }
        if(untilBrace) {
            if(c === '{') depth++;
            else if(c === '}') { if(depth === 0) return { tokens: toks, end: i + 1 }; depth--; }
        }
        let p = c;
        for(const q of PUNCT) if(src.startsWith(q, i)) { p = q; break; }
        toks.push({ t: 'p', v: p, s: i }); i += p.length;
    }
    return { tokens: toks, end: n };
}

// ---------------------------------------------------------------- joining a + b + c into one text
const PH = '\u0000';
const STOP_P = new Set([',', ';', ':', '?', '&&', '||', '??', '===', '!==', '==', '!=', '<', '>', '<=', '>=', '=>', '=', '+=', '-=', '*=', '/=',
    '%=', '&&=', '||=', '??=', '...', '+']);
const STOP_ID = new Set(['return', 'throw', 'case', 'else', 'do', 'yield', 'var', 'let', 'const', 'if', 'while', 'for']);
const isStop = t => t.t === 'p' && STOP_P.has(t.v) || t.t === 'id' && STOP_ID.has(t.v);
/** Index just past the operand that starts at q (forwards). */
function operandEnd(toks, q) {
    let d = 0, k = q;
    for(; k < toks.length; k++) {
        const t = toks[k];
        if(t.t === 'p' && (t.v === '(' || t.v === '[' || t.v === '{')) { d++; continue; }
        if(t.t === 'p' && (t.v === ')' || t.v === ']' || t.v === '}')) { if(d === 0) break; d--; continue; }
        if(d === 0 && isStop(t)) break;
    }
    return k;
}
/** Index of the first token of the operand that ends at p (backwards). */
function operandStart(toks, p) {
    let d = 0, k = p;
    for(; k >= 0; k--) {
        const t = toks[k];
        if(t.t === 'p' && (t.v === ')' || t.v === ']' || t.v === '}')) { d++; continue; }
        if(t.t === 'p' && (t.v === '(' || t.v === '[' || t.v === '{')) { if(d === 0) break; d--; continue; }
        if(d === 0 && isStop(t)) break;
    }
    return k + 1;
}
const literalText = t => t.t === 'str' ? t.v : t.parts.join(PH);
const isLiteral = t => t && (t.t === 'str' || t.t === 'tpl');
/** The text the chain through toks[k] builds (PH where a value goes), marking the literals it used. */
function chainAt(toks, k, used) {
    let s = literalText(toks[k]);
    used.add(k);
    // (values before it)
    let p = k - 1;
    while(p >= 1 && toks[p].t === 'p' && toks[p].v === '+') {
        const st = operandStart(toks, p - 1);
        if(st > p - 1) break;
        s = PH + s; p = st - 1;
    }
    // (and after it)
    let q = k + 1;
    while(q < toks.length && toks[q].t === 'p' && toks[q].v === '+') {
        const nx = toks[q + 1];
        if(isLiteral(nx) && !(toks[q + 2] && toks[q + 2].t === 'p' && (toks[q + 2].v === '.' || toks[q + 2].v === '['))) {
            s += literalText(nx); used.add(q + 1); q += 2; continue;
        }
        const e = operandEnd(toks, q + 1);
        if(e === q + 1) break;
        s += PH; q = e;
    }
    return s;
}

const DENY_CALLEES = /(^|\.)(log|warn|error|info|debug|trace|querySelector|querySelectorAll|getElementById|getElementsByClassName|getElementsByTagName|getElementsByName|closest|matches|addEventListener|removeEventListener|dispatchEvent|CustomEvent|Event|require|fetch|getItem|setItem|removeItem|createElement|createElementNS|createTextNode|setProperty|getPropertyValue|removeProperty|RegExp|toggleAttribute|removeAttribute|getAttribute|hasAttribute|importScripts|Worker|Audio|postMessage|toLocaleString|toLocaleDateString|toLocaleTimeString|Intl\.\w+|NumberFormat|DateTimeFormat|getContext|createLinearGradient|createRadialGradient|createPattern|wodMpSend|send|wodSfx|playSound|wodPlaySfx|wodProgressFlag|track|keyFor|hasOwnProperty|includes|startsWith|endsWith|indexOf|split|replace|replaceAll|join|match|test|exec|search|padStart|padEnd|toFixed|charAt|localeCompare|insertAdjacentHTML_never)$/;
const DENY_CALLEE_OBJECTS = /^(console|classList|localStorage|sessionStorage|JSON|Object|Reflect|Math|Number|Date|performance|navigator|crypto|caches)\./;
const DENY_FIRST_ARG = /(^|\.)(setAttribute|insertAdjacentHTML|insertAdjacentElement|on|off|emit)$/;
const DENY_OWNERS = /^(cityPrefixes|cityStarts|cityRoots|WOD_LANGS|MIME|KEYS?|WOD_PROGRESS_KEYS|WOD_KEYBIND_DEFAULT_KEYS|WOD_PROFILE_NAME_WORDS)$/;
/** The callee in front of the ( at k: foo.bar.baz */
function calleeAt(toks, k) {
    const names = [];
    let p = k - 1;
    if(toks[p] && toks[p].t === 'id') {
        names.unshift(toks[p].v); p--;
        while(p >= 1 && toks[p].t === 'p' && (toks[p].v === '.' || toks[p].v === '?.') && toks[p - 1].t === 'id') { names.unshift(toks[p - 1].v); p -= 2; }
    }
    return names.join('.');
}
function ownerAt(toks, k) {
    const p = toks[k - 1], q = toks[k - 2];
    if(p && p.t === 'p' && (p.v === '=' || p.v === ':') && q && (q.t === 'id' || q.t === 'str')) return q.v;
    return '';
}
/** Every candidate text of one token list (and of the templates' ${} inside it). */
function scanTokens(toks, emit) {
    const stack = [], used = new Set();
    for(let k = 0; k < toks.length; k++) {
        const t = toks[k];
        if(t.t === 'p') {
            if(t.v === '(' || t.v === '[' || t.v === '{') {
                const callee = t.v === '(' ? calleeAt(toks, k) : '';
                const outer = stack[stack.length - 1];
                stack.push({ v: t.v, callee, arg: 0, owner: t.v !== '(' ? ownerAt(toks, k) || (outer && outer.owner && t.v === '{' ? '' : '') : '',
                    denied: !!(outer && outer.denied) });
                continue;
            }
            if(t.v === ')' || t.v === ']' || t.v === '}') { stack.pop(); continue; }
            if(t.v === ',' && stack.length) stack[stack.length - 1].arg++;
            continue;
        }
        if(t.t === 'tpl') for(const ex of t.exprs) scanTokens(ex, emit);
        if(!isLiteral(t) || used.has(k)) continue;
        const top = stack[stack.length - 1];
        let denied = false;
        for(const f of stack) if(f.owner && DENY_OWNERS.test(f.owner)) denied = true;
        if(top && top.v === '(' && top.callee) {
            if(DENY_CALLEES.test(top.callee) || DENY_CALLEE_OBJECTS.test(top.callee + '.')) denied = true;
            if(top.arg === 0 && DENY_FIRST_ARG.test(top.callee)) denied = true;
        }
        // (a comparison: x === 'Some text' is never shown; a key: obj['x'], case 'x':)
        const prev = toks[k - 1], next = toks[k + 1];
        if(prev && prev.t === 'p' && ['===', '!==', '==', '!='].includes(prev.v)) denied = true;
        if(next && next.t === 'p' && ['===', '!==', '==', '!='].includes(next.v)) denied = true;
        if(prev && prev.t === 'id' && prev.v === 'case') denied = true;
        if(prev && prev.t === 'p' && prev.v === '[' && next && next.t === 'p' && next.v === ']' && toks[k - 2] && (toks[k - 2].t === 'id' || toks[k - 2].v === ')' || toks[k - 2].v === ']')) denied = true;
        if(prev && prev.t === 'id' && (prev.v === 'in' || prev.v === 'typeof')) denied = true;
        if(next && next.t === 'id' && next.v === 'in') denied = true;
        // (an object key: { 'a b': 1 })
        if(next && next.t === 'p' && next.v === ':' && prev && prev.t === 'p' && (prev.v === '{' || prev.v === ',') && top && top.v === '{') denied = true;
        const s = chainAt(toks, k, used);
        if(!denied) emit(s);
    }
}

// ---------------------------------------------------------------- texts in HTML
const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: '\'', nbsp: ' ', mdash: '—', ndash: '–', hellip: '…', times: '×', middot: '·',
    rarr: '→', larr: '←', uarr: '↑', darr: '↓', copy: '©', reg: '®', trade: '™', bull: '•', deg: '°', laquo: '«', raquo: '»', minus: '−', check: '✓',
    rsquo: '’', lsquo: '‘', ldquo: '“', rdquo: '”', thinsp: ' ', ensp: ' ', emsp: ' ', le: '≤', ge: '≥', plusmn: '±', frac12: '½', star: '☆' };
const decodeEntities = s => s.replace(/&(#x[0-9a-f]+|#\d+|[a-z][a-z0-9]*);/gi, (m, e) => {
    if(e[0] === '#') return String.fromCodePoint(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10));
    return ENTITIES[e.toLowerCase()] !== undefined ? ENTITIES[e.toLowerCase()] : m;
});
const TEXT_ATTRS = /\b(title|placeholder|aria-label|alt|data-label)\s*=\s*("([^"]*)"|'([^']*)')/gi;
const looksLikeHtml = s => /<\/?[a-z][a-z0-9-]*(\s[^<>]*)?\/?>|<br\s*\/?>|&[a-z]+;|&#\d+;/i.test(s);
/** The texts a piece of HTML shows: each run of text between tags, and the text attributes. */
function htmlTexts(s, out) {
    let i = 0;
    const n = s.length;
    let text = '';
    const flush = () => { out(text, true); text = ''; };
    while(i < n) {
        const c = s[i];
        if(c === '<' && /[a-zA-Z\/!]/.test(s[i + 1] || '')) {
            if(s.startsWith('<!--', i)) { const e = s.indexOf('-->', i); i = e < 0 ? n : e + 3; continue; }
            // (the tag runs to its >, quotes respected)
            let j = i + 1, q = '';
            while(j < n) { const d = s[j]; if(q) { if(d === q) q = ''; } else if(d === '"' || d === '\'') q = d; else if(d === '>') break; j++; }
            const tag = s.slice(i, j + 1);
            flush();
            let m; TEXT_ATTRS.lastIndex = 0;
            while((m = TEXT_ATTRS.exec(tag))) out(m[3] !== undefined ? m[3] : m[4], true);
            const name = (/^<\/?([a-zA-Z0-9-]+)/.exec(tag) || [])[1];
            i = j + 1;
            if(name && /^(script|style|svg|textarea|code|pre)$/i.test(name) && tag[1] !== '/') {
                const close = s.toLowerCase().indexOf('</' + name.toLowerCase(), i);
                i = close < 0 ? n : close;
            }
            continue;
        }
        text += c; i++;
    }
    flush();
}

// ---------------------------------------------------------------- what counts as a text for the player
const letters = s => (s.match(/\p{L}/gu) || []).length;
/** The dictionary key of a text, or '' when it is not one. html: whitespace runs are spaces (the page's own text). */
function keyOf(raw, html) {
    let s = decodeEntities(raw);
    s = html ? s.replace(/\s+/g, ' ') : s.replace(/[ \t ]+/g, m => m.includes(' ') && m.length === 1 ? ' ' : ' ').replace(/ *\n */g, '\n');
    s = s.trim();
    // (the values: {0}, {1}... in order; values side by side are one)
    let n = 0;
    s = s.replace(/\u0000+/g, () => '{' + (n++) + '}');
    if(!s || s.length > 4000) return '';
    const bare = s.replace(/\{\d+\}/g, '');
    if(letters(bare) < 2) return '';
    if(/[{}]/.test(bare)) return '';                                     // code, CSS rules
    // (one word: usually a key or a class name, unless a value stands beside it as in "{0} clans" or "survive {0}")
    if(!/\s/.test(bare.trim()) && !/^\{\d+\} \p{Ll}{2,}$|^\p{Ll}{2,} \{\d+\}$/u.test(s)) {
        const w = bare.trim();
        if(/^[a-z][\w$]*$/.test(w)) return '';                           // identifiers, lowercase keys
        if(/^[A-Za-z]+[A-Z][a-z]\w*$/.test(w) && !/^[A-Z]{2,}s?$/.test(w)) return '';  // camelCase / PascalCase identifiers
        if(/[_#=\/\\@]|^[.:\[-]|\.\w/.test(w)) return '';                // paths, selectors, keys
        if(/^[a-z0-9-]+$/.test(w)) return '';                            // ids and classes
        if(/^[A-Z0-9_]+$/.test(w) && w.length > 4) return '';            // CONSTANTS
        if(/\||^[\w-]+:\S+$|^[a-z][\w-]*:$|^\(.*:.*\)$/.test(w)) return '';  // cache keys, key:value, media queries
        if(/^[a-z]{2,3}-[A-Z0-9]{2,3}$/.test(w)) return '';               // language codes
        if(/^[MmLlHhVvCcZz][\d,.\s-]/.test(w)) return '';                 // SVG paths
        if(/^[A-Z0-9]+-[A-Z0-9]+$/.test(w)) return '';                    // codes (CLAN-1A2B...)
    }
    // (class lists; text between tags is never one: "<b>right-click an enemy</b>")
    if(!html && /^[\s{}0-9]*[a-z0-9][a-z0-9_-]*([ ]+[a-z0-9][a-z0-9_-]*)*[\s{}0-9]*$/.test(s) && /[-_]/.test(bare)) return '';
    if(/^[#.\[][\w-]/.test(bare) || /\[data-|:not\(|:hover|::/.test(bare)) return '';               // selectors
    if(/(\b\d+(\.\d+)?|\{\d+\})(px|pt|em|rem|vh|vw|ms|deg)\b/.test(s) || /\b(rgba?|hsla?|linear-gradient|radial-gradient|translate|translate3d|rotate|scale|cubic-bezier|url|var|calc)\(/.test(s)) return '';
    if(/^[\w-]+\s*:\s*[^:]+;/.test(s) || /;\s*[\w-]+\s*:/.test(s)) return '';      // inline styles
    // (code needs code round its keywords: "let the stakes do the rest" and "return to the menu" are sentences)
    if(/=>|===|!==|&&|\|\||\bfunction\s*\(|\breturn\s+[\w$.\[\]()'"]*\s*[;}]|\b(const|let)\s+[\w$]+\s*=|\(\)\s*[;{]|^\s*[\w.]+\(.*\)\s*;?\s*$/.test(s)) return '';
    if(/https?:\/\/|www\.|^data:|^blob:|^mailto:/.test(s)) return '';
    if(/\.(png|jpe?g|gif|webp|svg|json|js|css|html?|mp3|ogg|wav|m4a|mp4|webm|txt|md|gz|zip)\b/i.test(s) && !/\s\w+\s\w+\s/.test(s)) return '';
    if(/^(image|audio|video|text|application)\/[\w.+-]+$/.test(s)) return '';
    if(/^[\w-]+=/.test(s)) return '';
    if(/^\s*[<>]/.test(s) && letters(bare) < 4) return '';
    if(/^(sans-serif|serif|monospace|bold|italic|normal)\b.*\b(sans-serif|serif|monospace|Arial|Georgia|system-ui)\b/i.test(s)) return '';
    if(/^(source-over|destination-\w+|lighter|multiply|screen|overlay)$/.test(s)) return '';
    return s;
}

// ---------------------------------------------------------------- the sources
const found = new Map();     // key -> Set of sources
function add(key, src) { if(!key) return; if(!found.has(key)) found.set(key, new Set()); found.get(key).add(src); }
function addText(raw, src) {
    if(looksLikeHtml(raw)) htmlTexts(raw, (t, html) => add(keyOf(t, html), src));
    else add(keyOf(raw, false), src);
}

// index.html (its inline scripts read as scripts)
const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
{
    const body = html.replace(/<script\b[^>]*>([\s\S]*?)<\/script>/gi, (m, code) => { scanTokens(lex(code, 0, false).tokens, s => addText(s, 'index.html:script')); return ''; })
        .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, '').replace(/<head\b[^>]*>[\s\S]*?<\/head>/i, m => (/<title>[\s\S]*?<\/title>/i.exec(m) || [''])[0]);
    htmlTexts(body, (t, isHtml) => add(keyOf(t, true), 'index.html'));
    // (an input button's caption)
    for(const m of body.matchAll(/<input\b[^>]*\btype=["'](?:button|submit)["'][^>]*\bvalue=["']([^"']*)["']/gi)) add(keyOf(m[1], true), 'index.html');
}

// the scripts the page loads
const scripts = [...html.matchAll(/<script\s+src="([^"?]+)/g)].map(m => m[1]).filter(f => !SKIP_SCRIPTS.has(f) && !/^js\/ai\//.test(f));
for(const f of scripts) {
    const file = path.join(ROOT, f);
    if(!fs.existsSync(file)) continue;
    const src = fs.readFileSync(file, 'utf8');
    scanTokens(lex(src, 0, false).tokens, s => addText(s, f));
}

// the relay's messages to players (server/*.js, not its admin tools): left out are its database queries, HTTP headers,
// codes such as WOD-XXXX-XXXX and the word lists of the name filter
const SERVER_JUNK = /^(CREATE|SELECT|INSERT|UPDATE|DELETE|ALTER|DROP)\b|^[A-Z0-9-]+(,[A-Z0-9-]+)*$|^[A-Z][a-z]+(-[A-Z][a-z]+)+$|^(Origin|Vary|POST, OPTIONS)$|'none'|charset=|^\p{Ll}+( \p{Ll}+){8,}$|^(the )?dev clan$|^invite code$/u;
for(const f of fs.readdirSync(path.join(ROOT, 'server')).filter(f => f.endsWith('.js') && f !== 'admin.js').sort()) {
    const src = fs.readFileSync(path.join(ROOT, 'server', f), 'utf8');
    scanTokens(lex(src, 0, false).tokens, s => {
        const key = looksLikeHtml(s) ? '' : keyOf(s, false);
        if(key && !SERVER_JUNK.test(key.replace(/\{\d+\}/g, 'X'))) add(key, 'server/' + f);
    });
}

for(const k of EXTRA_KEYS) add(k, 'extra');

// missions and the shop's battles
const TEXT_KEYS = new Set(['title', 'body', 'kicker', 'label', 'note', 'description', 'objective', 'history', 'adaptation', 'mapNote', 'date', 'packName', 'rosterNote', 'name', 'button', 'subtitle', 'hint', 'text']);
function walkJson(v, keyPath, src) {
    if(typeof v === 'string') {
        const k = keyPath[keyPath.length - 1];
        if(!TEXT_KEYS.has(k)) return;
        const where = keyPath.join('.');
        // (the names of missions, battles, stages and events, and of the units, towns and places on their maps: real
        // places and formations have their own names in other languages. A road's ends repeat its towns' names.)
        if(k === 'name' && !/^(missions|maps|stages|events|entities|cities|features)\.name$/.test(keyPath.slice(-2).join('.'))) return;
        if(k !== 'name' && /\b(entities|cities|roads|features|units|structures)\b/.test(where)) return;
        addText(v, src);
        return;
    }
    if(Array.isArray(v)) { if(v.length && typeof v[0] !== 'object') return; for(const x of v) walkJson(x, keyPath, src); return; }
    if(v && typeof v === 'object') for(const k of Object.keys(v)) walkJson(v[k], keyPath.concat(k), src);
}
for(const dir of ['missions', 'custom-maps']) {
    for(const f of fs.readdirSync(path.join(ROOT, dir))) {
        if(!f.endsWith('.json')) continue;
        let data; try { data = JSON.parse(fs.readFileSync(path.join(ROOT, dir, f), 'utf8')); } catch(_) { continue; }
        walkJson(data, [], dir + '/' + f);
    }
}

// texts seen while playing (those the texts above do not already give, the way js/i18n.js looks them up)
const RUNTIME = path.join(ROOT, 'scripts', 'i18n-runtime.json');
if(fs.existsSync(RUNTIME)) {
    const patterns = [];
    for(const key of found.keys()) {
        const pieces = key.split(/\{(\d+)\}/);
        if(pieces.length < 3) continue;
        const lits = pieces.filter((_, i) => i % 2 === 0);
        if(letters(lits.join('')) < 4) continue;
        patterns.push(new RegExp('^' + pieces.map((p, i) => i % 2 ? '([\\s\\S]+?)' : p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('') + '$'));
    }
    const seen = JSON.parse(fs.readFileSync(RUNTIME, 'utf8'));
    for(const t of seen.texts || []) {
        // (lowercase words the game shows on their own: map key terrain, "online", "and")
        if(/^[a-z]{3,}$/.test(t.trim())) { if(!found.has(t.trim())) add(t.trim(), 'runtime'); continue; }
        const key = keyOf(t.replace(/\{/g, '(').replace(/\}/g, ')'), true);
        if(!key || found.has(key)) continue;
        if(!/\s/.test(key)) continue;                                            // (names of towns and players)
        if(/^(\d+\. )?[A-ZÀ-Ž][\w.'’ ]+ - /.test(key)) continue;                 // (music: composer - piece)
        if(/^(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec) \d/.test(key)) continue;  // (dates and times)
        // (a number is a value: "3 towns" is "{0} towns")
        let n = 0;
        const tpl = /\d/.test(key) ? key.replace(/\d+(?:[.,]\d+)*/g, () => '{' + (n++) + '}') : key;
        if(found.has(tpl)) continue;
        if(letters(tpl.replace(/\{\d+\}/g, '')) < 2) continue;
        // (a text a pattern already gives: only when every value it leaves is a number or a text of its own, so a short
        // pattern such as "{0} seconds" does not swallow "Build Factory ($12k) · 30 seconds")
        const covered = patterns.some(re => { const m = re.exec(key); return m && m.slice(1).every(v => !/\p{L}/u.test(v) || found.has(v.trim())); });
        if(covered) continue;
        add(tpl, 'runtime');
    }
}

// ---------------------------------------------------------------- out
// (in the order they were found: a page's texts stay together, which helps whoever translates them)
const keys = [...found.keys()];
const outFile = path.join(ROOT, 'scripts', 'i18n-source.json');
fs.mkdirSync(path.dirname(outFile), { recursive: true });
fs.writeFileSync(outFile, JSON.stringify(keys, null, 0).replace(/","/g, '",\n"').replace(/^\[/, '[\n').replace(/\]$/, '\n]') + '\n');
const words = keys.reduce((s, k) => s + k.split(/\s+/).length, 0);
console.log('Texts: ' + keys.length + ' (' + words + ' words) -> ' + path.relative(ROOT, outFile));
if(STATS) {
    const by = new Map();
    for(const [k, srcs] of found) for(const s of srcs) { if(!by.has(s)) by.set(s, []); by.get(s).push(k); }
    for(const [s, list] of [...by].sort((a, b) => b[1].length - a[1].length)) {
        console.log(String(list.length).padStart(5) + '  ' + s + '   e.g. ' + list.slice(0, 4).map(x => JSON.stringify(x.slice(0, 50))).join(' '));
    }
}
