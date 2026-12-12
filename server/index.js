'use strict';

const path = require('path');
const http = require('http');
const os = require('os');
const express = require('express');
const { Server } = require('socket.io');
const store = require('./store');

const PORT = Number(process.env.PORT) || 3000;

function lanAddresses() {
  const result = [];
  for (const list of Object.values(os.networkInterfaces())) {
    for (const item of list || []) {
      if (item.family === 'IPv4' && !item.internal && item.address.startsWith('192.168.')) {
        result.push(item.address);
      }
    }
  }
  return result;
}

const app = express();
app.use(express.static(path.join(__dirname, '..', 'public')));
app.get('/api/health', (req, res) => {
  res.json({
    ok: true,
    online: io.engine.clientsCount,
    waiting: waiting.length,
    matches: rooms.size,
  });
});

const server = http.createServer(app);
const io = new Server(server, { cors: { origin: '*' } });

/** @type {{socketId: string, username: string}[]} */
let waiting = [];
/** @type {Map<string, any>} */
const rooms = new Map();
let roomSeq = 0;

function socketOf(id) {
  return io.sockets.sockets.get(id);
}

function roomOf(socket) {
  if (!socket.data.roomId) return null;
  return rooms.get(socket.data.roomId) || null;
}

function sanitizeStats(stats) {
  const clamp = (v, min, max) => {
    const n = Math.round(Number(v));
    if (!Number.isFinite(n)) return min;
    return Math.min(max, Math.max(min, n));
  };
  const s = stats || {};
  return {
    score: clamp(s.score, 0, 10000000),
    lines: clamp(s.lines, 0, 100000),
    level: clamp(s.level, 1, 999),
  };
}

function emitMatchStart(room) {
  room.players.forEach((player, index) => {
    const socket = socketOf(player.socketId);
    if (!socket) return;
    const rival = room.players[1 - index];
    socket.emit('match_start', {
      roomId: room.id,
      opponent: store.getProfile(rival.username),
      you: store.getProfile(player.username),
    });
  });
}

function cleanQueue() {
  waiting = waiting.filter((entry) => socketOf(entry.socketId));
}

function tryMatch() {
  cleanQueue();
  waiting = waiting.filter((entry) => {
    const socket = socketOf(entry.socketId);
    return socket && !socket.data.roomId;
  });
  while (waiting.length >= 2) {
    const first = waiting.shift();
    const second = waiting.shift();
    const firstSocket = socketOf(first.socketId);
    const secondSocket = socketOf(second.socketId);
    if (!firstSocket || !secondSocket) continue;

    const room = {
      id: `r${++roomSeq}`,
      players: [
        {
          socketId: first.socketId,
          username: first.username,
          stats: { score: 0, lines: 0, level: 1 },
          shield: false,
        },
        {
          socketId: second.socketId,
          username: second.username,
          stats: { score: 0, lines: 0, level: 1 },
          shield: false,
        },
      ],
      finished: false,
      createdAt: Date.now(),
    };

    rooms.set(room.id, room);
    firstSocket.data.roomId = room.id;
    secondSocket.data.roomId = room.id;
    emitMatchStart(room);
    console.log(`[match] ${first.username} vs ${second.username} (${room.id})`);
  }
}

function finishRoom(room, winnerId, loserId, reason) {
  if (!room || room.finished) return;
  const winner = room.players.find((p) => p.socketId === winnerId);
  const loser = room.players.find((p) => p.socketId === loserId);
  if (!winner || !loser) return;

  room.finished = true;
  let result;
  try {
    result = store.recordMatch({
      winner: winner.username,
      loser: loser.username,
      winnerStats: winner.stats,
      loserStats: loser.stats,
    });
  } catch (err) {
    console.error('[match] record failed:', err.message);
    result = null;
  }

  const common = {
    roomId: room.id,
    reason,
    winnerStats: winner.stats,
    loserStats: loser.stats,
  };

  const winnerSocket = socketOf(winner.socketId);
  const loserSocket = socketOf(loser.socketId);

  if (result) {
    winnerSocket?.emit('match_end', {
      ...common,
      youWin: true,
      profile: result.winnerProfile,
      opponentProfile: result.loserProfile,
      expGained: result.winnerGain,
      coinsGained: result.winnerCoins,
      levelUp: result.winnerLevelUp,
    });
    loserSocket?.emit('match_end', {
      ...common,
      youWin: false,
      profile: result.loserProfile,
      opponentProfile: result.winnerProfile,
      expGained: result.loserGain,
      coinsGained: result.loserCoins,
      levelUp: result.loserLevelUp,
    });
  } else {
    winnerSocket?.emit('match_end', { ...common, youWin: true, profile: store.getProfile(winner.username) });
    loserSocket?.emit('match_end', { ...common, youWin: false, profile: store.getProfile(loser.username) });
  }

  for (const player of room.players) {
    const socket = socketOf(player.socketId);
    if (socket) socket.data.roomId = null;
  }
  rooms.delete(room.id);
  io.emit('leaderboard', store.leaderboard());
  console.log(`[match] ${room.id} finished: ${winner.username} beat ${loser.username} (${reason})`);
}

io.on('connection', (socket) => {
  socket.data.username = null;
  socket.data.roomId = null;

  socket.on('login', (payload, ack) => {
    const name = store.normalizeName(payload && payload.username);
    if (!name) {
      ack?.({ ok: false, error: '请输入 1-12 个字符的昵称' });
      return;
    }
    const user = store.getOrCreate(name);
    socket.data.username = user.username;
    ack?.({ ok: true, profile: store.getProfile(user.username), shop: store.BACKGROUNDS, items: store.ITEMS });
    socket.emit('leaderboard', store.leaderboard());
  });

  socket.on('buy_background', (payload, ack) => {
    if (!socket.data.username) {
      ack?.({ ok: false, error: '请先登录' });
      return;
    }
    const result = store.buyBackground(socket.data.username, payload && payload.id);
    ack?.(result);
  });

  socket.on('equip_background', (payload, ack) => {
    if (!socket.data.username) {
      ack?.({ ok: false, error: '请先登录' });
      return;
    }
    const result = store.equipBackground(socket.data.username, payload && payload.id);
    ack?.(result);
  });

  socket.on('spin_wheel', (ack) => {
    const name = socket.data.username;
    if (!name) {
      ack?.({ ok: false, error: '请先登录' });
      return;
    }
    const result = store.spinWheel(name);
    ack?.(result);
    if (result.ok) {
      console.log(`[checkin] ${name} +${result.prize} coins (streak ${result.streak})`);
    }
  });

  socket.on('buy_item', (payload, ack) => {
    if (!socket.data.username) {
      ack?.({ ok: false, error: '请先登录' });
      return;
    }
    const result = store.buyItem(socket.data.username, payload && payload.id);
    ack?.(result);
  });

  socket.on('use_item', (payload, ack) => {
    const name = socket.data.username;
    if (!name) {
      ack?.({ ok: false, error: '请先登录' });
      return;
    }
    const item = store.ITEMS.find((entry) => entry.id === (payload && payload.id));
    if (!item) {
      ack?.({ ok: false, error: '道具不存在' });
      return;
    }
    const room = roomOf(socket);
    const mode = payload && payload.mode;
    if (!room && mode !== 'ai') {
      ack?.({ ok: false, error: '当前不在对局中' });
      return;
    }
    if (room && room.finished) {
      ack?.({ ok: false, error: '对局已结束' });
      return;
    }

    const consumed = store.useItem(name, item.id);
    if (!consumed.ok) {
      ack?.(consumed);
      return;
    }

    let blocked = false;
    if (room) {
      const me = room.players.find((player) => player.socketId === socket.id);
      const rival = room.players.find((player) => player.socketId !== socket.id);
      const rivalSocket = rival && socketOf(rival.socketId);
      if (!me || !rival || !rivalSocket) {
        ack?.(consumed);
        return;
      }
      if (item.effect === 'shield') {
        me.shield = true;
      } else if (rival.shield) {
        rival.shield = false;
        blocked = true;
        socket.emit('shield_block', { self: false });
        rivalSocket.emit('shield_block', { self: true });
      } else {
        rivalSocket.emit('garbage', { lines: item.lines, from: name, item: true });
      }
    }

    ack?.({
      ok: true,
      item,
      effect: item.effect,
      lines: item.lines || 0,
      blocked,
      profile: consumed.profile,
    });
  });

  socket.on('find_match', (ack) => {
    const name = socket.data.username;
    if (!name) {
      ack?.({ ok: false, error: '请先登录' });
      return;
    }
    if (socket.data.roomId) {
      ack?.({ ok: false, error: '你已在对局中' });
      return;
    }
    if (!waiting.some((entry) => entry.socketId === socket.id)) {
      waiting.push({ socketId: socket.id, username: name });
    }
    ack?.({ ok: true });
    tryMatch();
  });

  socket.on('cancel_match', (ack) => {
    waiting = waiting.filter((entry) => entry.socketId !== socket.id);
    ack?.({ ok: true });
  });

  socket.on('attack', (data) => {
    const room = roomOf(socket);
    if (!room || room.finished) return;
    const lines = Math.max(0, Math.min(8, Math.round(Number(data && data.lines) || 0)));
    if (!lines) return;
    const rival = room.players.find((p) => p.socketId !== socket.id);
    const rivalSocket = rival && socketOf(rival.socketId);
    if (!rival || !rivalSocket) return;
    if (rival.shield) {
      rival.shield = false;
      socket.emit('shield_block', { self: false });
      rivalSocket.emit('shield_block', { self: true });
      return;
    }
    rivalSocket.emit('garbage', { lines, from: socket.data.username });
  });

  socket.on('progress', (data) => {
    const room = roomOf(socket);
    if (!room || room.finished) return;
    const player = room.players.find((p) => p.socketId === socket.id);
    if (!player) return;
    player.stats = sanitizeStats(data);
    const rival = room.players.find((p) => p.socketId !== socket.id);
    const rivalSocket = rival && socketOf(rival.socketId);
    rivalSocket?.emit('opp_progress', {
      score: player.stats.score,
      lines: player.stats.lines,
      level: player.stats.level,
    });
  });

  socket.on('board', (data) => {
    const room = roomOf(socket);
    if (!room || room.finished) return;
    const cells = data && data.cells;
    if (typeof cells !== 'string' || cells.length > 1200) return;
    const rival = room.players.find((p) => p.socketId !== socket.id);
    const rivalSocket = rival && socketOf(rival.socketId);
    rivalSocket?.emit('opp_board', { cells });
  });

  socket.on('game_over', (data) => {
    const room = roomOf(socket);
    if (!room || room.finished) return;
    const me = room.players.find((p) => p.socketId === socket.id);
    const rival = room.players.find((p) => p.socketId !== socket.id);
    if (!me || !rival) return;
    me.stats = sanitizeStats(data);
    finishRoom(room, rival.socketId, socket.id, 'topout');
  });

  socket.on('finish_local', (payload, ack) => {
    const name = socket.data.username;
    if (!name) {
      ack?.({ ok: false, error: '请先登录' });
      return;
    }
    if (roomOf(socket)) {
      ack?.({ ok: false, error: '联机对局进行中' });
      return;
    }
    const mode = payload && payload.mode === 'ai' ? 'ai' : 'solo';
    const won = mode === 'ai' && Boolean(payload && payload.won);
    const result = store.recordLocal({
      username: name,
      stats: payload && payload.stats,
      mode,
      won,
    });
    ack?.(result);
    if (result.ok) {
      io.emit('leaderboard', store.leaderboard());
      console.log(`[local] ${name} ${mode} ${won ? 'win' : 'finish'} +${result.expGained}exp`);
    }
  });

  socket.on('leave_match', () => {
    const room = roomOf(socket);
    if (!room || room.finished) return;
    const rival = room.players.find((p) => p.socketId !== socket.id);
    if (!rival) return;
    finishRoom(room, rival.socketId, socket.id, 'surrender');
  });

  socket.on('req_leaderboard', () => {
    socket.emit('leaderboard', store.leaderboard());
  });

  socket.on('disconnect', () => {
    waiting = waiting.filter((entry) => entry.socketId !== socket.id);
    const room = roomOf(socket);
    if (!room || room.finished) return;
    const rival = room.players.find((p) => p.socketId !== socket.id);
    if (!rival) return;
    finishRoom(room, rival.socketId, socket.id, 'opponent_left');
  });
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(`Tetris Arena running at http://localhost:${PORT}`);
  for (const ip of lanAddresses()) {
    console.log(`LAN access: http://${ip}:${PORT}`);
  }
});
