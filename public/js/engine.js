(function () {
  'use strict';

  const COLS = 10;
  const ROWS = 20;
  const BUFFER = 2;
  const TOTAL = ROWS + BUFFER;
  const LOCK_DELAY = 480;
  const MAX_LOCK_RESETS = 15;
  const DAS_DELAY = 150;
  const ARR = 45;
  const TYPES = ['I', 'J', 'L', 'O', 'S', 'T', 'Z'];
  const DEFAULT_KEYMAP = {
    left: 'ArrowLeft',
    right: 'ArrowRight',
    softDrop: 'ArrowDown',
    rotateCW: 'ArrowUp',
    rotateCCW: 'KeyZ',
    hardDrop: 'Space',
    hold: 'KeyC',
  };

  const SHAPES = {
    I: [
      [0, 0, 0, 0],
      [1, 1, 1, 1],
      [0, 0, 0, 0],
      [0, 0, 0, 0],
    ],
    J: [
      [1, 0, 0],
      [1, 1, 1],
      [0, 0, 0],
    ],
    L: [
      [0, 0, 1],
      [1, 1, 1],
      [0, 0, 0],
    ],
    O: [
      [1, 1],
      [1, 1],
    ],
    S: [
      [0, 1, 1],
      [1, 1, 0],
      [0, 0, 0],
    ],
    T: [
      [0, 1, 0],
      [1, 1, 1],
      [0, 0, 0],
    ],
    Z: [
      [1, 1, 0],
      [0, 1, 1],
      [0, 0, 0],
    ],
  };

  const THEMES = {
    default: {
      I: ['#7df9ff', '#0e7490'],
      J: ['#9bb8ff', '#1d4ed8'],
      L: ['#ffc38a', '#c2410c'],
      O: ['#ffe680', '#ca8a04'],
      S: ['#8ef5b0', '#15803d'],
      T: ['#d3a8ff', '#7e22ce'],
      Z: ['#ff9c9c', '#b91c1c'],
      G: ['#a8b3cf', '#3f4a63'],
    },
    sakura: {
      I: ['#ffc7e0', '#b0306a'],
      J: ['#d8c4ff', '#6a4bc4'],
      L: ['#ffd9b8', '#c96a2c'],
      O: ['#fff2b0', '#c9a227'],
      S: ['#c8f5d4', '#2f9e5f'],
      T: ['#ffb8ce', '#c23b5a'],
      Z: ['#f3b8ff', '#8e44ad'],
      G: ['#e5b8c8', '#7a4a5c'],
    },
    aurora: {
      I: ['#a8f7ff', '#0f6f8c'],
      J: ['#b8c8ff', '#3949ab'],
      L: ['#baffd2', '#1a8f5f'],
      O: ['#fff3b0', '#b08a1a'],
      S: ['#9ff5e0', '#0f8a7a'],
      T: ['#d9b8ff', '#6f3bbf'],
      Z: ['#ffb8e6', '#b02f8a'],
      G: ['#9fb8c8', '#3a4f63'],
    },
    ember: {
      I: ['#ffd7a8', '#c2410c'],
      J: ['#ffb38a', '#9a3412'],
      L: ['#ffc078', '#b45309'],
      O: ['#ffe066', '#a16207'],
      S: ['#ff9e7a', '#b91c1c'],
      T: ['#ffb8b8', '#991b1b'],
      Z: ['#ff8a5c', '#7c2d12'],
      G: ['#c9a08a', '#5a3a2a'],
    },
    ocean: {
      I: ['#9ff0ff', '#0e7490'],
      J: ['#9fc0ff', '#1d4ed8'],
      L: ['#a8e6cf', '#0f766e'],
      O: ['#ffe680', '#a16207'],
      S: ['#8ef5d0', '#047857'],
      T: ['#b8d4ff', '#4338ca'],
      Z: ['#a8b8ff', '#312e81'],
      G: ['#8fa8b8', '#33475c'],
    },
    galaxy: {
      I: ['#c8b8ff', '#5b21b6'],
      J: ['#9ab8ff', '#1e3a8a'],
      L: ['#e0b8ff', '#7e22ce'],
      O: ['#ffe0a8', '#a16207'],
      S: ['#b8f5e0', '#0f766e'],
      T: ['#f0b8ff', '#a21caf'],
      Z: ['#ffb8d8', '#9d174d'],
      G: ['#a09bb8', '#3f3a5c'],
    },
    synthwave: {
      I: ['#8ff8ff', '#0e7490'],
      J: ['#b8a8ff', '#5b21b6'],
      L: ['#ffd166', '#c2410c'],
      O: ['#ffe680', '#ca8a04'],
      S: ['#8ef5b0', '#15803d'],
      T: ['#ff9ee6', '#c2185b'],
      Z: ['#ff7a9e', '#b91c1c'],
      G: ['#a8a0c0', '#3f3a63'],
    },
  };

  let PALETTE = THEMES.default;

  function roundRect(ctx, x, y, w, h, r) {
    const radius = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + radius, y);
    ctx.arcTo(x + w, y, x + w, y + h, radius);
    ctx.arcTo(x + w, y + h, x, y + h, radius);
    ctx.arcTo(x, y + h, x, y, radius);
    ctx.arcTo(x, y, x + w, y, radius);
    ctx.closePath();
  }

  function drawBlock(ctx, x, y, size, type) {
    const palette = PALETTE[type] || PALETTE.G;
    const pad = Math.max(1, size * 0.055);
    const bx = x + pad;
    const by = y + pad;
    const bs = size - pad * 2;
    const radius = Math.max(2, bs * 0.2);

    const gradient = ctx.createLinearGradient(bx, by, bx + bs, by + bs);
    gradient.addColorStop(0, palette[0]);
    gradient.addColorStop(1, palette[1]);
    roundRect(ctx, bx, by, bs, bs, radius);
    ctx.fillStyle = gradient;
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.22)';
    ctx.lineWidth = Math.max(1, size * 0.035);
    ctx.stroke();

    ctx.save();
    ctx.globalAlpha = 0.32;
    ctx.fillStyle = '#ffffff';
    roundRect(ctx, bx + bs * 0.2, by + bs * 0.16, bs * 0.6, bs * 0.12, bs * 0.06);
    ctx.fill();
    ctx.restore();
  }

  function drawGhost(ctx, x, y, size, type) {
    const palette = PALETTE[type] || PALETTE.G;
    const pad = Math.max(1, size * 0.07);
    const bs = size - pad * 2;
    const radius = Math.max(2, bs * 0.16);
    ctx.save();
    ctx.globalAlpha = 0.32;
    ctx.strokeStyle = palette[0];
    ctx.lineWidth = Math.max(1, size * 0.07);
    roundRect(ctx, x + pad, y + pad, bs, bs, radius);
    ctx.stroke();
    ctx.globalAlpha = 0.09;
    ctx.fillStyle = palette[0];
    ctx.fill();
    ctx.restore();
  }

  function fitCanvas(canvas) {
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    if (rect.width < 1 || rect.height < 1) return null;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const width = Math.round(rect.width * dpr);
    const height = Math.round(rect.height * dpr);
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }
    const ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    return { ctx, w: rect.width, h: rect.height };
  }

  function rotateMatrix(matrix, direction) {
    const n = matrix.length;
    const out = Array.from({ length: n }, () => Array(n).fill(0));
    for (let r = 0; r < n; r += 1) {
      for (let c = 0; c < n; c += 1) {
        if (direction === 1) out[c][n - 1 - r] = matrix[r][c];
        else out[n - 1 - c][r] = matrix[r][c];
      }
    }
    return out;
  }

  function pieceBounds(matrix) {
    let minR = Infinity;
    let maxR = -1;
    let minC = Infinity;
    let maxC = -1;
    for (let r = 0; r < matrix.length; r += 1) {
      for (let c = 0; c < matrix[r].length; c += 1) {
        if (!matrix[r][c]) continue;
        if (r < minR) minR = r;
        if (r > maxR) maxR = r;
        if (c < minC) minC = c;
        if (c > maxC) maxC = c;
      }
    }
    if (maxR < 0) return null;
    return { minR, maxR, minC, maxC };
  }

  function drawPieceCentered(ctx, type, x, y, w, h, cell) {
    const matrix = SHAPES[type];
    if (!matrix) return;
    const bounds = pieceBounds(matrix);
    if (!bounds) return;
    const pw = (bounds.maxC - bounds.minC + 1) * cell;
    const ph = (bounds.maxR - bounds.minR + 1) * cell;
    const sx = x + (w - pw) / 2;
    const sy = y + (h - ph) / 2;
    for (let r = bounds.minR; r <= bounds.maxR; r += 1) {
      for (let c = bounds.minC; c <= bounds.maxC; c += 1) {
        if (!matrix[r][c]) continue;
        drawBlock(ctx, sx + (c - bounds.minC) * cell, sy + (r - bounds.minR) * cell, cell, type);
      }
    }
  }

  class Tetris {
    constructor(options) {
      this.options = options || {};
      this.boardCanvas = this.options.boardCanvas;
      this.ctx = this.boardCanvas.getContext('2d');
      this.nextCanvas = this.options.nextCanvas || null;
      this.holdCanvas = this.options.holdCanvas || null;
      this.keymap = Object.assign({}, DEFAULT_KEYMAP, this.options.keymap || {});
      this._codeToAction = {};
      Object.entries(this.keymap).forEach(([action, code]) => {
        this._codeToAction[code] = action;
      });

      this.running = false;
      this._dirty = true;
      this._last = 0;
      this._raf = null;

      this._loop = this._loop.bind(this);
      this._onKeyDown = this._onKeyDown.bind(this);
      this._onKeyUp = this._onKeyUp.bind(this);

      this.reset();

      window.addEventListener('keydown', this._onKeyDown, { passive: false });
      window.addEventListener('keyup', this._onKeyUp);
      this._raf = requestAnimationFrame(this._loop);
    }

    reset() {
      this.board = Array.from({ length: TOTAL }, () => Array(COLS).fill(null));
      this.bag = [];
      this.queue = [];
      this.hold = null;
      this.canHold = true;
      this.piece = null;
      this.score = 0;
      this.lines = 0;
      this.level = 1;
      this.combo = 0;
      this.sentLines = 0;
      this.pendingGarbage = 0;
      this.softDrop = false;
      this.dropAcc = 0;
      this.lockTimer = 0;
      this.lockResets = 0;
      this.das = { left: false, right: false, timer: 0, arm: 0 };
      this.over = false;
      this._statsAcc = 0;
      this._fillQueue();
      this._spawn();
      this._dirty = true;
    }

    start() {
      this.reset();
      this.running = true;
      this.over = false;
      this._last = performance.now();
      this._statsAcc = 0;
      this._emitStats();
      this._dirty = true;
    }

    stop() {
      this.running = false;
      this.softDrop = false;
      this.das.left = false;
      this.das.right = false;
      this._emitStats();
    }

    destroy() {
      this.running = false;
      if (this._raf) cancelAnimationFrame(this._raf);
      this._raf = null;
      window.removeEventListener('keydown', this._onKeyDown);
      window.removeEventListener('keyup', this._onKeyUp);
    }

    getSummary() {
      return {
        score: this.score,
        lines: this.lines,
        level: this.level,
        combo: this.combo,
        sent: this.sentLines,
        pending: this.pendingGarbage,
      };
    }

    serializeBoard() {
      return this.board
        .slice(BUFFER)
        .map((row) => row.map((cell) => (cell ? cell : '.')).join(''))
        .join('|');
    }

    enqueueGarbage(count) {
      const lines = Math.max(0, Math.min(8, Math.round(Number(count) || 0)));
      if (!lines || this.over) return;
      this.pendingGarbage += lines;
      this.options.onIncoming?.(lines);
      this._emitStats();
    }

    _emitStats() {
      this.options.onStats?.(this.getSummary());
    }

    _loop(timestamp) {
      if (!this._last) this._last = timestamp;
      const dt = Math.min(50, Math.max(0, timestamp - this._last));
      this._last = timestamp;

      if (this.running && !this.over) this._update(dt);
      if (this._dirty) {
        this._render();
        this._dirty = false;
      }
      this._raf = requestAnimationFrame(this._loop);
    }

    _update(dt) {
      this._handleDAS(dt);

      const interval = this.softDrop ? Math.min(50, this.dropInterval()) : this.dropInterval();
      this.dropAcc += dt;
      let movedDown = false;
      if (this.dropAcc >= interval) {
        const steps = Math.floor(this.dropAcc / interval);
        this.dropAcc -= steps * interval;
        for (let i = 0; i < steps; i += 1) {
          if (this._move(0, 1)) {
            if (this.softDrop) this.score += 1;
            movedDown = true;
          } else {
            break;
          }
        }
      }

      if (movedDown) {
        this.lockTimer = 0;
        this._dirty = true;
      }

      if (!this._canMove(0, 1)) {
        this.lockTimer += dt;
        if (this.lockTimer >= LOCK_DELAY) this._lock();
      } else {
        this.lockTimer = 0;
      }

      this._statsAcc += dt;
      if (this._statsAcc >= 100) {
        this._statsAcc = 0;
        this._emitStats();
      }
    }

    dropInterval() {
      return Math.max(70, 850 - (this.level - 1) * 65);
    }

    _handleDAS(dt) {
      const direction = this.das.left ? -1 : this.das.right ? 1 : 0;
      if (!direction) {
        this.das.timer = 0;
        this.das.arm = 0;
        return;
      }
      this.das.timer += dt;
      if (this.das.timer < DAS_DELAY) return;
      this.das.arm += dt;
      while (this.das.arm >= ARR) {
        this.das.arm -= ARR;
        if (!this._move(direction, 0)) break;
      }
    }

    _fillQueue() {
      while (this.queue.length < 4) {
        if (!this.bag.length) {
          this.bag = TYPES.slice();
          for (let i = this.bag.length - 1; i > 0; i -= 1) {
            const j = Math.floor(Math.random() * (i + 1));
            [this.bag[i], this.bag[j]] = [this.bag[j], this.bag[i]];
          }
        }
        this.queue.push(this.bag.pop());
      }
    }

    _spawn() {
      this._fillQueue();
      const type = this.queue.shift();
      this._fillQueue();
      this._spawnType(type);
    }

    _spawnType(type) {
      const matrix = SHAPES[type].map((row) => row.slice());
      const x = Math.floor((COLS - matrix[0].length) / 2);
      const y = BUFFER - 1;
      this.piece = { type, matrix, x, y };
      this.lockTimer = 0;
      this.lockResets = 0;
      this.dropAcc = 0;
      this.canHold = true;
      this._dirty = true;
      if (this.collides(matrix, x, y)) this._gameOver();
    }

    collides(matrix, px, py) {
      for (let r = 0; r < matrix.length; r += 1) {
        for (let c = 0; c < matrix[r].length; c += 1) {
          if (!matrix[r][c]) continue;
          const x = px + c;
          const y = py + r;
          if (x < 0 || x >= COLS || y >= TOTAL) return true;
          if (y >= 0 && this.board[y][x]) return true;
        }
      }
      return false;
    }

    _canMove(dx, dy) {
      if (!this.piece) return false;
      return !this.collides(this.piece.matrix, this.piece.x + dx, this.piece.y + dy);
    }

    _move(dx, dy) {
      if (!this.piece || this.over) return false;
      if (!this._canMove(dx, dy)) return false;
      this.piece.x += dx;
      this.piece.y += dy;
      if (dx !== 0 && this.lockResets < MAX_LOCK_RESETS) {
        this.lockTimer = 0;
        this.lockResets += 1;
      }
      if (dx !== 0) this.options.onSound?.('move');
      this._dirty = true;
      return true;
    }

    _rotate(direction) {
      if (!this.piece || this.over) return;
      if (this.piece.type === 'O') return;
      const rotated = rotateMatrix(this.piece.matrix, direction);
      const kicks =
        this.piece.type === 'I'
          ? [[0, 0], [-2, 0], [2, 0], [-1, 0], [1, 0], [0, -1]]
          : [[0, 0], [-1, 0], [1, 0], [-2, 0], [2, 0], [0, -1]];
      for (const [dx, dy] of kicks) {
        const nx = this.piece.x + dx;
        const ny = this.piece.y + dy;
        if (!this.collides(rotated, nx, ny)) {
          this.piece.matrix = rotated;
          this.piece.x = nx;
          this.piece.y = ny;
          if (this.lockResets < MAX_LOCK_RESETS) {
            this.lockTimer = 0;
            this.lockResets += 1;
          }
          this._dirty = true;
          this.options.onSound?.('rotate');
          return;
        }
      }
    }

    _hardDrop() {
      if (!this.piece || this.over) return;
      let distance = 0;
      while (!this.collides(this.piece.matrix, this.piece.x, this.piece.y + 1)) {
        this.piece.y += 1;
        distance += 1;
      }
      this.score += distance * 2;
      this.options.onSound?.('hardDrop');
      this._lock(true);
    }

    _holdPiece() {
      if (!this.piece || !this.canHold || this.over) return;
      const current = this.piece.type;
      if (this.hold) {
        const swap = this.hold;
        this.hold = current;
        this._spawnType(swap);
      } else {
        this.hold = current;
        this._spawn();
      }
      this.canHold = false;
      this.options.onSound?.('hold');
      this._dirty = true;
    }

    _lock(fromHardDrop) {
      const piece = this.piece;
      if (!piece) return;
      const { matrix, x, y, type } = piece;
      for (let r = 0; r < matrix.length; r += 1) {
        for (let c = 0; c < matrix[r].length; c += 1) {
          if (!matrix[r][c]) continue;
          const bx = x + c;
          const by = y + r;
          if (bx >= 0 && bx < COLS && by >= 0 && by < TOTAL) {
            this.board[by][bx] = type;
          }
        }
      }
      this.piece = null;

      const cleared = this._clearLines();
      if (cleared > 0) {
        this.combo += 1;
        this.lines += cleared;
        const base = [0, 100, 300, 500, 800][cleared] || 800;
        this.score += base * this.level + Math.max(0, this.combo - 1) * 50 * this.level;
        this.level = 1 + Math.floor(this.lines / 12);
        const attack = cleared + (this.combo >= 2 ? 1 : 0);
        this.sentLines += attack;
        this.options.onSound?.('clear', { lines: cleared, combo: this.combo });
        this.options.onAttack?.({ lines: cleared, attack, combo: this.combo });
      } else {
        this.combo = 0;
        if (!fromHardDrop) this.options.onSound?.('lock');
      }

      if (this.pendingGarbage > 0) {
        const count = this.pendingGarbage;
        this.pendingGarbage = 0;
        this._addGarbage(count);
      }

      if (!this.over) this._spawn();
      this._emitStats();
      this._dirty = true;
    }

    _clearLines() {
      const remaining = this.board.filter((row) => !row.every(Boolean));
      const cleared = TOTAL - remaining.length;
      if (!cleared) return 0;
      while (remaining.length < TOTAL) remaining.unshift(Array(COLS).fill(null));
      this.board = remaining;
      return cleared;
    }

    _addGarbage(count) {
      if (this.over) return;
      const total = Math.max(0, Math.min(8, count));
      const hole = Math.floor(Math.random() * COLS);
      for (let i = 0; i < total; i += 1) {
        if (this.board[0].some(Boolean)) {
          this._gameOver();
          return;
        }
        this.board.shift();
        const row = Array(COLS).fill('G');
        row[hole] = null;
        this.board.push(row);
      }

      if (this.piece) {
        let guard = 0;
        while (this.collides(this.piece.matrix, this.piece.x, this.piece.y) && guard < 24) {
          this.piece.y -= 1;
          guard += 1;
        }
        if (this.collides(this.piece.matrix, this.piece.x, this.piece.y)) {
          this._gameOver();
          return;
        }
      }
      this.options.onSound?.('garbage');
      this._dirty = true;
    }

    _gameOver() {
      if (this.over) return;
      this.over = true;
      this.running = false;
      this._emitStats();
      this.options.onSound?.('gameOver');
      this.options.onGameOver?.(this.getSummary());
      this._dirty = true;
    }

    _onKeyDown(event) {
      const active = document.activeElement;
      if (active && (active.tagName === 'INPUT' || active.tagName === 'TEXTAREA' || active.isContentEditable)) return;
      const action = this._codeToAction[event.code];
      if (!action) return;
      event.preventDefault();
      if (!this.running || this.over || event.repeat) return;

      switch (action) {
        case 'left':
          this._move(-1, 0);
          this.das.left = true;
          this.das.right = false;
          this.das.timer = 0;
          this.das.arm = 0;
          break;
        case 'right':
          this._move(1, 0);
          this.das.right = true;
          this.das.left = false;
          this.das.timer = 0;
          this.das.arm = 0;
          break;
        case 'softDrop':
          this.softDrop = true;
          break;
        case 'rotateCW':
          this._rotate(1);
          break;
        case 'rotateCCW':
          this._rotate(-1);
          break;
        case 'hardDrop':
          this._hardDrop();
          break;
        case 'hold':
          this._holdPiece();
          break;
        default:
          break;
      }
    }

    _onKeyUp(event) {
      if (event.code === this.keymap.left) this.das.left = false;
      if (event.code === this.keymap.right) this.das.right = false;
      if (event.code === this.keymap.softDrop) this.softDrop = false;
    }

    _render() {
      this._renderBoard();
      this._renderPreviews();
    }

    _renderBoard() {
      const fit = fitCanvas(this.boardCanvas);
      if (!fit) return;
      const { ctx, w, h } = fit;
      const cell = Math.min(w / COLS, h / ROWS);
      const ox = (w - cell * COLS) / 2;
      const oy = (h - cell * ROWS) / 2;
      const boardW = cell * COLS;
      const boardH = cell * ROWS;

      ctx.clearRect(0, 0, w, h);
      ctx.fillStyle = '#070b16';
      ctx.fillRect(ox, oy, boardW, boardH);

      const glow = ctx.createLinearGradient(0, oy, 0, oy + boardH);
      glow.addColorStop(0, 'rgba(56,120,255,0.10)');
      glow.addColorStop(1, 'rgba(5,8,18,0)');
      ctx.fillStyle = glow;
      ctx.fillRect(ox, oy, boardW, boardH);

      ctx.strokeStyle = 'rgba(120,160,255,0.07)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (let c = 1; c < COLS; c += 1) {
        const x = ox + c * cell;
        ctx.moveTo(x, oy);
        ctx.lineTo(x, oy + boardH);
      }
      for (let r = 1; r < ROWS; r += 1) {
        const y = oy + r * cell;
        ctx.moveTo(ox, y);
        ctx.lineTo(ox + boardW, y);
      }
      ctx.stroke();

      ctx.save();
      ctx.beginPath();
      ctx.rect(ox, oy, boardW, boardH);
      ctx.clip();

      for (let r = BUFFER; r < TOTAL; r += 1) {
        for (let c = 0; c < COLS; c += 1) {
          const value = this.board[r][c];
          if (!value) continue;
          drawBlock(ctx, ox + c * cell, oy + (r - BUFFER) * cell, cell, value);
        }
      }

      if (this.piece && !this.over) {
        const matrix = this.piece.matrix;
        let ghostY = this.piece.y;
        while (!this.collides(matrix, this.piece.x, ghostY + 1)) ghostY += 1;
        for (let r = 0; r < matrix.length; r += 1) {
          for (let c = 0; c < matrix[r].length; c += 1) {
            if (!matrix[r][c]) continue;
            const boardRow = ghostY + r;
            if (boardRow < BUFFER) continue;
            drawGhost(
              ctx,
              ox + (this.piece.x + c) * cell,
              oy + (boardRow - BUFFER) * cell,
              cell,
              this.piece.type
            );
          }
        }
        for (let r = 0; r < matrix.length; r += 1) {
          for (let c = 0; c < matrix[r].length; c += 1) {
            if (!matrix[r][c]) continue;
            const boardRow = this.piece.y + r;
            if (boardRow < BUFFER) continue;
            drawBlock(
              ctx,
              ox + (this.piece.x + c) * cell,
              oy + (boardRow - BUFFER) * cell,
              cell,
              this.piece.type
            );
          }
        }
      }
      ctx.restore();
    }

    _renderPreviews() {
      if (this.nextCanvas) {
        const fit = fitCanvas(this.nextCanvas);
        if (fit) {
          const { ctx, w, h } = fit;
          ctx.clearRect(0, 0, w, h);
          const types = this.queue.slice(0, 3);
          if (types.length) {
            const slot = h / types.length;
            const cell = Math.min(w / 6, slot / 3.4);
            types.forEach((type, index) => {
              drawPieceCentered(ctx, type, 0, index * slot, w, slot, cell);
            });
          }
        }
      }

      if (this.holdCanvas) {
        const fit = fitCanvas(this.holdCanvas);
        if (fit) {
          const { ctx, w, h } = fit;
          ctx.clearRect(0, 0, w, h);
          if (this.hold) {
            const cell = Math.min(w / 6, h / 3.2);
            drawPieceCentered(ctx, this.hold, 0, 0, w, h, cell);
          } else {
            ctx.strokeStyle = 'rgba(120,160,255,0.14)';
            ctx.setLineDash([4, 5]);
            roundRect(ctx, w * 0.2, h * 0.24, w * 0.6, h * 0.52, 8);
            ctx.stroke();
            ctx.setLineDash([]);
          }
        }
      }
    }
  }

  Tetris.renderMini = function renderMini(canvas, serialized) {
    const fit = fitCanvas(canvas);
    if (!fit) return;
    const { ctx, w, h } = fit;
    const rows = String(serialized || '').split('|');
    const cell = Math.min(w / COLS, h / ROWS);
    const ox = (w - cell * COLS) / 2;
    const oy = (h - cell * ROWS) / 2;

    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = 'rgba(5,8,18,0.75)';
    ctx.fillRect(ox, oy, cell * COLS, cell * ROWS);

    ctx.strokeStyle = 'rgba(120,160,255,0.06)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let c = 1; c < COLS; c += 1) {
      const x = ox + c * cell;
      ctx.moveTo(x, oy);
      ctx.lineTo(x, oy + cell * ROWS);
    }
    for (let r = 1; r < ROWS; r += 1) {
      const y = oy + r * cell;
      ctx.moveTo(ox, y);
      ctx.lineTo(ox + cell * COLS, y);
    }
    ctx.stroke();

    const limit = Math.min(ROWS, rows.length);
    for (let r = 0; r < limit; r += 1) {
      const line = rows[r] || '';
      for (let c = 0; c < COLS; c += 1) {
        const ch = line[c];
        if (!ch || ch === '.') continue;
        drawBlock(ctx, ox + c * cell, oy + r * cell, cell, PALETTE[ch] ? ch : 'G');
      }
    }

    ctx.strokeStyle = 'rgba(120,160,255,0.18)';
    ctx.strokeRect(ox + 0.5, oy + 0.5, cell * COLS - 1, cell * ROWS - 1);
  };

  const AI_PRESETS = {
    easy: { name: 'AI · 新手', level: 2, interval: 1250, noise: 3 },
    normal: { name: 'AI · 矩阵', level: 5, interval: 880, noise: 1 },
    hard: { name: 'AI · 天网', level: 8, interval: 580, noise: 0 },
  };

  function aiCollides(board, matrix, px, py) {
    for (let r = 0; r < matrix.length; r += 1) {
      for (let c = 0; c < matrix[r].length; c += 1) {
        if (!matrix[r][c]) continue;
        const x = px + c;
        const y = py + r;
        if (x < 0 || x >= COLS || y >= TOTAL) return true;
        if (y >= 0 && board[y][x]) return true;
      }
    }
    return false;
  }

  function aiMetrics(board) {
    const heights = [];
    let holes = 0;
    let aggregate = 0;
    let maxHeight = 0;
    for (let c = 0; c < COLS; c += 1) {
      let height = 0;
      let filled = false;
      for (let r = 0; r < TOTAL; r += 1) {
        if (board[r][c]) {
          if (!filled) {
            filled = true;
            height = TOTAL - r;
          }
        } else if (filled) {
          holes += 1;
        }
      }
      heights.push(height);
      aggregate += height;
      if (height > maxHeight) maxHeight = height;
    }
    let bumpiness = 0;
    for (let c = 1; c < COLS; c += 1) {
      bumpiness += Math.abs(heights[c] - heights[c - 1]);
    }
    return { aggregate, holes, bumpiness, maxHeight };
  }

  class TetrisAI {
    constructor(difficulty) {
      const key = AI_PRESETS[difficulty] ? difficulty : 'normal';
      const preset = AI_PRESETS[key];
      this.difficulty = key;
      this.name = preset.name;
      this.level = preset.level;
      this.interval = preset.interval;
      this.noise = preset.noise;
      this.board = Array.from({ length: TOTAL }, () => Array(COLS).fill(null));
      this.bag = [];
      this.queue = [];
      this.acc = 0;
      this.score = 0;
      this.lines = 0;
      this.combo = 0;
      this.sentLines = 0;
      this.dead = false;
      this.paused = true;
      this.options = {};
      this._fillQueue();
    }

    start() {
      this.paused = false;
      this.acc = 0;
    }

    stop() {
      this.paused = true;
    }

    onAttack(handler) {
      this.options.onAttack = handler;
    }

    onDeath(handler) {
      this.options.onDeath = handler;
    }

    getSummary() {
      return {
        score: this.score,
        lines: this.lines,
        level: Math.min(20, 1 + Math.floor(this.lines / 12)),
      };
    }

    serializeBoard() {
      return this.board
        .slice(BUFFER)
        .map((row) => row.map((cell) => (cell ? cell : '.')).join(''))
        .join('|');
    }

    update(dt) {
      if (this.dead || this.paused) return;
      this.acc += Math.min(500, Math.max(0, dt));
      let guard = 0;
      while (this.acc >= this.interval && !this.dead && guard < 4) {
        this.acc -= this.interval;
        this._playOne();
        guard += 1;
      }
    }

    receiveGarbage(count) {
      const total = Math.max(0, Math.min(8, Math.round(Number(count) || 0)));
      if (!total || this.dead) return;
      const hole = Math.floor(Math.random() * COLS);
      for (let i = 0; i < total; i += 1) {
        if (this.board[0].some(Boolean)) {
          this._die();
          return;
        }
        this.board.shift();
        const row = Array(COLS).fill('G');
        row[hole] = null;
        this.board.push(row);
      }
      if (this._topOut()) this._die();
    }

    _fillQueue() {
      while (this.queue.length < 4) {
        if (!this.bag.length) {
          this.bag = TYPES.slice();
          for (let i = this.bag.length - 1; i > 0; i -= 1) {
            const j = Math.floor(Math.random() * (i + 1));
            [this.bag[i], this.bag[j]] = [this.bag[j], this.bag[i]];
          }
        }
        this.queue.push(this.bag.pop());
      }
    }

    _nextType() {
      this._fillQueue();
      const type = this.queue.shift();
      this._fillQueue();
      return type;
    }

    _playOne() {
      const type = this._nextType();
      const placement = this._bestPlacement(type);
      if (!placement) {
        this._die();
        return;
      }
      const { matrix, x, y } = placement;
      for (let r = 0; r < matrix.length; r += 1) {
        for (let c = 0; c < matrix[r].length; c += 1) {
          if (!matrix[r][c]) continue;
          this.board[y + r][x + c] = type;
        }
      }

      const cleared = this._clearLines();
      if (cleared > 0) {
        this.combo += 1;
        this.lines += cleared;
        this.score += ([0, 100, 300, 500, 800][cleared] || 800) + Math.max(0, this.combo - 1) * 50;
        const attack = cleared + (this.combo >= 2 ? 1 : 0);
        this.sentLines += attack;
        this.options.onAttack?.({ lines: cleared, attack, combo: this.combo });
      } else {
        this.combo = 0;
      }

      if (this._topOut()) this._die();
    }

    _bestPlacement(type) {
      const rotations = [];
      let matrix = SHAPES[type].map((row) => row.slice());
      for (let i = 0; i < 4; i += 1) {
        const key = matrix.map((row) => row.join('')).join('|');
        if (!rotations.some((item) => item.key === key)) {
          rotations.push({ key, matrix });
        }
        matrix = rotateMatrix(matrix, 1);
      }

      const candidates = [];
      for (const rotation of rotations) {
        const bounds = pieceBounds(rotation.matrix);
        if (!bounds) continue;
        for (let x = -bounds.minC; x <= COLS - 1 - bounds.maxC; x += 1) {
          if (aiCollides(this.board, rotation.matrix, x, 0)) continue;
          let y = 0;
          while (!aiCollides(this.board, rotation.matrix, x, y + 1)) y += 1;
          const copy = this.board.map((row) => row.slice());
          for (let r = 0; r < rotation.matrix.length; r += 1) {
            for (let c = 0; c < rotation.matrix[r].length; c += 1) {
              if (rotation.matrix[r][c]) copy[y + r][x + c] = type;
            }
          }
          const cleared = copy.filter((row) => row.every(Boolean)).length;
          const remaining = copy.filter((row) => !row.every(Boolean));
          while (remaining.length < TOTAL) remaining.unshift(Array(COLS).fill(null));
          const metrics = aiMetrics(remaining);
          const value =
            cleared * 140 -
            metrics.aggregate * 0.65 -
            metrics.holes * 26 -
            metrics.bumpiness * 2.2 -
            metrics.maxHeight * 9;
          candidates.push({ matrix: rotation.matrix, x, y, value });
        }
      }

      if (!candidates.length) return null;
      candidates.sort((a, b) => b.value - a.value);
      if (this.noise > 0) {
        const pool = candidates.slice(0, Math.min(this.noise + 1, candidates.length));
        return pool[Math.floor(Math.random() * pool.length)];
      }
      return candidates[0];
    }

    _clearLines() {
      const remaining = this.board.filter((row) => !row.every(Boolean));
      const cleared = TOTAL - remaining.length;
      if (!cleared) return 0;
      while (remaining.length < TOTAL) remaining.unshift(Array(COLS).fill(null));
      this.board = remaining;
      return cleared;
    }

    _topOut() {
      for (let r = 0; r < BUFFER; r += 1) {
        if (this.board[r].some(Boolean)) return true;
      }
      return false;
    }

    _die() {
      if (this.dead) return;
      this.dead = true;
      this.paused = true;
      this.options.onDeath?.();
    }
  }

  Tetris.AI = TetrisAI;
  Tetris.AI_PRESETS = AI_PRESETS;
  Tetris.pickAI = function pickAI(difficulty) {
    if (AI_PRESETS[difficulty]) return new TetrisAI(difficulty);
    const roll = Math.random();
    const level = roll < 0.45 ? 'easy' : roll < 0.8 ? 'normal' : 'hard';
    return new TetrisAI(level);
  };

  Tetris.setTheme = function setTheme(themeId) {
    PALETTE = THEMES[themeId] || THEMES.default;
  };

  Tetris.getThemePalette = function getThemePalette(themeId) {
    return THEMES[themeId] || THEMES.default;
  };

  Tetris.COLS = COLS;
  Tetris.ROWS = ROWS;
  Tetris.DEFAULT_KEYMAP = DEFAULT_KEYMAP;

  window.Tetris = Tetris;
})();
