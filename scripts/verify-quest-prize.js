'use strict';
// The daily quest leaderboard's prize (server/profiles.js settleQuestDays, no browser): when a UTC day ends its top player
// wins 100 gold, a tie going to whoever got there first; a day is settled once, even over a relay restart; the prize
// waits in the winner's profile until it is paid; only the latest day anyone scored on is settled, and a day with a later
// record already made (an older relay may have replaced some of its records) or a day nobody scored on gives nothing.
// The week (settleQuestWeek): weeks run Monday to Sunday; when one ends, the player who won the day's prize on the most of
// its days wins another 100 gold (a tie: the higher scores on those days), once, even over a restart; nothing for a week
// with no winners; a week's prize never counts as a day's, and paying one leaves the other owed.
// The payout itself (Steam wallet or the player's game) is checked over a relay by verify-daily-quests.
// Usage: node scripts/verify-quest-prize.js
const fs = require('fs'), path = require('path'), os = require('os'), assert = require('assert/strict');
const ROOT = path.resolve(__dirname, '..');
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wod-quest-prize-'));
process.env.WOD_DATA_DIR = dataDir; process.env.DATABASE_URL = '';

/** A fresh relay's profiles module over the same data folder (a restart). */
async function relayProfiles(previous) {
    if(previous) await previous.flush();
    for(const k of Object.keys(require.cache)) if(/[\\/]server[\\/](profiles|profile-store)\.js$/.test(k)) delete require.cache[k];
    const profiles = require(path.join(ROOT, 'server/profiles.js'));
    await profiles.initialize();
    return profiles;
}
const A = 'WOD-AAAA-0001', B = 'WOD-BBBB-0002', C = 'WOD-CCCC-0003', D = 'WOD-DDDD-0004';

(async() => {
    let P = await relayProfiles();
    for(const id of [A, B, C, D]) P.getProfile(id);
    // ---- 2026-12-20: A and B tie on 3,000 (B got there first), C has 2,000, D scored nothing
    const day = '2026-12-20';
    P.recordQuestScore(A, day, 'q1_normal_normal', 1800); P.recordQuestScore(A, day, 'q2_kills_12', 1200);
    P.recordQuestScore(B, day, 'q1_normal_normal', 3000);
    P.recordQuestScore(C, day, 'q1_normal_normal', 2000);
    P.recordQuestScore(D, day, 'q1_normal_normal', 0);
    P.peekProfile(A).dailyQuest.at = 2000; P.peekProfile(B).dailyQuest.at = 1000;
    assert.equal(P.settleQuestDays(day), null, 'the day is not settled while it lasts');
    const won = P.settleQuestDays('2026-12-21');
    assert.deepEqual(won, { playerId: B, day, gold: 100 }, 'the next day, the top player wins 100 gold, a tie going to who got there first: ' + JSON.stringify(won));
    assert.equal(P.owedQuestPrizes(B).length, 1, 'the prize waits in the winner\'s profile');
    assert.ok([A, C, D].every(id => !P.owedQuestPrizes(id).length), 'nobody else wins anything');
    assert.equal(P.settleQuestDays('2026-12-21'), null, 'settled once');
    // ---- a restart: the day stays settled and the prize stays owed until it is paid
    P = await relayProfiles(P);
    assert.equal(P.settleQuestDays('2026-12-21'), null, 'a restarted relay does not settle the day again');
    assert.equal(P.settleQuestDays('2026-12-22'), null, 'nor on a later day with no newer scores');
    assert.deepEqual(P.owedQuestPrizes(B).map(o => [o.day, o.gold, o.paid]), [[day, 100, false]], 'the prize is still owed after a restart');
    P.markQuestPrizesPaid(B, [day]);
    assert.equal(P.owedQuestPrizes(B).length, 0, 'and paid once');
    // ---- 2026-12-21: C's first score of the new day settles nothing more; the 21st goes to C the day after
    P.recordQuestScore(C, '2026-12-21', 'q1_normal_normal', 900);
    assert.deepEqual(P.settleQuestDays('2026-12-22'), { playerId: C, day: '2026-12-21', gold: 100 }, 'the next day\'s top player wins that day');
    P = await relayProfiles(P);
    assert.equal(P.owedQuestPrizes(C).length, 1, 'kept over a restart');
    // ---- a day another relay already moved on from is left alone
    P.peekProfile(A).dailyQuest = { day: '2026-12-22', quests: { q1_normal_normal: 5000 }, at: 1 };
    P.peekProfile(B).dailyQuest = { day: '2026-12-23', quests: { q1_normal_normal: 100 }, at: 1 };
    assert.equal(P.settleQuestDays('2026-12-23'), null, 'a day with a record of the next day already made is not settled: some of its records may be gone');
    assert.ok(!P.owedQuestPrizes(A).length, 'so nobody wins it');
    // ---- only the latest day: an older day some players stopped at is never settled
    P = await relayProfiles(P);
    P.peekProfile(A).dailyQuest = { day: '2026-12-10', quests: { q1_normal_normal: 9000 }, at: 1 };
    P.peekProfile(B).dailyQuest = { day: '2026-12-11', quests: { q1_normal_normal: 100 }, at: 1 };
    for(const id of [C, D]) P.peekProfile(id).dailyQuest = { day: '2026-12-09', quests: { q1_normal_normal: 7000 }, at: 1 };
    assert.deepEqual(P.settleQuestDays('2026-12-30'), { playerId: B, day: '2026-12-11', gold: 100 }, 'only the latest day anyone scored on is settled');
    assert.ok(!P.owedQuestPrizes(A).length, 'not an older day');
    // ---- a day nobody scored on
    P = await relayProfiles(P);
    for(const id of [A, B, C, D]) P.peekProfile(id).dailyQuest = { day: '2026-12-24', quests: { q1_normal_normal: 0 }, at: 1 };
    assert.equal(P.settleQuestDays('2026-12-25'), null, 'no prize for a day nobody scored on');
    // ---- a broken saved prize is dropped, a good one kept
    P.peekProfile(D).questPrizes = [{ day: 'soon', gold: 100 }, { day: '2026-12-24', gold: 5000, paid: 0 }];
    P = await relayProfiles(P);
    assert.deepEqual(P.owedQuestPrizes(D).map(o => [o.day, o.gold]), [['2026-12-24', 1000]], 'saved prizes are checked on load');
    // ---- the week of Monday 2027-01-04: B tops Monday and Thursday (8,000 in all), A Tuesday and Wednesday (6,000), C Friday
    assert.deepEqual(['2027-01-04', '2027-01-07', '2027-01-10', '2027-01-11'].map(P.questWeekStart), ['2027-01-04', '2027-01-04', '2027-01-04', '2027-01-11'], 'weeks start on Monday');
    for(const id of [A, B, C, D]) P.peekProfile(id).questPrizes = [];
    const prize = (id, day, total) => P.peekProfile(id).questPrizes.push({ day, gold: 100, paid: true, at: Date.parse(day + 'T23:59:00Z'), total });
    prize(B, '2027-01-04', 4000); prize(A, '2027-01-05', 3000); prize(A, '2027-01-06', 3000); prize(B, '2027-01-07', 4000); prize(C, '2027-01-08', 5000);
    prize(D, '2026-12-28', 9000); prize(D, '2027-01-11', 9000);
    P = await relayProfiles(P);
    assert.deepEqual(P.questWeek('2027-01-04').standings.map(s => [s.playerId, s.wins, s.total]), [[B, 2, 8000], [A, 2, 6000], [C, 1, 5000]], 'the week\'s standings by days won, a tie going to the higher scores');
    assert.deepEqual(P.settleQuestWeek('2027-01-10'), { playerId: D, week: '2026-12-28', gold: 100, wins: 1 }, 'during a week, only the week before is settled: one winning day is enough');
    assert.equal(P.settleQuestWeek('2027-01-10'), null, 'the week itself waits until it ends');
    const champ = P.settleQuestWeek('2027-01-11');
    assert.deepEqual(champ, { playerId: B, week: '2027-01-04', gold: 100, wins: 2 }, 'when the week ends its champion wins 100 gold: ' + JSON.stringify(champ));
    assert.equal(P.settleQuestWeek('2027-01-11'), null, 'settled once');
    assert.deepEqual(P.owedQuestPrizes(B).map(o => [o.day, o.gold, !!o.week, o.wins]), [['2027-01-04', 100, true, 2]], 'the week\'s prize waits in the champion\'s profile');
    P = await relayProfiles(P);
    assert.equal(P.settleQuestWeek('2027-01-12'), null, 'a restarted relay does not settle the week again');
    assert.deepEqual(P.questWeekChampion('2027-01-04'), { playerId: B, wins: 2, gold: 100, paid: false, at: P.questWeekChampion('2027-01-04').at }, 'kept over a restart');
    assert.deepEqual(P.questWeek('2027-01-04').days['2027-01-04'] && P.questWeek('2027-01-04').days['2027-01-04'].playerId, B, 'the week\'s prize is not a day\'s win: Monday stays B\'s day');
    assert.equal(P.questWeek('2027-01-04').standings[0].wins, 2, 'and does not add a win');
    P.peekProfile(B).questPrizes.find(o => !o.week).paid = false;
    P.markQuestPrizesPaid(B, ['2027-01-04'], true);
    assert.deepEqual(P.owedQuestPrizes(B).map(o => [o.day, !!o.week]), [['2027-01-04', false]], 'paying the week leaves the day of the same date owed');
    P.markQuestPrizesPaid(B, ['2027-01-04']);
    assert.equal(P.owedQuestPrizes(B).length, 0, 'and paying the day pays it');
    // ---- a week's prize filed under a day does not stop that day being settled
    for(const id of [A, B, C, D]) P.peekProfile(id).dailyQuest = null;
    P.peekProfile(C).dailyQuest = { day: '2027-01-18', quests: { q1_normal_normal: 700 }, at: 1 };
    P.peekProfile(A).questPrizes.push({ day: '2027-01-18', gold: 100, paid: true, at: 1, week: true, wins: 4 });
    P = await relayProfiles(P);
    assert.deepEqual(P.settleQuestDays('2027-01-19'), { playerId: C, day: '2027-01-18', gold: 100 }, 'the day is still settled');
    // ---- a week nobody won a day of
    assert.equal(P.settleQuestWeek('2027-02-08'), null, 'no prize for a week with no winners');
    await P.flush();
    fs.rmSync(dataDir, { recursive: true, force: true });
    console.log('verify-quest-prize: OK');
    process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
