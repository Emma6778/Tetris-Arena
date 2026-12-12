'use strict';

const fs = require('fs');
const path = require('path');

const DATA_DIR = process.env.TETRIS_DATA_DIR
  ? path.resolve(process.env.TETRIS_DATA_DIR)
  : path.join(__dirname, '..', 'data');
const FILE = path.join(DATA_DIR, 'users.json');

/** @type {Map<string, any>} */
const users = new Map();
let saveTimer = null;

const BACKGROUNDS = [
  { id: 'default', name: '霓虹夜', desc: '默认的赛博霓虹夜色，经典耐看。', price: 0 },
  { id: 'sakura', name: '樱花雨', desc: '粉紫色的春日花瓣，温柔一点。', price: 200 },
  { id: 'aurora', name: '极光', desc: '绿松石色的极地光带，清透冷静。', price: 320 },
  { id: 'ember', name: '熔岩', desc: '炽热的橙红余烬，燃烧斗志。', price: 450 },
  { id: 'ocean', name: '深海', desc: '静谧的蓝色深海，专注沉潜。', price: 600 },
  { id: 'galaxy', name: '星海', desc: '紫罗兰色的星河，浪漫而深邃。', price: 800 },
  { id: 'synthwave', name: '合成波', desc: '复古网格与落日，回到 80 年代。', price: 1000 },
];
const BACKGROUND_MAP = new Map(BACKGROUNDS.map((item) => [item.id, item]));

const ITEMS = [
  {
    id: 'bomb',
    name: '轰炸',
    icon: '炸',
    desc: '立刻在对手棋盘底部塞入 4 行垃圾行。',
    price: 400,
    effect: 'attack',
    lines: 4,
  },
  {
    id: 'heavy',
    name: '重压',
    icon: '压',
    desc: '立刻在对手棋盘底部塞入 6 行垃圾行。',
    price: 650,
    effect: 'attack',
    lines: 6,
  },
  {
    id: 'shield',
    name: '护盾',
    icon: '盾',
    desc: '抵挡对手的下一次攻击，包括道具攻击。',
    price: 500,
    effect: 'shield',
    lines: 0,
  },
];
const ITEM_MAP = new Map(ITEMS.map((item) => [item.id, item]));

function keyOf(name) {
  return String(name).trim().toLowerCase();
}

function load() {
  try {
    const raw = JSON.parse(fs.readFileSync(FILE, 'utf8'));
    for (const user of raw.users || []) {
      if (!user || typeof user.username !== 'string') continue;
      if (typeof user.coins !== 'number') user.coins = 200;
      if (!Array.isArray(user.owned) || user.owned.length === 0) user.owned = ['default'];
      if (!user.background) user.background = 'default';
      if (!user.items || typeof user.items !== 'object') user.items = {};
      users.set(keyOf(user.username), user);
    }
    console.log(`[store] loaded ${users.size} player(s)`);
  } catch (err) {
    if (err.code !== 'ENOENT') console.warn('[store] load failed:', err.message);
  }
}

function flush() {
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    const tmp = `${FILE}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify({ users: [...users.values()] }, null, 2));
    fs.renameSync(tmp, FILE);
  } catch (err) {
    console.error('[store] save failed:', err.message);
  }
}

function scheduleSave() {
  if (saveTimer) return;
  saveTimer = setTimeout(() => {
    saveTimer = null;
    flush();
  }, 200);
}

function normalizeName(raw) {
  if (typeof raw !== 'string') return '';
  return raw
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 12);
}

function levelInfo(exp) {
  let level = 1;
  let base = 0;
  let need = 120;
  while (exp >= base + need) {
    base += need;
    level += 1;
    need = 120 + (level - 1) * 80;
  }
  return {
    level,
    levelExp: Math.max(0, exp - base),
    nextExp: need,
    levelBase: base,
  };
}

const CHECKIN_PRIZES = [100, 200, 300, 500, 800, 1000];
const CHECKIN_WEIGHTS = [30, 25, 18, 12, 9, 6];
const CHECKIN_DAILY_CAP = 1000;

function dayKey(offsetDays) {
  const date = new Date(Date.now() + (offsetDays || 0) * 86400000);
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Shanghai',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date);
}

function checkinInfo(user) {
  const today = dayKey(0);
  return {
    canSpin: user.lastSpinDate !== today,
    lastPrize: user.lastPrize || 0,
    streak: user.checkinStreak || 0,
    dailyCap: CHECKIN_DAILY_CAP,
    today,
  };
}

function itemCounts(user) {
  const counts = {};
  for (const item of ITEMS) {
    counts[item.id] = Math.max(0, Math.round(Number((user.items || {})[item.id]) || 0));
  }
  return counts;
}

function profile(user) {
  const info = levelInfo(user.exp || 0);
  return {
    username: user.username,
    games: user.games || 0,
    wins: user.wins || 0,
    losses: user.losses || 0,
    totalLines: user.totalLines || 0,
    bestScore: user.bestScore || 0,
    exp: user.exp || 0,
    coins: user.coins || 0,
    owned: Array.isArray(user.owned) && user.owned.length ? user.owned : ['default'],
    background: user.background || 'default',
    items: itemCounts(user),
    checkin: checkinInfo(user),
    ...info,
  };
}

function getOrCreate(name) {
  const normalized = normalizeName(name);
  if (!normalized) return null;
  const key = keyOf(normalized);
  let user = users.get(key);
  if (!user) {
    user = {
      username: normalized,
      createdAt: Date.now(),
      games: 0,
      wins: 0,
      losses: 0,
      totalLines: 0,
      bestScore: 0,
      exp: 0,
      coins: 200,
      owned: ['default'],
      background: 'default',
    };
    users.set(key, user);
    scheduleSave();
  }
  return user;
}

function getProfile(name) {
  const user = users.get(keyOf(name));
  return user ? profile(user) : null;
}

function clampNumber(value, min, max) {
  const n = Math.round(Number(value));
  if (!Number.isFinite(n)) return min;
  return Math.min(max, Math.max(min, n));
}

function safeStats(stats) {
  const s = stats || {};
  return {
    score: clampNumber(s.score, 0, 10000000),
    lines: clampNumber(s.lines, 0, 100000),
    level: clampNumber(s.level, 1, 999),
  };
}

function expFor(stats, didWin) {
  const s = safeStats(stats);
  return Math.round(30 + s.lines * 2 + s.score / 60 + (didWin ? 100 : 0));
}

function coinsFor(stats, didWin) {
  const s = safeStats(stats);
  return Math.round(20 + s.lines * 3 + s.score / 80 + (didWin ? 60 : 0));
}

function applyResult(user, stats, didWin, expGain, coinGain) {
  const s = safeStats(stats);
  user.games = (user.games || 0) + 1;
  if (didWin) user.wins = (user.wins || 0) + 1;
  else user.losses = (user.losses || 0) + 1;
  user.totalLines = (user.totalLines || 0) + s.lines;
  user.bestScore = Math.max(user.bestScore || 0, s.score);
  user.exp = (user.exp || 0) + expGain;
  user.coins = (user.coins || 0) + coinGain;
}

function recordMatch({ winner, loser, winnerStats, loserStats }) {
  const winnerUser = getOrCreate(winner);
  const loserUser = getOrCreate(loser);
  if (!winnerUser || !loserUser) throw new Error('invalid players');

  const winnerBefore = levelInfo(winnerUser.exp || 0).level;
  const loserBefore = levelInfo(loserUser.exp || 0).level;

  const winnerGain = expFor(winnerStats, true);
  const loserGain = expFor(loserStats, false);
  const winnerCoins = coinsFor(winnerStats, true);
  const loserCoins = coinsFor(loserStats, false);

  applyResult(winnerUser, winnerStats, true, winnerGain, winnerCoins);
  applyResult(loserUser, loserStats, false, loserGain, loserCoins);
  scheduleSave();

  return {
    winnerProfile: profile(winnerUser),
    loserProfile: profile(loserUser),
    winnerGain,
    loserGain,
    winnerCoins,
    loserCoins,
    winnerLevelUp: levelInfo(winnerUser.exp).level > winnerBefore,
    loserLevelUp: levelInfo(loserUser.exp).level > loserBefore,
  };
}

function recordLocal({ username, stats, mode, won }) {
  const user = users.get(keyOf(username));
  if (!user) return { ok: false, error: '玩家不存在' };
  const before = levelInfo(user.exp || 0).level;
  const s = safeStats(stats);
  const didWin = mode === 'ai' && Boolean(won);
  const expGain = expFor(s, didWin);
  const coinGain = coinsFor(s, didWin);

  user.games = (user.games || 0) + 1;
  if (mode === 'ai') {
    if (didWin) user.wins = (user.wins || 0) + 1;
    else user.losses = (user.losses || 0) + 1;
  }
  user.totalLines = (user.totalLines || 0) + s.lines;
  user.bestScore = Math.max(user.bestScore || 0, s.score);
  user.exp = (user.exp || 0) + expGain;
  user.coins = (user.coins || 0) + coinGain;
  scheduleSave();

  return {
    ok: true,
    mode,
    won: didWin,
    profile: profile(user),
    expGained: expGain,
    coinsGained: coinGain,
    levelUp: levelInfo(user.exp).level > before,
  };
}

function buyBackground(username, id) {
  const user = users.get(keyOf(username));
  if (!user) return { ok: false, error: '玩家不存在' };
  const item = BACKGROUND_MAP.get(id);
  if (!item) return { ok: false, error: '背景不存在' };
  if (!Array.isArray(user.owned)) user.owned = ['default'];
  if (user.owned.includes(id)) return { ok: false, error: '已经拥有该背景' };
  if ((user.coins || 0) < item.price) return { ok: false, error: '金币不足' };

  user.coins = (user.coins || 0) - item.price;
  user.owned.push(id);
  user.background = id;
  scheduleSave();
  return { ok: true, profile: profile(user), purchased: item };
}

function equipBackground(username, id) {
  const user = users.get(keyOf(username));
  if (!user) return { ok: false, error: '玩家不存在' };
  if (!Array.isArray(user.owned)) user.owned = ['default'];
  if (!user.owned.includes(id)) return { ok: false, error: '还没有拥有这个背景' };
  user.background = id;
  scheduleSave();
  return { ok: true, profile: profile(user) };
}

function spinWheel(username) {  const user = users.get(keyOf(username));
  if (!user) return { ok: false, error: '玩家不存在' };
  const today = dayKey(0);
  if (user.lastSpinDate === today) {
    return { ok: false, error: '今天已经签到过了，明天再来' };
  }

  const totalWeight = CHECKIN_WEIGHTS.reduce((sum, weight) => sum + weight, 0);
  let roll = Math.random() * totalWeight;
  let index = CHECKIN_PRIZES.length - 1;
  for (let i = 0; i < CHECKIN_WEIGHTS.length; i += 1) {
    roll -= CHECKIN_WEIGHTS[i];
    if (roll < 0) {
      index = i;
      break;
    }
  }

  const prize = Math.min(CHECKIN_DAILY_CAP, CHECKIN_PRIZES[index]);
  const yesterday = dayKey(-1);
  user.checkinStreak = user.lastSpinDate === yesterday ? (user.checkinStreak || 0) + 1 : 1;
  user.lastSpinDate = today;
  user.lastPrize = prize;
  user.coins = (user.coins || 0) + prize;
  scheduleSave();

  return {
    ok: true,
    prize,
    index,
    streak: user.checkinStreak,
    dailyCap: CHECKIN_DAILY_CAP,
    profile: profile(user),
  };
}

function buyItem(username, id) {
  const user = users.get(keyOf(username));
  if (!user) return { ok: false, error: '玩家不存在' };
  const item = ITEM_MAP.get(id);
  if (!item) return { ok: false, error: '道具不存在' };
  if ((user.coins || 0) < item.price) return { ok: false, error: '金币不足' };
  if (!user.items || typeof user.items !== 'object') user.items = {};
  user.coins = (user.coins || 0) - item.price;
  user.items[id] = (user.items[id] || 0) + 1;
  scheduleSave();
  return { ok: true, profile: profile(user), item };
}

function useItem(username, id) {
  const user = users.get(keyOf(username));
  if (!user) return { ok: false, error: '玩家不存在' };
  const item = ITEM_MAP.get(id);
  if (!item) return { ok: false, error: '道具不存在' };
  if (!user.items || typeof user.items !== 'object') user.items = {};
  if ((user.items[id] || 0) <= 0) return { ok: false, error: '道具数量不足' };
  user.items[id] -= 1;
  scheduleSave();
  return { ok: true, item, profile: profile(user) };
}

function leaderboard(limit = 10) {
  return [...users.values()]
    .map(profile)
    .sort((a, b) => b.exp - a.exp || b.wins - a.wins || b.bestScore - a.bestScore)
    .slice(0, limit);
}

load();

process.on('SIGINT', () => {
  flush();
  process.exit(0);
});
process.on('SIGTERM', () => {
  flush();
  process.exit(0);
});

module.exports = {
  normalizeName,
  getOrCreate,
  getProfile,
  recordMatch,
  recordLocal,
  leaderboard,
  levelInfo,
  buyBackground,
  equipBackground,
  buyItem,
  useItem,
  spinWheel,
  ITEMS,
  CHECKIN_PRIZES,
  CHECKIN_DAILY_CAP,
  BACKGROUNDS,
  flush,
};
