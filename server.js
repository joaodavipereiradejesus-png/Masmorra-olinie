
const http = require('http');
const fs = require('fs');
const path = require('path');
const { WebSocketServer } = require('ws');

const W = 20;
const H = 13;

const CLASSES = {
  guerreiro: { hp: 50, atk: 7, def: 2, range: 1, cd: 2 },
  mago:      { hp: 30, atk: 11, def: 0, range: 5, cd: 3 },
  arqueiro:  { hp: 36, atk: 8, def: 1, range: 7, cd: 2 }
};

const MONSTERS = [
  { name: 'Slime',     kind: 'slime',  hp: 8,  atk: 2,  xp: 6,  minFloor: 1 },
  { name: 'Morcego',   kind: 'bat',    hp: 6,  atk: 3,  xp: 8,  minFloor: 1 },
  { name: 'Goblin',    kind: 'goblin', hp: 12, atk: 4,  xp: 12, minFloor: 2 },
  { name: 'Esqueleto', kind: 'skel',   hp: 16, atk: 5,  xp: 18, minFloor: 3 },
  { name: 'Orc',       kind: 'orc',    hp: 26, atk: 7,  xp: 30, minFloor: 4 },
  { name: 'Troll',     kind: 'troll',  hp: 40, atk: 9,  xp: 50, minFloor: 6 },
  { name: 'Ogro',      kind: 'ogre',   hp: 56, atk: 11, xp: 80, minFloor: 8 }
];

const BOSS_NAMES = [
  'Rei Goblin',
  'Lorde Esqueleto',
  'Troll Ancestral',
  'Dragão Menor',
  'Dragão Ancião'
];

function rand(a, b) {
  return Math.floor(Math.random() * (b - a + 1)) + a;
}

let floorNum = 1;
let monsters = [];
let nextMonsterId = 1;
let breakTimer = 0;

const players = new Map();
let nextPlayerId = 1;

let logLines = [
  'Bem-vindos à torre! Derrotem a onda para subir.'
];

let events = [];

function say(msg) {
  logLines.push(msg);
  if (logLines.length > 6) logLines.shift();
}

function playerAtXY(x, y) {
  for (const p of players.values()) {
    if (p.alive && p.x === x && p.y === y) return p;
  }
  return null;
}

function monsterAtXY(x, y) {
  return monsters.find(m => m.x === x && m.y === y);
}

function inside(x, y) {
  return x >= 1 && y >= 1 && x <= W - 2 && y <= H - 2;
}

function freeSpot() {
  for (let i = 0; i < 60; i++) {
    const x = rand(1, W - 2);
    const y = rand(1, H - 2);

    if (
      !monsters.some(m => m.x === x && m.y === y) &&
      !playerAtXY(x, y)
    ) {
      return { x, y };
    }
  }

  return { x: 1, y: 1 };
}

function spawnWave() {
  monsters = [];

  const scale = 1 + (floorNum - 1) * 0.12;
  const isBoss = floorNum % 5 === 0;

  const pool = MONSTERS.filter(t => t.minFloor <= floorNum);

  if (isBoss) {
    const name = BOSS_NAMES[
      Math.min(BOSS_NAMES.length - 1, Math.floor(floorNum / 5) - 1)
    ];

    const hp = Math.round(90 * scale);

    monsters.push({
      id: nextMonsterId++,
      name,
      kind: 'boss',
      boss: true,
      x: Math.floor(W / 2),
      y: 2,
      hp,
      maxHp: hp,
      atk: Math.round(11 * scale),
      xp: 200 + floorNum * 20,
      cd: 0
    });
  }

  const count =
    Math.min(14, 3 + Math.floor(floorNum * 0.8)) +
    (isBoss ? -1 : 0);

  for (let k = 0; k < count; k++) {
    const t = pool[
      rand(Math.max(0, pool.length - 3), pool.length - 1)
    ];

    const p = freeSpot();
    const hp = Math.round(t.hp * scale);

    monsters.push({
      id: nextMonsterId++,
      name: t.name,
      kind: t.kind,
      boss: false,
      x: p.x,
      y: p.y,
      hp,
      maxHp: hp,
      atk: Math.round(t.atk * scale),
      xp: t.xp,
      cd: 0
    });
  }
}

function addPlayer(ws, cls, name) {
  const c = CLASSES[cls] || CLASSES.guerreiro;

  const p = {
    id: nextPlayerId++,
    name: (name || 'Herói').slice(0, 12),
    cls: CLASSES[cls] ? cls : 'guerreiro',

    x: Math.floor(W / 2),
    y: H - 3,

    hp: c.hp,
    maxHp: c.hp,
    atk: c.atk,
    def: c.def,
    range: c.range,
    baseCd: c.cd,

    level: 1,
    xp: 0,
    nextXp: 20,
    potions: 1,

    alive: true,
    cooldown: 0,
    face: 1
  };

  while (playerAtXY(p.x, p.y)) p.x++;

  players.set(ws, p);

  say(p.name + ' entrou como ' + p.cls + '.');

  return p;
}

function levelUp(p) {
  while (p.xp >= p.nextXp) {
    p.xp -= p.nextXp;
    p.level++;

    p.nextXp = Math.round(p.nextXp * 1.5);

    p.maxHp += 8;
    p.hp = p.maxHp;
    p.atk += 1;

    say(p.name + ' subiu para o nível ' + p.level + '!');

    events.push({
      t: 'level',
      x: p.x,
      y: p.y
    });
  }
}

function hitMonster(p, m) {
  const dmg = Math.max(1, p.atk + rand(-1, 2));

  m.hp -= dmg;

  events.push({
    t: 'hit',
    x: m.x,
    y: m.y,
    n: dmg,
    fx: p.x,
    fy: p.y,
    cls: p.cls
  });

  if (m.hp <= 0) {
    say(p.name + ' derrotou ' + m.name + '! (+' + m.xp + ' xp)');

    events.push({
      t: 'die',
      x: m.x,
      y: m.y
    });

    monsters.splice(monsters.indexOf(m), 1);

    for (const q of players.values()) {
      if (q.alive) {
        q.xp += q === p ? m.xp : Math.round(m.xp / 2);
        levelUp(q);
      }
    }

    if (Math.random() < 0.25) {
      p.potions++;
      say(p.name + ' achou uma poção.');
    }
  }
}

function nearestMonster(p) {
  let best = null;
  let bd = 99;

  for (const m of monsters) {
    const d =
      Math.abs(m.x - p.x) +
      Math.abs(m.y - p.y);

    if (d <= p.range && d < bd) {
      best = m;
      bd = d;
    }
  }

  return best;
}

function nextFloor() {
  floorNum++;

  say(
    'Andar ' + floorNum +
    (floorNum % 5 === 0 ? ' - um chefe apareceu!' : '') +
    '.'
  );

  for (const p of players.values()) {
    if (!p.alive) {
      p.alive = true;
      p.hp = Math.round(p.maxHp / 2);
    } else {
      p.hp = Math.min(
        p.maxHp,
        p.hp + Math.round(p.maxHp * 0.3)
      );
    }
  }

  spawnWave();

  events.push({ t: 'floor' });
}

function handleAction(ws, msg) {
  const p = players.get(ws);

  if (!p || !p.alive) return;

  if (msg.type === 'move') {
    const nx = p.x + msg.dx;
    const ny = p.y + msg.dy;

    if (Math.abs(msg.dx) + Math.abs(msg.dy) !== 1) return;

    if (msg.dx) p.face = msg.dx;

    if (!inside(nx, ny)) return;

    const m = monsterAtXY(nx, ny);

    if (m) {
      if (p.cooldown <= 0) {
        hitMonster(p, m);
        p.cooldown = p.baseCd;
      }
    } else if (!playerAtXY(nx, ny)) {
      p.x = nx;
      p.y = ny;
    }

  } else if (msg.type === 'attack') {
    if (p.cooldown > 0) return;

    const m = nearestMonster(p);

    if (m) {
      hitMonster(p, m);
      p.cooldown = p.baseCd;

      if (m.x !== p.x) {
        p.face = Math.sign(m.x - p.x);
      }
    }

  } else if (msg.type === 'potion') {
    if (p.potions > 0 && p.hp < p.maxHp) {
      p.potions--;

      p.hp = Math.min(p.maxHp, p.hp + 20);

      say(p.name + ' bebeu uma poção.');

      events.push({
        t: 'heal',
        x: p.x,
        y: p.y
      });
    }
  }
}

function tick() {
  const alive = [...players.values()].filter(p => p.alive);

  for (const p of players.values()) {
    if (p.cooldown > 0) p.cooldown--;
  }

  if (!alive.length) {
    if (players.size) {
      say('Todos caíram. A torre recomeça no andar 1.');

      floorNum = 1;
      spawnWave();

      for (const p of players.values()) {
        const c = CLASSES[p.cls];

        Object.assign(p, {
          x: Math.floor(W / 2),
          y: H - 3,
          hp: c.hp,
          maxHp: c.hp,
          atk: c.atk,
          def: c.def,
          level: 1,
          xp: 0,
          nextXp: 20,
          potions: 1,
          alive: true,
          cooldown: 0
        });
      }
    }

    return;
  }

  if (!monsters.length) {
    if (breakTimer === 0) {
      breakTimer = 4;
      say('Onda vencida! Subindo a torre...');
    }

    breakTimer--;

    if (breakTimer === 0) {
      nextFloor();
    }

    return;
  }

  for (const m of monsters) {
    if (m.cd > 0) {
      m.cd--;
      continue;
    }

    let target = null;
    let bd = 99;

    for (const p of alive) {
      const d =
        Math.abs(p.x - m.x) +
        Math.abs(p.y - m.y);

      if (d < bd) {
        bd = d;
        target = p;
      }
    }

    if (!target) continue;

    if (bd === 1) {
      const dmg = Math.max(
        1,
        m.atk + rand(-1, 1) - target.def
      );

      target.hp -= dmg;

      events.push({
        t: 'hurt',
        x: target.x,
        y: target.y,
        n: dmg
      });

      m.cd = 1;

      if (target.hp <= 0) {
        target.hp = 0;
        target.alive = false;

        say(target.name + ' caiu! Vença a onda para reviver.');
      }

      continue;
    }

    const dx = Math.sign(target.x - m.x);
    const dy = Math.sign(target.y - m.y);

    const opts =
      Math.abs(target.x - m.x) > Math.abs(target.y - m.y)
        ? [[dx, 0], [0, dy]]
        : [[0, dy], [dx, 0]];

    for (const [ox, oy] of opts) {
      if (!ox && !oy) continue;

      const nx = m.x + ox;
      const ny = m.y + oy;

      if (
        inside(nx, ny) &&
        !monsterAtXY(nx, ny) &&
        !playerAtXY(nx, ny)
      ) {
        m.x = nx;
        m.y = ny;
        break;
      }
    }

    m.cd = m.boss ? 1 : (m.kind === 'bat' ? 0 : 1);
  }
}

function snapshotFor(ws, ev) {
  const me = players.get(ws);

  return JSON.stringify({
    type: 'state',
    me: me ? me.id : null,
    floor: floorNum,
    W,
    H,
    monsters,
    players: [...players.values()],
    log: logLines,
    events: ev,
    wait: breakTimer > 0
  });
}

function broadcast() {
  const ev = events;
  events = [];

  for (const ws of players.keys()) {
    if (ws.readyState === 1) {
      ws.send(snapshotFor(ws, ev));
    }
  }
}

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.css': 'text/css'
};

const server = http.createServer((req, res) => {
  const file = req.url === '/'
    ? '/index.html'
    : req.url.split('?')[0];

  const full = path.join(
    __dirname,
    'public',
    path.normalize(file).replace(/^(\.\.[\/\\])+/, '')
  );

  fs.readFile(full, (err, data) => {
    if (err) {
      res.writeHead(404);
      res.end('Não encontrado');
      return;
    }

    res.writeHead(200, {
      'Content-Type':
        MIME[path.extname(full)] || 'text/plain'
    });

    res.end(data);
  });
});

const wss = new WebSocketServer({ server });

wss.on('connection', ws => {
  ws.on('message', raw => {
    let msg;

    try {
      msg = JSON.parse(raw);
    } catch {
      return;
    }

    if (msg.type === 'join' && !players.has(ws)) {
      addPlayer(ws, msg.cls, msg.name);
    } else {
      handleAction(ws, msg);
    }

    broadcast();
  });

  ws.on('close', () => {
    const p = players.get(ws);

    if (p) {
      say(p.name + ' saiu.');
    }

    players.delete(ws);
    broadcast();
  });
});

spawnWave();

setInterval(() => {
  tick();
  broadcast();
}, 700);

const PORT = process.env.PORT || 3000;

server.listen(PORT, () => {
  console.log('Torre rodando na porta ' + PORT);
});
