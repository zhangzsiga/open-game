export const config = {
  traySize: 7,
  holdingSize: 3,
  flightTime: 0.28,
  matchTime: 0.22,
  comboWindowSec: 3.6,
  baseMatchScore: 120,
  comboBonusStep: 35,
  reviveExtraSeconds: 45,
  shakeTossVelocity: 6.4,
  bgmVolume: 0.055,
};

export const TRAY_SIZE = config.traySize;
export const HOLDING_SIZE = config.holdingSize;
export const FLIGHT_TIME = config.flightTime;
export const MATCH_TIME = config.matchTime;

export const BOARD = { width: 6.65, depth: 5.25, columnGap: 1.14, rowGap: 1.14 };

export const COLORS = {
  floor: 0xd59450,
  inner: 0xe2a260,
  edge: 0x99512c,
  rim: 0xf2bc76,
  leaf: 0x589a34,
  darkLeaf: 0x2d7338,
  cream: 0xfff1cf,
  stars: ['#ffda65', '#fff4bf', '#ff8d70', '#8fe265'],
};

export const ITEMS = {
  corn: '甜玉米',
  apple: '红苹果',
  carrot: '胡萝卜',
  milk: '鲜牛奶',
  pan: '大铁锅',
  duck: '小黄鸭',
  melon: '冰西瓜',
  bread: '烤面包',
  cheese: '大芝士',
  mushroom: '红蘑菇',
  bell: '铜铃铛',
  cabbage: '大白菜',
  chili: '红辣椒',
  baozi: '热包子',
  eggplant: '紫茄子',
};

// 8 关渐进式《抓大鹅》主题关卡，每一项生成完整三件套，确保 100% 可通关。
export const STAGES = [
  {
    name: '热身小试',
    subtitle: '三秒上手 · 轻松抓鹅',
    seed: 387,
    timeLimit: 90,
    layers: [
      ['cabbage', 'corn', 'apple', 'duck', 'carrot', 'baozi'],
    ],
  },
  {
    name: '早市菜篮',
    subtitle: '新鲜果蔬 · 双层开翻',
    seed: 707,
    timeLimit: 120,
    layers: [
      ['cabbage', 'eggplant', 'chili', 'carrot', 'apple', 'corn'],
      ['baozi', 'melon'],
    ],
  },
  {
    name: '早餐铺子',
    subtitle: '热气腾腾 · 眼疾手快',
    seed: 2094,
    timeLimit: 150,
    layers: [
      ['baozi', 'milk', 'bread', 'cheese', 'pan', 'corn'],
      ['apple', 'mushroom', 'duck', 'bell'],
    ],
  },
  {
    name: '农家小院',
    subtitle: '满盆萌物 · 善用颠锅',
    seed: 1848,
    timeLimit: 165,
    layers: [
      ['cabbage', 'pan', 'bell', 'chili', 'milk', 'melon'],
      ['eggplant', 'baozi', 'duck', 'carrot', 'mushroom'],
    ],
  },
  {
    name: '夜市排档',
    subtitle: '三层高堆 · 连击狂欢',
    seed: 4031,
    timeLimit: 190,
    layers: [
      ['chili', 'eggplant', 'pan', 'corn', 'baozi', 'melon'],
      ['cheese', 'duck', 'milk', 'bread', 'mushroom', 'apple'],
      ['cabbage', 'bell'],
    ],
  },
  {
    name: '年货大集',
    subtitle: '琳琅满目 · 巧用移出',
    seed: 4502,
    timeLimit: 210,
    layers: [
      ['cabbage', 'chili', 'baozi', 'milk', 'corn', 'apple'],
      ['eggplant', 'duck', 'melon', 'mushroom', 'bell', 'pan'],
      ['cheese', 'bread', 'carrot', 'cabbage'],
    ],
  },
  {
    name: '铁锅乱炖',
    subtitle: '十五萌物 · 终极热身',
    seed: 8153,
    timeLimit: 225,
    layers: [
      ['cabbage', 'eggplant', 'chili', 'baozi', 'carrot', 'corn'],
      ['bell', 'duck', 'pan', 'apple', 'bread', 'milk'],
      ['melon', 'cheese', 'mushroom', 'cabbage', 'chili', 'eggplant'],
    ],
  },
  {
    name: '鹅王终极局',
    subtitle: '四层巨山 · 生擒大白鹅',
    seed: 6661,
    timeLimit: 260,
    layers: [
      ['pan', 'cabbage', 'eggplant', 'chili', 'baozi', 'milk'],
      ['cheese', 'mushroom', 'bell', 'duck', 'carrot', 'apple'],
      ['melon', 'bread', 'corn', 'cabbage', 'chili', 'eggplant'],
      ['baozi', 'duck', 'bell'],
    ],
  },
];

export function randomFrom(seed) {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(1664525, state) + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

export function shuffled(values, random) {
  const result = [...values];
  for (let index = result.length - 1; index > 0; index--) {
    const other = Math.floor(random() * (index + 1));
    [result[index], result[other]] = [result[other], result[index]];
  }
  return result;
}

export function makePile(level) {
  const { seed, layers } = STAGES[level - 1];
  const random = randomFrom(seed);
  const cells = Array.from({ length: 20 }, (_, index) => index).filter(index => index !== 0 && index !== 19);
  return layers.flatMap((layer, height) => {
    const types = shuffled(layer.flatMap(type => [type, type, type]), random);
    return shuffled(cells, random).slice(0, types.length).map((cell, index) => ({
      id: height * cells.length + index + 1,
      type: types[index],
      cell,
      x: (cell % 5 - 2) * BOARD.columnGap + (random() - .5) * .20,
      z: (Math.floor(cell / 5) - 1.5) * BOARD.rowGap + (random() - .5) * .20,
      level: height,
      angle: (random() - .5) * 1.85,
      tilt: (random() - .5) * .26,
    }));
  });
}
