'use strict';

const { io } = require('socket.io-client');
const assert = require('assert');

const URL = process.env.TEST_URL || 'http://localhost:3000';
const suffix = Date.now().toString(36).slice(-4);
const NAME_A = `测试甲${suffix}`.slice(0, 12);
const NAME_B = `测试乙${suffix}`.slice(0, 12);

function once(socket, event, timeout = 5000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      socket.off(event, handler);
      reject(new Error(`等待事件 ${event} 超时`));
    }, timeout);
    const handler = (payload) => {
      clearTimeout(timer);
      resolve(payload);
    };
    socket.once(event, handler);
  });
}

function ack(socket, event, payload) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`事件 ${event} 无响应`)), 5000);
    const done = (response) => {
      clearTimeout(timer);
      resolve(response);
    };
    if (payload === undefined) socket.emit(event, done);
    else socket.emit(event, payload, done);
  });
}

async function connect() {
  const socket = io(URL, { transports: ['websocket'], forceNew: true, reconnection: false });
  await once(socket, 'connect');
  return socket;
}

(async () => {
  const first = await connect();
  const second = await connect();

  try {
    const loginA = await ack(first, 'login', { username: NAME_A });
    const loginB = await ack(second, 'login', { username: NAME_B });
    assert(loginA.ok && loginB.ok, '登录失败');
    assert.strictEqual(loginA.profile.username, NAME_A);
    assert.strictEqual(loginB.profile.username, NAME_B);
    assert(Array.isArray(loginA.shop) && loginA.shop.length >= 3, '未返回商店数据');
    console.log('✓ 登录成功（无密码），商店数据已返回');

    const buyResult = await ack(first, 'buy_background', { id: 'sakura' });
    assert(buyResult.ok, '购买背景失败');
    assert.strictEqual(buyResult.profile.background, 'sakura');
    assert.strictEqual(buyResult.profile.coins, loginA.profile.coins - 200);
    const equipResult = await ack(first, 'equip_background', { id: 'default' });
    assert(equipResult.ok, '切换背景失败');
    assert.strictEqual(equipResult.profile.background, 'default');
    console.log('✓ 商城购买与背景切换正常');

    const startA = once(first, 'match_start');
    const startB = once(second, 'match_start');
    await ack(first, 'find_match');
    await ack(second, 'find_match');
    const [matchA, matchB] = await Promise.all([startA, startB]);
    assert.strictEqual(matchA.opponent.username, NAME_B);
    assert.strictEqual(matchB.opponent.username, NAME_A);
    console.log('✓ 两名玩家匹配成功');

    const garbagePromise = once(second, 'garbage');
    first.emit('attack', { lines: 3 });
    const garbage = await garbagePromise;
    assert.strictEqual(garbage.lines, 3);
    assert.strictEqual(garbage.from, NAME_A);
    console.log('✓ 消行攻击已转发到对手（+3 行）');

    const progressPromise = once(first, 'opp_progress');
    second.emit('progress', { score: 520, lines: 6, level: 2 });
    const progress = await progressPromise;
    assert.strictEqual(progress.score, 520);
    assert.strictEqual(progress.lines, 6);
    console.log('✓ 对手进度同步正常');

    const boardPromise = once(first, 'opp_board');
    const cells = Array.from({ length: 20 }, () => '..........').join('|');
    second.emit('board', { cells });
    const board = await boardPromise;
    assert.strictEqual(board.cells, cells);
    console.log('✓ 对手棋盘快照同步正常');

    const endA = once(first, 'match_end');
    const endB = once(second, 'match_end');
    second.emit('game_over', { score: 1800, lines: 14, level: 2, combo: 2 });
    const [resultA, resultB] = await Promise.all([endA, endB]);

    assert.strictEqual(resultA.youWin, true);
    assert.strictEqual(resultB.youWin, false);
    assert.strictEqual(resultA.profile.wins, loginA.profile.wins + 1);
    assert.strictEqual(resultB.profile.games, loginB.profile.games + 1);
    assert(resultA.expGained > 0, '胜者应获得经验');
    assert(resultB.expGained > 0, '败者应获得经验');
    assert(resultA.coinsGained > 0, '胜者应获得金币');
    assert(resultB.coinsGained > 0, '败者应获得金币');
    assert(resultA.profile.exp > loginA.profile.exp, '胜者经验应增长');
    console.log(
      `✓ 对局结算正常（胜者 +${resultA.expGained} EXP / +${resultA.coinsGained} 金币，败者 +${resultB.expGained} EXP / +${resultB.coinsGained} 金币）`
    );

    const leaderboardPromise = once(first, 'leaderboard');
    first.emit('req_leaderboard');
    const leaderboard = await leaderboardPromise;
    assert(Array.isArray(leaderboard) && leaderboard.length > 0, '排行榜为空');
    console.log(`✓ 排行榜返回 ${leaderboard.length} 名玩家`);

    console.log('\n全部联机测试通过');
  } finally {
    first.disconnect();
    second.disconnect();
  }
})().catch((error) => {
  console.error('测试失败:', error.message);
  process.exitCode = 1;
});
