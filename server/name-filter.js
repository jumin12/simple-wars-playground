'use strict';
// Whether a name may be shown to everyone (the supporters in the game's credits). A name is a player name or a first
// and last name: 2 to CREDIT_NAME_MAX characters of letters (any alphabet), digits, spaces and . ' - _ ; no links; no
// offensive words. Swear words and slurs are matched whole-word after undoing letter swaps ("5h1t"), a few that never
// appear inside an ordinary name are matched anywhere ("xxfuckxx"), so names such as "Dickens", "Cockburn",
// "Toshitaka" or "Nazir" are not refused.
const CREDIT_NAME_MAX = 32;

const LEET = { '0': 'o', '1': 'i', '3': 'e', '4': 'a', '5': 's', '7': 't', '8': 'b', '@': 'a', '$': 's', '!': 'i', '|': 'i', '+': 't' };
// (whole words, exactly; words that are also ordinary names or surnames, such as Dev, Dyke or Cocker, are not here)
const WORDS = new Set(('fuk fck fcuk shite shithead bullshit biatch bastard asshole arsehole ass arse dickhead cock ' +
    'pussy prick bollock bollocks piss pissed sex sexy nude naked rape raping penis vagina anal anus cum jizz ' +
    'hitler isis kkk incest horny milf orgasm hentai handjob kys chink spic kike gook coon ' +
    'admin administrator moderator developer official').split(/\s+/));
// (whole words, and with a trailing s, z, es, er, ers, ing, ed or y, the last letter doubled or not)
const STEMS = new Set(('fuck fuckin shit bitch cunt whore slut twat wank wanker porn porno rapist dildo boob tit titty titties ' +
    'nazi pedo pedophile paedophile nigger nigga faggot fag retard tranny wetback blowjob').split(/\s+/));
// (anywhere in the name, letters only: never part of an ordinary name)
const ANYWHERE = ['fuck', 'cunt', 'nigger', 'nigga', 'faggot', 'wetback', 'tranny', 'motherf', 'pedophil', 'paedophil', 'cocksuck', 'blowjob'];
const SUFFIXES = ['s', 'z', 'es', 'er', 'ers', 'ing', 'ed', 'y'];

function plain(raw) { return String(raw || '').normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase(); }
function deleet(word) { let s = ''; for(const ch of word) s += LEET[ch] || ch; return s.replace(/[^\p{L}]/gu, ''); }
function wordBlocked(w) {
    if(!w) return false;
    if(WORDS.has(w) || STEMS.has(w)) return true;
    return SUFFIXES.some(suf => {
        if(w.length <= suf.length || !w.endsWith(suf)) return false;
        const stem = w.slice(0, w.length - suf.length);
        // (and with the last letter doubled: "shitty", "twatting")
        return STEMS.has(stem) || (stem.length > 2 && stem[stem.length - 1] === stem[stem.length - 2] && STEMS.has(stem.slice(0, -1)));
    });
}
/** The name as it will be shown: invisible characters and markup taken out, spaces collapsed. */
function cleanCreditName(raw) {
    return String(raw == null ? '' : raw).replace(/\p{Cf}/gu, '').replace(/[\u0000-\u001f\u007f<>]/g, '').replace(/[‘’ʼ]/g, "'").replace(/\s+/g, ' ').trim();
}
/** { ok: true, name } or { ok: false, msg }. */
function checkCreditName(raw) {
    const name = cleanCreditName(raw);
    if(name.length < 2) return { ok: false, msg: 'Use at least two letters.' };
    if(name.length > CREDIT_NAME_MAX) return { ok: false, msg: 'Use at most ' + CREDIT_NAME_MAX + ' characters: a player name or a first and last name.' };
    if(!/^[\p{L}\p{M}\p{N} .'\-_]+$/u.test(name)) return { ok: false, msg: "Use letters, numbers, spaces and . ' - _ only." };
    if(((name.match(/\p{L}/gu)) || []).length < 2) return { ok: false, msg: 'Use at least two letters.' };
    if(/https?|www\.|\.(com|net|org|gg|io|tv|ru|xyz)\b|discord/i.test(name)) return { ok: false, msg: 'Links cannot go in the credits.' };
    const low = plain(name);
    // (each word, and the words run together: "f u c k" and "fu-ck")
    const words = low.split(/[\s._\-']+/).map(deleet).filter(Boolean);
    const joined = deleet(low.replace(/[\s._\-']+/g, ''));
    if(words.some(wordBlocked) || (words.length > 1 && words.every(w => w.length === 1) && wordBlocked(joined)) || ANYWHERE.some(b => joined.includes(b)))
        return { ok: false, msg: 'That name cannot go in the credits. Choose another one.' };
    return { ok: true, name };
}

module.exports = { checkCreditName, cleanCreditName, CREDIT_NAME_MAX };
