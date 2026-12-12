(function () {
  'use strict';

  const socket = io();
  const $ = (selector) => document.querySelector(selector);
  const LS_KEY = 'tetris_arena_user';

  const state = {
    profile: null,
    opponent: null,
    game: null,
    shop: [],
    items: [],
    screen: 'login',
    mode: 'online',
    ai: null,
    aiDifficulty: 'normal',
    aiTimer: null,
    matchActive: false,
    matchToken: 0,
    gameOverSent: false,
    syncTimer: null,
    matchTimer: null,
    matchStartedAt: 0,
    lastBoard: '',
    localFinal: null,
    resultFallback: null,
    spinning: false,
    wheelRotation: 0,
    usingItem: false,
    aiShield: false,
  };

  const KEYMAP_STORAGE = 'tetris_arena_keymap';
  const THEME_STORAGE = 'tetris_arena_theme';
  const AI_DIFFICULTY_STORAGE = 'tetris_arena_ai_difficulty';
  const AI_DIFFICULTIES = ['easy', 'normal', 'hard'];
  const AI_DIFFICULTY_LABELS = { easy: '简单', normal: '中等', hard: '高级' };
  const KEY_ACTIONS = [
    { id: 'left', label: '左移' },
    { id: 'right', label: '右移' },
    { id: 'softDrop', label: '软降' },
    { id: 'rotateCW', label: '顺时针旋转' },
    { id: 'rotateCCW', label: '逆时针旋转' },
    { id: 'hardDrop', label: '硬降' },
    { id: 'hold', label: '暂存' },
  ];

  const KEY_LABELS = {
    ArrowLeft: '←',
    ArrowRight: '→',
    ArrowUp: '↑',
    ArrowDown: '↓',
    Space: '空格',
    ShiftLeft: '左 Shift',
    ShiftRight: '右 Shift',
    ControlLeft: '左 Ctrl',
    ControlRight: '右 Ctrl',
    AltLeft: '左 Alt',
    AltRight: '右 Alt',
    Enter: '回车',
    Backspace: '退格',
    Tab: 'Tab',
    Escape: 'Esc',
  };

  function keyLabel(code) {
    if (KEY_LABELS[code]) return KEY_LABELS[code];
    if (/^Key[A-Z]$/.test(code)) return code.slice(3);
    if (/^Digit\d$/.test(code)) return code.slice(5);
    if (/^Numpad/.test(code)) return '小键盘 ' + code.slice(6);
    return code;
  }

  function loadKeymap() {
    const defaults = Object.assign({}, Tetris.DEFAULT_KEYMAP);
    try {
      const saved = JSON.parse(localStorage.getItem(KEYMAP_STORAGE) || '{}');
      if (saved && typeof saved === 'object') {
        Object.keys(defaults).forEach((action) => {
          if (typeof saved[action] === 'string' && saved[action]) defaults[action] = saved[action];
        });
      }
    } catch (error) {
      /* ignore broken storage */
    }
    return defaults;
  }

  let keymap = loadKeymap();

  function loadAiDifficulty() {
    try {
      const saved = localStorage.getItem(AI_DIFFICULTY_STORAGE);
      return AI_DIFFICULTIES.includes(saved) ? saved : 'normal';
    } catch (error) {
      return 'normal';
    }
  }

  const screens = {
    login: $('#screen-login'),
    lobby: $('#screen-lobby'),
    matching: $('#screen-matching'),
    game: $('#screen-game'),
    result: $('#screen-result'),
  };

  function showScreen(name) {
    Object.entries(screens).forEach(([key, element]) => {
      element.classList.toggle('active', key === name);
    });
    state.screen = name;
    document.querySelectorAll('.modal').forEach((modal) => modal.classList.remove('active'));
    if (name === 'game') renderControlsHint();
    renderItemsBar();
  }

  function applyTheme(themeId) {
    const theme = themeId || 'default';
    document.body.dataset.theme = theme;
    if (window.Tetris && typeof Tetris.setTheme === 'function') Tetris.setTheme(theme);
    try {
      localStorage.setItem(THEME_STORAGE, theme);
    } catch (error) {
      /* ignore quota errors */
    }
  }

  function setText(selector, value) {
    const element = $(selector);
    if (element) element.textContent = value;
  }

  function formatNumber(value) {
    return Number(value || 0).toLocaleString('en-US');
  }

  function escapeHtml(value) {
    return String(value).replace(/[&<>"']/g, (ch) => {
      const map = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
      return map[ch];
    });
  }

  let toastTimer = null;
  function toast(message) {
    const element = $('#toast');
    element.textContent = message;
    element.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => element.classList.remove('show'), 2400);
  }

  /* ---------------- 音效 ---------------- */

  const SOUND_STORAGE = 'tetris_arena_sound';
  let soundOn = true;
  let audioCtx = null;

  function loadSoundSetting() {
    try {
      return localStorage.getItem(SOUND_STORAGE) !== 'off';
    } catch (error) {
      return true;
    }
  }

  function ensureAudio() {
    if (!soundOn) return null;
    const AudioCtor = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtor) return null;
    if (!audioCtx) audioCtx = new AudioCtor();
    if (audioCtx.state === 'suspended') audioCtx.resume().catch(() => {});
    return audioCtx;
  }

  function playTone(spec) {
    const ctx = ensureAudio();
    if (!ctx) return;
    const now = ctx.currentTime + (spec.delay || 0);
    const duration = spec.duration || 0.1;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = spec.type || 'sine';
    osc.frequency.setValueAtTime(Math.max(20, spec.freq), now);
    if (spec.to && spec.to !== spec.freq) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, spec.to), now + duration);
    }
    const peak = spec.gain == null ? 0.06 : spec.gain;
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(peak, now + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + duration + 0.03);
  }

  function playNotes(notes, step, spec) {
    notes.forEach((freq, index) => {
      playTone(
        Object.assign({ freq, delay: index * step, duration: 0.12 }, spec || {})
      );
    });
  }

  const SFX = {
    move: () => playTone({ freq: 330, to: 300, duration: 0.035, type: 'square', gain: 0.025 }),
    rotate: () => playTone({ freq: 520, to: 680, duration: 0.06, type: 'triangle', gain: 0.045 }),
    hold: () => playTone({ freq: 400, to: 540, duration: 0.08, type: 'sine', gain: 0.045 }),
    lock: () => playTone({ freq: 150, to: 90, duration: 0.09, type: 'sine', gain: 0.07 }),
    hardDrop: () =>
      playTone({ freq: 240, to: 55, duration: 0.14, type: 'sawtooth', gain: 0.06 }),
    clear: (lines) => {
      const count = Math.min(4, Math.max(1, Number(lines) || 1));
      const scale = [523.25, 659.25, 783.99, 1046.5, 1318.5];
      playNotes(scale.slice(0, count + 1), 0.055, { type: 'triangle', gain: 0.05 });
      if (count >= 4) {
        playTone({ freq: 1567.98, duration: 0.32, type: 'sine', gain: 0.06, delay: 0.28 });
      }
    },
    incoming: () => {
      playTone({ freq: 300, to: 220, duration: 0.12, type: 'square', gain: 0.05 });
      playTone({ freq: 300, to: 220, duration: 0.12, type: 'square', gain: 0.05, delay: 0.16 });
    },
    garbage: () => playTone({ freq: 120, to: 60, duration: 0.16, type: 'sawtooth', gain: 0.05 }),
    gameOver: () => {
      playNotes([392, 329.63, 261.63, 196], 0.13, { type: 'triangle', gain: 0.06 });
    },
    win: () => {
      playNotes([523.25, 659.25, 783.99, 1046.5], 0.1, { type: 'triangle', gain: 0.06 });
      playTone({ freq: 1318.5, duration: 0.3, type: 'sine', gain: 0.06, delay: 0.42 });
    },
    tick: () => playTone({ freq: 660, duration: 0.07, type: 'square', gain: 0.04 }),
    go: () => playTone({ freq: 990, to: 1320, duration: 0.18, type: 'triangle', gain: 0.06 }),
    click: () => playTone({ freq: 480, duration: 0.05, type: 'sine', gain: 0.035 }),
  };

  function playSound(name, data) {
    if (!soundOn) return;
    const effect = SFX[name];
    if (!effect) return;
    try {
      effect(data && data.lines);
    } catch (error) {
      /* ignore audio errors */
    }
  }

  function renderSoundButton() {
    ['#sound-btn', '#game-sound-btn'].forEach((selector) => {
      const button = $(selector);
      if (!button) return;
      button.textContent = soundOn ? '音效 开' : '音效 关';
      button.classList.toggle('is-off', !soundOn);
      button.setAttribute('aria-pressed', String(soundOn));
    });
  }

  function setSound(on) {
    soundOn = Boolean(on);
    try {
      localStorage.setItem(SOUND_STORAGE, soundOn ? 'on' : 'off');
    } catch (error) {
      /* ignore quota errors */
    }
    renderSoundButton();
    if (soundOn) {
      ensureAudio();
      playSound('click');
    }
  }

  function toggleSound() {
    setSound(!soundOn);
    toast(soundOn ? '音效已开启' : '音效已关闭');
  }

  ['#sound-btn', '#game-sound-btn'].forEach((selector) => {
    const button = $(selector);
    if (button) button.addEventListener('click', toggleSound);
  });

  document.addEventListener('pointerdown', () => ensureAudio(), { passive: true });

  document.addEventListener('keydown', (event) => {
    if (event.code !== 'KeyM' || event.repeat) return;
    const active = document.activeElement;
    if (active && (active.tagName === 'INPUT' || active.tagName === 'TEXTAREA' || active.isContentEditable)) {
      return;
    }
    if (document.querySelector('.modal.active')) return;
    toggleSound();
  });

  /* ---------------- 登录 ---------------- */

  function applyProfile(profile) {
    state.profile = profile;
    localStorage.setItem(LS_KEY, profile.username);
    applyTheme(profile.background);
    renderProfile();
    renderCheckin();
    renderItemsBar();
    if ($('#modal-shop').classList.contains('active')) renderShop();
  }

  function doLogin(name, silent) {
    if (!socket.connected) {
      if (!silent) toast('正在连接服务器，请稍候…');
      return;
    }
    socket.emit('login', { username: name }, (response) => {
      if (!response || !response.ok) {
        localStorage.removeItem(LS_KEY);
        if (!silent) toast((response && response.error) || '登录失败');
        if (state.screen !== 'login') showScreen('login');
        return;
      }
      if (state.matchActive) {
        state.matchActive = false;
        state.matchToken += 1;
        destroyGame();
      }
      state.shop = Array.isArray(response.shop) ? response.shop : state.shop;
      state.items = Array.isArray(response.items) ? response.items : state.items;
      applyProfile(response.profile);
      showScreen('lobby');
      socket.emit('req_leaderboard');
    });
  }

  $('#login-form').addEventListener('submit', (event) => {
    event.preventDefault();
    const input = $('#username-input');
    const name = input.value.trim();
    if (!name) {
      toast('请输入昵称');
      input.focus();
      return;
    }
    if (name.length > 12) {
      toast('昵称最多 12 个字符');
      return;
    }
    doLogin(name, false);
  });

  $('#logout-btn').addEventListener('click', () => {
    localStorage.removeItem(LS_KEY);
    state.profile = null;
    state.opponent = null;
    state.shop = [];
    state.items = [];
    state.aiShield = false;
    state.matchActive = false;
    state.matchToken += 1;
    destroyGame();
    stopMatchingTimer();
    setText('#username-input', '');
    const input = $('#username-input');
    input.value = '';
    showScreen('login');
    input.focus();
  });

  /* ---------------- 大厅 ---------------- */

  function renderProfile() {
    const profile = state.profile;
    if (!profile) return;
    setText('#lobby-name', profile.username);
    setText('#lobby-level', 'Lv.' + profile.level);
    setText('#profile-name', profile.username);
    setText('#profile-avatar', profile.username.slice(0, 1).toUpperCase());
    setText('#profile-level', 'Lv.' + profile.level);
    setText('#profile-exp', formatNumber(profile.exp));
    setText('#profile-exp-text', `${formatNumber(profile.levelExp)} / ${formatNumber(profile.nextExp)} EXP`);
    const percent = profile.nextExp > 0 ? Math.min(100, (profile.levelExp / profile.nextExp) * 100) : 0;
    $('#profile-exp-fill').style.width = percent + '%';

    setText('#stat-games', formatNumber(profile.games));
    setText('#stat-wins', formatNumber(profile.wins));
    const decided = (profile.wins || 0) + (profile.losses || 0);
    setText('#stat-winrate', decided > 0 ? Math.round((profile.wins / decided) * 100) + '%' : '—');
    setText('#stat-best', formatNumber(profile.bestScore));
    setText('#stat-lines', formatNumber(profile.totalLines));
    setText('#stat-level', profile.level);
    setText('#lobby-coins', formatNumber(profile.coins));
    setText('#profile-coins', formatNumber(profile.coins));
  }

  function renderLeaderboard(list) {
    const element = $('#leaderboard-list');
    if (!Array.isArray(list) || list.length === 0) {
      element.innerHTML = '<li class="leaderboard-empty">暂无战绩，快来成为第一名</li>';
      return;
    }
    element.innerHTML = list
      .map((player, index) => {
        const rankClass = index < 3 ? ` top${index + 1}` : '';
        return `<li>
          <span class="lb-rank${rankClass}">${index + 1}</span>
          <span class="lb-name">${escapeHtml(player.username)}</span>
          <span class="lb-level">Lv.${player.level}</span>
          <span class="lb-wins">${player.wins} 胜</span>
        </li>`;
      })
      .join('');
  }

  $('#refresh-board-btn').addEventListener('click', () => {
    socket.emit('req_leaderboard');
  });

  function renderAiDifficulty() {
    document.querySelectorAll('.difficulty-btn').forEach((button) => {
      button.classList.toggle('active', button.dataset.difficulty === state.aiDifficulty);
    });
  }

  document.querySelectorAll('.difficulty-btn').forEach((button) => {
    button.addEventListener('click', () => {
      state.aiDifficulty = button.dataset.difficulty;
      try {
        localStorage.setItem(AI_DIFFICULTY_STORAGE, state.aiDifficulty);
      } catch (error) {
        /* ignore quota errors */
      }
      renderAiDifficulty();
      toast('AI 难度：' + AI_DIFFICULTY_LABELS[state.aiDifficulty]);
    });
  });

  /* ---------------- 对局道具 ---------------- */

  function renderItemsBar() {
    const panel = $('#item-panel');
    const list = $('#item-list');
    if (!panel || !list) return;
    const inGame =
      state.screen === 'game' &&
      state.matchActive &&
      (state.mode === 'online' || state.mode === 'ai');
    const owned = (state.profile && state.profile.items) || {};
    const usable = (state.items || []).filter((item) => (owned[item.id] || 0) > 0);

    panel.classList.toggle('show', inGame);
    if (!inGame) {
      list.innerHTML = '';
      return;
    }
    if (!usable.length) {
      list.innerHTML = '<p class="item-empty">暂无道具<br>可在商城购买</p>';
      return;
    }
    list.innerHTML = usable
      .map(
        (item) => `<button type="button" class="item-btn" data-item="${item.id}" ${
          state.usingItem ? 'disabled' : ''
        }>
          <span class="item-icon">${escapeHtml(item.icon || item.name.slice(0, 1))}</span>
          <span class="item-name">${escapeHtml(item.name)}</span>
          <span class="item-count">×${owned[item.id]}</span>
        </button>`
      )
      .join('');
  }

  function useGameItem(itemId) {
    if (!state.profile || state.usingItem) return;
    if (state.screen !== 'game' || state.mode === 'solo') return;
    if (!state.matchActive || !state.game || !state.game.running) {
      toast('倒计时结束后才能使用道具');
      return;
    }
    const item = (state.items || []).find((entry) => entry.id === itemId);
    const count = state.profile.items ? state.profile.items[itemId] || 0 : 0;
    if (!item || count <= 0) {
      toast('道具数量不足');
      renderItemsBar();
      return;
    }
    if (!socket.connected) {
      toast('连接已断开，请稍后再试');
      return;
    }

    state.usingItem = true;
    renderItemsBar();

    socket.emit('use_item', { id: itemId, mode: state.mode }, (response) => {
      state.usingItem = false;
      if (!response || !response.ok) {
        toast((response && response.error) || '使用失败');
        renderItemsBar();
        return;
      }

      applyProfile(response.profile);

      if (state.mode === 'ai' && state.ai) {
        if (response.effect === 'attack') {
          state.ai.receiveGarbage(response.lines);
          toast(`「${item.name}」命中 AI，+${response.lines} 行`);
        } else {
          state.aiShield = true;
          toast('护盾已开启，可抵挡 AI 的下一次攻击');
        }
      } else if (response.blocked) {
        toast('对手用护盾挡住了这次攻击');
      } else if (response.effect === 'attack') {
        toast(`「${item.name}」命中对手，+${response.lines} 行垃圾行`);
      } else {
        toast('护盾已开启，可抵挡下一次攻击');
      }
      renderItemsBar();
    });
  }

  $('#item-list').addEventListener('click', (event) => {
    const button = event.target.closest('[data-item]');
    if (button) useGameItem(button.dataset.item);
  });

  /* ---------------- 每日签到 ---------------- */

  const CHECKIN_PRIZES = [100, 200, 300, 500, 800, 1000];
  const CHECKIN_SEGMENT = 360 / CHECKIN_PRIZES.length;

  function buildWheel() {
    const wheel = $('#checkin-wheel');
    if (!wheel || wheel.dataset.ready) return;
    wheel.innerHTML = CHECKIN_PRIZES.map(
      (prize, index) =>
        `<div class="wheel-label" style="transform: rotate(${index * CHECKIN_SEGMENT}deg)"><span>${prize}</span></div>`
    ).join('');
    wheel.dataset.ready = '1';
  }

  function renderCheckin() {
    const info = state.profile && state.profile.checkin;
    const badge = $('#checkin-badge');
    if (badge) badge.classList.toggle('show', Boolean(info && info.canSpin));

    setText('#checkin-streak', `连续签到 ${(info && info.streak) || 0} 天`);

    const button = $('#spin-btn');
    if (!button) return;
    const canSpin = Boolean(info && info.canSpin);
    button.disabled = !canSpin || state.spinning;
    button.textContent = state.spinning ? '转动中…' : canSpin ? '开始签到' : '今日已签到';

    if (!state.spinning) {
      const result = $('#checkin-result');
      if (!canSpin && info) {
        result.classList.remove('win');
        result.textContent = info.lastPrize
          ? `今天已领取 ${info.lastPrize} 金币，明天再来`
          : '今天已签到，明天再来';
      }
    }
  }

  function openCheckin() {
    if (!state.profile) return;
    buildWheel();
    renderCheckin();
    const result = $('#checkin-result');
    const info = state.profile.checkin;
    if (result && info && info.canSpin) {
      result.classList.remove('win');
      result.textContent = '转动转盘，看看今天的运气';
    }
    openModal('checkin');
    playSound('click');
  }

  function spinWheel() {
    if (!state.profile || state.spinning) return;
    const info = state.profile.checkin;
    if (!info || !info.canSpin) {
      toast('今天已经签到过了，明天再来');
      return;
    }
    if (!socket.connected) {
      toast('连接已断开，请稍后再试');
      return;
    }

    state.spinning = true;
    renderCheckin();
    setText('#checkin-result', '转盘转动中…');

    socket.emit('spin_wheel', (response) => {
      if (!response || !response.ok) {
        state.spinning = false;
        renderCheckin();
        toast((response && response.error) || '签到失败');
        return;
      }

      const wheel = $('#checkin-wheel');
      const targetWithin = (360 - response.index * CHECKIN_SEGMENT) % 360;
      const current = ((state.wheelRotation % 360) + 360) % 360;
      let delta = targetWithin - current;
      if (delta < 0) delta += 360;
      state.wheelRotation += 360 * 5 + delta;
      if (wheel) wheel.style.transform = `rotate(${state.wheelRotation}deg)`;
      playSound('tick');

      setTimeout(() => {
        state.spinning = false;
        applyProfile(response.profile);
        renderCheckin();
        const result = $('#checkin-result');
        if (result) {
          result.classList.add('win');
          result.textContent = `恭喜获得 ${response.prize} 金币！连续签到 ${response.streak} 天`;
        }
        playSound('win');
        toast(`签到成功，+${response.prize} 金币`);
      }, 4300);
    });
  }

  $('#checkin-btn').addEventListener('click', openCheckin);
  $('#spin-btn').addEventListener('click', spinWheel);

  /* ---------------- 商城 / 个性化 ---------------- */

  function renderShop() {
    if (!state.profile) return;
    setText('#shop-coins', formatNumber(state.profile.coins));
    const grid = $('#shop-grid');
    if (!state.shop.length) {
      grid.innerHTML = '<p class="hint">商店加载中…</p>';
      return;
    }
    const owned = state.profile.owned || ['default'];
    grid.innerHTML = state.shop
      .map((item) => {
        const isOwned = owned.includes(item.id);
        const isEquipped = state.profile.background === item.id;
        const affordable = state.profile.coins >= item.price;
        let action = '';
        if (isEquipped) {
          action = '<button type="button" class="btn btn-ghost btn-sm" disabled>使用中</button>';
        } else if (isOwned) {
          action = `<button type="button" class="btn btn-ghost btn-sm" data-equip="${item.id}">使用</button>`;
        } else {
          action = `<button type="button" class="btn btn-primary btn-sm" data-buy="${item.id}" ${
            affordable ? '' : 'disabled'
          }>购买</button>`;
        }
        const palette = Tetris.getThemePalette(item.id);
        const chips = ['I', 'T', 'L', 'S', 'Z', 'O', 'J']
          .map(
            (type) =>
              `<i style="background:linear-gradient(135deg, ${palette[type][0]}, ${palette[type][1]})"></i>`
          )
          .join('');
        return `<article class="shop-item${isEquipped ? ' equipped' : ''}">
          <div class="theme-preview" data-theme="${item.id}">
            <div class="block-preview">${chips}</div>
          </div>
          <h4>${escapeHtml(item.name)}${isEquipped ? '<span class="tag">使用中</span>' : ''}</h4>
          <p>${escapeHtml(item.desc)}</p>
          <div class="shop-item-foot">
            <span>${item.price === 0 ? '免费' : `<i class="coin"></i> ${formatNumber(item.price)}`}</span>
            <span>${isOwned ? '已拥有' : ''}</span>
          </div>
          ${action}
        </article>`;
      })
      .join('');

    renderItemShop();
  }

  function renderItemShop() {
    const grid = $('#item-shop-grid');
    if (!grid) return;
    if (!state.profile) return;
    if (!state.items.length) {
      grid.innerHTML = '<p class="hint">道具加载中…</p>';
      return;
    }
    const owned = state.profile.items || {};
    grid.innerHTML = state.items
      .map((item) => {
        const count = owned[item.id] || 0;
        const affordable = state.profile.coins >= item.price;
        const gap = Math.max(0, item.price - state.profile.coins);
        return `<article class="item-shop-item">
          <div class="item-shop-head">
            <span class="item-icon">${escapeHtml(item.icon || item.name.slice(0, 1))}</span>
            <h4>${escapeHtml(item.name)}</h4>
          </div>
          <p>${escapeHtml(item.desc)}</p>
          <div class="item-shop-foot">
            <span class="owned">拥有 ×${count}${count > 0 ? ' · 对局中可用' : ''}</span>
            <span><i class="coin"></i> ${formatNumber(item.price)}</span>
          </div>
          <button type="button" class="btn btn-primary btn-sm" data-buy-item="${item.id}" ${
            affordable ? '' : 'disabled'
          }>${affordable ? '购买' : `金币不足 · 还差 ${formatNumber(gap)}`}</button>
        </article>`;
      })
      .join('');
  }

  function buyItem(id) {
    if (!socket.connected) {
      toast('连接已断开，请稍后再试');
      return;
    }
    socket.emit('buy_item', { id }, (response) => {
      if (!response || !response.ok) {
        toast((response && response.error) || '购买失败');
        return;
      }
      applyProfile(response.profile);
      renderShop();
      toast(`已购买「${response.item.name}」，可在对局中使用`);
    });
  }

  function buyBackground(id) {
    if (!socket.connected) {
      toast('连接已断开，请稍后再试');
      return;
    }
    socket.emit('buy_background', { id }, (response) => {
      if (!response || !response.ok) {
        toast((response && response.error) || '购买失败');
        return;
      }
      applyProfile(response.profile);
      renderShop();
      toast('购买成功，背景和方块皮肤已更换');
    });
  }

  function equipBackground(id) {
    if (!socket.connected) {
      toast('连接已断开，请稍后再试');
      return;
    }
    socket.emit('equip_background', { id }, (response) => {
      if (!response || !response.ok) {
        toast((response && response.error) || '切换失败');
        return;
      }
      applyProfile(response.profile);
      renderShop();
      toast('已切换背景与方块皮肤');
    });
  }

  function openModal(name) {
    closeModal('shop');
    closeModal('settings');
    closeModal('checkin');
    const modal = $('#modal-' + name);
    if (modal) modal.classList.add('active');
  }

  function closeModal(name) {
    const modal = $('#modal-' + name);
    if (modal) modal.classList.remove('active');
    if (name === 'settings') stopCapture();
  }

  function openShop() {
    if (!state.profile) return;
    renderShop();
    openModal('shop');
  }

  $('#shop-btn').addEventListener('click', openShop);

  $('#shop-grid').addEventListener('click', (event) => {
    const buyButton = event.target.closest('[data-buy]');
    if (buyButton) {
      buyBackground(buyButton.dataset.buy);
      return;
    }
    const equipButton = event.target.closest('[data-equip]');
    if (equipButton) equipBackground(equipButton.dataset.equip);
  });

  $('#item-shop-grid').addEventListener('click', (event) => {
    const buyButton = event.target.closest('[data-buy-item]');
    if (buyButton) buyItem(buyButton.dataset.buyItem);
  });

  $('#shop-checkin-btn').addEventListener('click', () => {
    closeModal('shop');
    openCheckin();
  });

  /* ---------------- 按键设置 ---------------- */

  function saveKeymap() {
    try {
      localStorage.setItem(KEYMAP_STORAGE, JSON.stringify(keymap));
    } catch (error) {
      /* ignore quota errors */
    }
  }

  function renderControlsHint() {
    const element = $('#controls-hint');
    if (!element) return;
    element.innerHTML = [
      `<span><kbd>${keyLabel(keymap.left)}</kbd><kbd>${keyLabel(keymap.right)}</kbd> 移动</span>`,
      `<span><kbd>${keyLabel(keymap.softDrop)}</kbd> 软降</span>`,
      `<span><kbd>${keyLabel(keymap.rotateCW)}</kbd> 旋转</span>`,
      `<span><kbd>${keyLabel(keymap.rotateCCW)}</kbd> 反向旋转</span>`,
      `<span><kbd>${keyLabel(keymap.hardDrop)}</kbd> 硬降</span>`,
      `<span><kbd>${keyLabel(keymap.hold)}</kbd> 暂存</span>`,
      '<span><kbd>M</kbd> 音效</span>',
    ].join('');
  }

  function renderKeymap() {
    const list = $('#keymap-list');
    list.innerHTML = KEY_ACTIONS.map(
      (action) => `<div class="keymap-row">
        <span>${action.label}</span>
        <button type="button" class="key-btn" data-action="${action.id}">${keyLabel(
          keymap[action.id]
        )}</button>
      </div>`
    ).join('');
  }

  let captureHandler = null;

  function stopCapture() {
    if (captureHandler) window.removeEventListener('keydown', captureHandler, true);
    captureHandler = null;
  }

  function startCapture(actionId) {
    stopCapture();
    renderKeymap();
    const button = document.querySelector(`.key-btn[data-action="${actionId}"]`);
    if (!button) return;
    button.classList.add('capturing');
    button.textContent = '请按键…';

    captureHandler = (event) => {
      if (event.code === 'Escape' || event.code === 'Tab') {
        event.preventDefault();
        event.stopPropagation();
        stopCapture();
        renderKeymap();
        return;
      }
      if (!event.code) return;
      event.preventDefault();
      event.stopPropagation();
      const previous = keymap[actionId];
      const conflict = Object.keys(keymap).find((key) => keymap[key] === event.code && key !== actionId);
      if (conflict) keymap[conflict] = previous;
      keymap[actionId] = event.code;
      saveKeymap();
      stopCapture();
      renderKeymap();
      renderControlsHint();
    };
    window.addEventListener('keydown', captureHandler, true);
  }

  function openSettings() {
    renderKeymap();
    openModal('settings');
  }

  $('#settings-btn').addEventListener('click', openSettings);

  $('#keymap-list').addEventListener('click', (event) => {
    const button = event.target.closest('.key-btn');
    if (button) startCapture(button.dataset.action);
  });

  $('#reset-keys-btn').addEventListener('click', () => {
    keymap = Object.assign({}, Tetris.DEFAULT_KEYMAP);
    saveKeymap();
    renderKeymap();
    renderControlsHint();
    toast('已恢复默认按键');
  });

  document.querySelectorAll('[data-close]').forEach((button) => {
    button.addEventListener('click', () => closeModal(button.dataset.close));
  });

  document.querySelectorAll('.modal').forEach((modal) => {
    modal.addEventListener('click', (event) => {
      if (event.target === modal) closeModal(modal.id.replace('modal-', ''));
    });
  });

  document.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape' || captureHandler) return;
    const opened = document.querySelector('.modal.active');
    if (opened) closeModal(opened.id.replace('modal-', ''));
  });

  /* ---------------- 匹配 ---------------- */

  function showMatching() {
    const profile = state.profile;
    if (!profile) return;
    setText('#matching-me', profile.username);
    setText('#matching-me-level', 'Lv.' + profile.level);
    setText('#matching-sub', '已等待 0 秒 · 匹配中');
    showScreen('matching');
    state.matchStartedAt = Date.now();
    stopMatchingTimer();
    state.matchTimer = setInterval(() => {
      const seconds = Math.floor((Date.now() - state.matchStartedAt) / 1000);
      setText('#matching-sub', `已等待 ${seconds} 秒 · 匹配中`);
    }, 500);
  }

  function stopMatchingTimer() {
    if (state.matchTimer) {
      clearInterval(state.matchTimer);
      state.matchTimer = null;
    }
  }

  function findMatch() {
    if (!state.profile) {
      showScreen('login');
      return;
    }
    if (!socket.connected) {
      toast('正在连接服务器，请稍候…');
      return;
    }
    destroyGame();
    socket.emit('find_match', (response) => {
      if (response && response.ok === false) {
        toast(response.error || '匹配失败');
        showMatchingCancel();
        showScreen('lobby');
      }
    });
    showMatching();
  }

  function showMatchingCancel() {
    stopMatchingTimer();
  }

  $('#start-match-btn').addEventListener('click', findMatch);
  $('#start-ai-btn').addEventListener('click', () => startLocal('ai'));
  $('#start-solo-btn').addEventListener('click', () => startLocal('solo'));

  $('#cancel-match-btn').addEventListener('click', () => {
    socket.emit('cancel_match');
    stopMatchingTimer();
    showScreen('lobby');
  });

  /* ---------------- 对局 ---------------- */

  function destroyGame() {
    stopSyncLoop();
    stopAiLoop();
    state.ai = null;
    if (state.resultFallback) {
      clearTimeout(state.resultFallback);
      state.resultFallback = null;
    }
    if (state.game) {
      state.game.destroy();
      state.game = null;
    }
    const countdown = $('#countdown');
    countdown.classList.remove('show');
    countdown.textContent = '';
    $('#banner').classList.remove('show');
    hideGarbageWarning();
  }

  function hideGarbageWarning() {
    warningFlashUntil = 0;
    const element = $('#garbage-warning');
    if (element) element.classList.remove('show', 'flash');
  }

  function renderHud(stats) {
    setText('#stat-score', formatNumber(stats.score));
    setText('#stat-lines-game', stats.lines);
    setText('#stat-level-game', stats.level);
    setText('#stat-sent', stats.sent);
    setText('#stat-incoming', stats.pending);
    if (Date.now() < warningFlashUntil) return;
    $('#garbage-warning').classList.remove('show');
  }

  let warningFlashUntil = 0;

  function flashGarbageWarning(lines) {
    const element = $('#garbage-warning');
    warningFlashUntil = Date.now() + 1200;
    element.textContent = `受到攻击 +${lines}`;
    element.classList.remove('flash');
    element.classList.add('show');
    void element.offsetWidth;
    element.classList.add('flash');
    clearTimeout(flashGarbageWarning._timer);
    flashGarbageWarning._timer = setTimeout(() => {
      warningFlashUntil = 0;
      element.classList.remove('show');
    }, 1200);
  }

  function showComboPop(info) {
    const element = $('#combo-pop');
    let label = '攻击';
    if (info.combo >= 2) label = `COMBO ×${info.combo}`;
    else if (info.lines >= 4) label = 'TETRIS!';
    element.innerHTML = `<b>+${info.attack}</b><span>${label}</span>`;
    element.classList.remove('show');
    void element.offsetWidth;
    element.classList.add('show');
  }

  function buildGame() {
    state.game = new Tetris({
      boardCanvas: $('#board-canvas'),
      nextCanvas: $('#next-canvas'),
      holdCanvas: $('#hold-canvas'),
      keymap,
      onAttack: (info) => {
        if (!state.matchActive) return;
        if (state.mode === 'online') socket.emit('attack', { lines: info.attack });
        else if (state.mode === 'ai' && state.ai) state.ai.receiveGarbage(info.attack);
        if (state.mode !== 'solo') showComboPop(info);
      },
      onGameOver: (summary) => {
        if (!state.matchActive || state.gameOverSent) return;
        if (state.mode === 'online') {
          state.gameOverSent = true;
          state.matchActive = false;
          stopSyncLoop();
          socket.emit('game_over', summary);
          const banner = $('#banner');
          banner.innerHTML = '你被击败了<br><small>等待结算…</small>';
          banner.classList.add('show');
          return;
        }
        finishLocal(false);
      },
      onIncoming: (lines) => {
        if (state.screen === 'game') {
          flashGarbageWarning(lines);
          playSound('incoming');
        }
      },
      onSound: playSound,
      onStats: (stats) => {
        if (state.screen === 'game') renderHud(stats);
      },
    });
  }

  function startCountdown(token) {
    return new Promise((resolve) => {
      const element = $('#countdown');
      let count = 3;
      const step = () => {
        if (token !== state.matchToken || !state.matchActive) {
          element.classList.remove('show');
          return;
        }
        if (count > 0) {
          element.textContent = String(count);
          element.classList.remove('show');
          void element.offsetWidth;
          element.classList.add('show');
          playSound('tick');
          count -= 1;
          setTimeout(step, 700);
          return;
        }
        if (count === 0) {
          element.textContent = 'GO!';
          element.classList.remove('show');
          void element.offsetWidth;
          element.classList.add('show');
          playSound('go');
          count -= 1;
          setTimeout(step, 550);
          return;
        }
        element.classList.remove('show');
        element.textContent = '';
        resolve();
      };
      step();
    });
  }

  function startSyncLoop() {
    stopSyncLoop();
    state.syncTimer = setInterval(() => {
      const game = state.game;
      if (!game || !state.matchActive) return;
      socket.emit('progress', game.getSummary());
      const cells = game.serializeBoard();
      if (cells !== state.lastBoard) {
        state.lastBoard = cells;
        socket.emit('board', { cells });
      }
    }, 250);
  }

  function stopSyncLoop() {
    if (state.syncTimer) {
      clearInterval(state.syncTimer);
      state.syncTimer = null;
    }
  }

  function startAiLoop() {
    stopAiLoop();
    const ai = state.ai;
    if (!ai) return;
    ai.start();
    const paint = () => {
      if (!state.ai) return;
      Tetris.renderMini($('#opp-canvas'), ai.serializeBoard());
      const summary = ai.getSummary();
      setText('#opp-score', formatNumber(summary.score));
      setText('#opp-lines', summary.lines);
      if (ai.dead) setText('#opp-status', 'AI 已阵亡');
    };
    paint();
    state.aiTimer = setInterval(() => {
      if (!state.ai || !state.matchActive) return;
      ai.update(120);
      paint();
    }, 120);
  }

  function stopAiLoop() {
    if (state.aiTimer) {
      clearInterval(state.aiTimer);
      state.aiTimer = null;
    }
    if (state.ai) state.ai.stop();
  }

  function beginGame(mode, opponent, ai) {
    stopMatchingTimer();
    destroyGame();
    state.matchToken += 1;
    const token = state.matchToken;
    state.matchActive = true;
    state.gameOverSent = false;
    state.mode = mode;
    state.opponent = opponent || null;
    state.ai = ai || null;
    state.aiShield = false;
    state.lastBoard = '';
    state.localFinal = null;

    const root = document.querySelector('#screen-game .game');
    root.classList.toggle('mode-solo', mode === 'solo');
    root.classList.toggle('mode-ai', mode === 'ai');
    root.classList.toggle('mode-online', mode === 'online');

    const me = state.profile;
    setText('#me-name', me ? me.username : '你');
    setText('#me-level', 'Lv.' + (me ? me.level : 1));
    setText('#opp-name', opponent ? opponent.username : '对手');
    setText('#opp-level', 'Lv.' + (opponent ? opponent.level : 1));
    setText('#stat-score', '0');
    setText('#stat-lines-game', '0');
    setText('#stat-level-game', '1');
    setText('#stat-sent', '0');
    setText('#stat-incoming', '0');
    setText('#opp-score', '0');
    setText('#opp-lines', '0');
    setText('#opp-status', ai ? 'AI 准备中…' : '准备中…');
    hideGarbageWarning();
    $('#banner').classList.remove('show');

    showScreen('game');
    Tetris.renderMini($('#opp-canvas'), ai ? ai.serializeBoard() : '');
    buildGame();

    if (ai) {
      ai.onAttack((info) => {
        if (!state.matchActive || state.mode !== 'ai' || !state.game) return;
        if (state.aiShield) {
          state.aiShield = false;
          toast('护盾抵挡了 AI 的攻击');
          return;
        }
        state.game.enqueueGarbage(info.attack);
      });
      ai.onDeath(() => {
        if (!state.matchActive || state.mode !== 'ai') return;
        finishLocal(true);
      });
    }

    startCountdown(token).then(() => {
      if (token !== state.matchToken || !state.matchActive || !state.game) return;
      setText('#opp-status', ai ? 'AI 对战中' : '对战中');
      state.game.start();
      if (mode === 'online') startSyncLoop();
      if (mode === 'ai') startAiLoop();
    });
  }

  function startLocal(mode) {
    if (!state.profile) {
      showScreen('login');
      return;
    }
    if (!socket.connected) {
      toast('正在连接服务器，请稍候…');
      return;
    }
    let ai = null;
    let opponent = null;
    if (mode === 'ai') {
      ai = Tetris.pickAI(state.aiDifficulty);
      opponent = { username: ai.name, level: ai.level };
    }
    beginGame(mode, opponent, ai);
    toast(mode === 'ai' ? `匹配到 ${opponent.username}` : '单人练习开始');
  }

  function onMatchStart(payload) {
    beginGame('online', payload.opponent || null, null);
  }

  function reasonText(reason, won) {
    if (reason === 'topout') return won ? '对手率先堆满，你赢下本局' : '你的棋盘堆满，本局失利';
    if (reason === 'opponent_left') return won ? '对手离开了对局' : '你离开了对局';
    if (reason === 'surrender') return won ? '对手认输' : '你放弃了本局';
    return won ? '你赢下了本局' : '本局失利';
  }

  function renderResult(payload) {
    const won = Boolean(payload.youWin);
    const card = $('.result-card');
    card.classList.toggle('lose', !won);
    card.classList.remove('practice');

    setText('#result-title', won ? '胜利' : '失败');
    setText('#result-reason', reasonText(payload.reason, won));
    setText('#result-exp', '+' + formatNumber(payload.expGained || 0));
    setText('#result-coins', '+' + formatNumber(payload.coinsGained || 0));

    const profile = payload.profile || state.profile;
    setText(
      '#result-level',
      profile ? `Lv.${profile.level}${payload.levelUp ? ' · 升级！' : ''}` : ''
    );
    if (profile) {
      const percent = profile.nextExp > 0 ? Math.min(100, (profile.levelExp / profile.nextExp) * 100) : 0;
      $('#result-exp-fill').style.width = percent + '%';
    }

    const mine = won ? payload.winnerStats : payload.loserStats;
    const rival = won ? payload.loserStats : payload.winnerStats;
    setText('#result-score', mine ? formatNumber(mine.score) : '0');
    setText('#result-lines', mine ? mine.lines : 0);
    setText(
      '#result-opponent',
      payload.opponentProfile
        ? payload.opponentProfile.username
        : state.opponent
          ? state.opponent.username
          : '—'
    );
    setText('#result-opp-score', rival ? formatNumber(rival.score) : '0');
  }

  function endMatch(payload) {
    state.matchToken += 1;
    state.matchActive = false;
    state.gameOverSent = false;
    stopMatchingTimer();
    stopAiLoop();
    state.localFinal = null;
    if (state.game) state.game.stop();
    if (payload && payload.profile) {
      applyProfile(payload.profile);
    }
    renderResult(payload || {});
    if (payload && payload.youWin) playSound('win');
    showScreen('result');
  }

  function finishLocal(won) {
    if (state.gameOverSent) return;
    state.gameOverSent = true;
    state.matchActive = false;
    stopSyncLoop();
    stopAiLoop();
    const mode = state.mode;
    const summary = state.game ? state.game.getSummary() : { score: 0, lines: 0, level: 1 };
    if (state.game) state.game.stop();
    const ai = state.ai;
    state.localFinal = {
      mode,
      won: mode === 'ai' && Boolean(won),
      stats: summary,
      aiSummary: ai ? ai.getSummary() : null,
      aiName: ai ? ai.name : null,
    };
    state.matchToken += 1;
    const token = state.matchToken;

    const banner = $('#banner');
    banner.innerHTML =
      mode === 'solo'
        ? '练习结束<br><small>正在保存战绩…</small>'
        : won
          ? 'AI 堆满了<br><small>正在结算…</small>'
          : '你被击败了<br><small>等待结算…</small>';
    banner.classList.add('show');

    const show = (payload) => {
      if (state.matchToken !== token) return;
      if (payload && payload.profile) applyProfile(payload.profile);
      if (!payload || !payload.ok) toast((payload && payload.error) || '战绩保存失败，请检查网络');
      renderLocalResult(payload || {});
      if (state.localFinal && state.localFinal.won) playSound('win');
      showScreen('result');
    };

    let settled = false;
    const fallback = setTimeout(() => {
      if (settled) return;
      settled = true;
      state.resultFallback = null;
      show({ ok: false });
    }, 2200);
    state.resultFallback = fallback;

    socket.emit(
      'finish_local',
      { mode, won: mode === 'ai' && Boolean(won), stats: summary },
      (response) => {
        if (settled) return;
        settled = true;
        clearTimeout(fallback);
        state.resultFallback = null;
        show(response || { ok: false });
      }
    );
  }

  function renderLocalResult(payload) {
    const info = state.localFinal;
    if (!info) {
      renderResult(payload || {});
      return;
    }
    const card = $('.result-card');
    card.classList.toggle('lose', info.mode === 'ai' && !info.won);
    card.classList.toggle('practice', info.mode === 'solo');

    setText(
      '#result-title',
      info.mode === 'solo' ? '练习结束' : info.won ? '胜利' : '失败'
    );
    setText(
      '#result-reason',
      info.mode === 'solo'
        ? '本次练习已完成，战绩与经验已记录'
        : info.won
          ? `${info.aiName} 的棋盘堆满了`
          : '你的棋盘堆满了，本局失利'
    );
    setText('#result-exp', '+' + formatNumber(payload.expGained || 0));
    setText('#result-coins', '+' + formatNumber(payload.coinsGained || 0));

    const profile = payload.profile || state.profile;
    setText(
      '#result-level',
      profile ? `Lv.${profile.level}${payload.levelUp ? ' · 升级！' : ''}` : ''
    );
    if (profile) {
      const percent = profile.nextExp > 0 ? Math.min(100, (profile.levelExp / profile.nextExp) * 100) : 0;
      $('#result-exp-fill').style.width = percent + '%';
    }

    setText('#result-score', formatNumber((info.stats && info.stats.score) || 0));
    setText('#result-lines', (info.stats && info.stats.lines) || 0);
    setText('#result-opponent', info.mode === 'ai' ? info.aiName || 'AI' : '单人练习');
    setText(
      '#result-opp-score',
      info.mode === 'ai' && info.aiSummary ? formatNumber(info.aiSummary.score) : '—'
    );
  }

  $('#rematch-btn').addEventListener('click', () => {
    const mode = state.mode;
    destroyGame();
    if (mode === 'ai' || mode === 'solo') startLocal(mode);
    else findMatch();
  });

  $('#back-lobby-btn').addEventListener('click', () => {
    destroyGame();
    showScreen('lobby');
    socket.emit('req_leaderboard');
  });

  /* ---------------- Socket ---------------- */

  socket.on('connect', () => {
    const saved = localStorage.getItem(LS_KEY);
    if (saved) doLogin(saved, true);
  });

  socket.on('disconnect', () => {
    stopMatchingTimer();
    if (state.screen === 'game' || state.screen === 'matching') {
      state.matchActive = false;
      state.matchToken += 1;
      destroyGame();
      showScreen('lobby');
      toast('与服务器断开连接，对局已中断');
    }
  });

  socket.on('match_start', onMatchStart);
  socket.on('match_end', endMatch);

  socket.on('garbage', (data) => {
    if (!state.matchActive || state.mode !== 'online' || !state.game) return;
    state.game.enqueueGarbage(data && data.lines);
  });

  socket.on('shield_block', (data) => {
    if (!state.matchActive) return;
    if (data && data.self) {
      toast('护盾抵挡了对手的攻击');
    } else {
      toast('对手用护盾挡住了你的攻击');
    }
  });

  socket.on('opp_board', (data) => {
    if (state.screen !== 'game' || !state.matchActive || state.mode !== 'online') return;
    Tetris.renderMini($('#opp-canvas'), data && data.cells);
  });

  socket.on('opp_progress', (stats) => {
    if (state.screen !== 'game' || state.mode !== 'online') return;
    setText('#opp-score', formatNumber(stats.score || 0));
    setText('#opp-lines', stats.lines || 0);
  });

  socket.on('leaderboard', renderLeaderboard);

  /* ---------------- 启动 ---------------- */

  applyTheme(localStorage.getItem(THEME_STORAGE) || 'default');
  soundOn = loadSoundSetting();
  renderSoundButton();
  state.aiDifficulty = loadAiDifficulty();
  renderAiDifficulty();
  renderControlsHint();

  const savedName = localStorage.getItem(LS_KEY);
  if (savedName) {
    $('#username-input').value = savedName;
  } else {
    setTimeout(() => $('#username-input').focus(), 300);
  }
})();
