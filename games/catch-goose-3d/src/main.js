import { bootstrapGameSdk, requestRewardedBonus, sdkStorage } from './sdk.js';
import { config, HOLDING_SIZE, ITEMS, STAGES, TRAY_SIZE } from './config.js';
import { Game, runSelfTests } from './game.js';
import { FarmAudio } from './audio.js';
import { View } from './renderer.js';

const SAVE_KEY = 'catch-goose-3d-remake:meta';
const byId = id => document.getElementById(id);
const game = new Game();
const audio = new FarmAudio();

const root = byId('game');
const canvas = byId('world');
const slots = byId('slots');
const holdingWrap = byId('holding-wrap');
const holdingSlots = byId('holding-slots');
const overlay = byId('overlay');
const status = byId('status');
const overlayTitle = byId('overlay-title');
const progress = byId('progress');
const continueButton = byId('continue');
const reviveButton = byId('revive-btn');
const timerEl = byId('timer');
const timerPill = byId('timer-pill');
const firstPauseControl = root.querySelector('[data-action="pause"]');
const powers = Object.fromEntries(
  ['popout', 'magnet', 'undo', 'shake'].map(name => [name, root.querySelector(`[data-action="${name}"]`)]),
);
const number = new Intl.NumberFormat('zh-CN');

let view;
let noticeTimer;
let viewMode = '';
let pointer = null;
let lastPick = 0;
let viewError = false;
let suspendedByTab = false;
let fpsEstimate = 60;
let __omTick = 0;

// Non-blocking hydrate of persistent goose count & best score
sdkStorage.getJson(SAVE_KEY, null).then(saved => {
  if (!saved || typeof saved !== 'object') return;
  if (Number.isFinite(saved.geeseCaught)) game.geeseCaught = Math.max(game.geeseCaught, saved.geeseCaught);
  if (Number.isFinite(saved.bestScore)) game.bestScore = Math.max(game.bestScore, saved.bestScore);
  updateHud();
}).catch(() => {});

// Non-blocking fetch of tuning.json defaults (never blocks first frame)
fetch('./tuning.json').then(r => (r.ok ? r.json() : null)).then(data => {
  if (data?.params) {
    for (const [key, spec] of Object.entries(data.params)) {
      if (key in config && Number.isFinite(spec?.default)) config[key] = spec.default;
    }
  }
}).catch(() => {});

function persistMeta() {
  sdkStorage.setJson(SAVE_KEY, {
    geeseCaught: game.geeseCaught,
    bestScore: game.bestScore,
  });
}

function formatTime(sec) {
  const s = Math.max(0, Math.ceil(sec));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
}

function notice(message) {
  status.textContent = message;
  clearTimeout(noticeTimer);
  noticeTimer = message ? setTimeout(() => { status.textContent = ''; }, 2400) : null;
}

function soundState() {
  const control = byId('sound');
  control.setAttribute('aria-label', audio.muted ? '开启声音' : '静音');
  control.setAttribute('aria-pressed', String(audio.muted));
  control.querySelector('use').setAttribute('href', audio.muted ? '#muted' : '#volume');
}

function action(command, input, y) {
  const data = typeof command === 'object' && command ? command : {};
  command = data.action ?? data.type ?? command;
  if (command === 'mute') {
    audio.toggle();
    soundState();
    return true;
  }
  if (viewError && command === 'start' && !input && !data.level) return false;
  audio.unlock();
  if (command === 'revive') {
    if (game.state !== 'gameover' || game.reviveUsed) return false;
    requestRewardedBonus('revive').then(granted => {
      if (!granted) return;
      if (game.action('revive')) flush();
    });
    return true;
  }
  if (['pick', 'tap', 'primary'].includes(command)) {
    let id = data.id ?? data.itemId ?? input;
    const x = data.clientX ?? data.x ?? (y === undefined ? undefined : input);
    const pointY = data.clientY ?? data.y ?? y;
    if (Number.isFinite(x) && Number.isFinite(pointY)) id = view?.pick(x, pointY);
    const picked = game.action('pick', id);
    flush();
    return picked;
  }
  if (command === 'pick_holding') {
    const id = data.id ?? data.itemId ?? input;
    const picked = game.action('pick_holding', id);
    flush();
    return picked;
  }
  const result = game.action(command, data.level ?? input);
  flush();
  return result;
}

function __omStateObj(raw) {
  const phase = raw === 'title' ? 'ready' : raw === 'victory' ? 'win' : raw === 'gameover' ? 'loss' : (raw || 'ready');
  return {
    selfId: 'player-1',
    players: { 'player-1': { connected: true, x: Number(view?.spin?.toFixed?.(3) || 0), y: 0, z: 0 } },
    phase,
    result: (phase === 'win' || phase === 'loss') ? phase : null,
  };
}

window.__omGame = {
  getState: () => __omStateObj(game.state),
  getStats: () => {
    const renderStats = view?.getRenderStats?.() ?? { drawCalls: 0, triangles: 0, entities: 0 };
    return {
      ...game.stats(),
      muted: Number(audio.muted),
      fps: Math.round(fpsEstimate),
      drawCalls: renderStats.drawCalls,
      triangles: renderStats.triangles,
      entities: renderStats.entities,
      tick: ++__omTick,
    };
  },
  sendAction: action,
  runSelfTests,
  tuning: {
    get: () => ({ ...config }),
    set: patch => {
      if (!patch || typeof patch !== 'object') return { ...config };
      for (const [k, v] of Object.entries(patch)) {
        if (k in config && Number.isFinite(Number(v))) config[k] = Number(v);
      }
      return { ...config };
    },
  },
};

// Build 7 main tray slots, 3 holding slots, and 8-segment progress bar
for (let i = 0; i < TRAY_SIZE; i++) {
  const slot = document.createElement('div');
  slot.className = 'slot';
  slots.append(slot);
}
for (let i = 0; i < HOLDING_SIZE; i++) {
  const hslot = document.createElement('button');
  hslot.type = 'button';
  hslot.className = 'holding-slot';
  hslot.dataset.holdingIndex = String(i);
  hslot.disabled = true;
  holdingSlots.append(hslot);
}
for (let i = 0; i < STAGES.length; i++) progress.append(document.createElement('i'));

function updateHud() {
  const stats = game.stats();
  const stage = STAGES[stats.level - 1];
  const cleared = stats.total ? (stats.matches * 3) / stats.total : 0;

  byId('geese-count').textContent = String(stats.geeseCaught);
  byId('stage-number').textContent = `第 ${stats.level} / ${STAGES.length} 关`;
  byId('stage-name').textContent = stage.name;
  byId('score').textContent = number.format(stats.score);
  byId('remain-badge').textContent = `剩余 ${stats.remaining} 件`;
  byId('course-number').textContent = `第 ${game.selected} / ${STAGES.length} 关`;
  byId('course-name').textContent = `${STAGES[game.selected - 1].name} · ${STAGES[game.selected - 1].subtitle}`;
  byId('tray-count').textContent = `${stats.tray} / ${TRAY_SIZE}`;

  timerEl.textContent = formatTime(game.timeLeft);
  timerPill.classList.toggle('warn', game.timeLeft <= 30 && game.timeLeft > 15);
  timerPill.classList.toggle('urgent', game.timeLeft <= 15);

  slots.classList.toggle('danger', stats.tray >= 5);
  [...slots.children].forEach((element, index) => {
    const item = game.tray[index];
    element.classList.toggle('filled', Boolean(item));
    element.setAttribute('aria-label', item ? ITEMS[item.type] : '空槽位');
  });

  const showHolding = game.holding.length > 0 && game.state === 'playing';
  const holdingChanged = holdingWrap.hidden === showHolding;
  holdingWrap.hidden = !showHolding;
  [...holdingSlots.children].forEach((btn, idx) => {
    const item = game.holding[idx];
    btn.classList.toggle('filled', Boolean(item));
    btn.disabled = !item || game.state !== 'playing' || Boolean(game.pending);
    btn.textContent = item ? ITEMS[item.type] : '';
    btn.dataset.itemId = item ? String(item.id) : '';
    btn.setAttribute('aria-label', item ? `取回${ITEMS[item.type]}` : '空暂存格');
  });
  if (holdingChanged && view) {
    view.layout();
    view.syncHolding(game.holding);
  }

  progress.setAttribute('aria-valuenow', String(Math.round(cleared * 100)));
  [...progress.children].forEach((element, index) => {
    element.style.setProperty('--fill', Math.min(100, Math.max(0, (cleared * STAGES.length - index) * 100)) + '%');
  });

  const availability = {
    popout: stats.tray > 0 && stats.holding < HOLDING_SIZE,
    magnet: stats.remaining > 0,
    undo: stats.tray > 0,
    shake: stats.pileCount > 1,
  };
  Object.entries(powers).forEach(([name, button]) => {
    byId(name + '-count').textContent = String(stats[name]);
    button.disabled = game.state !== 'playing' || Boolean(game.pending) || stats[name] === 0 || !availability[name];
  });
}

function updateScreen() {
  const previous = root.dataset.state;
  const state = game.state;
  const final = state === 'victory' && game.level === STAGES.length;
  const modal = state === 'paused' || state === 'victory' || state === 'gameover';
  root.dataset.state = state;
  root.dataset.final = String(final);
  for (const selector of ['.hud', '.dock', '.launch']) {
    const el = root.querySelector(selector);
    if (el) el.inert = modal;
  }
  overlay.hidden = !modal;

  audio.setBgmActive(state === 'playing' && !suspendedByTab);

  if (modal) {
    const isTimeout = game.failReason === 'timeout';
    const copy = {
      paused: [
        '歇口气再来',
        '游戏已暂停',
        '大盆里的萌物都替你原样留着，随时继续抓鹅！',
        '继续抓鹅',
        'resume',
        'pause-icon',
      ],
      victory: final
        ? [
          '全 8 关大获全胜',
          '生擒大白鹅！',
          `终极得分 ${number.format(game.score)} 分（最高 ${game.maxCombo} 连击）· 已累计抓住 ${game.geeseCaught} 只大鹅！`,
          '返回选关大厅',
          'title',
          'star-icon',
        ]
        : [
          `第 ${game.level} 关清空`,
          '大盆清空！',
          `本关斩获 ${number.format(game.score)} 分（最高 ${game.maxCombo} 连击），距离抓住大鹅更近一步！`,
          '挑战下一关',
          'next_level',
          'star-icon',
        ],
      gameover: isTimeout
        ? [
          '时间到啦',
          '大鹅溜走了',
          `本局完成了 ${game.matches} 次三消，差一点就能清空大盆！`,
          '重玩本关',
          'restart',
          'clock-icon',
        ]
        : [
          '消除槽满啦',
          '槽位告急！',
          `本局完成了 ${game.matches} 次三消，善用「移出」和「颠锅」就能轻松破局。`,
          '重玩本关',
          'restart',
          'undo-icon',
        ],
    };
    const [label, title, detail, button, command, icon] = copy[state];
    byId('overlay-label').textContent = label;
    overlayTitle.textContent = title;
    byId('overlay-detail').textContent = detail;
    continueButton.textContent = button;
    continueButton.dataset.action = command;
    byId('overlay-icon').setAttribute('href', '#' + icon);

    const canRevive = state === 'gameover' && !game.reviveUsed;
    reviveButton.hidden = !canRevive;
    if (canRevive) {
      reviveButton.textContent = isTimeout
        ? `免费救场（加时 +${config.reviveExtraSeconds} 秒）`
        : '免费救场（移出 3 个并继续）';
    }
    byId('overlay-restart').hidden = state === 'gameover';
    byId('overlay-title-btn').hidden = final;
    if (previous !== state) overlayTitle.focus();
  } else if (previous === 'paused') {
    firstPauseControl?.focus();
  } else if (previous !== state && state === 'title') {
    byId('start')?.focus();
  }

  const nextMode = state === 'title' ? 'title' : final ? 'final' : 'game';
  if (viewMode !== nextMode) {
    viewMode = nextMode;
    view?.setMode(state, final);
  }
}

function flush() {
  if (!game.events.length) return;
  for (const event of game.events.splice(0)) {
    switch (event.type) {
      case 'board':
        notice('');
        view?.reset(game.pile);
        break;
      case 'collect':
        lastPick = event.items[0].slot;
        view?.collect(event.items);
        view?.sync(game.pile);
        view?.syncHolding(game.holding);
        audio.play('pick', lastPick);
        break;
      case 'land':
        view?.rearrange(game.tray);
        audio.play('land', lastPick);
        break;
      case 'match':
        view?.match(event.ids, event.slots, event.points, event.combo);
        view?.rearrange(game.tray);
        audio.play('match', event.combo);
        break;
      case 'popout':
        holdingWrap.hidden = false;
        view?.layout();
        view?.popout(event.items);
        view?.rearrange(game.tray);
        audio.play('popout');
        notice('已移出至上方暂存区，随时可点击取回');
        break;
      case 'shake':
        view?.tossPile(game.pile);
        audio.play('shake');
        notice('颠锅成功！底层萌物已翻上来');
        break;
      case 'undo':
        view?.returnItem(event.item, game.pile);
        view?.sync(game.pile);
        view?.rearrange(game.tray);
        audio.play('undo');
        notice('已撤回上一步');
        break;
      case 'magnet':
        audio.play('magnet');
        notice(`凑齐道具吸出一组「${ITEMS[event.itemType] || '同款'}」`);
        break;
      case 'revive':
        if (event.mode === 'return' && event.items) {
          for (const item of event.items) view?.returnItem(item, game.pile);
          view?.sync(game.pile);
          view?.rearrange(game.tray);
        }
        audio.play('revive');
        notice(event.mode === 'time' ? `已加时 +${config.reviveExtraSeconds} 秒，冲鸭！` : '救场成功，继续抓鹅！');
        break;
      case 'state':
        if (game.state === 'gameover') audio.play('full');
        if (game.state === 'victory') {
          persistMeta();
          view?.celebrate();
          audio.play(game.level === STAGES.length ? 'goose' : 'clear');
        }
        if (game.state === 'playing' && !game.time) {
          audio.play('start');
          if (game.level === 1) notice('点击 3 个相同萌物消除 · 左右拖拽可旋转大盆');
        }
        if (game.state !== 'playing') notice('');
        break;
    }
  }
  updateHud();
  updateScreen();
}

root.addEventListener('click', event => {
  const holdBtn = event.target.closest('.holding-slot');
  if (holdBtn && !holdBtn.disabled && holdBtn.dataset.itemId) {
    action('pick_holding', Number(holdBtn.dataset.itemId));
    return;
  }
  const button = event.target.closest('button[data-action]');
  if (button && !button.disabled) action(button.dataset.action);
});

canvas.addEventListener('pointerdown', event => {
  if (game.state !== 'playing' || pointer || event.button !== 0) return;
  audio.unlock();
  pointer = { id: event.pointerId, x: event.clientX, y: event.clientY, last: event.clientX, moved: false };
  canvas.setPointerCapture(event.pointerId);
});
canvas.addEventListener('pointermove', event => {
  if (event.pointerId !== pointer?.id) return;
  if (Math.hypot(event.clientX - pointer.x, event.clientY - pointer.y) > 8) pointer.moved = true;
  if (pointer.moved) view?.rotate((event.clientX - pointer.last) * .012);
  pointer.last = event.clientX;
});
canvas.addEventListener('pointerup', event => {
  if (event.pointerId !== pointer?.id) return;
  if (!pointer.moved) action('tap', event.clientX, event.clientY);
  pointer = null;
});
canvas.addEventListener('lostpointercapture', event => {
  if (pointer?.id === event.pointerId) pointer = null;
});

document.addEventListener('keydown', event => {
  if (event.key === 'Escape' && (game.state === 'playing' || game.state === 'paused')) {
    event.preventDefault();
    action(game.state === 'playing' ? 'pause' : 'resume');
  } else if ((event.key === 'Enter' || event.key === ' ') && game.state === 'title') {
    event.preventDefault();
    action('start');
  } else if (game.state === 'playing') {
    if (event.key === '1') action('popout');
    else if (event.key === '2') action('magnet');
    else if (event.key === '3') action('undo');
    else if (event.key === '4') action('shake');
    else if (event.key === 'ArrowLeft' || event.key === 'a' || event.key === 'A') view?.rotate(-0.18);
    else if (event.key === 'ArrowRight' || event.key === 'd' || event.key === 'D') view?.rotate(0.18);
  } else if (event.key === 'Tab' && !overlay.hidden) {
    const buttons = [...overlay.querySelectorAll('button:not([hidden])')];
    const current = buttons.indexOf(document.activeElement);
    if (current === -1 || (event.shiftKey ? current === 0 : current === buttons.length - 1)) {
      event.preventDefault();
      buttons[event.shiftKey ? buttons.length - 1 : 0].focus();
    }
  }
});

document.addEventListener('visibilitychange', () => {
  suspendedByTab = document.hidden;
  pointer = null;
  audio.setBgmActive(game.state === 'playing' && !suspendedByTab);
});

soundState();
try {
  view = new View(canvas, byId('effects'), slots, holdingSlots);
  const resize = () => {
    const rect = root.getBoundingClientRect();
    const isTabletLandscape = rect.width >= 840 && (rect.width / Math.max(1, rect.height)) >= 1.1;
    const isTabletPortrait = !isTabletLandscape && rect.width >= 680;
    root.dataset.layout = isTabletLandscape ? 'tablet-landscape' : isTabletPortrait ? 'tablet-portrait' : 'phone';
    view.resize();
    const { width, height } = view;
    if (isTabletLandscape) {
      const panelW = Math.min(410, Math.max(320, width * 0.34));
      root.style.setProperty('--cue-x', Math.round((width - panelW) / 2) + 'px');
      root.style.setProperty('--cue-y', Math.round(height - 32) + 'px');
    } else {
      root.style.setProperty('--cue-x', '50%');
      const cue = Math.min(height * .69, (view.slotsPositions[0]?.y ?? height * .80) - Math.max(46, width * .12));
      root.style.setProperty('--cue-y', cue + 'px');
    }
  };
  resize();
  new ResizeObserver(resize).observe(root);
} catch (error) {
  console.error(error);
  viewError = true;
  byId('start').disabled = true;
}
flush();
if (viewError) notice('当前浏览器未开启 WebGL，无法渲染 3D 大盆。');

let lastFrame = performance.now();
let lastTimerDisplay = '';
function frame(now) {
  const dt = Math.max(0, Math.min((now - lastFrame) / 1000, .045));
  lastFrame = now;
  if (dt > 0.001) fpsEstimate = fpsEstimate * 0.9 + (1 / dt) * 0.1;
  if (!suspendedByTab) {
    game.tick(dt);
    view?.render(dt, game.state === 'paused');
    flush();
    if (game.state === 'playing') {
      const text = formatTime(game.timeLeft);
      if (text !== lastTimerDisplay) {
        lastTimerDisplay = text;
        timerEl.textContent = text;
        timerPill.classList.toggle('warn', game.timeLeft <= 30 && game.timeLeft > 15);
        timerPill.classList.toggle('urgent', game.timeLeft <= 15);
      }
    }
  }
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
bootstrapGameSdk('catch-goose-3d-remake');
