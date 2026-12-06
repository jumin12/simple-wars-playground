'use strict';
// The translation work: what each language still lacks, cut into pieces to translate, and the translated pieces merged
// into the shipped dictionaries (lang/<code>.json, read by js/i18n.js).
//
//   node scripts/i18n-work.js status                 how much of scripts/i18n-source.json each language has
//   node scripts/i18n-work.js chunks [codes] [--words N] [--parts P]
//        for each language (all, or the codes given): the texts its dictionary lacks, in pieces of about N English
//        words (default 2900) -> output/i18n/work/<code>/src-NN.json, a list of [id, "English"]; the translation of a
//        piece goes in out-NN.json beside it, { "id": "translation" }. --parts splits the pieces into P groups
//        (one per translator) and prints them.
//   node scripts/i18n-work.js glossary <code>       the language's short texts so far (labels, terms), for keeping
//        later pieces consistent -> output/i18n/work/<code>/glossary.json
//   node scripts/i18n-work.js merge [codes]          checks each out-NN.json against its piece (every id, the same {0},
//        {1}... as the English, nothing empty) and adds the good translations to lang/<code>.json. Texts no longer in
//        the source are dropped; the dictionary keeps the source's order.
const fs = require('fs'), path = require('path');
const ROOT = path.resolve(__dirname, '..');
const WORK = path.join(ROOT, 'output', 'i18n', 'work');
const SOURCE = JSON.parse(fs.readFileSync(path.join(__dirname, 'i18n-source.json'), 'utf8'));
const LANGS = (() => { const src = /const WOD_LANGS = \[[\s\S]*?\];/.exec(fs.readFileSync(path.join(ROOT, 'js/i18n.js'), 'utf8'))[0]; return [...src.matchAll(/\['([\w-]+)', '/g)].map(m => m[1]).filter(c => c !== 'en'); })();

const args = process.argv.slice(2), cmd = args[0];
const opt = (name, def) => { const i = args.indexOf(name); return i >= 0 ? +args[i + 1] : def; };
const codesArg = args.slice(1).filter((a, i, all) => !a.startsWith('--') && !(i > 0 && all[i - 1].startsWith('--')));
const codes = codesArg.length ? codesArg : LANGS;
for(const c of codes) if(!LANGS.includes(c)) { console.error('Unknown language: ' + c); process.exit(1); }

const dictFile = code => path.join(ROOT, 'lang', code + '.json');
const readDict = code => fs.existsSync(dictFile(code)) ? JSON.parse(fs.readFileSync(dictFile(code), 'utf8')) : {};
const marks = s => (s.match(/\{\d+\}/g) || []).sort().join('');
const words = s => s.split(/\s+/).filter(Boolean).length;
function writeDict(code, dict) {
    const ordered = {};
    for(const k of SOURCE) if(Object.prototype.hasOwnProperty.call(dict, k)) ordered[k] = dict[k];
    fs.mkdirSync(path.dirname(dictFile(code)), { recursive: true });
    const lines = Object.entries(ordered).map(([k, v]) => JSON.stringify(k) + ': ' + JSON.stringify(v));
    fs.writeFileSync(dictFile(code), '{\n' + lines.join(',\n') + '\n}\n');
    return Object.keys(ordered).length;
}

if(cmd === 'status') {
    for(const code of codes) {
        const d = readDict(code), have = SOURCE.filter(k => Object.prototype.hasOwnProperty.call(d, k)).length;
        console.log(code.padEnd(7) + String(have).padStart(5) + ' / ' + SOURCE.length + '  ' + Math.round(have / SOURCE.length * 100) + '%');
    }
} else if(cmd === 'chunks') {
    const per = opt('--words', 2900), parts = opt('--parts', 0);
    for(const code of codes) {
        const dir = path.join(WORK, code);
        fs.mkdirSync(dir, { recursive: true });
        for(const f of fs.readdirSync(dir)) if(/^(src|out)-\d+\.json$/.test(f)) fs.unlinkSync(path.join(dir, f));
        const d = readDict(code);
        const todo = SOURCE.map((k, i) => [i, k]).filter(([, k]) => !Object.prototype.hasOwnProperty.call(d, k));
        const chunks = [];
        let cur = [], n = 0;
        for(const item of todo) { cur.push(item); n += words(item[1]); if(n >= per) { chunks.push(cur); cur = []; n = 0; } }
        if(cur.length) chunks.push(cur);
        chunks.forEach((c, i) => fs.writeFileSync(path.join(dir, 'src-' + String(i + 1).padStart(2, '0') + '.json'),
            '[\n' + c.map(([id, k]) => JSON.stringify([String(id), k])).join(',\n') + '\n]\n'));
        let line = code + ': ' + todo.length + ' texts in ' + chunks.length + ' pieces';
        if(parts) {
            const groups = [];
            for(let p = 0; p < parts; p++) groups.push([]);
            chunks.forEach((c, i) => groups[Math.floor(i * parts / chunks.length)].push(String(i + 1).padStart(2, '0')));
            line += '  groups: ' + groups.map(g => g.join(',')).join(' | ');
        }
        console.log(line);
    }
} else if(cmd === 'glossary') {
    for(const code of codes) {
        const d = readDict(code), dir = path.join(WORK, code);
        // (the translations made so far in this round count too)
        if(fs.existsSync(dir)) for(const f of fs.readdirSync(dir).filter(f => /^out-\d+\.json$/.test(f)).sort()) {
            try {
                const src = JSON.parse(fs.readFileSync(path.join(dir, f.replace('out-', 'src-')), 'utf8'));
                const out = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
                for(const [id, en] of src) if(typeof out[id] === 'string' && out[id].trim()) d[en] = out[id];
            } catch(_) {}
        }
        // (--relevant: only the terms the language's current pieces use, for a short glossary)
        let used = null;
        if(args.includes('--relevant') && fs.existsSync(dir)) {
            used = fs.readdirSync(dir).filter(f => /^src-\d+\.json$/.test(f)).map(f => JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')).map(([, en]) => en).join('\n')).join('\n').toLowerCase();
        }
        const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        const g = {};
        for(const [k, v] of Object.entries(d)) {
            if(words(k) > 3 || k.length > 32 || /\{\d+\}/.test(k)) continue;
            if(used && !new RegExp('(^|[^\\p{L}])' + esc(k.toLowerCase()) + '($|[^\\p{L}])', 'u').test(used)) continue;
            g[k] = v;
        }
        fs.mkdirSync(dir, { recursive: true });
        fs.writeFileSync(path.join(dir, 'glossary.json'), JSON.stringify(g, null, 0).replace(/","/g, '",\n"') + '\n');
        console.log(code + ': glossary of ' + Object.keys(g).length + ' terms');
    }
} else if(cmd === 'merge') {
    let failed = 0;
    for(const code of codes) {
        const dir = path.join(WORK, code), d = readDict(code);
        const problems = [];
        let added = 0, pieces = 0;
        if(fs.existsSync(dir)) for(const f of fs.readdirSync(dir).filter(f => /^src-\d+\.json$/.test(f)).sort()) {
            const outF = path.join(dir, f.replace('src-', 'out-'));
            if(!fs.existsSync(outF)) { problems.push(f.replace('src-', 'out-') + ' missing'); continue; }
            let out;
            try { out = JSON.parse(fs.readFileSync(outF, 'utf8')); } catch(e) { problems.push(path.basename(outF) + ': ' + e.message); continue; }
            pieces++;
            const src = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
            for(const [id, en] of src) {
                const t = out[id];
                if(typeof t !== 'string' || !t.trim()) { problems.push(id + ' missing'); continue; }
                if(marks(t) !== marks(en)) { problems.push(id + ' values ' + JSON.stringify(en.slice(0, 40)) + ' -> ' + JSON.stringify(t.slice(0, 40))); continue; }
                if(d[en] !== t) { d[en] = t.replace(/^\s+|\s+$/g, ''); added++; }
            }
        }
        const total = writeDict(code, d);
        if(problems.length) failed++;
        console.log(code.padEnd(7) + ' +' + added + ' from ' + pieces + ' pieces -> ' + total + ' / ' + SOURCE.length + (problems.length ? '   ' + problems.length + ' problems: ' + problems.slice(0, 4).join('; ') : ''));
    }
    if(failed) process.exitCode = 2;
} else if(cmd === 'review') {
    // (a proofreading round: every translated text, in pieces of [id, English, translation] -> review/<code>/rev-NN.json;
    // the corrections go in fix-NN.json beside each piece, { "id": "corrected translation" }, only for texts that change)
    const per = opt('--words', 2900);
    for(const code of codes) {
        const dir = path.join(WORK, 'review', code), d = readDict(code);
        fs.mkdirSync(dir, { recursive: true });
        for(const f of fs.readdirSync(dir)) if(/^rev-\d+\.json$/.test(f)) fs.unlinkSync(path.join(dir, f));
        const items = SOURCE.map((k, i) => [i, k]).filter(([, k]) => typeof d[k] === 'string');
        const chunks = [];
        let cur = [], n = 0;
        for(const item of items) { cur.push(item); n += words(item[1]); if(n >= per) { chunks.push(cur); cur = []; n = 0; } }
        if(cur.length) chunks.push(cur);
        chunks.forEach((c, i) => fs.writeFileSync(path.join(dir, 'rev-' + String(i + 1).padStart(2, '0') + '.json'),
            '[\n' + c.map(([id, k]) => JSON.stringify([String(id), k, d[k]])).join(',\n') + '\n]\n'));
        console.log(code + ': ' + items.length + ' texts in ' + chunks.length + ' review pieces');
    }
} else if(cmd === 'apply') {
    // (the proofreaders' corrections: each checked against the English's {0} values, then written to the dictionary)
    let failed = 0;
    for(const code of codes) {
        const dir = path.join(WORK, 'review', code), d = readDict(code), problems = [];
        let changed = 0, pieces = 0;
        // (the English comes from the pieces themselves: the source list may have grown since the pieces were cut; a
        // correction filed under a neighbouring piece still finds its text)
        const enOf = new Map();
        if(fs.existsSync(dir)) for(const f of fs.readdirSync(dir).filter(f => /^rev-\d+\.json$/.test(f))) {
            try { for(const [id, en] of JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'))) enOf.set(String(id), en); } catch(e) { problems.push(f + ': ' + e.message); }
        }
        if(fs.existsSync(dir)) for(const f of fs.readdirSync(dir).filter(f => /^fix-\d+\.json$/.test(f)).sort()) {
            let fix;
            try { fix = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')); } catch(e) { problems.push(f + ': ' + e.message); continue; }
            pieces++;
            for(const [id, t] of Object.entries(fix)) {
                const en = enOf.get(String(id));
                if(en == null || typeof d[en] !== 'string') { problems.push(id + ' unknown'); continue; }
                if(typeof t !== 'string' || !t.trim()) { problems.push(id + ' empty'); continue; }
                if(marks(t) !== marks(en)) { problems.push(id + ' values ' + JSON.stringify(t.slice(0, 40))); continue; }
                const v = en === en.trim() ? t.trim() : t;
                if(d[en] !== v) { d[en] = v; changed++; }
            }
        }
        writeDict(code, d);
        if(problems.length) failed++;
        console.log(code.padEnd(7) + ' ' + changed + ' corrected from ' + pieces + ' pieces' + (problems.length ? '   ' + problems.length + ' problems: ' + problems.slice(0, 4).join('; ') : ''));
    }
    if(failed) process.exitCode = 2;
} else {
    console.log('Usage: node scripts/i18n-work.js status | chunks [codes] [--words N] [--parts P] | glossary <code> | merge [codes] | review [codes] [--words N] | apply [codes]');
}
