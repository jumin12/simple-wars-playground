// Guided tutorial: a small scripted first battle that teaches the basics step by step.
// Part of the game script; loaded by index.html before js/main.js (functions and plain constants only).
//
// The tutorial loads a hand-built island like a mission, places its own troops once the match has started,
// keeps the enemy's AI suspended (wodAiSetSuspended) and moves the enemy itself when the script calls for
// it. Each step has a short text, an optional highlight (a part of the HUD or a place on the map) and a
// condition that completes it. Steps check the game state rather than counting clicks, so a player who
// runs ahead (takes a town early, recruits before being asked) simply skips the steps already done.

const WOD_TUTORIAL_CELL = 27; // world pixels per map cell at hexRadius 20
const WOD_TUTORIAL_PLAYER = 1;
const WOD_TUTORIAL_ENEMY = 2;
const WOD_TUTORIAL_TOWNS = {
    dawn: { id: 'tut_dawn', name: 'Fort Dawn', q: -18, r: 2, owner: 1 },
    mill: { id: 'tut_mill', name: 'Millbrook', q: -5, r: -5, owner: 2 },
    red: { id: 'tut_red', name: 'Redwater', q: 7, r: 4, owner: 2 },
    iron: { id: 'tut_iron', name: 'Ironhold', q: 19, r: -1, owner: 2 },
};
/** Resource sites: the player's three near Fort Dawn, and an enemy mine (working from the start) past Redwater. */
const WOD_TUTORIAL_SITES = {
    ore: { kind: 'ore', q: -15, r: 6 },
    wood: { kind: 'wood', q: -12, r: -4 },
    grain: { kind: 'grain', q: -21, r: -2 },
    enemyMine: { kind: 'ore', q: 13, r: -4 },
};
let wodTutorial = null;

// ---------- map ----------

/** The tutorial island in the saved-map format that WOD.loadMapData reads. */
function wodTutorialMapData() {
    const R = 40, ROWS = 32, cell = WOD_TUTORIAL_CELL;
    const hexes = new Map();
    const key = (q, r) => q + ',' + r;
    const near = (q, r, cq, cr, rad) => (q - cq) * (q - cq) + (r - cr) * (r - cr) <= rad * rad;
    const isLand = (q, r) => {
        const wobble = 1 + 0.06 * Math.sin(q * 0.7) + 0.05 * Math.cos(r * 0.9);
        return (q / 27) * (q / 27) + (r / 14) * (r / 14) <= wobble && !near(q, r, 1, -10, 2.6);
    };
    for(let r = -ROWS; r <= ROWS; r++) {
        for(let q = -R; q <= R; q++) {
            let type = isLand(q, r) ? 'grass' : 'water';
            if(type === 'grass') {
                if(near(q, r, -11, -2, 3.2) || near(q, r, 4, 0, 2.2)) type = 'forest';
                else if(near(q, r, 8, 3, 3.6)) type = 'hill';
                else if(near(q, r, -2, 7, 2.3)) type = 'swamp';
                else if(q >= 12 && q <= 13 && r >= 5 && r <= 9) type = 'mountain';
            }
            const owner = type === 'water' ? 0 : (q <= -10 ? WOD_TUTORIAL_PLAYER : WOD_TUTORIAL_ENEMY);
            hexes.set(key(q, r), { q, r, x: q * cell, y: r * cell, type, owner });
        }
    }
    // Sandy shore on land cells that touch water.
    for(const h of hexes.values()) {
        if(h.type !== 'grass') continue;
        for(const [dq, dr] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
            const n = hexes.get(key(h.q + dq, h.r + dr));
            if(n && n.type === 'water') { h.type = 'sand'; break; }
        }
    }
    const cities = [];
    for(const t of Object.values(WOD_TUTORIAL_TOWNS)) {
        for(let dq = -1; dq <= 1; dq++) for(let dr = -1; dr <= 1; dr++) {
            const h = hexes.get(key(t.q + dq, t.r + dr));
            h.type = 'urban'; h.owner = t.owner; h.cityId = t.id; h.urbanVariant = 1 + ((dq + dr + 3) % 3);
        }
        cities.push({ id: t.id, name: t.name, x: t.q * cell, y: t.r * cell, q: t.q, r: t.r, owner: t.owner,
            hasFactory: false, hasHarbor: false, hp: 1000, maxHp: 1000, urbanStyle: 1, incomeBonus: 0, manpowerBonus: 0 });
    }
    return {
        format: 'simple-wars-mission', version: 1,
        mapSize: 40, mapShape: 'rectangle', hexRadius: 20,
        hexList: [...hexes.values()], cities, roads: [], entities: [], forts: [], bridges: [], alliances: [],
        resourceSites: Object.values(WOD_TUTORIAL_SITES).map(s => ({ kind: s.kind, q: s.q, r: s.r })),
        savedStartEconomy: true, money: 9000, manpower: 9000,
        aiMoneyByOwner: { 1: 0, 2: 0 }, aiManpowerByOwner: { 1: 0, 2: 0 },
        mission: { version: 1, title: 'Tutorial', victoryMode: 'domination', events: [] },
    };
}

// ---------- helpers ----------

function wodTutorialTown(k) {
    return gameData.cities.find(c => c.id === WOD_TUTORIAL_TOWNS[k].id) || null;
}
function wodTutorialWorld(q, r) { return { x: q * WOD_TUTORIAL_CELL, y: r * WOD_TUTORIAL_CELL }; }
function wodTutorialOwnArmy() {
    return gameData.entities.filter(u => u.owner === WOD_TUTORIAL_PLAYER && u.hp > 0 && u.type !== 'convoy');
}
function wodTutorialSite(k) {
    const s = WOD_TUTORIAL_SITES[k];
    return (gameData.resourceSites || []).find(x => x.q === s.q && x.r === s.r) || null;
}
function wodTutorialPlayerJob(mode) {
    return (gameData.constructionJobs || []).some(j => j.owner === WOD_TUTORIAL_PLAYER && j.mode === mode);
}
function wodTutorialUnitHeadingNear(u, pt, cells) {
    const lim = cells * WOD_TUTORIAL_CELL;
    const g = u.orderTarget || (u.target && !u.target.isCity ? (u.target.finalTarget || u.target) : null);
    if(g && Number.isFinite(g.x) && Math.hypot(g.x - pt.x, g.y - pt.y) < lim) return true;
    if(Array.isArray(u.path) && u.path.length) {
        const end = u.path[u.path.length - 1];
        if(end && Number.isFinite(end.x) && Math.hypot(end.x - pt.x, end.y - pt.y) < lim) return true;
    }
    return Math.hypot(u.x - pt.x, u.y - pt.y) < lim;
}
function wodTutorialTouch() {
    try { return matchMedia('(pointer: coarse)').matches || wodUsesVisualViewportLayout(); } catch(_) { return false; }
}
/** First element of the selectors that is on screen. */
function wodTutorialVisibleEl(selectors) {
    for(const sel of selectors) {
        for(const el of document.querySelectorAll(sel)) {
            const r = el.getBoundingClientRect();
            if(r.width > 2 && r.height > 2 && getComputedStyle(el).visibility !== 'hidden') return el;
        }
    }
    return null;
}
function wodTutorialCenterCamera(pt) {
    const vw = canvas.clientWidth || 1, vh = canvas.clientHeight || 1;
    gameData.camera.x = pt.x * gameData.camera.zoom - vw / 2;
    gameData.camera.y = pt.y * gameData.camera.zoom - vh / 2;
}
function wodTutorialSetPaused(paused) {
    const t = wodTutorial;
    if(!t) return;
    if(paused && !t.pausedByTutorial) {
        t.speedBefore = gameData.speed > 0 ? gameData.speed : 1;
        t.pausedByTutorial = true;
        setGameSpeed(0, true);
    } else if(!paused && t.pausedByTutorial) {
        t.pausedByTutorial = false;
        setGameSpeed(t.speedBefore || 1, true);
    }
}

// ---------- the steps ----------
// Each step: id, title, text (string or function of the tutorial state), what to point at (worldTarget: a map
// point, or target: HUD selectors; the map point wins while it returns one), done(t) for action steps, optional
// enter(t), and info: true for steps that only need Next (the battle is paused while they are read).

function wodTutorialSteps() {
    const touch = wodTutorialTouch();
    const T = WOD_TUTORIAL_TOWNS;
    const at = k => wodTutorialWorld(T[k].q, T[k].r);
    return [
        { id: 'welcome', info: true, title: 'Welcome, Commander',
          text: 'This short battle teaches the basics: moving troops, taking towns, recruiting and supply. It takes about ten minutes. <b>Show me</b> points the camera at what a step needs, <b>Skip step</b> moves on, and <b>Skip tutorial</b> on this panel leaves it at any time (you can replay it from Tutorial &amp; help).<br><br>Your goal in every battle is the same: <b>capture every enemy town</b>.' },
        { id: 'camera', title: 'Look around',
          text: touch ? 'Drag with one finger to move the map and pinch to zoom.'
              : 'Move the map with <b>W A S D</b> or the <b>arrow keys</b>, or drag it with the right mouse button (the middle button while troops are selected). Zoom with the <b>mouse wheel</b>.',
          // (any wheel turn, drag or pinch counts: the map starts zoomed out as far as it goes, so turning the wheel
          // toward you changed nothing, and a small zoom or pan did not count before 2026-12-14)
          enter: t => { t.cam0 = { x: gameData.camera.x, y: gameData.camera.y, z: gameData.camera.zoom, input: wodCamInteractUntil }; },
          done: t => Math.hypot(gameData.camera.x - t.cam0.x, gameData.camera.y - t.cam0.y) > 90 || Math.abs(gameData.camera.zoom - t.cam0.z) > t.cam0.z * 0.04
              || wodCamInteractUntil > t.cam0.input + 400 },
        { id: 'select', title: 'Select your troops', worldTarget: () => wodTutorialArmyCentre(), radius: 4,
          text: touch ? 'Your regiments wait outside Fort Dawn. <b>Tap a regiment</b> to select it.'
              : 'Your regiments wait outside Fort Dawn. <b>Click</b> a regiment to select it, or <b>drag a box</b> around several to select a group.',
          enter: () => wodTutorialCenterCamera(wodTutorialArmyCentre()),
          done: () => gameData.selection.some(s => s.owner === WOD_TUTORIAL_PLAYER && !s.isCity && !s.id && s.type !== 'convoy' && s.hp > 0) },
        { id: 'card', info: true, title: 'The unit card', target: ['#infoCard'],
          // (true for a group too: the step before suggests dragging a box around several; 2026-12-14)
          text: '<b>This card shows what you have selected.</b> For a single regiment that is its strength, manpower, morale and experience. Morale drops under fire, and a regiment whose morale breaks falls back on its own. Experience from dealing damage makes a regiment hit harder, up to +10% for a veteran.' },
        { id: 'move', title: 'Give an order', worldTarget: () => at('mill'), radius: 3,
          text: touch ? 'With troops selected, tap <b>Move</b> on the unit card, then tap the ground near the highlighted town, <b>Millbrook</b>.'
              : 'With troops selected, right-click the ground to move there. Send them toward the highlighted town: <b>Millbrook</b>.',
          enter: () => wodTutorialCenterCamera({ x: (at('dawn').x + at('mill').x) / 2, y: (at('dawn').y + at('mill').y) / 2 }),
          done: () => wodTutorialOwnArmy().some(u => wodTutorialUnitHeadingNear(u, at('mill'), 6)) },
        { id: 'capture', title: 'Take a town', worldTarget: () => wodTutorialTownFocus('mill'), radius: 2.6,
          text: () => ['Millbrook belongs to the enemy but nobody guards it. <b>A town changes hands when you hold every one of its streets.</b> Walk your troops into Millbrook. Towns give money and manpower, and they are where you recruit.',
              wodTutorialStreetsHint('mill')].join(''),
          enter: () => wodTutorialShowTerritory(),
          done: () => wodTutorialTown('mill')?.owner === WOD_TUTORIAL_PLAYER },
        { id: 'economy', info: true, title: 'Money, manpower and bricks', targetAll: true,
          target: ['.wod-hud-compact-group', '.wod-m-resource-card'],
          // (each bold part a whole sentence: the page is translated one text piece at a time)
          text: () => wodTutorialTouch()
              ? '<b>Units cost money and manpower; buildings cost money and bricks.</b> Your towns bring in money and manpower every second, your land adds money, and a few bricks come in too. The green number under each is the income per second. Tap a number to see where it comes from.'
              : '<b>Units cost money and manpower; buildings cost money and bricks.</b> Your towns bring in money and manpower every second, your land adds money, and a few bricks come in too. The green number under each is the income per second. Point at a number to see where it comes from.' },
        { id: 'recruit', title: 'Recruit a regiment',
          worldTarget: () => gameData.buildMode === 'light' ? wodTutorialNearestOwnTown() : null, radius: 2.4,
          target: () => wodTutorialProductionTarget('units', "button[onclick=\"buyUnit('light')\"]"),
          text: () => gameData.buildMode === 'light'
              ? (wodTutorialTouch() ? 'Now <b>tap one of your towns</b> (they are circled). The new regiment appears beside it after 15 seconds.'
                  : 'Now <b>click one of your towns</b> (they are circled). The new regiment appears beside it after 15 seconds.')
              : (wodTutorialTouch() ? 'Open <b>Units</b> at the bottom and tap <b>Infantry</b>.'
                  : 'Open <b>Units</b> at the bottom of the screen and press <b>Infantry</b>.'),
          enter: t => { t.light0 = wodTutorialOwnArmy().filter(u => u.type === 'light').length; },
          done: t => wodTutorialPlayerJob('light') || wodTutorialOwnArmy().filter(u => u.type === 'light').length > t.light0 },
        // (the training queue, 2026-12-15: an order for a busy town waits in its line; Shift keeps the pick open, so the
        // same town clicked twice lines up the second order even after the first one is done; Shift held on the Infantry
        // card orders 5 at the next town clicked, as many as the player can afford)
        { id: 'queue', title: 'Line up more troops',
          worldTarget: () => gameData.buildMode === 'light' ? wodTutorialBusyTown() || wodTutorialNearestOwnTown() : null, radius: 2.4,
          target: () => wodTutorialProductionTarget('units', "button[onclick=\"buyUnit('light')\"]"),
          // (each bold part a whole sentence: the page is translated one text piece at a time)
          text: () => wodTutorialTouch()
              ? '<b>A town trains one unit at a time, and more orders can wait their turn.</b> Tap Infantry, then tap a town that is training. The order joins its line. The strip over the town shows what it is making and what waits next. To order 5 at once, tap ×5 on the bar at the top before you tap the town.'
              : '<b>A town trains one unit at a time, and more orders can wait their turn.</b> Press Infantry, hold Shift and click a town that is training, or the same town twice. The strip over the town shows what it is making and what waits next, and the number on the card counts your orders. To order 5 at once, press ×5 on the bar at the top, or hold Shift as you press Infantry.',
          enter: t => { t.queued0 = wodTrainQueued; },
          done: t => wodTrainQueued > t.queued0 },
        { id: 'factory', title: 'Build a factory',
          worldTarget: () => gameData.buildMode === 'factory' ? wodTutorialNearestOwnTown() : null, radius: 2.4,
          target: () => wodTutorialProductionTarget('structures', 'button[onclick="beginFactoryBuild()"]'),
          text: () => gameData.buildMode === 'factory'
              ? (wodTutorialTouch()
                  ? 'Now <b>tap one of your towns</b> to build the factory there. If the town is training troops, the factory waits its turn in the town\'s line. A factory takes 60 seconds.'
                  : 'Now <b>click one of your towns</b> to build the factory there. If the town is training troops, the factory waits its turn in the town\'s line. A factory takes 60 seconds.')
              : 'A factory adds money every second and lets its town train armor and motorized infantry. Open <b>Buildings</b> and press <b>Factory</b>.',
          // (a factory waiting in a town's line counts: js/production.js, training queue)
          done: () => wodTutorialPlayerJob('factory') || gameData.cities.some(c => c.owner === WOD_TUTORIAL_PLAYER && c.hasFactory) ||
              (gameData.trainQueue || []).some(o => o.owner === WOD_TUTORIAL_PLAYER && o.mode === 'factory') },
        { id: 'mine', title: 'Build a mine',
          worldTarget: () => gameData.buildMode === 'mine' ? wodTutorialSite('ore') : null, radius: 1.3,
          target: () => wodTutorialProductionTarget('structures', 'button[onclick="beginMineBuild()"]'),
          enter: () => { const s = wodTutorialSite('ore'); if(s) wodTutorialCenterCamera(s); },
          text: () => gameData.buildMode === 'mine'
              ? (wodTutorialTouch()
                  ? 'Now <b>tap the ore deposit</b> near Fort Dawn (circled). The mine costs money and bricks and takes 40 seconds.'
                  : 'Now <b>click the ore deposit</b> near Fort Dawn (circled). The mine costs money and bricks and takes 40 seconds.')
              : 'Your land has three resource sites near Fort Dawn: an ore deposit, a clay deposit and a salt deposit. A mine on ore sends money, a brickworks on clay sends bricks, and a salt works on salt sends manpower. Open <b>Buildings</b> and press <b>Mine</b>.',
          done: () => wodTutorialPlayerJob('mine') || !!wodTutorialSite('ore')?.built },
        // (orders before the money, 2026-12-16: a building placed before the player can pay for it waits on the map as a
        // faint outline with a pause sign and starts on its own once the money and bricks are there, js/production.js
        // wodPayOrPlan. After the factory and the mine the money is usually short, so the salt works shows it.)
        { id: 'plan', title: 'Order now, pay later',
          worldTarget: () => gameData.buildMode === 'farmstead' ? wodTutorialSite('grain') : null, radius: 1.3,
          target: () => wodTutorialProductionTarget('structures', 'button[onclick="beginFarmsteadBuild()"]'),
          enter: () => { const s = wodTutorialSite('grain'); if(s) wodTutorialCenterCamera(s); },
          // (each bold part a whole sentence: the page is translated one text piece at a time)
          text: () => gameData.buildMode === 'farmstead'
              ? (wodTutorialTouch()
                  ? '<b>Now tap the salt deposit near Fort Dawn (circled).</b> If you can\'t pay for the salt works yet, it is placed anyway and waits for the money.'
                  : '<b>Now click the salt deposit near Fort Dawn (circled).</b> If you can\'t pay for the salt works yet, it is placed anyway and waits for the money.')
              : '<b>You can order a building before you have the money for it.</b> It waits on the map and starts on its own once you can pay. Open Buildings and press Salt works.',
          done: () => wodTutorialPlayerJob('farmstead') || !!wodTutorialSite('grain')?.built },
        { id: 'waiting', info: true, title: 'Waiting for money', worldTarget: () => wodTutorialSite('grain'), radius: 1.6,
          // (the site shows below the middle of the screen, clear of the panel at the top)
          enter: () => { const s = wodTutorialSite('grain'); if(s) wodTutorialCenterCamera({ x: s.x, y: s.y - 170 / (gameData.camera.zoom || 1) }); },
          // (whole texts, not joined: the page is translated one text piece at a time)
          text: () => {
              const j = (gameData.constructionJobs || []).find(j => j.owner === WOD_TUTORIAL_PLAYER && j.mode === 'farmstead');
              if(j && j.unpaid) return wodTutorialTouch()
                  ? '<b>Your salt works waits here until you can pay for it.</b> It shows as a faint outline with a pause sign and starts on its own once the money and bricks are there. Tap the pause sign to cancel it. Up to 10 buildings can wait at once, and troops you can\'t pay for yet wait in their town\'s line the same way.'
                  : '<b>Your salt works waits here until you can pay for it.</b> It shows as a faint outline with a pause sign and starts on its own once the money and bricks are there. Click the pause sign to cancel it. Up to 10 buildings can wait at once, and troops you can\'t pay for yet wait in their town\'s line the same way.';
              if(j || wodTutorialSite('grain')?.built)
                  return '<b>You had the money, so your salt works is being built.</b> A building you can\'t pay for yet shows as a faint outline with a pause sign and starts on its own once the money is there. Up to 10 buildings can wait at once, and troops you can\'t pay for yet wait in their town\'s line the same way.';
              return '<b>A building you order before you can pay for it waits on the map.</b> It shows as a faint outline with a pause sign and starts on its own once the money is there. Up to 10 buildings can wait at once, and troops you can\'t pay for yet wait in their town\'s line the same way.';
          } },
        { id: 'convoys', info: true, title: 'Convoys', worldTarget: () => wodTutorialSite('enemyMine'), radius: 1.6,
          // (the mine shows below the middle of the screen, clear of this step's long panel at the top)
          enter: () => { const s = wodTutorialSite('enemyMine'); if(s) wodTutorialCenterCamera({ x: s.x, y: s.y - 170 / (gameData.camera.zoom || 1) }); },
          // (the basics only since 2026-12-14: how roads are planned, re-routes and docks are in the Guide)
          text: "Every 24 seconds a working site sends a convoy along its dashed road to one of your towns: $240 from a mine, 120 bricks from a brickworks, 240 manpower from a salt works. <b>Enemy troops that reach a convoy capture it unless your own troops are beside it.</b><br><br>The enemy has a mine past Redwater (circled). <b>Take the ground under a site and its building is destroyed.</b> The deposit stays, so you can build your own there." },
        { id: 'trade', info: true, title: 'Trade', target: ['#wodTradeBtn', '[data-wod-mtab="trade"]'],
          // (each bold part a whole sentence: the page is translated one text piece at a time)
          text: () => [wodTutorialTouch()
                  ? '<b>The Trade tab at the bottom lists your convoys, your roads and what each road has brought in.</b>'
                  : '<b>The ship button at the top opens Trade, with your convoys, your roads and what each road has brought in.</b>',
              // (re-routes, ships, docks and marines are left to the Guide since 2026-12-14: none of them are in this battle)
              ' Its Exchange swaps money, bricks and manpower when you run short of one, at a poor rate. Ships, docks and marines are explained in the Guide in Tutorial &amp; help.'].join('') },
        // (training from the Cities list, 2026-12-16: this panel stays over the Cities list for the step, wodTutorialCovered,
        // and the step ends once an order is placed there and the list is closed again)
        { id: 'cities', title: 'Train from the Cities list',
          target: t => !wodTutorialCitiesOpen() ? ['#wodCitiesBtn', '[data-wod-mtab="cities"]']
              : wodCitiesTrainOrders > t.cityOrders0 ? ['#citiesMenu .cities-menu-actions .menu-btn']
              : ['#citiesChartWrap [data-city-train][data-mode="light"]:not([disabled])', '#citiesChartWrap [data-city-train]:not([disabled])'],
          enter: t => { t.cityOrders0 = wodCitiesTrainOrders; },
          // (each bold part a whole sentence: the page is translated one text piece at a time)
          text: t => {
              const touch = wodTutorialTouch();
              if(wodCitiesTrainOrders > t.cityOrders0)
                  return touch ? '<b>Order placed.</b> The town\'s orders now list it. Tap Back to game to carry on.'
                      : '<b>Order placed.</b> The town\'s orders now list it. Press Back to game to carry on.';
              if(wodTutorialCitiesOpen())
                  return touch ? 'Every town has a Train row. <b>Tap Infantry in a town\'s Train row.</b> If the town is busy or you can\'t pay yet, the order waits in its line.'
                      : 'Every town has a Train row. <b>Click Infantry in a town\'s Train row.</b> If the town is busy or you can\'t pay yet, the order waits in its line. Shift-click orders 5 at once.';
              return touch ? '<b>The Cities list shows every town you hold, with its income, buildings and orders.</b> You can train troops from it too. Tap Cities at the bottom (circled).'
                  : '<b>The Cities list shows every town you hold, with its income, buildings and orders.</b> You can train troops from it too. Press the Cities button at the top (circled).';
          },
          done: t => wodCitiesTrainOrders > t.cityOrders0 && !wodTutorialCitiesOpen() },
        { id: 'terrain', info: true, title: 'Ground matters', worldTarget: () => at('red'), radius: 4.2,
          enter: () => wodTutorialCenterCamera(at('red')),
          text: '<b>Redwater</b> sits on hills with a wood in front of it. Troops in woods, on hills and in towns take less damage, so a defended town needs more attackers. Open ground suits fast troops; rough ground slows them.' },
        // (unit groups, 2026-12-15: Shift and a number saves the selection as a group, the number alone selects it)
        { id: 'groups', title: 'Unit groups', target: ['#wodCommandHud'],
          enter: t => { t.picks0 = wodGroupPicks; },
          text: () => wodTutorialTouch()
              ? '<b>A group lets you select the same regiments again with one tap.</b> Select the regiments you will attack with and tap Save group on the Groups bar. Then tap the group\'s number to select them.'
              : '<b>A group lets you select the same regiments again with one key.</b> Select the regiments you will attack with, then hold Shift and press 1. Press 1 to select them again, and press it twice to move the camera to them.',
          done: t => wodGroupPicks > t.picks0 },
        { id: 'attack', title: 'Attack Redwater', worldTarget: () => wodTutorialTownFocus('red'), radius: 2.6,
          text: () => [wodTutorialTouch()
                  ? 'Two enemy regiments hold Redwater. <b>Bring at least three of your regiments and take the town.</b> Units fire on their own at enemies in range. Tap an enemy with troops selected to focus fire on it.'
                  : 'Two enemy regiments hold Redwater. <b>Bring at least three of your regiments and take the town.</b> Units fire on their own at enemies in range. <b>To focus fire on an enemy, select troops and right-click it.</b>',
              wodTutorial && wodTutorial.sawFight ? '<br><br><i>Under fire, morale falls. Pull a regiment out before it breaks: select it and press Retreat.</i>' : '',
              wodTutorialStreetsHint('red')].join(''),
          done: () => wodTutorialTown('red')?.owner === WOD_TUTORIAL_PLAYER },
        { id: 'supply', info: true, title: 'Supply lines', target: () => wodTutorialLayerButton('territory'),
          text: 'Troops need a <b>land route through your own ground</b> to one of your towns. A regiment that is cut off gets a warning, then a 10-second countdown, and then it loses strength every second until the route is open again.<br><br>So keep your line joined up, and do not march deep into enemy land alone. The <b>Territory</b> layer shows who owns what.' },
        { id: 'heal', info: true, title: 'Healing',
          worldTarget: () => at('red'), radius: 2.6,
          text: 'Damaged regiments recover inside your towns, and near hospitals, as long as no enemy is attacking there. A town under attack stops recruiting and healing until the fight is over.' },
        { id: 'counter', title: 'Hold Redwater', worldTarget: () => at('red'), radius: 3.2,
          enter: t => wodTutorialLaunchCounterattack(t),
          text: () => (wodTutorialTown('red')?.owner === WOD_TUTORIAL_PLAYER
              ? 'The enemy is counterattacking Redwater! <b>Hold the town.</b> '
              : 'Redwater is in enemy hands. <b>Take it!</b> ')
              + (wodTutorialTouch() ? 'Use the speed menu at the top to pause while you give orders.' : 'Press <b>Space</b> to pause while you give orders (it resumes at normal speed); the speed buttons at the top make time run faster.'),
          done: t => wodTutorialWaveBeaten(t) && wodTutorialTown('red')?.owner === WOD_TUTORIAL_PLAYER },
        { id: 'final', title: 'Take Ironhold', worldTarget: () => wodTutorialTownFocus('iron'), radius: 2.8,
          enter: t => { wodTutorialFinalReinforce(t); wodTutorialCenterCamera(at('iron')); },
          text: t => [t && t.reinforced ? 'Three fresh regiments have joined you at Redwater.<br><br>' : '',
              '<b>Last step: capture Ironhold, the enemy capital.</b> When the enemy has no towns left, you win. Recruit more troops first if you need them.',
              wodTutorialStreetsHint('iron')].join(''),
          done: () => false },
    ];
}
function wodTutorialArmyCentre() {
    const army = wodTutorialOwnArmy();
    if(!army.length) return wodTutorialWorld(WOD_TUTORIAL_TOWNS.dawn.q, WOD_TUTORIAL_TOWNS.dawn.r);
    return { x: army.reduce((s, u) => s + u.x, 0) / army.length, y: army.reduce((s, u) => s + u.y, 0) / army.length };
}
/** Streets of a tutorial town the player does not hold yet. */
function wodTutorialEnemyStreets(k) {
    const t = wodTutorial;
    if(!t) return [];
    if(!t.streets || t.streets.hexList !== gameData.hexList) { // each town's street cells, found once per map
        t.streets = { hexList: gameData.hexList };
        for(const key of Object.keys(WOD_TUTORIAL_TOWNS))
            t.streets[key] = gameData.hexList.filter(h => h.cityId === WOD_TUTORIAL_TOWNS[key].id);
    }
    return t.streets[k].filter(h => h.owner !== WOD_TUTORIAL_PLAYER);
}
/** True once the player's troops stand in or right beside the town. */
function wodTutorialArmyAtTown(k) {
    const t = WOD_TUTORIAL_TOWNS[k], c = wodTutorialWorld(t.q, t.r);
    return wodTutorialOwnArmy().some(u => Math.hypot(u.x - c.x, u.y - c.y) < 2.6 * WOD_TUTORIAL_CELL);
}
/** The enemy regiment in or right beside the town nearest the player's troops, if any. The enemy's AI is off, so a
 *  defender standing just out of range never steps up, and troops that have arrived do not go after it: the town then
 *  never falls unless the player is told to attack it (found 2026-12-14). */
function wodTutorialTownEnemy(k) {
    const t = WOD_TUTORIAL_TOWNS[k], c = wodTutorialWorld(t.q, t.r), own = wodTutorialOwnArmy();
    let best = null, bestD = Infinity;
    for(const e of gameData.entities) {
        if(e.owner !== WOD_TUTORIAL_ENEMY || e.hp <= 0 || e.type === 'convoy' || Math.hypot(e.x - c.x, e.y - c.y) > 3.2 * WOD_TUTORIAL_CELL) continue;
        const d = own.reduce((m, u) => Math.min(m, Math.hypot(u.x - e.x, u.y - e.y)), Infinity);
        if(d < bestD) { bestD = d; best = e; }
    }
    return best;
}
/** Where to point for a town: the town; once troops are there, the enemy regiment still holding it, then the streets
 *  still the enemy's. */
function wodTutorialTownFocus(k) {
    const t = WOD_TUTORIAL_TOWNS[k];
    if(wodTutorialArmyAtTown(k)) {
        const e = wodTutorialTownEnemy(k);
        if(e) return { x: e.x, y: e.y, radius: 1.1 };
        const left = wodTutorialEnemyStreets(k);
        if(left.length) return { x: left[0].x, y: left[0].y, radius: 0.9 };
    }
    return wodTutorialWorld(t.q, t.r);
}
function wodTutorialStreetsHint(k) {
    if(!wodTutorialArmyAtTown(k)) return '';
    if(wodTutorialTownEnemy(k)) return wodTutorialTouch()
        ? '<br><br><b>An enemy regiment still holds part of the town (circled).</b> Select your troops and tap it to attack.'
        : '<br><br><b>An enemy regiment still holds part of the town (circled).</b> Select your troops and right-click it to attack.';
    // (for any number of streets since 2026-12-14: before, it waited until four or fewer were left)
    const left = wodTutorialEnemyStreets(k).length;
    if(!left) return '';
    return left === 1
        ? '<br><br><b>Almost there:</b> one street is still the enemy\'s (circled). Move a regiment onto it.'
        : '<br><br><b>Almost there:</b> ' + left + ' streets are still the enemy\'s (circled). Move a regiment onto each of them.';
}
/** The player's town nearest the middle of the screen (for "click one of your towns"). */
/** A town of the player's that is training something, for the queue step to circle. */
function wodTutorialBusyTown() {
    const c = gameData.cities.find(c => c.owner === WOD_TUTORIAL_PLAYER && wodCityProductionJob(c));
    return c ? { x: c.x, y: c.y } : null;
}
function wodTutorialNearestOwnTown() {
    const vw = canvas.clientWidth || 1, vh = canvas.clientHeight || 1, z = gameData.camera.zoom;
    const cx = (gameData.camera.x + vw / 2) / z, cy = (gameData.camera.y + vh / 2) / z;
    let best = null, bestD = Infinity;
    for(const c of gameData.cities) {
        if(c.owner !== WOD_TUTORIAL_PLAYER) continue;
        const d = Math.hypot(c.x - cx, c.y - cy);
        if(d < bestD) { bestD = d; best = c; }
    }
    return best ? { x: best.x, y: best.y } : null;
}
function wodTutorialShowTerritory() {
    if(!gameData.layers) gameData.layers = {};
    gameData.layers.territory = true;
    gameData.layers.cities = true;
    try { syncInGameLayerToolbar(); } catch(_) {}
}
function wodTutorialLayerButton(layer) {
    return ['#btnLayer' + layer[0].toUpperCase() + layer.slice(1), '#wodLayersToggle', '[data-wod-mtab="map"]'];
}
/** The production tab first, then the button inside it once the tab is open. */
function wodTutorialProductionTarget(pane, buttonSel) {
    const btn = wodTutorialVisibleEl([buttonSel]);
    if(btn) return [buttonSel];
    return pane === 'units'
        ? ['#wodPcProdTabUnits', '#wodMTabUnits']
        : ['.wod-pc-prod-tab[data-wod-pc-pane="structures"]', '[data-wod-mtab="build"]'];
}
function wodTutorialLaunchCounterattack(t) {
    if(t.wave) return;
    const T = WOD_TUTORIAL_TOWNS, goal = wodTutorialWorld(T.red.q, T.red.r);
    t.wave = [];
    for(let i = 0; i < 3; i++) {
        const p = wodTutorialWorld(T.iron.q - 4, T.iron.r + 2 + i * 1.4);
        const u = createUnitAt('light', p.x, p.y, WOD_TUTORIAL_ENEMY, { startSpawn: true });
        if(!u) continue;
        t.wave.push(u.uid);
        wodTutorialOrder(u, goal.x + (i - 1) * 18, goal.y);
    }
    t.waveAt = gameData._aiEconomyClock || 0; // game seconds; does not run while paused
}
/** The last step: what is left of the counterattack falls back to Ironhold (it could retake Redwater once the player
 *  marched off), and three fresh regiments join the player at Redwater. Since 2026-12-14: playing by the hints, the last
 *  assault was lost about half the time against the defenders who had fled there. */
function wodTutorialFinalReinforce(t) {
    if(!t || t.reinforced) return;
    t.reinforced = true;
    const T = WOD_TUTORIAL_TOWNS, iron = wodTutorialWorld(T.iron.q, T.iron.r);
    for(const u of gameData.entities) if(t.wave && t.wave.includes(u.uid) && u.hp > 0) wodTutorialOrder(u, iron.x, iron.y);
    for(let i = 0; i < 3; i++) {
        const p = wodTutorialWorld(T.red.q - 1, T.red.r - 1 + i);
        createUnitAt('light', p.x, p.y, WOD_TUTORIAL_PLAYER, { startSpawn: true });
    }
}
function wodTutorialOrder(u, x, y) {
    try { wodAiMoveUnitToward(u, x, y, false); } catch(err) { wodReportRuntimeError(err, 'tutorial order'); }
}
function wodTutorialWaveBeaten(t) {
    if(!t.wave) return false;
    const alive = gameData.entities.filter(u => t.wave.includes(u.uid) && u.hp > 0);
    // The town counts as held once the attackers are dead, or it has stayed ours for 75 seconds of game
    // time since they set off (whatever is left of them is then beaten off or stuck outside the streets).
    const held = (gameData._aiEconomyClock || 0) - (t.waveAt || 0) > 75;
    return alive.length === 0 || held;
}

// ---------- setup once the match is running ----------

function wodTutorialSetupBattle(t) {
    const T = WOD_TUTORIAL_TOWNS;
    gameData.entities = gameData.entities.filter(u => u.type === 'convoy');
    // startSpawn: troops already in the field, so no arrival animation and nothing counted as built.
    const place = (type, owner, q, r) => { const p = wodTutorialWorld(q, r); return createUnitAt(type, p.x, p.y, owner, { startSpawn: true }); };
    for(const [q, r] of [[-14, 0], [-14, 2], [-13, 4], [-15, -2]]) place('light', WOD_TUTORIAL_PLAYER, q, r);
    for(const [q, r] of [[6, 4], [8, 3]]) place('light', WOD_TUTORIAL_ENEMY, q, r);
    // (two in Ironhold, not three, since 2026-12-14: a Redwater defender that breaks runs there, and the last step
    // asked a first-time player to take a town held by four)
    for(const [q, r] of [[18, -2], [20, 0]]) place('light', WOD_TUTORIAL_ENEMY, q, r);
    for(const c of gameData.cities) { c.hasFactory = false; c.hasHarbor = false; c.hasFarm = false; }
    const enemyMine = wodTutorialSite('enemyMine');
    if(enemyMine && !enemyMine.built) wodPlaceSiteBuilding(enemyMine, WOD_TUTORIAL_ENEMY, { prepaid: true });
    gameData.money = 9000;
    gameData.manpower = 9000;
    // (lumber for the factory and the mine the steps ask for, 600 + 300: before 2026-12-14 the player had only the
    // usual 600, so after the factory the mine step stood for minutes at "not enough lumber" while it came in at 1 a second)
    if(!gameData.lumberByOwner) gameData.lumberByOwner = {};
    gameData.lumberByOwner[WOD_TUTORIAL_PLAYER] = 1200;
    gameData.lumberByOwner[WOD_TUTORIAL_ENEMY] = 0;
    if(!gameData.aiMoneyByOwner) gameData.aiMoneyByOwner = {};
    if(!gameData.aiManpowerByOwner) gameData.aiManpowerByOwner = {};
    gameData.aiMoneyByOwner[WOD_TUTORIAL_ENEMY] = 0;
    gameData.aiManpowerByOwner[WOD_TUTORIAL_ENEMY] = 0;
    gameData.fogOfWar = false;
    if(typeof wodAiSetSuspended === 'function') wodAiSetSuspended(WOD_TUTORIAL_ENEMY, true);
    gameData.camera.zoom = Math.max(0.55, Math.min(1, (canvas.clientWidth || 1280) / 1500));
    wodTutorialCenterCamera(wodTutorialWorld(T.dawn.q + 4, T.dawn.r));
    wodTutorialFoldSidePanels(true);
    t.ready = true;
}
/** The Map Key and Layers panels start folded in the tutorial, so they don't cover the army at the start
 *  (2026-12-14); the player's own choice is kept and comes back when the tutorial ends. */
function wodTutorialFoldSidePanels(fold) {
    const key = document.getElementById('terrainKey'), btn = document.getElementById('terrainKeyToggle');
    let keyFolded = fold;
    if(!fold) try { keyFolded = localStorage.getItem('simplewarsTerrainKeyCollapsed') === '1'; } catch(_) { keyFolded = false; }
    if(key) key.classList.toggle('collapsed', keyFolded);
    if(btn) {
        btn.textContent = keyFolded ? '+' : '\u2212';
        btn.title = keyFolded ? 'Expand map key' : 'Collapse map key';
        btn.setAttribute('aria-expanded', keyFolded ? 'false' : 'true');
    }
    if(fold) { if(typeof wodApplyLayersPanelCollapsed === 'function') wodApplyLayersPanelCollapsed(true); }
    else if(typeof wodSyncDesktopLayersPanelExpanded === 'function') wodSyncDesktopLayersPanelExpanded();
}

// ---------- start, run, finish ----------

/** Start the guided tutorial from the menu. */
async function wodStartTutorial() {
    if(wodTutorial) wodEndTutorial();
    // The menu's background battle may still be generating its map at boot; it shares gameData, so wait
    // for it, then pause it (which stores its state) before the tutorial map replaces the live map.
    for(let i = 0; (window._wodBootBusy || window._wodMenuBootstrapBusy) && i < 600; i++)
        await new Promise(r => setTimeout(r, 100));
    pauseMenuBackgroundBattle();
    let data;
    try {
        data = wodTutorialMapData();
        WOD.loadMapData(data, { official: true });
    } catch(err) {
        wodReportRuntimeError(err, 'tutorial map');
        showNotification('The tutorial could not be loaded.');
        return;
    }
    gameData.loadedCustomMap = true;
    gameData._selectedMissionEntry = null;
    gameData._soloMapPreviewMatchesStart = true;
    gameData._soloPreviewSnapshot = null;
    gameData.aiCount = 1;
    gameData.victoryMode = 'domination';
    gameData.fogOfWar = false;
    try { wodSyncSetupControlsFromLoadedMap(); } catch(_) {}
    const fog = document.getElementById('setupFogOfWar');
    if(fog) fog.checked = false;
    const vic = document.getElementById('setupVictoryMode');
    if(vic) vic.value = 'domination';
    wodTutorial = { steps: wodTutorialSteps(), index: -1, ready: false, startedAt: Date.now() };
    if(typeof wodPlayStat === 'function') wodPlayStat('tutorial_start');
    wodTutorialBuildDom();
    gameData._launchingMission = true;
    startGame('ai', { mission: true });
    requestAnimationFrame(wodTutorialFrame);
}

function wodTutorialFrame() {
    const t = wodTutorial;
    if(!t) return;
    try { wodTutorialTick(t); } catch(err) { wodReportRuntimeError(err, 'tutorial'); }
    if(wodTutorial === t) requestAnimationFrame(wodTutorialFrame);
}

function wodTutorialTick(t) {
    if(gameState === 'MENU' && t.ready) { wodEndTutorial(); return; }
    if(gameState !== 'PLAYING') return;
    wodTutorialSetCovered(wodTutorialCovered());
    if(!t.ready) {
        if(gameData._matchReadyForEndChecks && gameData.cities.some(c => c.id === WOD_TUTORIAL_TOWNS.dawn.id)) {
            wodTutorialSetupBattle(t);
            wodTutorialGoTo(t, 0);
        }
        return;
    }
    if(gameData._campaignEnded) {
        wodTutorialFinish(t);
        // The tutorial's own end card replaces the usual battle summary.
        if(document.getElementById('campaignSummaryOverlay')?.classList.contains('hidden') === false) hideCampaignSummaryOverlay();
        return;
    }
    if(!t.sawFight && wodTutorialOwnArmy().some(u => u._combatEngaged)) { t.sawFight = true; t.textDirty = true; }
    const step = t.steps[t.index];
    if(!step) return;
    if(!step.info && step.done && step.done(t)) { wodTutorialGoTo(t, t.index + 1); return; }
    if(typeof step.text === 'function' && (t.textDirty || ((t.frames = (t.frames || 0) + 1) % 30 === 0))) { t.textDirty = false; wodTutorialRenderPanel(t); }
    wodTutorialPlaceSpot(t, step);
}

/** The pause menu (Esc) and the full-screen report panels cover the battle: the tutorial steps aside. */
function wodTutorialCovered() {
    if(wodEscMenuOpen()) return true;
    // (the Cities step is played in the Cities list, so the panel stays over it)
    const step = wodTutorial && !wodTutorial.result && wodTutorial.steps[wodTutorial.index];
    for(const id of ['statsMenu', 'citiesMenu', 'tradeMenu'])
        if(document.getElementById(id)?.classList.contains('hidden') === false && !(id === 'citiesMenu' && step && step.id === 'cities')) return true;
    return false;
}
function wodTutorialCitiesOpen() { return document.getElementById('citiesMenu')?.classList.contains('hidden') === false; }
function wodTutorialSetCovered(covered) {
    for(const id of ['wodTutPanel', 'wodTutSpot']) document.getElementById(id)?.classList.toggle('wod-tut-covered', covered);
}

function wodTutorialGoTo(t, index) {
    // Later steps whose goal is already met are skipped (a player who runs ahead loses nothing).
    while(index < t.steps.length) {
        const s = t.steps[index];
        if(s.info || !s.done) break;
        if(s.enter) s.enter(t);
        if(!s.done(t)) break;
        index++;
    }
    t.index = index;
    const step = t.steps[index];
    if(!step) return;
    wodTutorialRememberStep(t);
    if(step.info && step.enter) step.enter(t);
    // (a reading step closes the Buildings and Units menu a step before opened, on a phone too: it covered the circled
    // enemy mine)
    if(step.info && typeof wodCloseOpenGameMenusOnUnitSelect === 'function') wodCloseOpenGameMenusOnUnitSelect();
    wodTutorialSetPaused(!!step.info);
    wodTutorialRenderPanel(t);
    wodTutorialPlaceSpot(t, step);
}

function wodTutorialNext() {
    const t = wodTutorial;
    if(!t) return;
    wodTutorialGoTo(t, t.index + 1);
}

function wodTutorialFinish(t) {
    if(t.finished) return;
    t.finished = true;
    wodTutorialSetPaused(false);
    const won = gameData.cities.some(c => c.owner === WOD_TUTORIAL_PLAYER) && !gameData.cities.some(c => c.owner === WOD_TUTORIAL_ENEMY);
    if(won && typeof wodPlayStat === 'function') wodPlayStat('tutorial_done');
    if(won) wodTutorialForgetStep();
    else wodTutorialStatLeft(t, 'lost');
    if(won && wodProgress) {
        wodProgress.tutorial = { completed: true, at: Date.now() };
        try { scheduleSaveWodProgress(); } catch(_) {}
    }
    t.result = won ? 'won' : 'lost';
    wodTutorialRenderPanel(t);
    wodTutorialPlaceSpot(t, null);
}

/** Leave the tutorial: removes its panel and gives the enemy its AI back. */
function wodEndTutorial() {
    const t = wodTutorial;
    wodTutorial = null;
    if(!t) return;
    // (left unfinished some other way than Skip tutorial: the Esc menu's quit, or a restart)
    if(!t.finished && !t.left) wodTutorialStatLeft(t, 'menu');
    if(typeof wodAiSetSuspended === 'function') wodAiSetSuspended(WOD_TUTORIAL_ENEMY, false);
    wodTutorialFoldSidePanels(false);
    if(t.pausedByTutorial && gameState === 'PLAYING') setGameSpeed(t.speedBefore || 1, true);
    document.getElementById('wodTutPanel')?.remove();
    document.getElementById('wodTutSpot')?.remove();
}

function wodTutorialExit() {
    wodEndTutorial();
    returnToMenu();
}

// ---------- where players leave the tutorial (play stats, since 2026-12-14) ----------
// The relay counts the step a player was on when they left unfinished (server/play-stats.js tutorial_quit), and how: skip
// (Skip tutorial), menu (quit from the Esc menu, or restarted), lost (the enemy took their towns) or closed (the game
// closed). The step is kept in localStorage while the tutorial runs: a game closed mid-tutorial tries to send it as it
// closes, and otherwise sends it at its next start.
const WOD_TUTORIAL_AT_KEY = 'simplewarsTutorialAt';
function wodTutorialRememberStep(t) {
    const s = t && t.steps[t.index];
    try { if(s) localStorage.setItem(WOD_TUTORIAL_AT_KEY, JSON.stringify({ step: s.id, at: Date.now() })); } catch(_) {}
}
function wodTutorialForgetStep() { try { localStorage.removeItem(WOD_TUTORIAL_AT_KEY); } catch(_) {} }
function wodTutorialStatLeft(t, how) {
    if(!t || t.left) return;
    t.left = true;
    wodTutorialForgetStep();
    const s = t.steps[t.index];
    if(s && t.ready && typeof wodPlayStat === 'function') wodPlayStat('tutorial_quit', { step: s.id, how });
}
/** The game is closing mid-tutorial: tell the relay now if it can, or leave the step for the next start. */
function wodTutorialOnClose() {
    const t = wodTutorial;
    if(!t || !t.ready || t.finished || t.left) return;
    const s = t.steps[t.index];
    if(!s || typeof wodPlayStat !== 'function') return;
    const queued = typeof WodPlayStats !== 'undefined' ? WodPlayStats.queue.length : 0;
    wodPlayStat('tutorial_quit', { step: s.id, how: 'closed' });
    // (sent at once only when signed in: otherwise the queued event dies with the page, and the next start sends it)
    if(typeof WodPlayStats !== 'undefined' && WodPlayStats.queue.length <= queued) { t.left = true; wodTutorialForgetStep(); }
}
/** At start-up: a step left from a game closed mid-tutorial goes to the relay once the game signs in. */
function wodTutorialReportClosed() {
    let at = null;
    try { at = JSON.parse(localStorage.getItem(WOD_TUTORIAL_AT_KEY) || 'null'); } catch(_) {}
    wodTutorialForgetStep();
    if(at && typeof at.step === 'string' && typeof wodPlayStat === 'function') wodPlayStat('tutorial_quit', { step: at.step, how: 'closed' });
}
if(typeof addEventListener === 'function') addEventListener('pagehide', wodTutorialOnClose);
wodTutorialReportClosed();

/** Remembers that the player chose to skip the tutorial: the main menu stops pointing them at it ("Start here"). */
function wodTutorialMarkSkipped() {
    if(!wodProgress || wodProgress.tutorial?.completed || wodProgress.tutorial?.skipped) return;
    wodProgress.tutorial = { ...(wodProgress.tutorial || {}), skipped: true, at: Date.now() };
    try { scheduleSaveWodProgress(); } catch(_) {}
}

/** Skip tutorial (on its panel): leave the battle for the main menu, and don't offer the tutorial first again. */
function wodTutorialSkip() {
    wodTutorialMarkSkipped();
    if(typeof wodPlayStat === 'function') wodPlayStat('tutorial_skip');
    if(wodTutorial && !wodTutorial.finished) wodTutorialStatLeft(wodTutorial, 'skip');
    wodTutorialExit();
    wodRefreshMainMenuOrder();
}

/** Skip the tutorial from Tutorial & help, before starting it. */
function wodTutorialSkipFromMenu() {
    wodTutorialMarkSkipped();
    if(typeof wodPlayStat === 'function') wodPlayStat('tutorial_skip');
    wodRefreshMainMenuOrder();
    hidePanels();
}

function wodTutorialRestart() {
    wodEndTutorial();
    returnToMenu();
    setTimeout(wodStartTutorial, 50);
}

function wodTutorialToSkirmish() {
    wodEndTutorial();
    returnToMenu();
    showPanel('setup');
}

// ---------- DOM ----------

function wodTutorialBuildDom() {
    document.getElementById('wodTutPanel')?.remove();
    document.getElementById('wodTutSpot')?.remove();
    const spot = document.createElement('div');
    spot.id = 'wodTutSpot';
    spot.className = 'wod-tut-spot hidden';
    spot.setAttribute('aria-hidden', 'true');
    document.body.appendChild(spot);
    const panel = document.createElement('section');
    panel.id = 'wodTutPanel';
    panel.className = 'wod-tut-panel hidden';
    panel.setAttribute('role', 'dialog');
    panel.setAttribute('aria-live', 'polite');
    panel.setAttribute('aria-labelledby', 'wodTutTitle');
    document.body.appendChild(panel);
}

function wodTutorialRenderPanel(t) {
    const panel = document.getElementById('wodTutPanel');
    if(!panel) return;
    panel.classList.remove('hidden');
    if(t.result) {
        const won = t.result === 'won';
        panel.className = 'wod-tut-panel wod-tut-panel--end';
        panel.classList.toggle('wod-tut-covered', wodTutorialCovered());
        panel.innerHTML = '<p class="wod-tut-kicker">Tutorial</p>'
            + '<h2 id="wodTutTitle">' + (won ? 'Tutorial complete' : 'Not this time') + '</h2>'
            + '<p class="wod-tut-text">' + (won
                ? 'Well done, Commander. You know the basics now. Next, try a <b>Skirmish</b> against the computer on a small map. The <b>Guide</b> in Tutorial &amp; help explains everything else, including ships and supply in detail.'
                : 'The enemy took your towns. Try again: keep your troops together and attack with more regiments than the defenders.') + '</p>'
            + '<div class="wod-tut-actions">'
            + (won ? '<button type="button" class="wod-tut-btn wod-tut-btn--primary" onclick="wodTutorialToSkirmish()">Play a skirmish</button>'
                   : '<button type="button" class="wod-tut-btn wod-tut-btn--primary" onclick="wodTutorialRestart()">Try again</button>')
            + '<button type="button" class="wod-tut-btn" onclick="wodTutorialExit()">Main menu</button></div>';
        return;
    }
    const step = t.steps[t.index];
    if(!step) { panel.classList.add('hidden'); return; }
    const body = typeof step.text === 'function' ? step.text(t) : step.text;
    const shown = t.steps.length;
    panel.className = 'wod-tut-panel' + (step.info ? ' wod-tut-panel--info' : '');
    panel.classList.toggle('wod-tut-covered', wodTutorialCovered());
    // (the welcome step offers Skip tutorial next to Start; later steps keep it in the corner)
    panel.innerHTML = '<div class="wod-tut-head"><p class="wod-tut-kicker">Tutorial · step ' + (t.index + 1) + ' of ' + shown + '</p>'
        + (t.index > 0 ? '<button type="button" class="wod-tut-exit" onclick="wodTutorialSkip()" title="Leave the tutorial for the main menu. You can play it any time from Tutorial &amp; help.">Skip tutorial</button>' : '') + '</div>'
        + '<h2 id="wodTutTitle">' + step.title + '</h2>'
        + '<p class="wod-tut-text">' + body + '</p>'
        + '<div class="wod-tut-actions">'
        + (step.info ? '<button type="button" class="wod-tut-btn wod-tut-btn--primary" onclick="wodTutorialNext()">' + (t.index === 0 ? 'Start' : 'Next') + '</button>' : '')
        + (t.index === 0 ? '<button type="button" class="wod-tut-btn wod-tut-btn--quiet" onclick="wodTutorialSkip()">Skip tutorial</button>' : '')
        + (!step.info && step.worldTarget && step.worldTarget() ? '<button type="button" class="wod-tut-btn" onclick="wodTutorialShowMe()">Show me</button>' : '')
        + (!step.info && step.id !== 'final' ? '<button type="button" class="wod-tut-btn wod-tut-btn--quiet" onclick="wodTutorialNext()">Skip step</button>' : '')
        + '</div>'
        + (step.info && t.index > 0 ? '<p class="wod-tut-paused">The battle is paused while you read.</p>' : '');
    const primary = panel.querySelector('.wod-tut-btn--primary');
    if(primary && step.info) primary.focus({ preventScroll: true });
}

function wodTutorialShowMe() {
    const t = wodTutorial;
    const step = t && t.steps[t.index];
    const p = step && step.worldTarget ? step.worldTarget() : null;
    if(p) wodTutorialCenterCamera(p);
}

function wodTutorialTargetRect(step) {
    const p = step.worldTarget ? step.worldTarget() : null;
    if(p) {
        const cr = canvas.getBoundingClientRect(), z = gameData.camera.zoom;
        const rad = Math.max(26, (p.radius || step.radius || 2) * WOD_TUTORIAL_CELL * z);
        const x = cr.left + p.x * z - gameData.camera.x, y = cr.top + p.y * z - gameData.camera.y;
        return { left: x - rad, top: y - rad, width: rad * 2, height: rad * 2, round: true };
    }
    const sel = typeof step.target === 'function' ? step.target(wodTutorial) : step.target;
    const el = sel && sel.length ? wodTutorialVisibleEl(sel) : null;
    if(!el) return null;
    let r = el.getBoundingClientRect();
    if(step.targetAll) { // one box around every visible match of the selector that matched
        const s = sel.find(q => el.matches(q));
        const rects = [...document.querySelectorAll(s)].map(e => e.getBoundingClientRect()).filter(b => b.width > 2 && b.height > 2);
        const left = Math.min(...rects.map(b => b.left)), top = Math.min(...rects.map(b => b.top));
        r = { left, top, width: Math.max(...rects.map(b => b.right)) - left, height: Math.max(...rects.map(b => b.bottom)) - top };
    }
    return { left: r.left - 6, top: r.top - 6, width: r.width + 12, height: r.height + 12, round: false };
}
/** Height of the bottom bars and open production dock, which the panel must not cover. */
function wodTutorialBottomInset() {
    let inset = 0;
    for(const sel of ['#wodPcProdRoot', '#wodDockPack', '.wod-m-sheet:not([hidden])', '#wodMobileDock']) {
        for(const el of document.querySelectorAll(sel)) {
            const r = el.getBoundingClientRect();
            if(r.width > 2 && r.height > 2 && r.top > window.innerHeight * 0.4) inset = Math.max(inset, window.innerHeight - r.top);
        }
    }
    return inset;
}

function wodTutorialPlaceSpot(t, step) {
    const spot = document.getElementById('wodTutSpot');
    const panel = document.getElementById('wodTutPanel');
    if(!spot || !panel) return;
    const rect = step ? wodTutorialTargetRect(step) : null;
    if(!rect) {
        spot.classList.add('hidden');
        panel.classList.toggle('wod-tut-panel--bottom', false);
        wodTutorialFitPanel(panel, false);
        return;
    }
    spot.classList.remove('hidden');
    spot.classList.toggle('wod-tut-spot--round', rect.round);
    spot.style.left = Math.round(rect.left) + 'px';
    spot.style.top = Math.round(rect.top) + 'px';
    spot.style.width = Math.round(rect.width) + 'px';
    spot.style.height = Math.round(rect.height) + 'px';
    // Keep the panel away from whatever it points at: below it goes to the bottom-left corner, above the
    // bottom bars and any open production dock (the unit card sits bottom-right).
    const centreY = rect.top + rect.height / 2;
    const bottom = centreY < window.innerHeight * 0.45;
    panel.classList.toggle('wod-tut-panel--bottom', bottom);
    wodTutorialFitPanel(panel, bottom);
}

// The panel sits under the top bar (a phone's is taller) or just above the bars along the bottom, and never runs past
// either: a long step scrolls inside it. The end card is centered by its own style.
function wodTutorialFitPanel(panel, atBottom) {
    if(panel.classList.contains('wod-tut-panel--end')) { panel.style.top = panel.style.bottom = panel.style.maxHeight = ''; return; }
    let top = 0;
    for(const sel of ['#inGameUI .wod-m-status', '#inGameUI .wod-hud-top']) {
        const el = document.querySelector(sel);
        const r = el && el.getBoundingClientRect();
        if(r && r.width > 2 && r.height > 2 && r.top < window.innerHeight * 0.3) top = Math.max(top, r.bottom);
    }
    top = Math.round(top + 8);
    const bottom = Math.round(wodTutorialBottomInset() + 12);
    panel.style.top = atBottom ? '' : top + 'px';
    panel.style.bottom = atBottom ? bottom + 'px' : '';
    panel.style.maxHeight = Math.max(140, window.innerHeight - top - bottom) + 'px';
}

// ---------- menu ----------

/** True once the player has started any battle (solo or online). */
function wodHasPlayedAnyMatch() {
    if(!wodProgress) return false;
    const L = wodProgress.lifetime || {};
    const mp = wodProgress.multiplayer || {};
    const modes = wodProgress.statsByMode || {};
    const started = (L.gamesStarted || 0) + (L.matchesCompleted || 0) + (mp.gamesPlayed || 0)
        + (modes.multiplayer?.totals?.gamesStarted || 0) + (modes.singleplayer?.totals?.gamesStarted || 0);
    return started > 0 || !!wodProgress.tutorial?.completed || !!wodProgress.tutorial?.skipped;
}

/** New players see Tutorial & help first; everyone else finds it after Achievements. */
function wodRefreshMainMenuOrder() {
    const box = document.querySelector('#mainMenu .main-menu-btns');
    const btn = document.getElementById('wodTutorialHelpBtn');
    if(!box || !btn) return;
    const fresh = !wodHasPlayedAnyMatch();
    btn.classList.toggle('wod-menu-new-player', fresh);
    if(fresh) {
        if(box.firstElementChild !== btn) box.insertBefore(btn, box.firstElementChild);
    } else {
        const after = document.getElementById('wodAchievementsBtn');
        if(after && after.nextElementSibling !== btn) after.after(btn);
    }
}

function wodOpenTutorialHelp() {
    showPanel('tutorialHelp');
    // (a player who hasn't played yet can say no to the tutorial here, without starting it)
    const skip = document.getElementById('wodTutHelpSkip');
    if(skip) skip.hidden = wodHasPlayedAnyMatch();
}

function wodTutorialHelpOpenGuide() {
    if(typeof wodOpenHelpGuide === 'function') wodOpenHelpGuide('tutorialHelp');
    else showPanel('helpGuide');
}
