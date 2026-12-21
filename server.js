// 阿瓦隆在线助手：服务端权威，身份只发给本人，防止抓包看别人身份
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { WebSocketServer } = require('ws');
const records = require('./records');
const state = require('./state');
const accounts = require('./accounts');

const PORT = process.env.PORT || 3000;
const HOST = process.env.HOST || undefined;
const GOD_PASSWORD = process.env.GOD_PASSWORD || ''; // 为空则关闭上帝模式
const PUB = path.join(__dirname, 'public');

const TEAM_SIZES = {
  5: [2, 3, 2, 3, 3], 6: [2, 3, 4, 3, 4], 7: [2, 3, 3, 4, 4],
  8: [3, 4, 4, 5, 5], 9: [3, 4, 4, 5, 5], 10: [3, 4, 4, 5, 5],
  11: [4, 5, 5, 6, 6], 12: [4, 5, 5, 6, 6], 13: [4, 5, 6, 6, 7],
};
// 坏人数 ≈ 三分之一（5–10 人与官方一致）；14 人以上任务人数按 13 人比例放大
const evilCount = (n) => Math.floor((n + 2) / 3);
const defaultTeam = (n) => TEAM_SIZES[n] || (n > 13 ? TEAM_SIZES[13].map((x) => Math.round((x * n) / 13)) : null);
// 本局任务人数：房主自定义优先（超过人数的会被截到人数）
const teamFor = (room) => { const n = room.players.length, c = room.settings.teamSizes; return c && c.length === 5 ? c.map((x) => Math.min(x, n)) : defaultTeam(n); };
const ROLE_NAME = {
  merlin: '梅林', percival: '派西维尔', servant: '亚瑟的忠臣', cleric: '牧师', troublemaker: '捣蛋鬼',
  good_sorcerer: '正义巫师', good_lancelot: '正义兰斯洛特',
  untrustworthy: '不可信的仆人', junior_messenger: '初级信使', senior_messenger: '高级信使', good_rogue: '正义游侠',
  assassin: '刺客', morgana: '莫甘娜', mordred: '莫德雷德', oberon: '奥伯伦', minion: '莫德雷德的爪牙',
  lunatic: '疯子', brute: '莽夫', revealer: '暴露者', trickster: '诡术师', evil_sorcerer: '邪恶巫师', evil_lancelot: '邪恶兰斯洛特',
  evil_messenger: '邪恶信使', evil_rogue: '邪恶游侠',
};
const EVIL_ROLES = new Set(['assassin', 'morgana', 'mordred', 'oberon', 'minion', 'lunatic', 'brute', 'revealer', 'trickster', 'evil_sorcerer', 'evil_lancelot', 'evil_messenger', 'evil_rogue']);
// 大厅里可勾选的单个角色（阵营）；lancelot / messengers 是成对/成组模块
const OPT_GOOD = ['percival', 'cleric', 'troublemaker', 'good_sorcerer', 'untrustworthy', 'good_rogue'];
const OPT_EVIL = ['assassin', 'morgana', 'mordred', 'oberon', 'lunatic', 'brute', 'revealer', 'trickster', 'evil_sorcerer', 'evil_rogue'];
const AVATARS = ['lion', 'eagle', 'dragon', 'stag', 'wolf', 'bear', 'boar', 'griffin', 'unicorn', 'raven', 'owl', 'fox', 'horse', 'falcon', 'serpent', 'swan', 'tower', 'rose', 'sun', 'moon'];
const OLD_AVATARS = ['🦁', '🐺', '🦊', '🐻', '🐼', '🐯', '🦉', '🦅', '🐉', '🦄', '🐸', '🐙', '🦈', '🐢', '🦌', '🐗', '🐰', '🐱', '🐶', '🐧'];
const DEFAULT_SETTINGS = {
  percival: true, morgana: true, mordred: false, oberon: false, cleric: false, troublemaker: false,
  lunatic: false, brute: false, revealer: false, trickster: false, good_sorcerer: false, evil_sorcerer: false, assassin: true,
  untrustworthy: false, good_rogue: false, evil_rogue: false, messengers: false,
  leaderMode: 'random', // seq 按座位顺序 / random 洗牌轮换（每人都当过一轮队长后再重新洗牌）
  clericTiming: 'start', // start 开局查首任队长 / propose 首次发车后查发车的队长
  lancelot: 0, // 0 关闭，1/2/3 对应三套兰斯洛特规则
  lady: false, excalibur: false, trapper: false, plot: false, noConsecQuest: true,
  speechSecs: 90, voteSecs: 60, ladySecs: 60, recruitSecs: 60, assassinSecs: 120, plotSecs: 45,
};

const rooms = new Map();
const validAvatar = (a) => AVATARS.includes(a) || OLD_AVATARS.includes(a) || accounts.isAvatarUrl(a);
const profileAvatar = (pr) => (accounts.isAvatarUrl(pr.avatar_url) ? pr.avatar_url : AVATARS.includes(pr.crest) ? pr.crest : null);

// ---------- 静态文件 ----------
let _ver = '', _verAt = 0;
function assetVer() {
  const t = Date.now();
  if (_ver && t - _verAt < 1000) return _ver;
  let maxM = 0;
  try {
    for (const f of fs.readdirSync(PUB)) {
      if (/\.(js|css|html)$/i.test(f)) {
        const m = fs.statSync(path.join(PUB, f)).mtimeMs;
        if (m > maxM) maxM = m;
      }
    }
  } catch {}
  _verAt = t;
  return (_ver = String(Math.floor(maxM)));
}

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp', '.jpg': 'image/jpeg', '.mp3': 'audio/mpeg', '.json': 'application/json' };
const server = http.createServer((req, res) => {
  let p = decodeURIComponent(req.url.split('?')[0]);
  if (p === '/api/config') { // 浏览器登录用的公开配置（只有公开 key，没有 service key）
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-cache' });
    return res.end(JSON.stringify(accounts.publicConfig()));
  }
  if (p.startsWith('/api/games')) {
    const id = p.split('/')[3];
    const body = id ? records.get(id) : { games: records.list(), persistent: records.enabled() };
    res.writeHead(body ? 200 : 404, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-cache' });
    return res.end(JSON.stringify(body || { error: 'not found' }));
  }
  if (p === '/' || !path.extname(p)) p = '/index.html';
  const file = path.join(PUB, path.normalize(p));
  if (!file.startsWith(PUB)) { res.writeHead(403); return res.end(); }
  const isHtml = p === '/index.html';
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404); return res.end('not found'); }
    if (isHtml) {
      const ver = assetVer();
      const html = data.toString('utf8')
        .replace(/(href|src)="([a-z0-9_-]+\.(?:css|js))(?:\?[^"]*)?"/gi, `$1="$2?v=${ver}"`)
        .replace('<script src="roles.js', `<script>window.__AV_VER="${ver}";</script><script src="roles.js`);
      res.writeHead(200, { 'Content-Type': MIME['.html'], 'Cache-Control': 'no-store' });
      return res.end(html);
    }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-cache, must-revalidate' });
    res.end(data);
  });
});

// ---------- 工具 ----------
const shuffle = (a) => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = crypto.randomInt(i + 1); [a[i], a[j]] = [a[j], a[i]]; } return a; };
function newCode() { let c; do { c = String(crypto.randomInt(1000, 10000)); } while (rooms.has(c)); return c; }
const isEvilRole = (r) => EVIL_ROLES.has(r);
const pinOk = (a, b) => a.length === b.length && crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));
const isLancelot = (r) => r === 'good_lancelot' || r === 'evil_lancelot';
// 当前阵营：兰斯洛特换阵营 / 不可信的仆人被招募后会改变
function evilNow(room, pid) {
  const r = room.roles[pid]; const e = isEvilRole(r);
  if (room.game && room.game.lancelotSwapped && isLancelot(r)) return !e;
  if (r === 'untrustworthy' && room.game && room.game.recruited === pid) return true;
  return e;
}
// 忠诚查验（湖中仙女 / 牧师 / 阴谋卡）看到的结果：捣蛋鬼必须显示坏，诡术师可以自选
function loyaltyShown(room, pid) {
  const r = room.roles[pid];
  if (r === 'troublemaker') return true;
  if (r === 'trickster') return !!room.game.trickShowEvil[pid];
  return evilNow(room, pid);
}

// 阴谋卡定义（大盒版 9 种共 15 张；5–6 人用 7 张，7+ 人用全部 15 张）
const PLOT_META = {
  are_you_the_one: { name: '你是那个人吗？', kind: 'imm' },
  show_strength: { name: '展示你的力量', kind: 'imm' },
  show_nature: { name: '展示你的本性', kind: 'imm' },
  restore_honor: { name: '恢复你的荣誉', kind: 'imm' },
  charge: { name: '冲锋！', kind: 'perm' },
  king_returns: { name: '国王归来', kind: 'hold' },
  ambush: { name: '伏击', kind: 'hold' },
  lead_to_victory: { name: '引领胜利', kind: 'hold' },
  we_found_you: { name: '找到你了！', kind: 'hold' },
};
function buildPlotDeck(n) {
  const spec = n <= 6
    ? [['are_you_the_one', 1], ['show_strength', 1], ['show_nature', 1], ['charge', 1], ['king_returns', 1], ['ambush', 1], ['lead_to_victory', 1]]
    : [['are_you_the_one', 2], ['charge', 2], ['show_strength', 2], ['show_nature', 2], ['king_returns', 2], ['ambush', 2], ['lead_to_victory', 1], ['we_found_you', 1], ['restore_honor', 1]];
  const deck = [];
  for (const [k, cnt] of spec) for (let i = 0; i < cnt; i++) deck.push({ uid: crypto.randomUUID().slice(0, 8), type: k });
  return shuffle(deck);
}

function buildRoles(n, s) {
  const evil = OPT_EVIL.filter((k) => s[k]);
  const good = ['merlin', ...OPT_GOOD.filter((k) => s[k])];
  if (s.lancelot) { evil.push('evil_lancelot'); good.push('good_lancelot'); }
  if (s.messengers) { good.push('junior_messenger', 'senior_messenger'); evil.push('evil_messenger'); }
  const E = evilCount(n), G = n - E;
  if (evil.length > E) return { error: `${n} 人局只有 ${E} 个坏人，现在选了 ${evil.length} 个坏人角色` };
  if (good.length > G) return { error: `${n} 人局只有 ${G} 个好人，现在选了 ${good.length} 个好人角色` };
  while (evil.length < E) evil.push('minion');
  while (good.length < G) good.push('servant');
  return { roles: shuffle([...good, ...evil]) };
}

// 禁止连续三轮上车：返回最近两轮任务都上过车的玩家 id（由 history 推导，热更新/撤销自动一致）
function consecBlockedIds(g) {
  const qs = (g.history || []).filter((h) => h.type === 'quest' && Array.isArray(h.team));
  if (qs.length < 2) return [];
  const prev2 = new Set(qs[qs.length - 2].team);
  return [...new Set(qs[qs.length - 1].team)].filter((id) => prev2.has(id));
}

// 开局"睁眼"信息，按初始身份算（之后兰斯洛特换阵营/招募不影响开局看到的东西）
function knowledge(room, pid) {
  const me = room.roles[pid], g = room.game;
  const out = [];
  const seenByEvil = (r) => isEvilRole(r) && r !== 'oberon' && r !== 'evil_rogue';
  for (const p of room.players) {
    if (p.id === pid) continue;
    const r = room.roles[p.id];
    if (me === 'merlin' && ((isEvilRole(r) && r !== 'mordred' && r !== 'evil_rogue') || r === 'untrustworthy')) out.push({ id: p.id, tag: '坏人', cls: 'evil' });
    else if (me === 'percival' && (r === 'merlin' || r === 'morgana')) out.push({ id: p.id, tag: '梅林？', cls: 'lead' });
    else if (g.lancelotRule === 3 && isLancelot(me) && isLancelot(r)) out.push({ id: p.id, tag: '另一个兰斯洛特', cls: isEvilRole(r) ? 'evil' : 'good' });
    else if (me === 'senior_messenger' && r === 'junior_messenger') out.push({ id: p.id, tag: '初级信使', cls: 'good' });
    else if (me === 'untrustworthy' && (r === 'assassin' || (!room.players.some((x) => room.roles[x.id] === 'assassin') && p.id === g.recruitAssassinId))) out.push({ id: p.id, tag: '刺客', cls: 'evil' });
    else if (seenByEvil(me) && me !== 'evil_lancelot' && seenByEvil(r)) out.push({ id: p.id, tag: r === 'evil_lancelot' ? '邪恶兰斯洛特' : '同伙', cls: 'evil' });
  }
  if (me === 'cleric' && g.clericSaw) {
    out.push({
      id: g.clericSaw.id,
      tag: `${g.clericSaw.when === 'propose' ? '首次发车队长' : '首任队长'}·${g.clericSaw.evil ? '坏人' : '好人'}`,
      cls: g.clericSaw.evil ? 'evil' : 'good',
    });
  }
  return out;
}

// 这个人这轮能出哪些任务牌
// 昵称里不允许出现邮箱（防止把邮箱当昵称、被别的玩家看到）
const EMAIL_RE = /[^\s@]+@[^\s@]+/;
const noEmail = (s) => String(s || '').replace(new RegExp(EMAIL_RE, 'g'), '').trim();
function allowedCards(room, pid) {
  const g = room.game, r = room.roles[pid], q = g.quest;
  if (r === 'good_sorcerer' || r === 'evil_sorcerer') return (g.magicUsed || {})[pid] ? ['S'] : ['S', 'M']; // 魔法牌每局限用 1 次
  if (r === 'junior_messenger' || r === 'senior_messenger') return ((g.msgUsed || {})[pid] || 0) < 2 ? ['S', 'GS'] : ['S'];
  if (r === 'evil_messenger') return ['S', 'F', 'EF'];
  if (r === 'good_rogue') return g.watchTarget === pid ? ['S'] : ['S', 'RS'];
  if (r === 'evil_rogue') return g.watchTarget === pid ? ['S', 'F'] : ['S', 'F', 'RF'];
  if (!evilNow(room, pid)) return ['S'];
  if (r === 'lunatic') return ['F'];
  if (r === 'brute') return q <= 2 ? ['S', 'F'] : ['S'];
  return ['S', 'F'];
}

// ---------- 状态下发 ----------
function viewFor(room, pid, god) {
  const g = room.game;
  const baseSizes = (g && g.teamSizes) || teamFor(room);
  const v = {
    code: room.code, hostId: room.hostId, me: pid, god: !!god, now: Date.now(), ver: assetVer(), settings: room.settings, defaultTeam: defaultTeam(room.players.length), evilTotal: evilCount(room.players.length),
    players: room.players.map((p) => ({ id: p.id, name: p.name, avatar: p.avatar, online: !!p.ws, ...(p.username && p.id === pid ? { username: p.username } : {}) })), // 账号用户名只给本人看
    phase: g ? g.phase : 'lobby', godEnabled: !!GOD_PASSWORD,
    spectators: [...room.watchers].filter((w) => w._wname && w.readyState === 1).map((w) => w._wname),
  };
  const me = room.players.find((p) => p.id === pid);
  if (!g) return v;
  const n = room.players.length;
  const trapExtra = room.settings.trapper ? 1 : 0;
  Object.assign(v, {
    teamSizes: baseSizes.map((sz) => Math.min(n, sz + trapExtra)), twoFailQuest4: n >= 7, evilTotal: evilCount(n),
    leader: room.players[g.leaderIdx].id, quest: g.quest, results: g.results, lastQuestTeam: consecBlockedIds(g), consecBlocked: consecBlockedIds(g),
    gameId: g.id, bellSeq: g.bellSeq || 0, rejects: g.rejects, team: g.team, history: g.history, speech: g.speech, lastEvent: g.lastEvent,
    voted: Object.keys(g.votes), questDone: Object.keys(g.questCards),
    revealed: g.revealed, excalibur: g.excalibur,
    // Only aggregate counts: sorted role names cannot reveal seat/deal order.
    rolesInGame: [...new Set(Object.values(room.roles))].sort(),
    roleCounts: Object.fromEntries([...new Set(Object.values(room.roles))].sort().map((r) => [r, Object.values(room.roles).filter((x) => x === r).length])),
    lady: room.settings.lady ? { holder: g.ladyHolder, used: g.ladyUsed, log: g.ladyLog, ...(g.phase === 'lady' ? { endsAt: g.ladyEndsAt || null, secs: g.ladySecs || 0 } : {}) } : null,
    lancelot: g.lancelotRule ? { rule: g.lancelotRule, swapped: g.lancelotSwapped, flips: g.lancelotFlips, left: g.lancelotDeck.length } : null,
    messengers: room.settings.messengers ? { good: g.msgGoodTotal || 0, evil: g.msgEvilTotal || 0 } : null,
    rogue: (room.roles && Object.values(room.roles).some((r) => r === 'good_rogue' || r === 'evil_rogue')) ? { good: (g.rogueGoodQuests || []).length, evil: (g.rogueEvilQuests || []).length, watchTarget: g.watchTarget || null, watchUsed: n >= 7 || g.quest >= 2 } : null,
    trapper: room.settings.trapper ? { discarded: g.trapperDiscarded || null } : null,
    plot: room.settings.plot ? {
      hands: g.plotHands || {},
      pending: g.plotPending || [],
      action: g.plotAction || null,
      deckLeft: (g.plotDeck || []).length,
      waitHolders: g.plotWaitHolders || [],
      leadStolen: !!g.leadStolenThisVote,
      faceup: g.faceupPlayer ? { id: g.faceupPlayer, card: g.faceupCard || null } : null,
      ambushed: g.ambushedThisQuest || [],
      chargeVotes: g.chargeHolders && g.phase === 'vote' ? Object.fromEntries(g.chargeHolders.filter((id) => g.votes[id] !== undefined).map((id) => [id, g.votes[id]])) : null,
      chargeWait: g.chargeHolders && g.phase === 'vote' ? g.chargeHolders.filter((id) => g.votes[id] === undefined) : null,
      endsAt: g.phase.startsWith('plot_') ? (g.plotEndsAt || null) : null,
      secs: g.plotSecs || 0,
    } : null,
  });
  const role = room.roles[pid];
  if (role) {
    v.myRole = { role, art: g.art[pid] || role, name: ROLE_NAME[role], evil: isEvilRole(role), evilNow: evilNow(room, pid), sees: knowledge(room, pid) };
    if (role === 'trickster') v.myRole.trickShowEvil = !!g.trickShowEvil[pid];
    v.myChecks = g.ladyResults[pid] || [];
    if (g.excalSeen[pid]) v.myExcalSeen = g.excalSeen[pid];
    if (g.trapperSeen && g.trapperSeen[pid]) v.myTrapperSeen = g.trapperSeen[pid];
    if (g.plotChecks && g.plotChecks[pid]) v.myPlotChecks = g.plotChecks[pid];
  }
  if (g.phase === 'vote') { if (g.votes[pid] !== undefined) v.myVote = g.votes[pid]; v.voteEndsAt = g.voteEndsAt || null; v.voteSecs = g.voteSecs || 0; }
  if (g.phase === 'quest' && g.team.includes(pid)) { v.myCards = allowedCards(room, pid); if (g.questCards[pid] !== undefined) v.myCard = true; }
  if (g.phase === 'recruit') v.recruit = { recruiter: g.recruitId, endsAt: g.recruitEndsAt || null, secs: g.recruitSecs || 0 };
  if (g.phase === 'assassin' || g.phase === 'end') { v.assassinRandom = !!g.assassinRandom; v.recruited = g.recruited || null; }
  if (g.phase === 'assassin') {
    v.assassin = g.assassinId; v.assassinEndsAt = g.assassinEndsAt || null; v.assassinSecs = g.assassinSecs || 0;
    v.canKillMessengers = !!room.settings.messengers;
    v.earlyAssassin = !!g.earlyAssassin;
    // 刺杀环节：当前坏人阵营全部亮明身份，一起商量刺谁
    if ((role && evilNow(room, pid)) || god) {
      v.evilTeam = room.players.filter((p) => evilNow(room, p.id)).map((p) => p.id);
      v.evilSuggest = g.evilSuggest;
    }
  }
  if (g.phase === 'end' || god) v.allRoles = room.players.map((p) => ({ id: p.id, role: room.roles[p.id], art: g.art[p.id] || room.roles[p.id], name: ROLE_NAME[room.roles[p.id]], evil: evilNow(room, p.id) }));
  if (g.phase === 'end') Object.assign(v, { winner: g.winner, reason: g.reason, assassinTarget: g.assassinTarget, assassinTargets: g.assassinTargets || null, soloWinner: g.soloWinner || null, record: records.publicRecord(g.record) });
  if (god) { v.liveVotes = g.votes; v.liveCards = g.questCards; v.leaderIdx = g.leaderIdx; v.lancelotDeck = g.lancelotDeck; }
  return v;
}

const THROW_ITEMS = ['egg', 'tomato', 'cabbage', 'shoe', 'rose', 'goblet'];
function broadcast(room) {
  state.schedule(rooms); // 对局续存：有变化就（防抖）存快照
  for (const p of room.players) if (p.ws && !p.ws._god && p.ws.readyState === 1) p.ws.send(JSON.stringify({ t: 'state', s: viewFor(room, p.id) }));
  // 观战 / 投屏：只拿公开信息（等同于一个没有身份的旁观者）
  if (room.watchers.size) { const pub = JSON.stringify({ t: 'state', s: { ...viewFor(room, null, false), watch: true } }); for (const w of room.watchers) if (w.readyState === 1) w.send(pub); }
  for (const ws of room.gods) {
    if (ws.readyState !== 1) continue;
    let v;
    if (ws._viewAs && room.players.some((p) => p.id === ws._viewAs)) {
      v = viewFor(room, ws._viewAs, false);
      Object.assign(v, { god: true, viewAs: ws._viewAs, roster: room.players.map((p) => ({ id: p.id, role: room.roles[p.id] ? ROLE_NAME[room.roles[p.id]] : '' })) });
    } else { ws._viewAs = null; v = viewFor(room, ws._pid || null, true); }
    ws.send(JSON.stringify({ t: 'state', s: v }));
  }
}
const err = (ws, m) => { if (ws.readyState === 1) ws.send(JSON.stringify({ t: 'error', m })); };

// ---------- 发言计时 ----------
function clearSpeech(room) { const g = room.game; clearTimeout(room.speechTimer); if (g) g.speech = null; }
function startSpeech(room, startId, dir) {
  const g = room.game; const n = room.players.length;
  const d = dir === -1 ? -1 : 1;
  let s = room.players.findIndex((p) => p.id === startId);
  if (s < 0) s = (g.leaderIdx + d + n) % n; // 默认从队长的下一位开始，队长最后总结
  const order = []; for (let i = 0; i < n; i++) order.push(room.players[(s + d * i + n * n) % n].id);
  g.speech = { order, idx: -1, secs: room.settings.speechSecs, dir: d };
  nextSpeaker(room);
}
function armSpeechTimer(room) {
  clearTimeout(room.speechTimer);
  const sp = room.game.speech;
  room.speechTimer = setTimeout(() => { nextSpeaker(room, true); broadcast(room); }, sp.endsAt - Date.now() + 300);
}
function nextSpeaker(room, timeout) {
  const g = room.game; const sp = g && g.speech; if (!sp) return;
  clearTimeout(room.speechTimer);
  if (timeout) g.bellSeq = (g.bellSeq || 0) + 1; // 发言超时，客户端据此响铃
  sp.idx++;
  if (sp.idx >= sp.order.length) { g.speech = null; return; }
  sp.endsAt = null; sp.ready = true; // 等这位发言人按「开始发言」再计时
}
function speechGo(room) {
  const sp = room.game && room.game.speech; if (!sp || !sp.ready) return;
  sp.ready = false; sp.endsAt = Date.now() + sp.secs * 1000;
  armSpeechTimer(room);
}

function handleSpeech(room, msg, pid, isAdmin) {
  const g = room.game;
  if (!g) return false;
  if (msg.t === 'speechStart') {
    if (!['propose', 'vote'].includes(g.phase) || !isAdmin) return true;
    startSpeech(room, msg.start, msg.dir); return true;
  }
  if (msg.t === 'speechNext') {
    if (!g.speech) return true;
    const cur = g.speech.order[g.speech.idx];
    if (pid !== cur && !isAdmin) return true;
    nextSpeaker(room); return true;
  }
  if (msg.t === 'speechGo') {
    if (!g.speech) return true;
    const cur = g.speech.order[g.speech.idx];
    if (pid !== cur && !isAdmin) return true;
    speechGo(room); return true;
  }
  if (msg.t === 'speechStop') {
    if (!isAdmin) return true;
    clearSpeech(room); return true;
  }
  return false;
}
function clearPhaseTimer(room) { clearTimeout(room.phaseTimer); room.phaseTimer = null; }
function armPlotTimer(room) {
  const g = room.game; if (!g) return;
  if (!g.phase.startsWith('plot_')) { g.plotEndsAt = null; clearPhaseTimer(room); return; }
  const ps = room.settings.plotSecs ?? 45;
  g.plotSecs = ps;
  g.plotEndsAt = ps ? Date.now() + ps * 1000 : null;
  armPhaseTimer(room);
}
function dealPlotCard(room, fromId, to, card) {
  const g = room.game, meta = PLOT_META[card.type];
  g.history.push({ type: 'plot', quest: g.quest, card: card.type, from: fromId, to: to.id });
  if (meta.kind !== 'imm') {
    (g.plotHands[to.id] = g.plotHands[to.id] || []).push(card);
    if (!g.plotPending.length) g.phase = 'propose';
  } else if (card.type === 'show_strength') {
    (g.plotChecks[to.id] = g.plotChecks[to.id] || []).push({ id: fromId, evil: loyaltyShown(room, fromId), quest: g.quest, card: meta.name });
    if (!g.plotPending.length) g.phase = 'propose';
  } else if (card.type === 'restore_honor') {
    const hasAny = room.players.some((p) => p.id !== to.id && (g.plotHands[p.id] || []).length);
    if (hasAny) g.plotAction = { ...card, owner: to.id };
    else if (!g.plotPending.length) g.phase = 'propose';
  } else {
    g.plotAction = { ...card, owner: to.id };
  }
}
function armPhaseTimer(room) {
  clearPhaseTimer(room);
  const g = room.game; if (!g) return;
  const phase = g.phase;
  const endsAt = phase === 'vote' ? g.voteEndsAt : phase === 'lady' ? g.ladyEndsAt : phase === 'recruit' ? g.recruitEndsAt : phase === 'assassin' ? g.assassinEndsAt : phase.startsWith('plot_') ? g.plotEndsAt : null;
  if (!endsAt) return;
  const gid = g.id;
  room.phaseTimer = setTimeout(() => {
    if (room.game !== g || g.id !== gid || g.phase !== phase) return;
    if (Date.now() + 100 < endsAt) { armPhaseTimer(room); return; }
    onPhaseTimeout(room);
  }, Math.max(0, endsAt - Date.now()) + 150);
}
function onPhaseTimeout(room) {
  const g = room.game; clearPhaseTimer(room); if (!g) return;
  if (g.phase === 'vote') {
    for (const p of room.players) if (g.votes[p.id] === undefined) g.votes[p.id] = true;
    finishVote(room, true);
    broadcast(room);
  } else if (g.phase === 'lady') {
    const cands = room.players.filter((p) => p.id !== g.ladyHolder && !g.ladyUsed.includes(p.id));
    if (!cands.length) { g.ladyEndsAt = null; g.quest++; nextLeader(room); enterPropose(room, true); broadcast(room); return; }
    doLadyCheck(room, g.ladyHolder, cands[crypto.randomInt(cands.length)], true);
    broadcast(room);
  } else if (g.phase === 'recruit') {
    const cands = room.players.filter((p) => !evilNow(room, p.id));
    if (!cands.length) { enterAssassin(room); broadcast(room); return; }
    const target = cands[crypto.randomInt(cands.length)];
    const ut = room.players.find((p) => room.roles[p.id] === 'untrustworthy');
    const hit = !!(ut && ut.id === target.id);
    if (hit) g.recruited = ut.id;
    event(room, { type: 'recruit', hit, recruiter: g.recruitId, auto: true });
    g.history.push({ type: 'recruit', hit, target: hit ? target.id : null, auto: true });
    enterAssassin(room);
    broadcast(room);
  } else if (g.phase === 'assassin') {
    const cands = room.players.filter((p) => !evilNow(room, p.id));
    if (!cands.length) { endGame(room, 'good', '超时且场上没有好人可刺杀，好人获胜'); broadcast(room); return; }
    const target = cands[crypto.randomInt(cands.length)];
    doAssassinate(room, target.id, null, { auto: true });
    broadcast(room);
  } else if (g.phase === 'plot_deal') {
    const leaderId = room.players[g.leaderIdx].id;
    if (g.plotAction) {
      const act = g.plotAction, meta = PLOT_META[act.type], owner = act.owner, n = room.players.length;
      if (act.type === 'are_you_the_one') {
        const myIdx = room.players.findIndex((p) => p.id === owner);
        const pick = [room.players[(myIdx - 1 + n) % n].id, room.players[(myIdx + 1) % n].id][crypto.randomInt(2)];
        (g.plotChecks[owner] = g.plotChecks[owner] || []).push({ id: pick, evil: loyaltyShown(room, pick), quest: g.quest, card: meta.name });
      } else if (act.type === 'show_nature') {
        const others = room.players.filter((p) => p.id !== owner);
        if (others.length) {
          const t = others[crypto.randomInt(others.length)];
          (g.plotChecks[t.id] = g.plotChecks[t.id] || []).push({ id: owner, evil: loyaltyShown(room, owner), quest: g.quest, card: meta.name });
        }
      } else if (act.type === 'restore_honor') {
        const cands = room.players.filter((p) => p.id !== owner && (g.plotHands[p.id] || []).length);
        if (cands.length) {
          const t = cands[crypto.randomInt(cands.length)];
          const [stolen] = g.plotHands[t.id].splice(0, 1);
          (g.plotHands[owner] = g.plotHands[owner] || []).push(stolen);
        }
      }
      g.plotAction = null;
      if (!g.plotPending.length) g.phase = 'propose';
    } else if (g.plotPending && g.plotPending.length) {
      const cands = room.players.filter((p) => p.id !== leaderId);
      if (cands.length) dealPlotCard(room, leaderId, cands[crypto.randomInt(cands.length)], g.plotPending.shift());
      else { g.plotPending = []; g.phase = 'propose'; }
    } else {
      g.phase = 'propose';
    }
    armPlotTimer(room);
    broadcast(room);
  } else if (g.phase === 'plot_vote') {
    g.plotWaitHolders = []; g.plotEndsAt = null;
    nextAfterVotePass(room);
    broadcast(room);
  } else if (g.phase === 'plot_prequest') {
    g.plotWaitHolders = []; g.plotEndsAt = null; g.phase = 'quest';
    broadcast(room);
  } else if (g.phase === 'plot_ambush') {
    g.plotWaitHolders = []; g.plotEndsAt = null;
    if (room.settings.trapper) g.phase = 'trapper'; else finishQuest(room, g._pendingExcal || null);
    broadcast(room);
  }
}

function startGame(room) {
  const n = room.players.length;
  if (n < 5) return `至少 5 人，现在 ${n} 人`;
  const s = room.settings;
  const r = buildRoles(n, s);
  if (r.error) return r.error;
  room.roles = {};
  // 座位顺序 = 准备阶段排好的现实座位（不再打乱）；身份随机发
  const dealt = shuffle(r.roles);
  room.players.forEach((p, i) => { room.roles[p.id] = dealt[i]; });
  clearTimeout(room.speechTimer); clearPhaseTimer(room);
  const leaderIdx = crypto.randomInt(n);
  const g = room.game = { teamSizes: teamFor(room),
    id: crypto.randomUUID().slice(0, 8), phase: 'propose', leaderIdx,
    leaderBag: shuffle(Array.from({ length: n }, (_, i) => i).filter((i) => i !== leaderIdx)),
    quest: 0, results: [], rejects: 0, team: [], votes: {}, questCards: {},
    history: [], speech: null, evilSuggest: {}, seq: 0, revealed: [], trickShowEvil: {},
    excalibur: null, excalSeen: {}, ladyResults: {}, ladyLog: [], ladyUsed: [], ladyHolder: null,
    lancelotRule: s.lancelot || 0, lancelotSwapped: false, lancelotFlips: [], lancelotDeck: [],
    msgUsed: {}, msgGoodTotal: 0, msgEvilTotal: 0,
    rogueGoodQuests: [], rogueEvilQuests: [], watchTarget: null,
    trapperSeen: {}, trapperDiscarded: null,
    plotDeck: s.plot ? buildPlotDeck(n) : [], plotHands: {}, plotPending: [], plotAction: null, plotChecks: {}, plotWaitHolders: [], leadStolenThisVote: false, faceupPlayer: null, faceupCard: null, ambushedThisQuest: [], lastQuestTeam: [], plotEndsAt: null, plotSecs: 0,
    rolesInGame: [...new Set(r.roles)], art: {},
  };
  const ass = room.players.find((p) => room.roles[p.id] === 'assassin');
  const evils0 = room.players.filter((p) => isEvilRole(room.roles[p.id]));
  g.recruitAssassinId = ass ? ass.id : (evils0[0] && evils0[0].id) || null;
  const arts = shuffle(['servant', 'servant_2', 'servant_3', 'servant_4', 'servant_5', 'servant_6']);
  room.players.filter((p) => room.roles[p.id] === 'servant').forEach((p, i) => { g.art[p.id] = arts[i % arts.length]; });
  if (s.lady) { g.ladyHolder = room.players[(leaderIdx - 1 + n) % n].id; g.ladyUsed = [g.ladyHolder]; } // 首任队长右手边（上家）
  const first = room.players[leaderIdx].id;
  const cleric = room.players.find((p) => room.roles[p.id] === 'cleric');
  if (cleric && cleric.id !== first && s.clericTiming !== 'propose') g.clericSaw = { id: first, evil: loyaltyShown(room, first), when: 'start' };
  if (g.lancelotRule === 1) g.lancelotDeck = shuffle(['switch', 'switch', 'stay', 'stay', 'stay']);
  if (g.lancelotRule === 2) g.lancelotDeck = shuffle(['switch', 'switch', 'stay', 'stay', 'stay', 'stay', 'stay']).slice(0, 5);
  enterPropose(room, true);
}
function nextLeader(room) {
  const g = room.game, n = room.players.length;
  if (room.settings.leaderMode === 'random') {
    if (!g.leaderBag || !g.leaderBag.length) g.leaderBag = shuffle(Array.from({ length: n }, (_, i) => i));
    if (n > 1 && g.leaderBag[0] === g.leaderIdx) {
      if (g.leaderBag.length === 1) g.leaderBag.push(...shuffle(Array.from({ length: n }, (_, i) => i)));
      const j = g.leaderBag.findIndex((x) => x !== g.leaderIdx);
      [g.leaderBag[0], g.leaderBag[j]] = [g.leaderBag[j], g.leaderBag[0]];
    }
    g.leaderIdx = g.leaderBag.shift();
  } else g.leaderIdx = (g.leaderIdx + 1) % n;
}
function endGame(room, winner, reason, extra = {}) {
  clearSpeech(room); clearPhaseTimer(room); Object.assign(room.game, { phase: 'end', winner, reason, ...extra });
  const g = room.game; if (g.saved) return; g.saved = true;
  // 生成战绩记录（用座位号和昵称，不存 token 等隐私）
  const seatOf = (id) => room.players.findIndex((p) => p.id === id) + 1;
  const mapVotes = (v) => Object.fromEntries(Object.entries(v).map(([k, x]) => [seatOf(k), x]));
  g.record = {
    id: g.id, code: room.code, endedAt: Date.now(), winner, reason,
    players: room.players.map((p, i) => ({ seat: i + 1, name: p.name, avatar: p.avatar, role: room.roles[p.id], roleName: ROLE_NAME[room.roles[p.id]], art: g.art[p.id] || room.roles[p.id], evil: evilNow(room, p.id) })),
    results: g.results, teamSizes: g.teamSizes || teamFor(room),
    assassin: g.assassinId ? seatOf(g.assassinId) : null, assassinTarget: g.assassinTarget ? seatOf(g.assassinTarget) : null,
    assassinTargets: g.assassinTargets ? g.assassinTargets.map(seatOf) : null,
    soloWinner: g.soloWinner ? seatOf(g.soloWinner) : null,
    settings: { ...room.settings },
    history: g.history.map((h) => {
      if (h.type === 'vote') return { ...h, leader: seatOf(h.leader), team: h.team.map(seatOf), votes: mapVotes(h.votes), excalibur: h.excalibur ? seatOf(h.excalibur) : null };
      if (h.type === 'quest') return { ...h, team: h.team.map(seatOf), watchTarget: h.watchTarget ? seatOf(h.watchTarget) : null, trapperExcluded: h.trapperExcluded ? seatOf(h.trapperExcluded) : null, faceup: h.faceup ? { seat: seatOf(h.faceup.id), card: h.faceup.card } : null, excal: h.excal ? { holder: seatOf(h.excal.holder), target: h.excal.target ? seatOf(h.excal.target) : null } : null };
      if (h.type === 'lady') return { ...h, holder: seatOf(h.holder), target: seatOf(h.target) };
      if (h.type === 'watch') return { ...h, leader: seatOf(h.leader), target: seatOf(h.target) };
      if (h.type === 'plot') return { ...h, from: seatOf(h.from), to: seatOf(h.to) };
      if (h.type === 'plotUse') return { ...h, by: seatOf(h.by), target: h.target ? seatOf(h.target) : null };
      if (h.type === 'recruit') return { ...h, target: h.target ? seatOf(h.target) : null };
      return h;
    }),
  };
  records.save(g.record);
  accounts.saveGame(g.record, room.players.map((p) => p.userId || null)); // 登录玩家的战绩存进 Supabase
}
function event(room, e) { room.game.lastEvent = { ...e, seq: ++room.game.seq }; } // 客户端据此弹出票型/任务结果

function hasPlotHolders(room, kind) {
  const g = room.game;
  if (!room.settings.plot || !g.plotHands) return [];
  const n = room.players.length, out = [];
  for (let i = 0; i < n; i++) {
    const p = room.players[(g.leaderIdx + i) % n];
    if ((g.plotHands[p.id] || []).some((c) => c.type === kind)) out.push(p.id);
  }
  return out;
}
function nextAfterVotePass(room) {
  const g = room.game, n = room.players.length;
  g.plotEndsAt = null; clearPhaseTimer(room);
  g.rejects = 0; g.questCards = {}; g.watchTarget = null; g.faceupPlayer = null; g.faceupCard = null; g.ambushedThisQuest = []; g.trapperDiscarded = null;
  const hasRogue = Object.values(room.roles).some((r) => r === 'good_rogue' || r === 'evil_rogue');
  if (hasRogue && (n >= 7 || g.quest >= 2)) { g.phase = 'watch'; return; }
  enterPreQuestOrQuest(room);
}
function enterPreQuestOrQuest(room) {
  const g = room.game;
  const wh = hasPlotHolders(room, 'we_found_you');
  if (wh.length) { g.plotWaitHolders = wh; g.phase = 'plot_prequest'; armPlotTimer(room); return; }
  g.phase = 'quest';
}
function nextAfterQuestCards(room) {
  const g = room.game;
  const ah = hasPlotHolders(room, 'ambush');
  if (ah.length) { g.plotWaitHolders = ah; g.phase = 'plot_ambush'; armPlotTimer(room); return; }
  if (room.settings.trapper) { g.phase = 'trapper'; return; }
  finishQuest(room, g._pendingExcal || null);
}

// 进入组队阶段：兰斯洛特规则 1/2 翻牌，以及阴谋卡每轮摸牌
function enterPropose(room, newQuest) {
  const g = room.game, n = room.players.length;
  clearPhaseTimer(room); g.plotEndsAt = null;
  g.phase = 'propose'; g.team = []; g.votes = {}; g.excalibur = null; g._pendingExcal = null;
  const flip = (g.lancelotRule === 1 && g.quest >= 2) || (g.lancelotRule === 2 && newQuest);
  if (flip && g.lancelotDeck.length) {
    const card = g.lancelotDeck.shift();
    if (card === 'switch') g.lancelotSwapped = !g.lancelotSwapped;
    const rec = { type: 'lancelot', quest: g.quest, card, swapped: g.lancelotSwapped };
    g.lancelotFlips.push(rec); g.history.push(rec); event(room, rec);
  }
  if (newQuest && room.settings.plot && g.plotDeck && g.plotDeck.length) {
    const cnt = Math.min(g.plotDeck.length, n <= 6 ? 1 : n <= 8 ? 2 : 3);
    g.plotPending = g.plotDeck.splice(0, cnt);
    g.plotAction = null;
    if (g.plotPending.length) { g.phase = 'plot_deal'; armPlotTimer(room); }
  }
}

function swapSeats(room, aId, bId) {
  const g = room.game;
  if (g && g.phase === 'end') return false;
  const i = room.players.findIndex((p) => p.id === aId), j = room.players.findIndex((p) => p.id === bId);
  if (i < 0 || j < 0 || i === j) return false;
  const curLeaderId = g && room.players[g.leaderIdx] && room.players[g.leaderIdx].id;
  [room.players[i], room.players[j]] = [room.players[j], room.players[i]];
  if (g) {
    if (curLeaderId) {
      const li = room.players.findIndex((p) => p.id === curLeaderId);
      if (li >= 0) g.leaderIdx = li;
    }
    if (Array.isArray(g.leaderBag)) g.leaderBag = g.leaderBag.map((x) => (x === i ? j : x === j ? i : x));
  }
  return true;
}

function handle(room, pid, msg, ws) {
  const g = room.game;
  const isHost = pid === room.hostId;
  const leaderId = g && room.players[g.leaderIdx].id;
  switch (msg.t) {
    case 'settings': {
      if (!isHost || (g && g.phase !== 'end')) return;
      applySettings(room, msg.settings || {});
      break;
    }
    case 'profile': {
      const p = room.players.find((x) => x.id === pid);
      if (validAvatar(msg.avatar)) p.avatar = msg.avatar;
      break;
    }
    case 'seat': { // 按现实座位交换两个人的位置（准备阶段与对局中均可调整）
      swapSeats(room, msg.a, msg.b);
      break;
    }
    case 'kick':
      if (!isHost || g || msg.id === pid) return;
      room.players = room.players.filter((p) => p.id !== msg.id); break;
    case 'start': {
      if (!isHost || (g && g.phase !== 'end')) return;
      const e = startGame(room); if (e) return err(ws, e); break;
    }
    case 'lobby':
      if (!isHost) return; clearSpeech(room); clearPhaseTimer(room); room.game = null; room.roles = {}; break;
    case 'trickShow':
      if (!g || room.roles[pid] !== 'trickster') return;
      g.trickShowEvil[pid] = !!msg.evil; break;
    case 'speechStart':
    case 'speechNext':
    case 'speechGo':
    case 'speechStop':
      handleSpeech(room, msg, pid, pid === leaderId || isHost); break;
    case 'propose': {
      if (!g || g.phase !== 'propose' || leaderId !== pid) return;
      const baseSize = (g.teamSizes || teamFor(room))[g.quest];
      const size = Math.min(room.players.length, baseSize + (room.settings.trapper ? 1 : 0));
      const team = [...new Set(msg.team)].filter((id) => room.players.some((p) => p.id === id));
      if (team.length !== size) return err(ws, `本轮需要选 ${size} 人`);
      if (room.settings.noConsecQuest) {
        const blockedIds = consecBlockedIds(g);
        if (blockedIds.length) {
          const blocked = new Set(blockedIds);
          const freshCount = room.players.filter((p) => !blocked.has(p.id)).length;
          const maxRepeats = Math.max(0, size - freshCount);
          const repeats = team.filter((id) => blocked.has(id)).length;
          if (repeats > maxRepeats) return err(ws, maxRepeats ? `本轮名额不够，最多只能复用 ${maxRepeats} 位前两轮都上过车的队员` : '本局开启了「连续三轮不能上车」，前两轮都上过车的队员本轮休息');
        }
      }
      if (room.settings.excalibur) {
        if (!team.includes(msg.excalibur) || msg.excalibur === pid) return err(ws, '王者之剑要交给车上的一名队员（不能给自己）');
        g.excalibur = msg.excalibur;
      }
      g.team = team; g.votes = {}; g.phase = 'vote';
      const vs = room.settings.voteSecs ?? 60; g.voteSecs = vs; g.voteEndsAt = vs ? Date.now() + vs * 1000 : null;
      armPhaseTimer(room);
      g.chargeHolders = room.settings.plot ? room.players.filter((p) => ((g.plotHands || {})[p.id] || []).some((c) => c.type === 'charge')).map((p) => p.id) : [];
      if (room.settings.clericTiming === 'propose' && !g.clericDone) { // 第一次发车后，牧师查这位发车的队长
        g.clericDone = true;
        const cl = room.players.find((p) => room.roles[p.id] === 'cleric');
        if (cl && cl.id !== pid) g.clericSaw = { id: pid, evil: loyaltyShown(room, pid), when: 'propose' };
      }
      break;
    }
    case 'unpropose': // 队长投票前反悔重选
      if (!g || g.phase !== 'vote' || leaderId !== pid || Object.keys(g.votes).length) return;
      clearPhaseTimer(room); g.voteEndsAt = null;
      g.phase = 'propose'; g.excalibur = null; g.chargeHolders = []; break;
    case 'vote': {
      if (!g || g.phase !== 'vote') return;
      const ch = g.chargeHolders || [];
      if (ch.length && !ch.includes(pid) && ch.some((id) => g.votes[id] === undefined)) {
        return err(ws, '等待持有「冲锋！」的玩家先亮出投票');
      }
      g.votes[pid] = !!msg.approve;
      if (Object.keys(g.votes).length < room.players.length) break;
      finishVote(room); break;
    }
    case 'rogueWatch': { // 游侠监视标记：队长交给本轮任务的一名队员
      if (!g || g.phase !== 'watch' || leaderId !== pid) return;
      if (!g.team.includes(msg.id)) return err(ws, '只能交给车上的队员');
      g.watchTarget = msg.id;
      g.history.push({ type: 'watch', quest: g.quest, leader: pid, target: msg.id });
      enterPreQuestOrQuest(room);
      break;
    }
    case 'quest': {
      if (!g || g.phase !== 'quest' || !g.team.includes(pid) || g.questCards[pid] !== undefined) return;
      const card = msg.card || (msg.success === false ? 'F' : 'S');
      if (!allowedCards(room, pid).includes(card)) return err(ws, '你不能出这张牌');
      g.questCards[pid] = card;
      if (card === 'M') (g.magicUsed = g.magicUsed || {})[pid] = true;
      if (card === 'GS') (g.msgUsed = g.msgUsed || {})[pid] = ((g.msgUsed || {})[pid] || 0) + 1;
      if (g.faceupPlayer === pid) g.faceupCard = card;
      if (Object.keys(g.questCards).length < g.team.length) break;
      if (g.excalibur) { g.phase = 'excalibur'; break; }
      nextAfterQuestCards(room); break;
    }
    case 'excalibur': { // 王者之剑：翻转一名其他队员的牌，或者不用
      if (!g || g.phase !== 'excalibur' || g.excalibur !== pid) return;
      let used = null;
      if (msg.id) {
        if (msg.id === pid || !g.team.includes(msg.id)) return err(ws, '只能选车上的其他队员');
        if (g.faceupPlayer === msg.id) return err(ws, '「找到你了！」明牌出牌的目标不能被王者之剑翻转');
        const before = g.questCards[msg.id];
        g.excalSeen[pid] = { id: msg.id, card: before, quest: g.quest };
        if (before === 'S') g.questCards[msg.id] = 'F'; else if (before === 'F') g.questCards[msg.id] = 'S';
        used = msg.id;
      }
      g._pendingExcal = { holder: pid, target: used };
      nextAfterQuestCards(room); break;
    }
    case 'trapper': { // 陷阱师：队长偷看一张牌并弃掉，不计入本轮任务结果
      if (!g || g.phase !== 'trapper' || leaderId !== pid) return;
      if (!g.team.includes(msg.id)) return err(ws, '只能选车上的一名队员');
      g.trapperDiscarded = msg.id;
      g.trapperSeen[pid] = { id: msg.id, card: g.questCards[msg.id], quest: g.quest };
      finishQuest(room, g._pendingExcal || null);
      break;
    }
    case 'plotGive': { // 阴谋卡：队长把刚摸到的卡分给另一名玩家
      if (!g || g.phase !== 'plot_deal' || leaderId !== pid || g.plotAction || !g.plotPending.length) return;
      const to = room.players.find((p) => p.id === msg.to);
      if (!to || to.id === pid) return err(ws, '阴谋卡必须分给其他玩家（不能给自己）');
      dealPlotCard(room, pid, to, g.plotPending.shift());
      armPlotTimer(room);
      break;
    }
    case 'plotResolve': { // 立即生效类阴谋卡选目标
      if (!g || g.phase !== 'plot_deal' || !g.plotAction || g.plotAction.owner !== pid) return;
      const act = g.plotAction, meta = PLOT_META[act.type];
      if (act.type === 'are_you_the_one') {
        const myIdx = room.players.findIndex((p) => p.id === pid), n = room.players.length;
        const left = room.players[(myIdx - 1 + n) % n].id, right = room.players[(myIdx + 1) % n].id;
        if (msg.id !== left && msg.id !== right) return err(ws, '只能查相邻左右两位玩家');
        (g.plotChecks[pid] = g.plotChecks[pid] || []).push({ id: msg.id, evil: loyaltyShown(room, msg.id), quest: g.quest, card: meta.name });
      } else if (act.type === 'show_nature') {
        const t = room.players.find((p) => p.id === msg.id);
        if (!t || t.id === pid) return err(ws, '请选另一名玩家查看你的阵营');
        (g.plotChecks[t.id] = g.plotChecks[t.id] || []).push({ id: pid, evil: loyaltyShown(room, pid), quest: g.quest, card: meta.name });
      } else if (act.type === 'restore_honor') {
        const t = room.players.find((p) => p.id === msg.id);
        const hand = t && t.id !== pid ? (g.plotHands[t.id] || []) : [];
        const idx = msg.uid ? hand.findIndex((c) => c.uid === msg.uid) : 0;
        if (!t || idx < 0) return err(ws, '请选一位持有阴谋卡的其他玩家');
        const [stolen] = hand.splice(idx, 1);
        (g.plotHands[pid] = g.plotHands[pid] || []).push(stolen);
      }
      g.plotAction = null;
      if (!g.plotPending.length) g.phase = 'propose';
      armPlotTimer(room);
      break;
    }
    case 'plotUse': { // 持有待用类阴谋卡：lead_to_victory / king_returns / we_found_you / ambush
      if (!g || !room.settings.plot) return;
      const hand = (g.plotHands && g.plotHands[pid]) || [];
      const idx = hand.findIndex((c) => c.type === msg.card);
      if (idx < 0 && !msg.pass) return;
      if (msg.card === 'lead_to_victory') {
        if (!['plot_deal', 'propose'].includes(g.phase) || leaderId === pid || g.leadStolenThisVote) return err(ws, '现在不能使用「引领胜利」');
        if (g.phase === 'plot_deal' && g.plotAction) return err(ws, '请先等当前立即阴谋卡结算完');
        hand.splice(idx, 1);
        g.leaderIdx = room.players.findIndex((p) => p.id === pid);
        g.leadStolenThisVote = true; g.excalibur = null;
        g.history.push({ type: 'plotUse', quest: g.quest, card: 'lead_to_victory', by: pid });
        event(room, { type: 'plotUse', card: 'lead_to_victory', by: pid });
        if (g.phase === 'plot_deal') armPlotTimer(room);
      } else if (msg.card === 'king_returns' && g.phase === 'plot_vote') {
        if (msg.pass) {
          g.plotWaitHolders = (g.plotWaitHolders || []).filter((id) => id !== pid);
          if (!g.plotWaitHolders.length) nextAfterVotePass(room);
          break;
        }
        hand.splice(idx, 1);
        g.history.push({ type: 'plotUse', quest: g.quest, card: 'king_returns', by: pid });
        event(room, { type: 'plotUse', card: 'king_returns', by: pid });
        g.rejects++;
        if (g.rejects >= 5) return endGame(room, 'evil', '连续 5 次组队被否决，坏人获胜');
        nextLeader(room); enterPropose(room, false);
      } else if (msg.card === 'we_found_you' && g.phase === 'plot_prequest') {
        if (msg.pass) {
          g.plotWaitHolders = (g.plotWaitHolders || []).filter((id) => id !== pid);
          if (!g.plotWaitHolders.length) { g.plotEndsAt = null; clearPhaseTimer(room); g.phase = 'quest'; }
          break;
        }
        if (!g.team.includes(msg.id)) return err(ws, '请选车上的一名队员');
        hand.splice(idx, 1);
        g.faceupPlayer = msg.id;
        g.history.push({ type: 'plotUse', quest: g.quest, card: 'we_found_you', by: pid, target: msg.id });
        event(room, { type: 'plotUse', card: 'we_found_you', by: pid, target: msg.id });
        g.plotEndsAt = null; clearPhaseTimer(room); g.phase = 'quest';
      } else if (msg.card === 'ambush' && g.phase === 'plot_ambush') {
        if (msg.pass) {
          g.plotWaitHolders = (g.plotWaitHolders || []).filter((id) => id !== pid);
          if (!g.plotWaitHolders.length) {
            g.plotEndsAt = null; clearPhaseTimer(room);
            if (room.settings.trapper) g.phase = 'trapper'; else finishQuest(room, g._pendingExcal || null);
          }
          break;
        }
        if (!g.team.includes(msg.id) || (g.ambushedThisQuest || []).includes(msg.id)) return err(ws, '请选另一名本轮未被伏击过的队员');
        hand.splice(idx, 1);
        (g.ambushedThisQuest = g.ambushedThisQuest || []).push(msg.id);
        (g.plotChecks[pid] = g.plotChecks[pid] || []).push({ id: msg.id, questCard: g.questCards[msg.id], quest: g.quest, card: '伏击' });
        g.history.push({ type: 'plotUse', quest: g.quest, card: 'ambush', by: pid, target: msg.id });
        g.plotWaitHolders = (g.plotWaitHolders || []).filter((id) => id !== pid || hand.some((c) => c.type === 'ambush'));
        if (!g.plotWaitHolders.length) {
          g.plotEndsAt = null; clearPhaseTimer(room);
          if (room.settings.trapper) g.phase = 'trapper'; else finishQuest(room, g._pendingExcal || null);
        }
      }
      break;
    }
    case 'recruit': { // 不可信的仆人招募阶段：刺客猜一次谁是不可信的仆人
      if (!g || g.phase !== 'recruit' || g.recruitId !== pid) return;
      const target = room.players.find((p) => p.id === msg.id);
      if (!target || evilNow(room, target.id)) return err(ws, '请选一个非坏人玩家尝试招募');
      const ut = room.players.find((p) => room.roles[p.id] === 'untrustworthy');
      const hit = !!(ut && ut.id === target.id);
      if (hit) g.recruited = ut.id;
      event(room, { type: 'recruit', hit, recruiter: pid });
      g.history.push({ type: 'recruit', hit, target: hit ? target.id : null });
      enterAssassin(room);
      break;
    }
    case 'lady': { // 湖中仙女：查验一名没拿过湖中仙女的人，结果只有自己看到
      if (!g || g.phase !== 'lady' || g.ladyHolder !== pid) return;
      const t = room.players.find((p) => p.id === msg.id);
      if (!t || t.id === pid || g.ladyUsed.includes(t.id)) return err(ws, '不能查自己或拿过湖中仙女的人');
      doLadyCheck(room, pid, t, false);
      break;
    }
    case 'suggest': // 坏人在刺杀环节标记怀疑对象，仅坏人可见
      if (!g || g.phase !== 'assassin' || !evilNow(room, pid)) return;
      g.evilSuggest[pid] = msg.id; break;
    case 'earlyAssassinate': { // 刺客在局中随时提前开刺
      if (!g || ['lobby', 'recruit', 'assassin', 'end'].includes(g.phase)) return;
      if (room.roles[pid] !== 'assassin' || !evilNow(room, pid)) return err(ws, '只有刺客本人能提前开刺');
      clearSpeech(room);
      g.voteEndsAt = null;
      g.ladyEndsAt = null;
      g.earlyAssassin = true;
      enterAssassin(room);
      break;
    }
    case 'assassinate': {
      if (!g || g.phase !== 'assassin' || g.assassinId !== pid) return;
      doAssassinate(room, msg.id, ws, msg); break;
    }
    default: return;
  }
  broadcast(room);
}

function applySettings(room, s) {
  if ('sorcerer' in s) { s.good_sorcerer = s.evil_sorcerer = !!s.sorcerer; } // 兼容旧版成对开关
  for (const k of [...OPT_GOOD, ...OPT_EVIL, 'messengers', 'lady', 'excalibur', 'trapper', 'plot', 'noConsecQuest']) if (k in s) room.settings[k] = !!s[k];
  if ('leaderMode' in s) room.settings.leaderMode = s.leaderMode === 'random' ? 'random' : 'seq';
  if ('clericTiming' in s) room.settings.clericTiming = s.clericTiming === 'propose' ? 'propose' : 'start';
  if ('lancelot' in s) room.settings.lancelot = [0, 1, 2, 3].includes(+s.lancelot) ? +s.lancelot : 0;
  if ('assassinSecs' in s) room.settings.assassinSecs = Math.max(0, Math.min(900, parseInt(s.assassinSecs) || 0));
  if ('recruitSecs' in s) room.settings.recruitSecs = Math.max(0, Math.min(900, parseInt(s.recruitSecs) || 0));
  if ('ladySecs' in s) room.settings.ladySecs = Math.max(0, Math.min(900, parseInt(s.ladySecs) || 0));
  if ('voteSecs' in s) room.settings.voteSecs = Math.max(0, Math.min(900, parseInt(s.voteSecs) || 0));
  if ('plotSecs' in s) room.settings.plotSecs = Math.max(0, Math.min(900, parseInt(s.plotSecs) || 0));
  if ('teamSizes' in s) room.settings.teamSizes = Array.isArray(s.teamSizes) && s.teamSizes.length === 5 ? s.teamSizes.map((x) => Math.max(1, Math.min(30, parseInt(x) || 1))) : null;
  if ('speechSecs' in s) room.settings.speechSecs = Math.max(15, Math.min(600, parseInt(s.speechSecs) || 90));
}

function finishVote(room, auto = false) {
  const g = room.game;
  clearPhaseTimer(room); g.voteEndsAt = null;
  g.leadStolenThisVote = false;
  const approves = Object.values(g.votes).filter(Boolean).length;
  const ok = approves * 2 > room.players.length;
  const rec = { type: 'vote', quest: g.quest, attempt: g.rejects + 1, leader: room.players[g.leaderIdx].id, team: g.team, votes: { ...g.votes }, ok, excalibur: g.excalibur, ...(auto ? { auto: true } : {}) };
  g.history.push(rec); event(room, rec);
  clearSpeech(room);
  if (ok) {
    const kh = hasPlotHolders(room, 'king_returns');
    if (kh.length) { g.plotWaitHolders = kh; g.phase = 'plot_vote'; armPlotTimer(room); return; }
    nextAfterVotePass(room);
  } else {
    g.rejects++;
    if (g.rejects >= 5) return endGame(room, 'evil', '连续 5 次组队被否决，坏人获胜');
    nextLeader(room); enterPropose(room, false);
  }
}

function finishQuest(room, excal) {
  const g = room.game;
  const activeIds = g.team.filter((id) => id !== g.trapperDiscarded);
  const cards = activeIds.map((id) => g.questCards[id]);
  const rawFails = cards.filter((c) => c === 'F' || c === 'EF' || c === 'RF').length;
  const magics = cards.filter((c) => c === 'M').length;
  const msgGood = cards.filter((c) => c === 'GS').length;
  const msgEvil = cards.filter((c) => c === 'EF').length;
  const rogueGood = cards.filter((c) => c === 'RS').length;
  const rogueEvil = cards.filter((c) => c === 'RF').length;
  g.msgGoodTotal = (g.msgGoodTotal || 0) + msgGood;
  g.msgEvilTotal = (g.msgEvilTotal || 0) + msgEvil;
  if (rogueGood > 0) (g.rogueGoodQuests = g.rogueGoodQuests || []).push(g.quest);
  if (rogueEvil > 0) (g.rogueEvilQuests = g.rogueEvilQuests || []).push(g.quest);

  let fails = rawFails;
  let msgAdjust = 0;
  // 第 5 轮任务（quest === 4）：信使增援（好信件 >= 3 减 1 失败；坏信件 >= 2 加 1 失败；两边都达标抵消）
  if (g.quest === 4 && room.settings.messengers) {
    const gb = g.msgGoodTotal >= 3 ? 1 : 0;
    const eb = g.msgEvilTotal >= 2 ? 1 : 0;
    msgAdjust = eb - gb;
    fails = Math.max(0, fails + msgAdjust);
  }

  const need = g.quest === 3 && room.players.length >= 7 ? 2 : 1;
  let success = fails < need;
  if (magics % 2 === 1) success = !success; // 魔法牌反转结果（两张互相抵消）
  g.results.push({ success, fails, magics, msgGood, msgEvil, rogueGood, rogueEvil });
  g.lastQuestTeam = [...g.team];
  const rec = {
    type: 'quest', quest: g.quest, team: g.team, fails, rawFails, magics, msgGood, msgEvil, msgAdjust,
    rogueGood, rogueEvil, watchTarget: g.watchTarget || null, trapperExcluded: g.trapperDiscarded || null,
    faceup: g.faceupPlayer ? { id: g.faceupPlayer, card: g.faceupCard } : null,
    success, need, excal: excal || null,
  };
  g.history.push(rec); event(room, rec);
  const wins = g.results.filter((r) => r.success).length, losses = g.results.length - wins;
  // 游侠个人单独获胜（优先判，且跳过刺杀）
  const gr = room.players.find((p) => room.roles[p.id] === 'good_rogue');
  const er = room.players.find((p) => room.roles[p.id] === 'evil_rogue');
  if (wins >= 3 && gr && rogueGood > 0 && (g.rogueGoodQuests || []).length >= 2) {
    return endGame(room, 'good', `正义游侠（${gr.name}）在第 3 次任务成功时达成个人条件，独自获胜！（跳过刺杀）`, { soloWinner: gr.id });
  }
  if (losses >= 3 && er && rogueEvil > 0 && (g.rogueEvilQuests || []).length >= 2) {
    return endGame(room, 'evil', `邪恶游侠（${er.name}）在第 3 次任务失败时达成个人条件，独自获胜！`, { soloWinner: er.id });
  }
  // 暴露者：第二次任务失败后公开身份
  if (!success && losses === 2) for (const p of room.players) if (room.roles[p.id] === 'revealer' && !g.revealed.includes(p.id)) g.revealed.push(p.id);
  if (losses >= 3) return endGame(room, 'evil', '3 次任务失败，坏人获胜');
  if (wins >= 3) {
    clearSpeech(room);
    const ut = room.players.find((p) => room.roles[p.id] === 'untrustworthy');
    if (ut) { enterRecruit(room); return; }
    enterAssassin(room); return;
  }
  // 湖中仙女：第 2、3、4 轮任务结束后使用
  if (room.settings.lady && g.quest >= 1 && g.quest <= 3) { enterLady(room); return; }
  g.quest++; nextLeader(room); enterPropose(room, true);
}

function enterLady(room) {
  const g = room.game;
  clearSpeech(room); clearPhaseTimer(room);
  g.phase = 'lady';
  const ls = room.settings.ladySecs ?? 60; g.ladySecs = ls; g.ladyEndsAt = ls ? Date.now() + ls * 1000 : null;
  armPhaseTimer(room);
}
function doLadyCheck(room, pid, t, auto = false) {
  const g = room.game;
  clearPhaseTimer(room); g.ladyEndsAt = null;
  (g.ladyResults[pid] = g.ladyResults[pid] || []).push({ id: t.id, evil: loyaltyShown(room, t.id), quest: g.quest });
  const rec = { type: 'lady', quest: g.quest, holder: pid, target: t.id, ...(auto ? { auto: true } : {}) };
  g.ladyLog.push(rec); g.history.push(rec); event(room, rec);
  g.ladyHolder = t.id; g.ladyUsed.push(t.id);
  g.quest++; nextLeader(room); enterPropose(room, true);
}

function enterRecruit(room) {
  const g = room.game;
  clearPhaseTimer(room);
  const a = room.players.find((p) => room.roles[p.id] === 'assassin');
  const evils = room.players.filter((p) => evilNow(room, p.id));
  g.recruitId = a ? a.id : (g.recruitAssassinId || (evils[0] && evils[0].id) || null);
  g.phase = 'recruit';
  const rs = room.settings.recruitSecs ?? 60; g.recruitSecs = rs; g.recruitEndsAt = rs ? Date.now() + rs * 1000 : null;
  if (!g.recruitId) enterAssassin(room);
  else armPhaseTimer(room);
}

function enterAssassin(room) {
  const g = room.game;
  clearPhaseTimer(room);
  g.phase = 'assassin'; g.evilSuggest = {};
  if (g.recruited) {
    g.assassinId = g.recruited;
    g.assassinRandom = false;
  } else {
    const a = room.players.find((p) => room.roles[p.id] === 'assassin' && evilNow(room, p.id));
    const evils = room.players.filter((p) => evilNow(room, p.id));
    g.assassinId = a ? a.id : evils.length ? evils[crypto.randomInt(evils.length)].id : null; // 没有刺客：随机一名坏人来刺
    g.assassinRandom = !a;
  }
  const as = room.settings.assassinSecs ?? 120; g.assassinSecs = as; g.assassinEndsAt = as ? Date.now() + as * 1000 : null;
  if (!g.assassinId) endGame(room, 'good', '场上没有坏人可以刺杀，好人获胜');
  else armPhaseTimer(room);
}
function doAssassinate(room, id, ws, msg = {}) {
  const g = room.game;
  const prefix = (msg.auto ? '超时随机：' : '') + (g.earlyAssassin ? '刺客提前开刺 · ' : '');
  if (msg.mode === 'messengers' && room.settings.messengers) {
    const ids = [...new Set(Array.isArray(msg.ids) ? msg.ids : [])].map((x) => room.players.find((p) => p.id === x)).filter(Boolean);
    if (ids.length !== 2 || ids.some((t) => evilNow(room, t.id))) return err(ws, '请选两名好人阵营的玩家作为双信使目标');
    g.assassinTargets = ids.map((t) => t.id);
    g.assassinTarget = ids[0].id;
    const hitBoth = ids.every((t) => ['junior_messenger', 'senior_messenger'].includes(room.roles[t.id]));
    const whoLabel = `${ids[0].name} 与 ${ids[1].name}`;
    if (hitBoth) endGame(room, 'evil', `${prefix}刺客改刺双信使并猜中（${whoLabel}），坏人翻盘`);
    else endGame(room, 'good', `${prefix}刺客改刺双信使（${whoLabel}），没猜中两人，好人获胜`);
    return;
  }
  const target = room.players.find((p) => p.id === id);
  if (!target || evilNow(room, target.id)) return err(ws, '请选一个好人阵营的玩家');
  g.assassinTarget = target.id;
  const killer = g.recruited ? '被招募的不可信仆人' : '刺客';
  if (room.roles[target.id] === 'merlin') endGame(room, 'evil', `${prefix}${killer}刺中了梅林（${target.name}），坏人翻盘`);
  else endGame(room, 'good', `${prefix}${killer}刺了 ${target.name}，没刺中梅林，好人获胜`);
}

// ---------- 上帝模式 ----------
function godAction(room, msg, ws) {
  const g = room.game; const a = msg.a;
  const p = msg.id && room.players.find((x) => x.id === msg.id);
  if (a === 'kick' && p) {
    if (g) return err(ws, '游戏进行中不能移出玩家（会打乱人数），可以先回大厅');
    room.players = room.players.filter((x) => x !== p);
    if (room.hostId === p.id && room.players[0]) room.hostId = room.players[0].id;
  } else if (a === 'host' && p) room.hostId = p.id;
  else if (a === 'addBots') {
    if (g && g.phase !== 'end') return err(ws, '游戏进行中不能加人');
    const want = Math.max(1, Math.min(20, parseInt(msg.n) || 5));
    let k = 1;
    while (room.players.length < want) {
      while (room.players.some((x) => x.name === '机器人' + k)) k++;
      room.players.push({ id: crypto.randomUUID().slice(0, 8), token: 'bot-' + crypto.randomUUID(), name: '机器人' + k, avatar: AVATARS[crypto.randomInt(AVATARS.length)], bot: true });
    }
    if (!room.hostId) room.hostId = room.players[0].id;
  } else if (a === 'removeBots') {
    if (g && g.phase !== 'end') return err(ws, '游戏进行中不能移出玩家');
    room.players = room.players.filter((x) => !x.bot);
    if (!room.players.some((x) => x.id === room.hostId)) room.hostId = room.players[0] && room.players[0].id;
  } else if (a === 'viewAs') { ws._viewAs = p ? p.id : null; }
  else if (a === 'as') { // 以某个玩家的身份操作
    const id = ws._viewAs; if (!id) return err(ws, '先选择要代入的玩家');
    if (!msg.msg || ['create', 'join', 'god', 'g'].includes(msg.msg.t)) return;
    return handle(room, id, msg.msg, ws);
  }
  else if (a === 'lobby') { clearSpeech(room); clearPhaseTimer(room); room.game = null; room.roles = {}; }
  else if (a === 'start') { const e = startGame(room); if (e) return err(ws, e); }
  else if (a === 'settings') applySettings(room, msg.settings || {});
  else if (a === 'seat') { if (!swapSeats(room, msg.a, msg.b)) return err(ws, '此时不能调换这两个座位'); }
  else if (!g) return err(ws, '游戏还没开始');
  else if (a === 'leader' && p) { g.leaderIdx = room.players.indexOf(p); if (g.phase === 'vote') { clearPhaseTimer(room); g.voteEndsAt = null; g.phase = 'propose'; g.votes = {}; } clearSpeech(room); }
  else if (a === 'role' && p && ROLE_NAME[msg.role]) room.roles[p.id] = msg.role;
  else if (a === 'rejects') g.rejects = Math.max(0, Math.min(4, parseInt(msg.n) || 0));
  else if (a === 'resetRound') { g.questCards = {}; clearSpeech(room); clearPhaseTimer(room); g.voteEndsAt = null; enterPropose(room, false); }
  else if (a === 'undoQuest') {
    if (!g.results.length) return err(ws, '还没有任务结果');
    g.results.pop(); g.quest = g.results.length;
    const i = g.history.map((h) => h.type).lastIndexOf('quest'); if (i >= 0) g.history.splice(i, 1);
    const prevQ = [...g.history].reverse().find((h) => h.type === 'quest'); g.lastQuestTeam = prevQ ? [...prevQ.team] : [];
    g.questCards = {}; delete g.winner; delete g.reason; delete g.assassinTarget;
    clearPhaseTimer(room); g.voteEndsAt = null; g.ladyEndsAt = null; g.recruitEndsAt = null; g.assassinEndsAt = null;
    g.phase = 'propose'; g.team = []; g.votes = {};
  } else if (a === 'setResult') {
    const r = g.results[msg.i]; if (!r) return;
    r.success = !!msg.success;
  } else if (a === 'forceVote') { // 帮掉线的人补票
    if (g.phase !== 'vote') return;
    for (const x of room.players) if (g.votes[x.id] === undefined) g.votes[x.id] = !!msg.approve;
    finishVote(room);
  } else if (a === 'forceQuest') {
    if (g.phase !== 'quest') return;
    for (const id of g.team) if (g.questCards[id] === undefined) g.questCards[id] = allowedCards(room, id)[0];
    if (g.excalibur) g.phase = 'excalibur'; else nextAfterQuestCards(room);
  } else if (a === 'skipPhase') { // 跳过特殊阶段
    if (g.phase === 'excalibur') { g._pendingExcal = { holder: g.excalibur, target: null }; nextAfterQuestCards(room); }
    else if (g.phase === 'lady') { clearPhaseTimer(room); g.ladyEndsAt = null; g.quest++; nextLeader(room); enterPropose(room, true); }
    else if (g.phase === 'watch') enterPreQuestOrQuest(room);
    else if (g.phase === 'trapper') { g.trapperDiscarded = g.team[0]; finishQuest(room, g._pendingExcal || null); }
    else if (g.phase === 'plot_deal') { g.plotPending = []; g.plotAction = null; g.plotEndsAt = null; clearPhaseTimer(room); g.phase = 'propose'; }
    else if (g.phase === 'plot_vote') { g.plotWaitHolders = []; g.plotEndsAt = null; clearPhaseTimer(room); nextAfterVotePass(room); }
    else if (g.phase === 'plot_prequest') { g.plotWaitHolders = []; g.plotEndsAt = null; clearPhaseTimer(room); g.phase = 'quest'; }
    else if (g.phase === 'plot_ambush') { g.plotWaitHolders = []; g.plotEndsAt = null; clearPhaseTimer(room); if (room.settings.trapper) g.phase = 'trapper'; else finishQuest(room, g._pendingExcal || null); }
    else if (g.phase === 'recruit') enterAssassin(room);
  } else if (a === 'swapLancelot') { g.lancelotSwapped = !g.lancelotSwapped; }
  else if (a === 'toAssassin') { clearSpeech(room); enterAssassin(room); }
  else if (a === 'end') endGame(room, msg.winner === 'good' ? 'good' : 'evil', '上帝裁定结束');
  else if (a === 'speechSkip') nextSpeaker(room);
  else if (a === 'speechAdd') { if (g.speech && g.speech.endsAt) { g.speech.endsAt += 30e3; armSpeechTimer(room); } }
  else return;
  broadcast(room);
}

// ---------- WebSocket ----------
const wss = new WebSocketServer({ server });
const godFails = new Map(); // ip -> 连续输错次数
wss.on('connection', (ws, req) => {
  ws._ip = String(req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',')[0].trim();
  ws._missed = 0;
  ws.on('pong', () => { ws._missed = 0; });
  let room = null, pid = null;
  // 启动后不久第一次有人连进来时，先拉最新快照再处理消息（每条连接内保持顺序）
  ws.on('message', (raw) => {
    ws._missed = 0;
    let msg; try { msg = JSON.parse(raw); } catch { return; }
    if (msg && msg.t === 'ping') { if (ws.readyState === 1) ws.send('{"t":"pong"}'); return; }
    ws._q = (ws._q || Promise.resolve()).then(() => (state.needRefresh() ? refreshRooms() : null)).then(() => onMsg(msg)).catch((e) => console.log('msg error', e));
  });
  const onMsg = async (msg) => {
    if (!msg || typeof msg !== 'object') return;
    if (msg.t === 'create' || msg.t === 'join') {
      let name = noEmail(msg.name).slice(0, 12);
      const token = String(msg.token || '').slice(0, 64);
      let avatar = validAvatar(msg.avatar) ? msg.avatar : AVATARS[crypto.randomInt(AVATARS.length)];
      // 登录了账号：昵称、头像以服务器从 Supabase 读到的资料为准（客户端改不了别人的用户名）
      let acct = null;
      if (msg.auth && accounts.enabled()) {
        acct = await accounts.lookup(msg.auth);
        if (ws.readyState !== 1) return;
        if (!acct) return err(ws, '登录已过期，请重新登录（或者先退出登录，以游客身份加入）');
        name = (noEmail(acct.display_name) || name).slice(0, 12); avatar = profileAvatar(acct) || avatar;
      }
      if (ws.readyState !== 1) return;
      if (!name || !token) return err(ws, EMAIL_RE.test(String(msg.name || '')) ? '昵称里不能写邮箱，换一个吧' : '请输入昵称');
      if (msg.t === 'create') {
        room = { code: newCode(), players: [], roles: {}, game: null, gods: new Set(), watchers: new Set(), settings: { ...DEFAULT_SETTINGS }, touched: Date.now() };
        rooms.set(room.code, room);
      } else {
        room = rooms.get(String(msg.code || '').trim());
        if (!room) return err(ws, '房间不存在（服务器可能重启过，请重新建房）');
      }
      // 找回自己的位置：同一设备（token）> 同一账号（换手机也行）> 同昵称的游客座位
      let p = room.players.find((x) => x.token === token) || (acct && room.players.find((x) => x.userId === acct.id));
      if (p && p.userId && (!acct || p.userId !== acct.id)) p = null; // 账号的座位只有本人能回
      if (!p) {
        const same = room.players.find((x) => x.name === name);
        if (same) {
          if (same.userId) return err(ws, `房间里已经有一位「${name}」，请换个昵称`);
          if (acct && !room.game) return err(ws, `房间里已经有人叫「${name}」，去「我的资料」里换个昵称再进`);
          // 换手机/清了缓存：房间号 + 原来的昵称就能接回自己的位置；原玩家还在线时不允许（防冒名顶替）
          if (same.ws && same.ws.readyState === 1) return err(ws, `「${name}」正在线上。如果是你本人掉线了，请等几秒再试；否则请换个昵称`);
          same.token = token; p = same;
        } else {
          if (room.game) return err(ws, '游戏已开始，不能中途加入。如果你是掉线的玩家，请填写原来的昵称');
          p = { id: crypto.randomUUID().slice(0, 8), token, name, avatar };
          room.players.push(p);
        }
      }
      p.token = token;
      if (acct) Object.assign(p, { userId: acct.id, username: acct.username, ...(room.game ? {} : { name }), avatar }); // 对局中途不改名，免得别人认不出
      if (p.ws && p.ws !== ws) try { p.ws.send(JSON.stringify({ t: 'kicked', m: '你的账号在别的设备上登录了' })); p.ws.close(); } catch {}
      p.ws = ws; pid = p.id;
      if (!room.hostId || !room.players.some((x) => x.id === room.hostId)) room.hostId = p.id;
      ws.send(JSON.stringify({ t: 'joined', code: room.code }));
      return broadcast(room);
    }
    if (msg.t === 'refreshProfile') { // 在房间里改了资料（昵称/头像）后，让服务器重新读一次
      const me = room && room.players.find((x) => x.id === pid);
      if (!me || !me.userId || !accounts.enabled()) return;
      const acct = await accounts.lookup(msg.auth);
      if (ws.readyState !== 1) return;
      if (!acct || acct.id !== me.userId) return err(ws, '登录已过期，请重新登录');
      const name = (noEmail(acct.display_name) || me.name).slice(0, 12);
      if (!room.game && name !== me.name) {
        if (room.players.some((x) => x !== me && x.name === name)) err(ws, `房间里已经有人叫「${name}」，昵称暂时没换`);
        else me.name = name;
      }
      me.username = acct.username; me.avatar = profileAvatar(acct) || me.avatar;
      return broadcast(room);
    }
    if (msg.t === 'watch') {
      const r = rooms.get(String(msg.code || '').trim());
      if (!r) return err(ws, '房间不存在');
      if (room && room !== r) { room.watchers.delete(ws); room.gods.delete(ws); }
      room = r; room.watchers.add(ws);
      ws._wname = noEmail(msg.name).slice(0, 12) || null; // 有名字 = 观众席；没名字 = 投屏大屏
      return broadcast(room);
    }
    if (msg.t === 'god') {
      if (!GOD_PASSWORD) return err(ws, '服务器没有开启上帝模式（未设置 GOD_PASSWORD）');
      const r = rooms.get(String(msg.code || '').trim());
      if (!r) return err(ws, '房间不存在');
      const h = (x) => crypto.createHash('sha256').update(String(x)).digest('hex');
      const ip = ws._ip, f = godFails.get(ip) || { n: 0, until: 0 };
      if (f.until > Date.now()) return err(ws, `密码错误次数太多，请 ${Math.ceil((f.until - Date.now()) / 60000)} 分钟后再试`);
      if (!pinOk(h(msg.password), h(GOD_PASSWORD))) {
        f.n++; if (f.n >= 5) { f.n = 0; f.until = Date.now() + 10 * 60e3; }
        godFails.set(ip, f); return err(ws, '密码错误');
      }
      godFails.delete(ip);
      if (room && room !== r) room.gods.delete(ws);
      room = r; room.gods.add(ws); ws._god = true; ws._pid = pid;
      ws.send(JSON.stringify({ t: 'godOk', code: r.code }));
      return broadcast(room);
    }
    if (!room) return err(ws, '你不在房间里');
    room.touched = Date.now();
    if (msg.t === 'g') return ws._god ? godAction(room, msg, ws) : err(ws, '没有上帝权限');
    if (msg.t === 'throw') { // 扔鸡蛋：玩家和有名字的观众都能扔，所有人都会看到动画
      const isP = room.players.some((p) => p.id === pid);
      if (!isP && !ws._wname) return;
      const to = String(msg.to || ''), item = String(msg.item || '');
      if (!THROW_ITEMS.includes(item) || !room.players.some((p) => p.id === to)) return;
      const now = Date.now(); if (now - (ws._lastThrow || 0) < 1500) return; ws._lastThrow = now;
      const out = JSON.stringify({ t: 'throw', from: isP ? pid : null, fromName: isP ? null : ws._wname, to, item, id: crypto.randomUUID() });
      for (const p of room.players) if (p.ws && p.ws.readyState === 1) p.ws.send(out);
      for (const w of [...room.watchers, ...room.gods]) if (w.readyState === 1) w.send(out);
      return;
    }
    if (room.watchers.has(ws) && !ws._wname && ['speechStart', 'speechNext', 'speechGo', 'speechStop'].includes(msg.t)) {
      if (handleSpeech(room, msg, null, true)) broadcast(room);
      return;
    }
    if (!room.players.some((p) => p.id === pid)) return err(ws, '你不在房间里');
    handle(room, pid, msg, ws);
  };
  ws.on('close', () => {
    if (!room) return;
    room.gods.delete(ws); room.watchers.delete(ws);
    const p = room.players.find((x) => x.id === pid);
    if (p && p.ws === ws) p.ws = null;
    broadcast(room);
  });
});

// 6 小时没人动的房间清掉
setInterval(() => { const t = Date.now(); for (const [c, r] of rooms) if (t - r.touched > 6 * 3600e3) { clearTimeout(r.speechTimer); clearPhaseTimer(r); rooms.delete(c); state.schedule(rooms); } }, 600e3);
// 心跳，防止云平台断开空闲连接（连续 3 个周期无任何 pong 或消息才判死，避免手机切后台几秒被误杀）
setInterval(() => wss.clients.forEach((c) => {
  if (c.readyState !== 1) return;
  c._missed = (c._missed || 0) + 1;
  if (c._missed >= 3) return c.terminate();
  c.ping();
}), 20e3);

// ---------- 对局续存：启动时读回快照 ----------
function restoreRoom(r) {
  const room = { ...r, gods: new Set(), watchers: new Set(), players: r.players.map((p) => ({ ...p, ws: null })) };
  if (room.game && room.game.speech && room.game.speech.endsAt) armSpeechTimer(room);
  if (room.game && ['vote', 'lady', 'recruit', 'assassin', 'plot_deal', 'plot_vote', 'plot_prequest', 'plot_ambush'].includes(room.game.phase)) armPhaseTimer(room);
  return room;
}
function applySnapshot(arr, onlyIdle) {
  let n = 0;
  for (const r of arr || []) {
    const cur = rooms.get(r.code);
    if (onlyIdle && cur && (cur.players.some((p) => p.ws) || cur.watchers.size || cur.gods.size)) continue; // 本进程里已经有人在用的房间以本进程为准
    if (cur) { clearTimeout(cur.speechTimer); clearPhaseTimer(cur); }
    try { rooms.set(r.code, restoreRoom(r)); n++; } catch (e) { console.log('state: 恢复房间失败', r.code, e.message); }
  }
  return n;
}
let refreshP = null;
function refreshRooms() {
  return (refreshP ||= state.fetchSnapshot().then((arr) => { const n = applySnapshot(arr, true); state.markRefreshed(); if (n) console.log(`state: 补拉快照，更新 ${n} 个房间`); }).catch(() => state.markRefreshed()));
}
const loadState = () => state.fetchSnapshot().then((arr) => console.log(`state: 恢复 ${applySnapshot(arr, false)} 个房间${state.remote ? '（GitHub）' : ''}`)).catch(() => {});
let stopping = false;
process.on('SIGTERM', () => { if (stopping) return; stopping = true; console.log('state: 收到 SIGTERM，保存快照'); state.flush(rooms).finally(() => process.exit(0)); setTimeout(() => process.exit(0), 8000); });
Promise.all([records.load(), loadState()]).finally(() => server.listen(PORT, HOST, () => console.log(`Avalon on http://${HOST || 'localhost'}:${PORT}  god=${GOD_PASSWORD ? 'on' : 'off'}  records=${records.enabled() ? 'github' : 'local'}`)));
