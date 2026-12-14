// Play stats: the game tells the relay a few things it does, for the admin's Play stats view (server/play-stats.js keeps daily totals only):
// a session with the language, the name chosen at the first launch, the tutorial started, finished or skipped (and the
// step a player left it at: js/tutorial.js), and each
// match's start and end (its kind, the mission, the result and how many minutes it lasted). Nothing else: no names,
// chat, maps or orders. Events wait (at most 20) until the game is signed in with the relay. Settings had a switch for
// this until 17.8 (uiSettings.shareStats, still saved by js/core.js): a player who turned it off then still sends nothing.
// Part of the game script; loaded by index.html in a fixed order (see the list there).

const WodPlayStats = { queue: [], sessionSent: false };
function wodPlayStatsOn() { return !(typeof gameData !== 'undefined' && gameData.uiSettings && gameData.uiSettings.shareStats === false); }
function wodPlayStatsFlush() {
    if(!wodPlayStatsOn()) { WodPlayStats.queue.length = 0; return; }
    const mp = typeof WodMultiplayer !== 'undefined' ? WodMultiplayer : null;
    if(!mp || !mp.api || !mp.api.registered || !mp.api.playStats || typeof mp.sendPlayEvent !== 'function') return;
    if(!WodPlayStats.sessionSent) {
        WodPlayStats.sessionSent = true;
        mp.sendPlayEvent({ e: 'session', lang: typeof wodI18n !== 'undefined' ? wodI18n.lang : 'en' });
    }
    while(WodPlayStats.queue.length) if(!mp.sendPlayEvent(WodPlayStats.queue.shift())) break;
}
/** One play event: e is session, named, tutorial_start, tutorial_done, tutorial_skip, tutorial_quit, match_start or match_end. */
function wodPlayStat(e, fields) {
    if(!wodPlayStatsOn()) return;
    WodPlayStats.queue.push(Object.assign({ e }, fields || {}));
    if(WodPlayStats.queue.length > 20) WodPlayStats.queue.shift();
    wodPlayStatsFlush();
}
/** The kind of match being played: skirmish, campaign (the war map), mission (with its id; the historical campaigns'
 *  battles are missions too), custom (a map or scenario from the Custom tab), tutorial or multiplayer (the relay tells
 *  a clan war apart). */
function wodPlayStatsMatchKind() {
    if(gameData.mp && gameData.mp.enabled) return { mode: 'multiplayer' };
    if(typeof wodTutorial !== 'undefined' && wodTutorial && !wodTutorial.finished) return { mode: 'tutorial' };
    if(gameData._campaignRun) return { mode: 'campaign' };
    const entry = gameData._selectedMissionEntry;
    if(entry && entry.custom) return { mode: 'custom' };
    if(entry || gameData.mission) {
        const raw = String((entry && entry.id) || (gameData.mission && (gameData.mission.id || gameData.mission.name || gameData.mission.title)) || '');
        const id = raw.toLowerCase().replace(/[^a-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 64);
        return id ? { mode: 'mission', mission: id } : { mode: 'mission' };
    }
    return { mode: 'skirmish' };
}
/** A match began (js/progress.js wodBeginLifetimeMatch): its kind is kept for its end. */
function wodPlayStatsMatchStart(match) {
    if(!match) return;
    match.playKind = wodPlayStatsMatchKind();
    wodPlayStat('match_start', match.playKind);
}
/** A match ended (js/progress.js wodFinishLifetimeMatch): won, lost, surrendered or quit, after how many minutes of play. */
function wodPlayStatsMatchEnd(match, outcome, reason) {
    if(!match) return;
    const kind = match.playKind || wodPlayStatsMatchKind();
    let seconds = 0;
    try { seconds = Number(wodBattleLedger().activeSeconds) || 0; } catch(_) {}
    const result = reason === 'quit' ? 'quit' : reason === 'surrender' ? 'surrender' : outcome === 'victory' ? 'win' : 'loss';
    wodPlayStat('match_end', Object.assign({}, kind, { result, minutes: Math.round(seconds / 6) / 10 }));
}
// (each sign-in with the relay starts a session: the relay counts a player once a day however often they connect)
addEventListener('wod-mp-Registered', () => { WodPlayStats.sessionSent = false; setTimeout(wodPlayStatsFlush, 0); });
addEventListener('wod-mp-Close', () => { WodPlayStats.sessionSent = false; });
