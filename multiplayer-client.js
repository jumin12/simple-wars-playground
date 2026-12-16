/**
 * Simple Wars — browser multiplayer client (host-authoritative relay).
 * Configure production WebSocket URL on the HTML page:
 *   <script>window.WOD_MP_WS_URL = 'wss://your-service.onrender.com';</script>
 */
(function (global) {
  'use strict';

  function defaultWsUrl() {
    if (global.WOD_MP_WS_URL) return global.WOD_MP_WS_URL;
    // Steam serves bundled files over loopback too; only browser development
    // should default to the local LAN relay. The preload bridge exists at boot.
    if (global.simpleWarsDesktop) return 'wss://simple-wars.onrender.com';
    const h = location.hostname;
    if (h === 'localhost' || h === '127.0.0.1') return 'ws://localhost:8080';
    const sch = location.protocol === 'https:' ? 'wss' : 'ws';
    return sch + '://' + location.host;
  }

  let ws = null;
  let pingTimer = null;
  const MP_PING_MS = 20000;
  const api = {
    code: '',
    slot: 0,
    isHost: false,
    max: 6,
    connected: false,
    registered:false,admin:false,playerId:'',
    socketOpen: false,
    lastSeq: 0,
    online: 0,
    lobbies: [],
    // Room settings: every update the host sends is numbered (hostMetaRev, kept by the relay and carried in its
    // broadcasts), so the host can tell a broadcast made before its latest update reached the relay.
    lobbyMetaRev: 0,
    lobbyMetaSent: null,
  };
  function noteLobbyMetaRev(meta) {
    const r = meta && meta.hostMetaRev | 0;
    if (r > api.lobbyMetaRev) api.lobbyMetaRev = r;
  }

  let joinResolve = null;
  let joinReject = null;
  let createResolve = null;
  let createReject = null;

  function emit(name, detail) {
    try {
      global.dispatchEvent(new CustomEvent('wod-mp-' + name, { detail }));
    } catch (_) {}
    if (typeof global['wodMpOn' + name] === 'function') {
      try {
        global['wodMpOn' + name](detail);
      } catch (e) {
        console.warn('wod-mp handler', e);
      }
    }
  }

  function send(obj) {
    if (ws && ws.readyState === 1) ws.send(JSON.stringify(obj));
  }
  function clientBuild() { try { return typeof global.wodClientBuild === 'function' ? global.wodClientBuild() : ''; } catch (_) { return ''; } }
  function clientVersion() { try { return typeof global.wodClientVersion === 'function' ? global.wodClientVersion() : ''; } catch (_) { return ''; } }

  function stopPing() {
    if (pingTimer) {
      clearInterval(pingTimer);
      pingTimer = null;
    }
  }

  function startPing() {
    stopPing();
    pingTimer = setInterval(() => {
      send({ t: 'ping', ts: Date.now() });
    }, MP_PING_MS);
  }

  function inActiveMatchSession() {
    try {
      return !!(global._wodMpInMatch && global._wodMpSession && global._wodMpSession.code);
    } catch (_) {
      return false;
    }
  }

  function clearJoinHandlers(err) {
    if (joinReject) {
      joinReject(err);
      joinReject = null;
      joinResolve = null;
    }
  }
  function clearCreateHandlers(err) {
    if (createReject) {
      createReject(err);
      createReject = null;
      createResolve = null;
    }
  }

  function attachHandlers() {
    const socket=ws;
    ws.onmessage = (ev) => {
      if(ws!==socket)return;
      let msg;
      try {
        msg = JSON.parse(ev.data);
      } catch {
        return;
      }
      switch (msg.t) {
        case 'welcome':
          api.socketOpen = true;
          api.online = msg.online | 0;
          api.lobbies = msg.lobbies || [];
          // The newest build the relay knows (the date of the newest changelog entry it ships with). Older than the
          // oldest it allows (minBuild: normally the newest), this game may not host, join or queue until it updates.
          api.latestBuild = String(msg.latestBuild || '');
          // (private chat only through a relay that keeps it private: an older one would send it to everyone)
          api.chatPrivate = Array.isArray(msg.features) && msg.features.includes('chat_private');
          // (ongoing matches can be watched through a relay that keeps watchers apart from the players)
          api.canWatch = Array.isArray(msg.features) && msg.features.includes('watch');
          // (and map pings, through a relay that sends each to the right players)
          api.mapPings = Array.isArray(msg.features) && msg.features.includes('map_ping');
          // (and the daily quests' leaderboard)
          api.quests = Array.isArray(msg.features) && msg.features.includes('quests');
          api.profiles = Array.isArray(msg.features) && msg.features.includes('profiles');
          // (and the shared map library)
          api.mapLibrary = Array.isArray(msg.features) && msg.features.includes('map_library');
          // (whose maps are bought with gold: a relay without it gives them away)
          api.mapBuy = Array.isArray(msg.features) && msg.features.includes('map_buy');
          // (and the admin's play stats: js/play-stats.js)
          api.playStats = Array.isArray(msg.features) && msg.features.includes('play_stats');
          // (and players' feedback from the box shown when they quit: js/feedback.js)
          api.feedback = Array.isArray(msg.features) && msg.features.includes('feedback');
          api.latestVersion = String(msg.latestVersion || '');
          {
            const mine = Date.parse(clientBuild()), need = Date.parse(msg.minBuild || '');
            api.outdated = Number.isFinite(need) && Number.isFinite(mine) && mine < need;
          }
          startPing();
          emit('Version', { outdated: api.outdated, latestBuild: api.latestBuild, latestVersion: api.latestVersion, build: clientBuild(), version: clientVersion() });
          emit('Welcome', { online: api.online, lobbies: api.lobbies });
          emit('LobbyList', { online: api.online, lobbies: api.lobbies });
          break;
        case 'lobby_list':
          api.socketOpen = true;
          api.online = msg.online | 0;
          api.lobbies = msg.lobbies || [];
          emit('LobbyList', { online: api.online, lobbies: api.lobbies });
          break;
        case 'registered':
          api.registered=true;api.playerId=msg.playerId||'';api.clan=msg.clan||null;api.admin=!!msg.admin;
          emit('Registered', { playerId: msg.playerId || '', profile: msg.profile || null, clan: msg.clan || null, admin: !!msg.admin });
          break;
        case 'profile':
          emit('Profile', { profile: msg.profile || null });
          break;
        case 'shop_purchase_ok':
          emit('ShopPurchaseOk', { profile: msg.profile || null, alreadyOwned: !!msg.alreadyOwned });
          break;
        case 'shop_failed':
          emit('ShopFailed', { msg: msg.msg || 'Purchase failed' });
          break;
        case 'mp_match_end_ack':
          emit('MpMatchEndAck', { updatedPlayerIds: msg.updatedPlayerIds || [] });
          break;
        case 'mp_result_disputed':
          emit('MpResultDisputed', { msg: msg.msg || 'The match result was disputed and not recorded.' });
          break;
        case 'register_failed':
          api.registered=false;api.admin=false;
          emit('RegisterFailed', { reason: msg.reason || '', msg: msg.msg || 'Registration failed' });
          break;
        case 'profile_failed':
          emit('ProfileFailed', { reason: msg.reason || '', msg: msg.msg || 'Profile update failed' });
          break;
        case 'friend_presence':
          emit('FriendPresence', { online: msg.online || [] });
          break;
        case 'friend_invite':
          emit('FriendInvite', {
            fromPlayerId: msg.fromPlayerId || '',
            fromName: msg.fromName || 'Friend',
            lobbyId: msg.lobbyId || '',
            lobbyName: msg.lobbyName || 'Game',
            locked: !!msg.locked,
            seat: msg.seat | 0,
          });
          break;
        case 'friend_invite_sent':
          emit('FriendInviteSent', { targetPlayerId: msg.targetPlayerId || '' });
          break;
        case 'friend_request':
          emit('FriendRequest', {
            fromPlayerId: msg.fromPlayerId || '',
            fromName: msg.fromName || 'Player',
            unitSkin: msg.unitSkin || 'nato',
          });
          break;
        case 'friend_request_sent':
          emit('FriendRequestSent', { targetPlayerId: msg.targetPlayerId || '' });
          break;
        case 'friend_request_reply':
          emit('FriendRequestReply', {
            fromPlayerId: msg.fromPlayerId || '',
            fromName: msg.fromName || 'Player',
            unitSkin: msg.unitSkin || 'nato',
            accept: !!msg.accept,
          });
          break;
        case 'leaderboard':
          emit('Leaderboard', { sort: msg.sort || 'wins', scope: msg.scope || 'global', rows: msg.rows || [] });
          break;
        case 'friend_removed':
          emit('FriendRemoved', {
            fromPlayerId: msg.fromPlayerId || '',
            fromName: msg.fromName || 'Player',
          });
          break;
        case 'friend_remove_ack':
          emit('FriendRemoveAck', { targetPlayerId: msg.targetPlayerId || '' });
          break;
        case 'joined':
          api.code = msg.code;
          api.slot = msg.slot;
          api.isHost = !!msg.isHost;
          api.max = msg.max || 6;
          api.connected = true;
          // (the relay's settings at join time are the room's: nothing sent before counts any more)
          api.lobbyMetaSent = null;
          noteLobbyMetaRev(msg.meta);
          if (api.isHost) {
            joinResolve = null;
            joinReject = null;
            if (createResolve) {
              createResolve(api);
              createResolve = null;
              createReject = null;
            }
          } else {
            createResolve = null;
            createReject = null;
            if (joinResolve) {
              joinResolve(api);
              joinResolve = null;
              joinReject = null;
            }
          }
          emit('Joined', { ...api, lobbyName: msg.lobbyName, players: msg.players, meta: msg.meta || {} });
          break;
        case 'room_meta':
          noteLobbyMetaRev(msg.meta);
          emit('RoomMeta', { meta: msg.meta || {} });
          break;
        case 'lobby_preview':
          emit('LobbyPreview', { fp: msg.fp || '', payload: msg.payload || null });
          break;
        // Room chat: preset lines by id (js/mp-chat.js turns them into emoji and phrases).
        case 'chat':
          emit('Chat', { slot: msg.slot | 0, name: String(msg.name || ''), id: String(msg.id || ''), at: +msg.at || Date.now(), to: msg.to | 0, toName: String(msg.toName || '') });
          break;
        // The shared map library (js/map-library.js): each answer carries the req number of the request it answers.
        case 'maps_list': emit('MapsList', msg); break;
        case 'map_data': emit('MapData', msg); break;
        case 'map_rated': emit('MapRated', msg); break;
        case 'map_deleted': emit('MapDeleted', msg); break;
        case 'map_published': emit('MapPublished', msg); break;
        case 'map_error': emit('MapError', msg); break;
        case 'map_bought': emit('MapBought', msg); break;
        // (the maker's share of their community maps' sales)
        case 'map_earnings': emit('MapEarnings', msg); break;
        // The day's quest leaderboard (js/quests.js).
        case 'quest_board':
          emit('QuestBoard', { day: String(msg.day || ''), count: msg.count | 0, top: Array.isArray(msg.top) ? msg.top.slice(0, 50) : [], me: msg.me || null, week: msg.week && typeof msg.week === 'object' ? msg.week : null });
          break;
        // (the gold for finishing a day at the top of that leaderboard)
        case 'quest_prize': emit('QuestPrize', msg); break;
        // Another player's profile card (js/profile.js), answering the request with the same req number.
        case 'public_profile': emit('PublicProfile', msg); break;
        // A map ping from another player (js/mp-ping.js draws it).
        case 'map_ping':
          emit('MapPing', { slot: msg.slot | 0, name: String(msg.name || ''), kind: String(msg.kind || ''), x: +msg.x, y: +msg.y, at: +msg.at || Date.now() });
          break;
        case 'chat_gone':
          emit('ChatGone', { to: msg.to | 0 });
          break;
        case 'chat_history':
          emit('ChatHistory', { items: Array.isArray(msg.items) ? msg.items.slice(-20) : [] });
          break;
        case 'chat_slow':
          emit('ChatSlow', {});
          break;
        case 'peer_joined':
        case 'peer_left':
          emit('Peers', { count: msg.count, slot: msg.slot, t: msg.t });
          break;
        case 'player_link_lost':
          emit('PlayerLinkLost', {
            slot: msg.slot | 0,
            graceMs: msg.graceMs | 0,
            count: msg.count,
          });
          break;
        case 'player_forfeited':emit('PlayerForfeited',{slot:msg.slot|0,count:msg.count,surrender:!!msg.surrender});break;
        case 'player_disconnected':
          emit('PlayerDisconnected', { slot: msg.slot | 0, count: msg.count, canRejoin: !!msg.canRejoin });
          break;
        case 'player_reconnected':
          emit('PlayerReconnected', { slot: msg.slot | 0, count: msg.count });
          break;
        case 'pong':
          break;
        case 'rejoin_match':
          api.lastSeq = 0;
          api.spectating=!!msg.spectating;
          api.code = msg.code || '';
          api.slot = msg.slot | 0;
          api.isHost = !!msg.isHost;
          api.connected = true;
          joinResolve = null;
          joinReject = null;
          createResolve = null;
          createReject = null;
          emit('RejoinMatch', {
            code: api.code,
            slot: api.slot,
            isHost: api.isHost,
            payload: msg.payload || null,
            snap: msg.snap || null,
            lobbyName: msg.lobbyName || 'Game',
          });
          break;
        // Watching an ongoing match (not as one of its players): api.watching holds its code; api.code stays empty.
        case 'watch_match':
          api.lastSeq = 0;
          api.watching = String(msg.code || '');
          api.code = '';
          api.slot = 0;
          api.isHost = false;
          api.spectating = false;
          api.connected = false;
          if (joinResolve) {
            joinResolve(api);
            joinResolve = null;
            joinReject = null;
          }
          emit('WatchMatch', {
            code: api.watching,
            lobbyName: msg.lobbyName || 'Game',
            payload: msg.payload || null,
            snap: msg.snap || null,
            meta: msg.meta || {},
            forfeitedSlots: Array.isArray(msg.forfeitedSlots) ? msg.forfeitedSlots : [],
            watchers: msg.watchers | 0,
          });
          break;
        case 'watch_ended':
          api.watching = '';
          api.lastSeq = 0;
          emit('WatchEnded', { reason: String(msg.reason || '') });
          break;
        case 'host_migrated':
          // (a new host numbers its snapshots from where it likes: one lower than the last of the old host's was
          // dropped as stale, and the game stood still for everyone left)
          api.lastSeq = 0;
          if (msg.slot != null) api.isHost = (api.slot | 0) === (msg.slot | 0);
          emit('HostMigrated', { slot: msg.slot | 0, isHost: api.isHost });
          break;
        case 'host_takeover':
          api.isHost = true;
          emit('HostTakeover', {
            payload: msg.payload || null,
            snap: msg.snap || null,
          });
          break;
        case 'slot_sync':
          if (msg.slot != null) api.slot = msg.slot;
          if (msg.isHost != null) api.isHost = !!msg.isHost;
          emit('SlotSync', { slot: api.slot, isHost: api.isHost });
          break;
        case 'kicked':
          emit('Kicked', { msg: msg.msg || 'Removed from lobby' });
          try {
            if (ws && ws.readyState === 1) ws.close();
          } catch (_) {}
          break;
        case 'match_start':
          api.spectating=false;
          api.matchId = (msg.payload && msg.payload.serverMatchId) || '';
          emit('MatchStart', { payload: msg.payload, fromSlot: msg.fromSlot });
          break;
        case 'player_ready':
          emit('PlayerReady', { slot: msg.slot | 0 });
          break;
        case 'match_go':
          emit('MatchGo', {});
          break;
        case 'snap':
          if (msg.seq != null && msg.seq <= api.lastSeq) return;
          if (msg.seq != null) api.lastSeq = msg.seq;
          emit('Snap', { payload: msg.payload, seq: msg.seq });
          break;
        case 'cmd':
          if (msg.fromSlot === api.slot) return;
          emit('RemoteCmd', { fromSlot: msg.fromSlot, cmd: msg.cmd });
          break;
        case 'error':
          // (an update the relay refused never comes back: the room's next broadcast is the truth again)
          api.lobbyMetaSent = null;
          clearJoinHandlers(Object.assign(new Error(msg.msg||'Error'),{code:msg.reason||''}));
          clearCreateHandlers(Object.assign(new Error(msg.msg || 'Error'),{code:msg.reason||''}));
          if (msg.reason === 'outdated') { api.outdated = true; if (msg.latestVersion) api.latestVersion = String(msg.latestVersion); emit('Outdated', { latestVersion: api.latestVersion, msg: msg.msg || '' }); break; }
          emit('Error', { msg: msg.msg });
          break;
        case 'left':
          api.spectating=false;
          api.code = '';
          api.slot = 0;
          api.isHost = false;
          api.lastSeq = 0;
          emit('LeftLobby', {});
          break;
        default:
          // Clans and clan wars (js/clans.js listens for these).
          if (/^(clan|cw)_/.test(String(msg.t || ''))) {
            if (msg.t === 'clan_info' && 'mine' in msg) api.clan = msg.mine || null;
            emit('Clan', msg);
          }
          // Admin tools (js/admin.js; the relay answers admins only).
          else if (/^admin_/.test(String(msg.t || ''))) emit('Admin', msg);
          // The supporters in the credits (js/credits.js): credits_list, credits_status, credits_saved, credits_error.
          else if (/^credits_/.test(String(msg.t || ''))) emit('Credits', msg);
          // The relay's answer to a player's feedback (js/feedback.js): feedback_ok or feedback_error, with its cid.
          else if (msg.t === 'feedback_ok' || msg.t === 'feedback_error') emit('Feedback', msg);
          // A message (and gold) an admin left this player (js/feedback.js shows it on the main menu).
          else if (msg.t === 'player_note') emit('PlayerNote', msg);
          break;
      }
    };
    ws.onclose = () => {
      if(ws!==socket)return;
      stopPing();
      const wasWatching = api.watching;
      api.watching = '';
      const keepSession = inActiveMatchSession();
      const prevCode = api.code;
      const prevSlot = api.slot;
      const prevHost = api.isHost;
      api.socketOpen = false;api.registered=false;api.admin=false;
      api.connected = false;
      if (!keepSession) {
        api.code = '';
        api.slot = 0;
        api.isHost = false;
        api.lastSeq = 0;
      }
      clearJoinHandlers(new Error('Disconnected'));
      clearCreateHandlers(new Error('Disconnected'));
      emit('Close', {
        wasWatching,
        keepSession,
        code: keepSession ? prevCode : '',
        slot: keepSession ? prevSlot : 0,
        isHost: keepSession ? prevHost : false,
      });
    };
    ws.onerror = () => {if(ws===socket)emit('Error', { msg: 'Connection error' });};
  }

  global.WodMultiplayer = {
    api,
    defaultWsUrl,
    getUrl() {
      return defaultWsUrl();
    },
    connect() {
      return new Promise((resolve, reject) => {
        if (ws && ws.readyState === 1) {
          resolve(api);
          return;
        }
        if (ws) {
          try {
            ws.close();
          } catch (_) {}
          ws = null;
        }
        try {
          ws = new WebSocket(defaultWsUrl());
        } catch (e) {
          reject(e);
          return;
        }
        const to = setTimeout(() => {
          global.removeEventListener('wod-mp-Welcome', onWel);
          reject(new Error('Connection timeout'));
        }, 15000);
        function onWel() {
          clearTimeout(to);
          global.removeEventListener('wod-mp-Welcome', onWel);
          resolve(api);
        }
        ws.onopen = () => {
          attachHandlers();
          global.addEventListener('wod-mp-Welcome', onWel, { once: true });
          // which build this is, before anything else (the relay keeps out-of-date games out of matches)
          send({ t: 'hello', build: clientBuild(), version: clientVersion() });
        };
      });
    },
    requestLobbyList() {
      send({ t: 'list_lobbies' });
    },
    adminSend(obj) {
      if (obj && /^admin_/.test(String(obj.t || ''))) send(obj);
    },
    /** The supporters in the credits: credits_list (anyone), credits_status and credits_set {name} (a registered player). */
    creditsSend(obj) {
      if (!obj || !['credits_list', 'credits_status', 'credits_set'].includes(obj.t) || !api.socketOpen) return false;
      send(obj);
      return true;
    },
    clanSend(obj) {
      if (obj && obj.t === 'cw_queue' && api.outdated) { emit('Outdated', { latestVersion: api.latestVersion }); return; }
      if (obj && /^(clan|cw)_/.test(String(obj.t || ''))) send(obj);
    },
    createLobby(opts) {
      opts = opts || {};
      return new Promise((resolve, reject) => {
        if (!ws || ws.readyState !== 1) {
          reject(new Error('Not connected'));
          return;
        }
        if (api.outdated) {
          emit('Outdated', { latestVersion: api.latestVersion });
          reject(Object.assign(new Error('Update Simple Wars to play multiplayer.'), { code: 'outdated' }));
          return;
        }
        createResolve = resolve;
        createReject = reject;
        setTimeout(() => {
          if (createReject) {
            createReject(new Error('timeout'));
            createReject = null;
            createResolve = null;
          }
        }, 12000);
        send({
          t: 'create_lobby',
          name: opts.name || 'Game',
          password: opts.password || '',
          meta: opts.meta || {},
          cwWarId: opts.cwWarId || '',
        });
      });
    },
    joinLobby(id, password, opts) {
      opts = opts && typeof opts === 'object' ? opts : {};
      return new Promise((resolve, reject) => {
        if (!ws || ws.readyState !== 1) {
          reject(new Error('Not connected'));
          return;
        }
        if (api.outdated) {
          emit('Outdated', { latestVersion: api.latestVersion });
          reject(Object.assign(new Error('Update Simple Wars to play multiplayer.'), { code: 'outdated' }));
          return;
        }
        joinResolve = resolve;
        joinReject = reject;
        setTimeout(() => {
          if (joinReject) {
            joinReject(new Error('timeout'));
            joinReject = null;
            joinResolve = null;
          }
        }, 12000);
        send({
          t: 'join_lobby',
          id: String(id || '').trim(),
          password: password || '',
          seat: opts.seat | 0,
          playerId: opts.playerId != null ? String(opts.playerId) : '',
        });
      });
    },
    sendLobbyMeta(meta) {
      const m = { ...(meta || {}) };
      api.lobbyMetaRev = (api.lobbyMetaRev | 0) + 1;
      m.hostMetaRev = api.lobbyMetaRev;
      api.lobbyMetaSent = m;
      send({ t: 'lobby_meta', meta: m });
    },
    sendLobbyPreview(fp, payload) {
      send({ t: 'lobby_preview', fp: fp != null ? String(fp) : '', payload: payload || {} });
    },
    sendLobbyColor(slot, color) {
      send({ t: 'lobby_color', slot: slot | 0, color: String(color || '').trim() });
    },
    /** A preset chat line (an emoji or phrase id from js/mp-chat.js) to everyone in the room. */
    sendChat(id, to) {
      // (to: a seat, for a private line; never sent to a relay that would show it to everyone)
      const seat = to | 0;
      if (seat && !api.chatPrivate) return false;
      send(seat ? { t: 'chat', id: String(id || ''), to: seat } : { t: 'chat', id: String(id || '') });
      return true;
    },
    /** The shared map library (js/map-library.js). Each sends a request numbered req; the answer carries it back. */
    mapLibrary(type, fields) {
      if (!api.mapLibrary || !['maps_list', 'map_get', 'map_rate', 'map_delete', 'map_buy'].includes(type)) return false;
      send(Object.assign({}, fields || {}, { t: type }));
      return true;
    },
    /** Publishes a map: gzBase64 is the map JSON, gzipped and in base64, sent in parts of at most 1.5 MB. */
    mapUpload(req, meta, gzBase64) {
      if (!api.mapLibrary) return false;
      const size = 1500000, parts = Math.max(1, Math.ceil(gzBase64.length / size)), uploadId = 'u' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
      if (parts > 8) return false;
      for (let i = 0; i < parts; i++) {
        const m = { t: 'map_upload', req, uploadId, part: i, parts, chunk: gzBase64.slice(i * size, (i + 1) * size) };
        if (i === 0) Object.assign(m, { name: String(meta.name || ''), description: String(meta.description || ''), thumb: String(meta.thumb || '') });
        send(m);
      }
      return true;
    },
    /** A daily quest's best score today (js/quests.js); the relay answers with the day's leaderboard. */
    sendQuestScore(day, questId, score) {
      if (!api.quests) return false;
      send({ t: 'quest_score', day: String(day || ''), questId: String(questId || ''), score: Math.max(0, Math.floor(+score || 0)) });
      return true;
    },
    requestQuestBoard(limit) {
      if (!api.quests) return false;
      send({ t: 'quest_board', limit: limit | 0 });
      return true;
    },
    /** Another player's profile card (js/profile.js); the relay answers with public_profile. */
    requestPublicProfile(req, playerId) {
      if (!api.profiles) return false;
      send({ t: 'public_profile', req: req | 0, playerId: String(playerId || '') });
      return true;
    },
    /** This player's last battles, summed up (js/replay.js): shown on their profile card. */
    sendBattleLog(battles) {
      if (!api.profiles) return false;
      send({ t: 'battle_log', battles: Array.isArray(battles) ? battles.slice(0, 5) : [] });
      return true;
    },
    /** A play event for the admin's play stats (js/play-stats.js; sent only while the player shares usage stats). */
    sendPlayEvent(ev) {
      if (!api.playStats || !api.registered) return false;
      send(Object.assign({}, ev || {}, { t: 'play_event' }));
      return true;
    },
    /** A player's feedback from the box shown when they quit the game (js/feedback.js): text, cid, build, version,
     *  lang, platform, minutes. The relay answers feedback_ok or feedback_error with the same cid. False when it can't
     *  be sent (no connection, or a relay that does not take feedback). */
    sendFeedback(entry) {
      if (!api.feedback || !api.socketOpen || !ws || ws.readyState !== 1) return false;
      send(Object.assign({}, entry || {}, { t: 'feedback' }));
      return true;
    },
    /** The player closed the popup of an admin's message (js/feedback.js): the admin sees it was read. */
    playerNoteSeen(id) {
      if (!api.socketOpen || !ws || ws.readyState !== 1) return false;
      send({ t: 'player_note_seen', id: String(id || '') });
      return true;
    },
    /** A map ping in the match (kind: look, attack, defend or danger). False when the relay can't route pings. */
    sendMapPing(kind, x, y) {
      if (!api.mapPings) return false;
      send({ t: 'map_ping', kind: String(kind || ''), x: +x, y: +y });
      return true;
    },
    sendLobbyProfile(payload) {
      const p = payload && typeof payload === 'object' ? payload : {};
      send({
        t: 'lobby_profile',
        displayName: p.displayName != null ? String(p.displayName) : '',
        mpStats: p.mpStats && typeof p.mpStats === 'object' ? p.mpStats : null,
        unitSkin: p.unitSkin != null ? String(p.unitSkin) : '',
        playerId: p.playerId != null ? String(p.playerId) : '',
        combinedStats: p.combinedStats && typeof p.combinedStats === 'object' ? p.combinedStats : null,
      });
    },
    registerPlayer(payload) {
      const p = payload && typeof payload === 'object' ? payload : {};
      send({
        t: 'register_player',
        deviceSecret:String(p.deviceSecret||''),profileToken:String(p.profileToken||''),autoName:!!p.autoName,
        // (this game takes its share of its community maps' sales: map_earnings)
        mapEarnings: true,
        // (and the gold for finishing a day at the top of the daily quest leaderboard: quest_prize)
        questPrizes: true,
        // (and a message and gold an admin left this player: player_note)
        playerNotes: true,
        playerId: p.playerId != null ? String(p.playerId) : '',
        displayName: p.displayName != null ? String(p.displayName) : '',
        unitSkin: p.unitSkin != null ? String(p.unitSkin) : 'nato',
        mpStats: p.mpStats && typeof p.mpStats === 'object' ? p.mpStats : null,
        combinedStats: p.combinedStats && typeof p.combinedStats === 'object' ? p.combinedStats : null,
      });
    },
    getProfile(playerId) {
      send({ t: 'get_profile', playerId: String(playerId || '') });
    },
    syncProgress(playerId, progress) {
      send({ t: 'sync_progress', playerId: String(playerId || ''), progress: progress || {} });
    },
    shopPurchase(playerId, req) {
      send(Object.assign({ t: 'shop_purchase', playerId: String(playerId || '') }, req || {}));
    },
    reportMpMatchEnd(payload) {
      send(Object.assign({ t: 'mp_match_end' }, payload || {}));
    },
    /** Guest: confirm or dispute the result the host announced. */
    sendMpResult(payload) {
      send(Object.assign({ t: 'mp_result', matchId: api.matchId || '' }, payload || {}));
    },
    sendFriendRequest(targetPlayerId) {
      send({ t: 'friend_request', targetPlayerId: String(targetPlayerId || '') });
    },
    replyFriendRequest(fromPlayerId, accept) {
      send({ t: 'friend_request_reply', fromPlayerId: String(fromPlayerId || ''), accept: !!accept });
    },
    requestLeaderboard(sort, friendIds) {
      send({
        t: 'leaderboard',
        sort: String(sort || 'wins'),
        friendIds: Array.isArray(friendIds) ? friendIds : undefined,
      });
    },
    removeFriend(targetPlayerId) {
      send({ t: 'friend_remove', targetPlayerId: String(targetPlayerId || '') });
    },
    queryFriendPresence(friendIds) {
      send({ t: 'friend_presence', friendIds: Array.isArray(friendIds) ? friendIds : [] });
    },
    sendFriendInvite(targetPlayerId, seat) {
      send({ t: 'friend_invite', targetPlayerId: String(targetPlayerId || ''), seat: seat | 0 });
    },
    kickPlayer(slot) {
      send({ t: 'kick_player', slot: slot | 0 });
    },
    forfeitMatch(options){send({t:'forfeit',spectate:!!options?.spectate,surrender:!!options?.surrender});if(options?.spectate){api.spectating=true;return;}api.spectating=false;api.code='';api.slot=0;api.isHost=false;api.connected=false;},
    /** Watch an ongoing match (resolved when the relay sends it; rejected with the relay's reason). */
    watchMatch(id, password) {
      return new Promise((resolve, reject) => {
        if (!ws || ws.readyState !== 1) {
          reject(new Error('Not connected'));
          return;
        }
        if (api.outdated) {
          emit('Outdated', { latestVersion: api.latestVersion });
          reject(Object.assign(new Error('Update Simple Wars to watch multiplayer matches.'), { code: 'outdated' }));
          return;
        }
        joinResolve = resolve;
        joinReject = reject;
        // (the whole map comes with it: more time than a join)
        setTimeout(() => {
          if (joinReject === reject) {
            joinReject(new Error('timeout'));
            joinReject = null;
            joinResolve = null;
          }
        }, 30000);
        send({ t: 'watch_match', id: String(id || '').trim(), password: password || '' });
      });
    },
    stopWatching() {
      if (api.watching) send({ t: 'unwatch' });
      api.watching = '';
      api.lastSeq = 0;
    },
    leaveLobby() {
      api.spectating=false;
      if (ws && ws.readyState === 1) send({ t: 'leave' });
      api.code = '';
      api.slot = 0;
      api.isHost = false;
      api.lastSeq = 0;
      api.connected = false;
    },
    disconnect() {
      try {
        global._wodMpInMatch = false;
        global._wodMpSession = null;
      } catch (_) {}
      stopPing();
      clearJoinHandlers(new Error('Disconnected'));
      clearCreateHandlers(new Error('Disconnected'));
      if (ws) {
        try {
          send({ t: 'leave' });
        } catch (_) {}
        try {
          ws.close();
        } catch (_) {}
        ws = null;
      }
      api.connected = false;
      api.socketOpen = false;
      api.code = '';
      api.slot = 0;
      api.isHost = false;
      api.lastSeq = 0;
      api.online = 0;
      api.lobbies = [];
    },
    rejoinMatch(code, playerId) {
      return global.WodMultiplayer.joinLobby(code, '', { playerId: String(playerId || '') });
    },
    hostSendMatchStart(payload) {
      send({ t: 'start', payload });
    },
    sendMatchReady() {
      send({ t: 'ready' });
    },
    hostSendMatchGo() {
      send({ t: 'match_go' });
    },
    hostSendSnap(seq, payload) {
      send({ t: 'snap', seq, payload });
    },
    sendCmd(cmd) {
      if(api.spectating)return;
      send({ t: 'cmd', fromSlot: api.slot, cmd });
    },
  };
})(typeof window !== 'undefined' ? window : globalThis);
