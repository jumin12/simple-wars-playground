'use strict';
// Admin tools on the relay, for the players named in WOD_ADMIN_PLAYER_IDS (player IDs, WOD-XXXX-XXXX, separated by
// commas, set on the hosting service; a player's ID is shown on their multiplayer profile). An admin can find any player
// or clan, rename a player or a clan, remove a clan member, make another member the leader, and disband a clan. The
// Shop view says what players buy with gold and which gold packs they buy; the Credits view lists the supporters' names
// and can take one out; the Play stats view counts how many play, how new players get on and how matches end
// (server/play-stats.js); the Feedback view shows what players wrote when they quit the game, and deletes one message
// or all of them (server/feedback.js); from a signed-in player's message the admin can leave that player a message and
// up to 1,000 gold (admin_note: server/profiles.js keeps it, index.js deliverAdminNotes hands it to their game, which
// shows it on the main menu).
// Only an admin is told they are one (registered.admin), so only they see the Admin tab (js/admin.js); every admin_
// message is checked here again, so a game that sends one without being an admin is refused. Each change is logged
// (the hosting service's log, and the last hundred in the Admin tab).
const { nameMatchKey } = require('./names');
const { cleanText } = require('./feedback');

function parseAdminIds(raw, sanitizePlayerId) {
    return new Set(String(raw || '').split(/[\s,;]+/).map(sanitizePlayerId).filter(Boolean));
}

function createAdmin(ctx) {
    const { adminIds, profiles, clans, sanitizePlayerId, knownPlayerNames, validateDisplayNameForPlayer, displayNameKey,
        playerNameFlagged, shopReport, credits, questHistory, feedback, playStatsReport, isOnline, onPlayerRenamed, onClanChanged, onClanDisbanded, onMemberRemoved, onAdminNote = () => {}, log = console.log, now = Date.now } = ctx;
    const history = [];
    const isAdmin = pid => !!pid && adminIds.has(pid);
    const nameOf = pid => String(profiles.getProfile(pid)?.profile.mpDisplayName || knownPlayerNames().get(pid) || pid);
    function record(by, action, target, detail) {
        const entry = { at: now(), by, byName: nameOf(by), action, target, detail: detail || '' };
        history.unshift(entry);
        if(history.length > 100) history.pop();
        log('[admin] ' + entry.byName + ' (' + by + ') ' + action + ' ' + target + (detail ? ': ' + detail : ''));
    }
    function playerRow(pid, names) {
        const p = profiles.getProfile(pid), name = String(p?.profile.mpDisplayName || names.get(pid) || '');
        const stats = p ? profiles.computeCombinedStats(p) || {} : {}, clan = clans.clanOf(pid);
        return { playerId: pid, name, flagged: !!name && playerNameFlagged(pid, name), online: isOnline(pid), admin: adminIds.has(pid),
            gamesPlayed: stats.gamesPlayed | 0, wins: stats.wins | 0, createdAt: p?.createdAt || 0, updatedAt: p?.updatedAt || 0,
            steam: !!profiles.steamIdForPlayer(pid), clan: clan ? { id: clan.id, name: clan.name } : null,
            // (a Steam account's gold is its Steam wallet, copied in each time the relay reads it)
            gold: p ? p.profile.gold | 0 : 0, steamWallet: !!p?.profile.steamWalletManaged, playMs: p?.playMs || 0, playSince: p?.playSince || 0 };
    }
    // How many rows a list sends: what the tab asks for (it grows with "Show more"), 100 at first, at most 2,000.
    const rowLimit = n => Math.max(1, Math.min(2000, Math.floor(Number(n)) || 100));
    // Players whose name (read the way names are matched) or player ID contains the query; with an empty search every
    // player, those who never picked a name too (2026-12-10: only named players were listed, and only the first 60).
    // Online first, then the most recently active; or by time played (sort 'hours') or gold (sort 'gold'). total is how
    // many matched.
    function findPlayers(query, limit, sort) {
        const names = knownPlayerNames(), raw = String(query || '').trim(), id = sanitizePlayerId(raw), q = nameMatchKey(raw);
        const idPart = raw.toUpperCase().replace(/\s+/g, ''), byId = idPart.length >= 4 && /^[A-Z0-9-]+$/.test(idPart);
        const pids = new Set();
        if(id) { if(profiles.getProfile(id) || names.has(id)) pids.add(id); }
        else for(const pid of [...profiles.getAllPlayerIds(), ...names.keys()]) {
            if(pids.has(pid)) continue;
            const n = String(names.get(pid) || '');
            if(!raw || (q && n && nameMatchKey(n).includes(q)) || (byId && pid.includes(idPart))) pids.add(pid);
        }
        const by = sort === 'hours' ? p => p?.playMs || 0 : sort === 'gold' ? p => p?.profile.gold | 0 : null;
        const ranked = [...pids].map(pid => { const p = profiles.peekProfile(pid); return { pid, online: isOnline(pid) ? 1 : 0, at: p?.updatedAt || 0, key: by ? by(p) : 0 }; })
            .sort((a, b) => b.key - a.key || b.online - a.online || b.at - a.at);
        return { total: ranked.length, players: ranked.slice(0, rowLimit(limit)).map(r => playerRow(r.pid, names)) };
    }
    function renamePlayer(by, pid, rawName) {
        const p = pid && profiles.getProfile(pid);
        if(!p) return { ok: false, msg: 'No player has that ID.' };
        const v = validateDisplayNameForPlayer(rawName, pid);
        if(!v.ok) return v;
        const old = String(p.profile.mpDisplayName || '');
        if(old === v.name) return { ok: false, msg: 'That is already their name.' };
        p.profile.mpDisplayName = v.name;
        // (their game still holds the old name and sends it when it connects: it gets this one instead)
        if(old && displayNameKey(old) !== displayNameKey(v.name)) p.profile.adminRenamedFrom = displayNameKey(old);
        p.updatedAt = now();
        onPlayerRenamed(pid, v.name);
        record(by, 'renamed player', pid, (old || '(no name)') + ' → ' + v.name);
        return { ok: true };
    }
    // The daily quests' last eight days (today so far and the seven before): each day's top players and how many scored,
    // who won the day's prize and whether the gold has reached them. The latest day anyone scored on comes from the
    // profiles (whole until a later day's first score); an earlier day from server/quest-history.js, saved as it ended. A
    // day that ended before that was saved keeps only the players who have not scored since (partial).
    function questReport() {
        const names = knownPlayerNames(), today = new Date(now()).toISOString().slice(0, 10), latest = profiles.latestQuestDay();
        const nameIn = pid => String(profiles.peekProfile(pid)?.profile.mpDisplayName || names.get(pid) || '');
        const all = profiles.questPrizeList(), prizes = all.filter(o => !o.week), days = [];
        for(let i = 0; i < 8; i++) {
            const day = new Date(Date.parse(today + 'T00:00:00Z') - i * 86400000).toISOString().slice(0, 10), saved = day !== latest && questHistory ? questHistory.day(day) : null;
            let rows, players, source;
            if(saved) { rows = saved.rows; players = saved.players; source = 'saved'; }
            else { const all = profiles.dailyQuestRows(day); rows = all.slice(0, 25); players = all.length; source = day === latest ? 'live' : all.length ? 'partial' : 'none'; }
            const prize = prizes.filter(o => o.day === day).sort((a, b) => a.at - b.at)[0];
            days.push({ day, today: day === today, source, players,
                rows: rows.map((r, n) => ({ rank: n + 1, playerId: r.playerId, name: nameIn(r.playerId), total: r.total, at: r.at, quests: Object.values(r.quests || {}) })),
                winner: prize ? { playerId: prize.playerId, name: nameIn(prize.playerId), gold: prize.gold, paid: prize.paid, at: prize.at, steam: !!profiles.steamIdForPlayer(prize.playerId) } : null });
        }
        // (the weeks: last week's champion and this week's standings so far, by days won)
        const monday = profiles.questWeekStart(today), lastMonday = new Date(Date.parse(monday + 'T00:00:00Z') - 7 * 86400000).toISOString().slice(0, 10);
        const champ = all.find(o => o.week && o.day === lastMonday), standings = profiles.questWeek(monday).standings;
        return { t: 'admin_quests', today, days, prizeGold: profiles.QUEST_PRIZE_GOLD, weekGold: profiles.QUEST_WEEK_GOLD, monday,
            champion: champ ? { week: lastMonday, playerId: champ.playerId, name: nameIn(champ.playerId), wins: champ.wins, gold: champ.gold, paid: champ.paid, steam: !!profiles.steamIdForPlayer(champ.playerId) } : null,
            standings: standings.slice(0, 5).map(s => ({ playerId: s.playerId, name: nameIn(s.playerId), wins: s.wins, total: s.total })) };
    }
    const reply = (msg, extra) => ({ t: 'admin_done', msg, ...(extra || {}) });
    // One admin_ message from a player: the reply to send them (never null for an admin).
    function handle(client, msg) {
        const by = client && client.playerId;
        if(!isAdmin(by)) return { t: 'admin_error', msg: 'Not available.' };
        const t = msg.t, clanId = String(msg.clanId || '').slice(0, 40), pid = sanitizePlayerId(msg.playerId);
        if(t === 'admin_quests') return questReport();
        if(t === 'admin_players') { const r = findPlayers(msg.query, msg.limit, String(msg.sort || '')); return { t: 'admin_players', query: String(msg.query || '').slice(0, 40), players: r.players, total: r.total }; }
        if(t === 'admin_clans') { const all = clans.adminList(msg.query, Infinity); return { t: 'admin_clans', query: String(msg.query || '').slice(0, 40), clans: all.slice(0, rowLimit(msg.limit)), total: all.length }; }
        if(t === 'admin_clan') {
            const clan = clans.adminDetail(clanId);
            return clan ? { t: 'admin_clan', clan } : { t: 'admin_error', msg: 'That clan no longer exists.' };
        }
        if(t === 'admin_log') return { t: 'admin_log', entries: history.slice(0, 100) };
        // (the Shop view reads the Steam orders from the database: a promise)
        if(t === 'admin_shop') return shopReport ? shopReport() : { t: 'admin_error', msg: 'Shop stats are not available.' };
        if(t === 'admin_play_stats') return playStatsReport ? playStatsReport() : { t: 'admin_error', msg: 'Play stats are not available.' };
        if(t === 'admin_credits') return { t: 'admin_credits', entries: credits ? credits.adminList() : [] };
        // (feedback: the newest messages first, limit at a time; delete one by its id; clear all, or with until only those
        // that came by then, the ones the admin was shown)
        if(t === 'admin_feedback' || t === 'admin_feedback_delete' || t === 'admin_feedback_clear') {
            if(!feedback) return { t: 'admin_error', msg: 'Feedback is not available.' };
            // (with what was sent to each signed-in player in the list: the newest five of their notes)
            if(t === 'admin_feedback') {
                const r = feedback.list(msg.limit), notes = {};
                for(const e of r.entries) if(e.playerId && !notes[e.playerId]) {
                    const list = profiles.adminNotesFor(e.playerId);
                    if(list.length) notes[e.playerId] = list.slice(-5).map(o => ({ id: o.id, at: o.at, text: o.text, gold: o.gold, paid: o.paid, sent: o.sent, seen: o.seen }));
                }
                return { t: 'admin_feedback', ...r, notes };
            }
            if(t === 'admin_feedback_delete') {
                const id = String(msg.id || '').slice(0, 40);
                if(!feedback.remove(id)) return { t: 'admin_error', msg: 'That message is already gone.' };
                record(by, 'deleted feedback', id);
                return reply('Deleted the message.', { feedbackId: id });
            }
            const r = feedback.clear(msg.until);
            record(by, 'cleared feedback', r.removed + ' messages', r.left ? r.left + ' newer ones kept' : '');
            return reply((r.removed === 1 ? 'Deleted 1 message.' : 'Deleted ' + r.removed + ' messages.') + (r.left ? ' ' + (r.left === 1 ? '1 newer message came in and was kept.' : r.left + ' newer messages came in and were kept.') : ''));
        }
        // (a message and gold for a player: at least one of them; the gold a whole number up to 1,000)
        if(t === 'admin_note') {
            if(!pid || !profiles.peekProfile(pid)) return { t: 'admin_error', msg: 'No player has that ID.' };
            const text = cleanText(msg.text), gold = Number(msg.gold || 0);
            if(!Number.isInteger(gold) || gold < 0 || gold > profiles.ADMIN_NOTE_GOLD_MAX) return { t: 'admin_error', msg: 'Gold must be a whole number from 0 to ' + profiles.ADMIN_NOTE_GOLD_MAX.toLocaleString('en-US') + '.' };
            if(!text && !gold) return { t: 'admin_error', msg: 'Write a message or give some gold.' };
            const note = profiles.addAdminNote(pid, { text, gold });
            if(!note) return { t: 'admin_error', msg: 'No player has that ID.' };
            record(by, gold ? (text ? 'sent a message and gold' : 'gave gold') : 'sent a message', pid, nameOf(pid) + (gold ? ', ' + gold + ' gold' : '') + (text ? ': ' + (text.length > 80 ? text.slice(0, 80) + '…' : text).replace(/\s+/g, ' ') : ''));
            onAdminNote(pid);
            const what = gold ? (text ? 'the message and ' + gold + ' gold' : gold + ' gold') : 'the message';
            return reply('Sent ' + what + ' to ' + nameOf(pid) + '. ' + (isOnline(pid) ? 'They see it on the main menu.' : 'They see it on the main menu the next time they play online.'), { playerId: pid, noteId: note.id });
        }
        if(t === 'admin_credit_remove') {
            if(!credits) return { t: 'admin_error', msg: 'Credits are not available.' };
            return credits.remove(pid).then(e => {
                if(!e) return { t: 'admin_error', msg: 'That name is no longer in the credits.' };
                record(by, 'removed from the credits', pid, e.name);
                return reply('Took the name out of the credits.', { playerId: pid });
            });
        }
        if(t === 'admin_rename_player') {
            const r = renamePlayer(by, pid, msg.name);
            return r.ok ? reply('Renamed the player.', { playerId: pid }) : { t: 'admin_error', msg: r.msg };
        }
        if(t === 'admin_rename_clan') {
            const r = clans.adminRename(clanId, msg.name);
            if(!r.ok) return { t: 'admin_error', msg: r.msg };
            record(by, 'renamed clan', clanId, r.old + ' → ' + r.clan.name);
            onClanChanged(r.clan);
            return reply('Renamed the clan.', { clanId });
        }
        if(t === 'admin_kick') {
            const name = nameOf(pid), r = clans.adminKick(clanId, pid);
            if(!r.ok) return { t: 'admin_error', msg: r.msg };
            record(by, 'removed from clan', clanId, name + ' (' + pid + ') from ' + r.clan.name + (r.disbanded ? ', the last member: the clan is gone' : ''));
            onMemberRemoved(pid, r.clan);
            if(!r.disbanded) onClanChanged(r.clan);
            return reply(r.disbanded ? 'Removed the last member: the clan is gone.' : 'Removed the member.', { clanId, disbanded: !!r.disbanded });
        }
        if(t === 'admin_set_leader') {
            const r = clans.adminSetLeader(clanId, pid);
            if(!r.ok) return { t: 'admin_error', msg: r.msg };
            record(by, 'changed clan leader', clanId, r.clan.name + ': ' + nameOf(pid) + ' (' + pid + ')');
            onClanChanged(r.clan);
            return reply('Changed the leader.', { clanId });
        }
        if(t === 'admin_disband') {
            const r = clans.adminDisband(clanId);
            if(!r.ok) return { t: 'admin_error', msg: r.msg };
            record(by, 'disbanded clan', clanId, r.clan.name + ' (' + r.memberIds.length + ' members)');
            onClanDisbanded(r.clan, r.memberIds);
            return reply('Disbanded the clan.', { clanId, disbanded: true });
        }
        return { t: 'admin_error', msg: 'Unknown admin action.' };
    }
    return { isAdmin, handle, history };
}

module.exports = { createAdmin, parseAdminIds };
