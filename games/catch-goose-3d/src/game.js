import { config, HOLDING_SIZE, STAGES, TRAY_SIZE, makePile, randomFrom, shuffled } from './config.js';

export class Game {
  constructor() {
    this.events = [];
    this.state = 'title';
    this.selected = 1;
    this.geeseCaught = 0;
    this.bestScore = 0;
    this.failReason = 'full';
    this.reset(1);
  }

  reset(level) {
    this.level = level;
    this.score = 0;
    this.matches = 0;
    this.combo = 0;
    this.maxCombo = 0;
    this.lastMatch = -Infinity;
    this.time = 0;
    this.timeLeft = STAGES[level - 1].timeLimit;
    this.pile = makePile(level);
    this.total = this.pile.length;
    this.tray = [];
    this.holding = [];
    this.pickHistory = [];
    this.pending = null;
    this.reviveUsed = false;
    this.failReason = 'full';
    this.power = { popout: 2, magnet: 2, undo: 2, shake: 2 };
    this.random = randomFrom(STAGES[level - 1].seed + 252);
    this.events.push({ type: 'board' });
  }

  emit(type, data = {}) { this.events.push({ type, ...data }); }

  setState(state) {
    this.state = state;
    this.emit('state');
  }

  start(level = this.selected) {
    if (!Number.isInteger(level) || level < 1 || level > STAGES.length) return false;
    this.selected = level;
    this.reset(level);
    this.setState('playing');
    return true;
  }

  select(direction) {
    if (this.state !== 'title') return false;
    this.selected = (this.selected - 1 + direction + STAGES.length) % STAGES.length + 1;
    this.reset(this.selected);
    this.emit('select');
    return true;
  }

  // Compute auto-grouped insertion slot so identical items sit side-by-side in the tray.
  insertIndexFor(type) {
    let lastSame = -1;
    for (let i = 0; i < this.tray.length; i++) {
      if (this.tray[i].type === type) lastSame = i;
    }
    return lastSame >= 0 ? lastSame + 1 : this.tray.length;
  }

  pick(id) {
    if (this.state !== 'playing' || this.pending) return false;
    const item = this.pile.find(candidate => candidate.id === id);
    if (!item) return false;
    return this.collect([item], 'pile');
  }

  pickHolding(id) {
    if (this.state !== 'playing' || this.pending) return false;
    const index = this.holding.findIndex(candidate => candidate.id === id);
    if (index === -1) return false;
    const [item] = this.holding.splice(index, 1);
    return this.collect([item], 'holding');
  }

  collect(items, source = 'pile') {
    const incoming = new Set(items.map(item => item.id));
    if (source === 'pile' || source === 'mixed') {
      this.pile = this.pile.filter(item => !incoming.has(item.id));
    }
    if (source === 'holding' || source === 'mixed') {
      this.holding = this.holding.filter(item => !incoming.has(item.id));
    }
    const baseSlot = this.insertIndexFor(items[0].type);
    this.pending = { items, source, remaining: config.flightTime };
    this.emit('collect', {
      source,
      items: items.map((item, idx) => ({
        id: item.id,
        slot: Math.min(TRAY_SIZE - 1, baseSlot + idx),
      })),
    });
    return true;
  }

  // 道具 1：移出最多 3 个槽位物品到上方暂存托盘
  popout(free = false) {
    if ((!free && !this.power.popout) || !this.tray.length) return false;
    const freeSpace = HOLDING_SIZE - this.holding.length;
    if (freeSpace <= 0) return false;
    const count = Math.min(3, this.tray.length, freeSpace);
    const moved = this.tray.splice(0, count);
    const movedIds = new Set(moved.map(item => item.id));
    this.pickHistory = this.pickHistory.filter(id => !movedIds.has(id));
    const startSlot = this.holding.length;
    this.holding.push(...moved);
    if (!free) this.power.popout--;
    this.pending = { remaining: config.flightTime };
    this.emit('popout', {
      items: moved.map((item, idx) => ({ id: item.id, holdingSlot: startSlot + idx })),
    });
    return true;
  }

  // 道具 2：凑齐一组三消（优先凑齐槽位已有物品，从大盆及暂存区吸取）
  magnet() {
    if (!this.power.magnet || (!this.pile.length && !this.holding.length)) return false;
    const topPile = [...this.pile].sort((a, b) => b.level - a.level);
    const pool = [...this.holding, ...topPile];
    const options = [...new Set([...this.tray, ...pool].map(item => item.type))];
    const counts = new Map(options.map(type => [type, this.tray.filter(item => item.type === type).length]));
    const type = options
      .sort((a, b) => counts.get(b) - counts.get(a))
      .find(candidate => {
        const inTray = counts.get(candidate);
        const need = 3 - inTray;
        const available = pool.filter(item => item.type === candidate).length;
        const otherInTray = this.tray.length - inTray;
        return need > 0 && available >= need && otherInTray < TRAY_SIZE;
      });
    if (!type) return false;
    const need = 3 - counts.get(type);
    const chosen = pool.filter(item => item.type === type).slice(0, need);
    this.power.magnet--;
    this.emit('magnet', { itemType: type });
    return this.collect(chosen, 'mixed');
  }

  // 道具 3：撤回最近放入槽位的 1 个物品回到大盆顶部
  undo() {
    if (!this.power.undo || !this.tray.length) return false;
    let targetIndex = -1;
    while (this.pickHistory.length) {
      const candidateId = this.pickHistory.pop();
      const idx = this.tray.findIndex(item => item.id === candidateId);
      if (idx !== -1) {
        targetIndex = idx;
        break;
      }
    }
    if (targetIndex === -1) targetIndex = this.tray.length - 1;
    const [item] = this.tray.splice(targetIndex, 1);
    item.level = Math.max(-1, ...this.pile.filter(other => other.cell === item.cell).map(other => other.level)) + 1;
    this.pile.push(item);
    this.power.undo--;
    this.pending = { remaining: config.flightTime };
    this.emit('undo', { item });
    return true;
  }

  // 道具 4：颠锅摇晃（打乱位置并触发 3D 物理弹起）
  shake() {
    if (!this.power.shake || this.pile.length < 2) return false;
    const reordered = shuffled(this.pile, this.random);
    const positions = this.pile.map(({ cell, x, z, level, angle, tilt }) => ({ cell, x, z, level, angle, tilt }));
    if (reordered.every((item, index) => this.pile[index] === item)) {
      reordered.push(reordered.shift());
    }
    reordered.forEach((item, index) => {
      Object.assign(item, positions[index]);
      item.angle = (this.random() - .5) * 2.2;
    });
    this.power.shake--;
    this.pending = { remaining: config.flightTime };
    this.emit('shake');
    return true;
  }

  // 离线安全救场（移出 3 个或加时 45 秒，每关限 1 次）
  revive() {
    if (this.state !== 'gameover' || this.reviveUsed) return false;
    this.reviveUsed = true;
    if (this.failReason === 'timeout') {
      this.timeLeft = Math.max(this.timeLeft, 0) + config.reviveExtraSeconds;
      this.setState('playing');
      this.emit('revive', { mode: 'time' });
      return true;
    }
    // Tray full -> clear up to 3 items to holding (or return to top of pile if holding is full)
    const freeSpace = HOLDING_SIZE - this.holding.length;
    if (freeSpace > 0) {
      this.setState('playing');
      this.popout(true);
      this.emit('revive', { mode: 'popout' });
      return true;
    }
    // Holding already full -> bounce up to 3 items back into pile
    const returned = this.tray.splice(0, Math.min(3, this.tray.length));
    for (const item of returned) {
      item.level = Math.max(-1, ...this.pile.filter(other => other.cell === item.cell).map(other => other.level)) + 1;
      this.pile.push(item);
    }
    this.setState('playing');
    this.emit('revive', { mode: 'return', items: returned });
    return true;
  }

  tick(dt) {
    if (this.state !== 'playing') return;
    this.time += dt;
    this.timeLeft = Math.max(0, this.timeLeft - dt);
    if (this.timeLeft <= 0 && !this.pending) {
      this.failReason = 'timeout';
      this.setState('gameover');
      return;
    }
    if (!this.pending) return;
    this.pending.remaining -= dt;
    if (this.pending.remaining > 0) return;

    const { items, source } = this.pending;
    this.pending = null;

    if (items && items.length) {
      const insertAt = this.insertIndexFor(items[0].type);
      this.tray.splice(insertAt, 0, ...items);
      if (items.length === 1 && (source === 'pile' || source === 'holding')) {
        this.pickHistory.push(items[0].id);
      }

      const matching = this.tray.filter(item => item.type === items[0].type);
      if (matching.length >= 3) {
        const cleared = matching.slice(0, 3);
        const clearedIds = new Set(cleared.map(item => item.id));
        const slots = cleared.map(item => Math.min(TRAY_SIZE - 1, this.tray.indexOf(item)));
        this.tray = this.tray.filter(item => !clearedIds.has(item.id));
        this.pickHistory = this.pickHistory.filter(id => !clearedIds.has(id));
        this.combo = this.time - this.lastMatch < config.comboWindowSec ? this.combo + 1 : 1;
        this.maxCombo = Math.max(this.maxCombo, this.combo);
        this.lastMatch = this.time;
        const points = config.baseMatchScore + config.comboBonusStep * Math.min(this.combo - 1, 5);
        this.score += points;
        this.bestScore = Math.max(this.bestScore, this.score);
        this.matches++;
        this.pending = { remaining: config.matchTime };
        this.emit('match', { ids: cleared.map(item => item.id), slots, points, combo: this.combo });
        return;
      }
      this.emit('land');
    }

    if (!this.pile.length && !this.tray.length && !this.holding.length) {
      const timeBonus = Math.round(this.timeLeft) * 2;
      this.score += timeBonus;
      this.bestScore = Math.max(this.bestScore, this.score);
      if (this.level === STAGES.length) {
        this.geeseCaught++;
      }
      this.setState('victory');
    } else if (this.tray.length >= TRAY_SIZE) {
      this.failReason = 'full';
      this.setState('gameover');
    } else {
      this.emit('ready');
    }
  }

  action(action, ...args) {
    switch (action) {
      case 'start': return this.start(args[0]);
      case 'restart': return this.start(this.level);
      case 'pause':
        if (this.state !== 'playing') return false;
        this.setState('paused');
        return true;
      case 'resume':
        if (this.state !== 'paused') return false;
        this.setState('playing');
        return true;
      case 'next_level':
        return this.state === 'victory' && this.level < STAGES.length && this.start(this.level + 1);
      case 'title':
        this.reset(this.selected);
        this.setState('title');
        return true;
      case 'previous_stage': return this.select(-1);
      case 'select_next_stage': return this.select(1);
      case 'pick':
      case 'tap': return this.pick(Number(args[0]));
      case 'pick_holding': return this.pickHolding(Number(args[0]));
      case 'popout': return this.state === 'playing' && !this.pending && this.popout(false);
      case 'undo':
      case 'magnet': return this.state === 'playing' && !this.pending && this[action]();
      case 'shuffle':
      case 'shake': return this.state === 'playing' && !this.pending && this.shake();
      case 'revive': return this.revive();
      default: return false;
    }
  }

  stats() {
    return {
      level: this.level,
      score: this.score,
      bestScore: this.bestScore,
      geeseCaught: this.geeseCaught,
      matches: this.matches,
      combo: this.combo,
      maxCombo: this.maxCombo,
      remaining: this.pile.length + this.holding.length,
      pileCount: this.pile.length,
      holding: this.holding.length,
      total: this.total,
      tray: Math.min(this.tray.length, TRAY_SIZE),
      timeLeft: Math.ceil(this.timeLeft),
      popout: this.power.popout,
      magnet: this.power.magnet,
      undo: this.power.undo,
      shake: this.power.shake,
      reviveUsed: Number(this.reviveUsed),
    };
  }
}

export function runSelfTests() {
  const checks = {};
  function check(name, detail, test) {
    try {
      checks[name] = { pass: Boolean(test()), detail };
    } catch (error) {
      checks[name] = { pass: false, detail: error.message };
    }
  }
  const fresh = (level = 1) => {
    const game = new Game();
    game.start(level);
    return game;
  };
  const settle = game => {
    game.tick(config.flightTime + .01);
    game.tick(config.matchTime + .01);
  };

  check('stage_decks_clearable', '8 关渐进牌组均为完整三件套且可从上到下通关。', () => {
    let previous = 0;
    return STAGES.length === 8 && STAGES.every((_, index) => {
      const game = fresh(index + 1);
      const deck = [...game.pile].sort((a, b) => b.level - a.level);
      if (deck.length <= previous || new Set(deck.map(item => item.id)).size !== deck.length) return false;
      previous = deck.length;
      for (const layer of new Set(deck.map(item => item.level))) {
        for (const type of new Set(deck.filter(item => item.level === layer).map(item => item.type))) {
          const triple = deck.filter(item => item.level === layer && item.type === type);
          if (triple.length % 3) return false;
          for (const item of triple) {
            if (!game.pick(item.id)) return false;
            settle(game);
          }
        }
      }
      return game.state === 'victory';
    });
  });

  check('auto_group_and_combo', '同款自动归拢、三消计分与连击加分正常生效。', () => {
    const game = fresh(1);
    const corn = game.pile.filter(item => item.type === 'corn');
    const apple = game.pile.filter(item => item.type === 'apple');
    game.pick(corn[0].id); settle(game);
    game.pick(apple[0].id); settle(game);
    game.pick(corn[1].id); settle(game);
    // Second corn should auto-group next to first corn at index 1
    if (game.tray[0].type !== 'corn' || game.tray[1].type !== 'corn' || game.tray[2].type !== 'apple') return false;
    game.pick(corn[2].id); settle(game);
    const firstScore = game.score;
    game.pick(apple[1].id); settle(game);
    game.pick(apple[2].id); settle(game);
    return firstScore === config.baseMatchScore
      && game.score === config.baseMatchScore * 2 + config.comboBonusStep
      && game.combo === 2
      && game.tray.length === 0;
  });

  check('popout_and_retrieve', '移出道具可将槽位前 3 个移入暂存区，且可点击取回消除。', () => {
    const game = fresh(1);
    const cabbages = game.pile.filter(item => item.type === 'cabbage');
    const ducks = game.pile.filter(item => item.type === 'duck');
    game.pick(cabbages[0].id); settle(game);
    game.pick(ducks[0].id); settle(game);
    if (!game.action('popout')) return false;
    settle(game);
    if (game.tray.length !== 0 || game.holding.length !== 2 || game.power.popout !== 1) return false;
    const heldCabbage = game.holding.find(i => i.type === 'cabbage');
    if (!game.action('pick_holding', heldCabbage.id)) return false;
    settle(game);
    game.pick(cabbages[1].id); settle(game);
    game.pick(cabbages[2].id); settle(game);
    return game.matches === 1 && game.holding.length === 1 && game.tray.length === 0;
  });

  check('undo_and_shake', '撤回精准退回最近点选物品，颠锅保留全部物品 ID 并重排位置。', () => {
    const game = fresh(1);
    const first = game.pile[0].id;
    const second = game.pile.find(item => item.id !== first).id;
    game.pick(first); settle(game);
    game.pick(second); settle(game);
    if (!game.action('undo')) return false;
    settle(game);
    if (game.tray.length !== 1 || game.tray[0].id !== first || !game.pile.some(item => item.id === second)) return false;
    const positions = new Map(game.pile.map(item => [item.id, item.cell]));
    return game.action('shake')
      && game.pile.every(item => positions.has(item.id))
      && game.pile.some(item => positions.get(item.id) !== item.cell)
      && game.power.undo === 1 && game.power.shake === 1;
  });

  check('magnet_triple', '凑齐道具能自动吸出匹配物品完成三消。', () => {
    const game = fresh(1);
    const types = [...new Set(game.pile.map(i => i.type))].slice(0, 5);
    for (const t of types) {
      game.pick(game.pile.find(i => i.type === t).id);
      settle(game);
    }
    if (!game.action('magnet')) return false;
    settle(game);
    return game.matches === 1 && game.power.magnet === 1 && game.tray.length === 4 && game.state === 'playing';
  });

  check('tray_full_and_revive', '7 格未配对槽满判负，使用救场可移出 3 个继续游戏。', () => {
    const game = fresh(8);
    const unique = new Map(game.pile.map(item => [item.type, item.id]));
    for (const id of [...unique.values()].slice(0, 7)) {
      game.pick(id);
      settle(game);
    }
    if (game.state !== 'gameover' || game.tray.length !== 7) return false;
    if (!game.action('revive')) return false;
    settle(game);
    return game.state === 'playing' && game.tray.length === 4 && game.holding.length === 3 && game.reviveUsed;
  });

  check('lifecycle_pause_restart', '暂停冻结动画与计时，恢复后正常落地，重开清空状态。', () => {
    const game = fresh(1);
    game.pick(game.pile[0].id);
    game.action('pause');
    settle(game);
    if (game.tray.length || !game.pending) return false;
    game.action('resume');
    settle(game);
    return game.tray.length === 1 && game.action('restart') && game.state === 'playing' && game.tray.length === 0;
  });

  return checks;
}
