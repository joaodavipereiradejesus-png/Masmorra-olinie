const http = require('http');
const fs = require('fs');
const path = require('path');
const { WebSocketServer } = require('ws');

const COLS = 40, ROWS = 28;
const WALL = 0, FLOOR = 1, STAIRS = 2;

const CLASSES = {
  guerreiro: { hp: 45, atk: 6, def: 2, range: 1 },
  mago:      { hp: 28, atk: 9, def: 0, range: 4 },
  arqueiro:  { hp: 34, atk: 7, def: 1, range: 6 }
};

const MONSTERS = [
  { name: 'Rato',      ch: 'r', hp: 6,  atk: 2,  xp: 5,   minFloor: 1 },
  { name: 'Morcego',   ch: 'b', hp: 5,  atk: 3,  xp: 7,   minFloor: 1 },
  { name: 'Goblin',    ch: 'g', hp: 10, atk: 4,  xp: 12,  minFloor: 2 },
  { name: 'Esqueleto', ch: 's', hp: 14, atk: 5,  xp: 18,  minFloor: 3 },
  { name: 'Orc',       ch: 'O', hp: 22, atk: 7,  xp: 30,  minFloor: 4 },
  { name: 'Troll',     ch: 'T', hp: 34, atk: 9,  xp: 50,  minFloor: 6 },
  { name: 'Ogro',      ch: 'G', hp: 48, atk: 11, xp: 80,  minFloor: 8 }
];

const BOSS_NAMES = ['Rei Goblin', 'Lorde Esqueleto', 'Troll Ancestral', 'Dragão Menor', 'Dragão Ancião'];

function rand(a, b) { return Math.floor(Math.random() * (b - a + 1)) + a; }
function grid(fill) { return Array.from({ length: ROWS }, () => Array(COLS).fill(fill)); }
function center(r) { return { x: Math.floor(r.x + r.w / 2), y: Math.floor(r.y + r.h / 2) }; }

function makeFloor(num) {
  const map = grid(WALL);
  const rooms = [];
  for (let i = 0; i < 70; i++) {
    const w = rand(4, 9), h = rand(4, 7);
    const x = rand(1, COLS - w - 2), y = rand(1, ROWS - h - 2);
    const overlap = rooms.some(o => x < o.x + o.w + 1 && x + w + 1 > o.x && y < o.y + o.h + 1 && y + h + 1 > o.y);
    if (overlap) continue;
    for (let yy = y; yy < y + h; yy++) for (let xx = x; xx < x + w; xx++) map[yy][xx] = FLOOR;
    const room = { x, y, w, h };
    if (rooms.length) {
      const a = center(rooms[rooms.length - 1]), b = center(room);
      const hFirst = Math.random() < 0.5;
      const carveH = (x1, x2, yy) => { for (let xx = Math.min(x1, x2); xx <= Math.max(x1, x2); xx++) map[yy][xx] = FLOOR; };
      const carveV = (y1, y2, xx) => { for (let yy = Math.min(y1, y2); yy <= Math.max(y1, y2); yy++) map[yy][xx] = FLOOR; };
      if (hFirst) { carveH(a.x, b.x, a.y); carveV(a.y, b.y, b.x); }
      else { carveV(a.y, b.y, a.x); carveH(a.x, b.x, b.y); }
    }
    rooms.push(room);
  }
  const last = center(rooms[rooms.length - 1]);
  map[last.y][last.x] = STAIRS;

  const scale = 1 + (num - 1) * 0.12;
  const monsters = [];
  const isBossFloor = num % 5 === 0;
  const pool = MONSTERS.filter(t => t.minFloor <= num);
  let id = 1;
  for (let i = 1; i < rooms.length; i++) {
    const isLast = i === rooms.length - 1;
    if (isBossFloor && isLast) {
      const bn = BOSS_NAMES[Math.min(BOSS_NAMES.length - 1, Math.floor(num / 5) - 1)];
      const c = center(rooms[i]);
      monsters.push({ id: id++, name: bn, ch: 'B', boss: true, x: c.x - 1, y: c.y,
        hp: Math.round(80 * scale), maxHp: Math.round(80 * scale), atk: Math.round(10 * scale), xp: 200 + num * 20 });
      continue;
    }
    const count = rand(1, 2 + Math.floor(num / 3));
    for (let k = 0; k < count; k++) {
      const t = pool[rand(Math.max(0, pool.length - 3), pool.length - 1)];
      const x = rand(rooms[i].x, rooms[i].x + rooms[i].w - 1);
      const y = rand(rooms[i].y, rooms[i].y + rooms[i].h - 1);
      if (map[y][x] !== FLOOR || monsters.some(m => m.x === x && m.y === y)) continue;
      const hp = Math.round(t.hp * scale);
      monsters.push({ id: id++, name: t.name, ch: t.ch, boss: false, x, y, hp, maxHp: hp, atk: Math.round(t.atk * scale), xp: t.xp });
    }
  }

  const items = [];
  for (let i = 0; i < rooms.length; i++) {
    if (Math.random() < 0.6) {
      const x = rand(rooms[i].x, rooms[i].x + rooms[i].w - 1);
      const y = rand(rooms[i].y, rooms[i].y + rooms[i].h - 1);
      if (map[y][x] !== FLOOR) continue;
      const r = Math.random();
      const type = r < 0.5 ? 'potion' : r < 0.7 ? 'sword' : r < 0.9 ? 'armor' : 'gold';
      items.push({ x, y, type });
    }
  }
  return { num, map, rooms, monsters, items, start: center(rooms[0]) };
}let floor = makeFloor(1);
const players = new Map();
let nextPlayerId = 1;
let logLines = ['Bem-vindos à masmorra. Desçam as escadas (>).'];

function say(msg) {
  logLines.push(msg);
  if (logLines.length > 6) logLines.shift();
}

function walkable(x, y) {
  return x >= 0 && y >= 0 && x < COLS && y < ROWS && floor.map[y][x] !== WALL;
}
function monsterAt(x, y) { return floor.monsters.find(m => m.x === x && m.y === y); }
function playerAt(x, y) { for (const p of players.values()) if (p.alive && p.x === x && p.y === y) return p; return null; }

function addPlayer(ws, cls, name) {
  const c = CLASSES[cls] || CLASSES.guerreiro;
  const p = {
    id: nextPlayerId++, name: (name || 'Herói').slice(0, 12), cls: CLASSES[cls] ? cls : 'guerreiro',
    x: floor.start.x, y: floor.start.y,
    hp: c.hp, maxHp: c.hp, atk: c.atk, def: c.def, range: c.range,
    level: 1, xp: 0, nextXp: 20, potions: 1, alive: true, cooldown: 0
  };
  while (playerAt(p.x, p.y)) { p.x++; if (!walkable(p.x, p.y)) { p.x = floor.start.x; break; } }
  players.set(ws, p);
  say(p.name + ' entrou como ' + p.cls + '.');
  return p;
}

function levelUp(p) {
  while (p.xp >= p.nextXp) {
    p.xp -= p.nextXp; p.level++;
    p.nextXp = Math.round(p.nextXp * 1.5);
    p.maxHp += 8; p.hp = p.maxHp; p.atk += 1;
    say(p.name + ' subiu para o nível ' + p.level + '!');
  }
}

function pickUp(p) {
  const i = floor.items.findIndex(it => it.x === p.x && it.y === p.y);
  if (i < 0) return;
  const it = floor.items[i];
  if (it.type === 'potion') { p.potions++; say(p.name + ' pegou uma poção.'); }
  if (it.type === 'sword') { p.atk++; say(p.name + ' achou uma espada melhor (+1 ataque).'); }
  if (it.type === 'armor') { p.def++; say(p.name + ' achou uma armadura (+1 defesa).'); }
  if (it.type === 'gold') { p.xp += 10; say(p.name + ' achou um tesouro (+10 xp).'); levelUp(p); }
  floor.items.splice(i, 1);
}

function hitMonster(p, m) {
  const dmg = Math.max(1, p.atk + rand(-1, 2));
  m.hp -= dmg;
  if (m.hp <= 0) {
    say(p.name + ' derrotou ' + m.name + '! (+' + m.xp + ' xp)');
    floor.monsters.splice(floor.monsters.indexOf(m), 1);
    for (const q of players.values()) if (q.alive) { q.xp += Math.round(m.xp / 2); levelUp(q); }
    p.xp += Math.round(m.xp / 2); levelUp(p);
  }
}

function nearestMonsterInRange(p) {
  let best = null, bd = 99;
  for (const m of floor.monsters) {
    const d = Math.abs(m.x - p.x) + Math.abs(m.y - p.y);
    if (d <= p.range && d < bd) { best = m; bd = d; }
  }
  return best;
}

function nextFloor() {
  const num = floor.num + 1;
  floor = makeFloor(num);
  for (const p of players.values()) {
    p.x = floor.start.x; p.y = floor.start.y;
    if (!p.alive) { p.alive = true; p.hp = Math.round(p.maxHp / 2); }
  }
  say('Andar ' + num + (num % 5 === 0 ? ' - cuidado, tem um chefe!' : '') + '.');
}

function handleAction(ws, msg) {
  const p = players.get(ws);
  if (!p || !p.alive) return;
  if (msg.type === 'move') {
    const nx = p.x + msg.dx, ny = p.y + msg.dy;
    if (Math.abs(msg.dx) + Math.abs(msg.dy) !== 1 || !walkable(nx, ny)) return;
    const m = monsterAt(nx, ny);
    if (m) { hitMonster(p, m); }
    else if (!playerAt(nx, ny)) {
      p.x = nx; p.y = ny; pickUp(p);
      if (floor.map[ny][nx] === STAIRS) { nextFloor(); return; }
    }
  } else if (msg.type === 'attack') {
    if (p.cooldown > 0) return;
    const m = nearestMonsterInRange(p);
    if (m) { hitMonster(p, m); p.cooldown = p.range > 1 ? 2 : 1; }
  } else if (msg.type === 'potion') {
    if (p.potions > 0 && p.hp < p.maxHp) {
      p.potions--; p.hp = Math.min(p.maxHp, p.hp + 15);
      say(p.name + ' bebeu uma poção.');
    }
  }
}

function monstersTick() {
  const alive = [...players.values()].filter(p => p.alive);
  if (!alive.length) return;
  for (const m of floor.monsters) {
    let target = null, bd = 99;
    for (const p of alive) {
      const d = Math.abs(p.x - m.x) + Math.abs(p.y - m.y);
      if (d < bd) { bd = d; target = p; }
    }
    if (!target || bd > 10) continue;
    if (bd === 1) {
      const dmg = Math.max(1, m.atk + rand(-1, 1) - target.def);
      target.hp -= dmg;
      if (target.hp <= 0) {
        target.hp = 0; target.alive = false;
        say(target.name + ' caiu! Um aliado precisa descer as escadas para reviver.');
      }
      continue;
    }
    const dx = Math.sign(target.x - m.x), dy = Math.sign(target.y - m.y);
    const opts = Math.abs(target.x - m.x) > Math.abs(target.y - m.y) ? [[dx, 0], [0, dy]] : [[0, dy], [dx, 0]];
    for (const [ox, oy] of opts) {
      if (!ox && !oy) continue;
      const nx = m.x + ox, ny = m.y + oy;
      if (walkable(nx, ny) && !monsterAt(nx, ny) && !playerAt(nx, ny)) { m.x = nx; m.y = ny; break; }
    }
  }
  for (const p of players.values()) if (p.cooldown > 0) p.cooldown--;
  if (players.size && ![...players.values()].some(p => p.alive)) {
    say('Todos caíram. Recomeçando do andar 1...');
    floor = makeFloor(1);
    for (const p of players.values()) {
      const c = CLASSES[p.cls];
      Object.assign(p, { x: floor.start.x, y: floor.start.y, hp: c.hp, maxHp: c.hp, atk: c.atk, def: c.def,
        level: 1, xp: 0, nextXp: 20, potions: 1, alive: true, cooldown: 0 });
    }
  }
}

function snapshotFor(ws) {
  const me = players.get(ws);
  return JSON.stringify({
    type: 'state', me: me ? me.id : null, floor: floor.num,
    map: floor.map, monsters: floor.monsters, items: floor.items,
    players: [...players.values()], log: logLines
  });
}

function broadcast() {
  for (const ws of players.keys()) if (ws.readyState === 1) ws.send(snapshotFor(ws));
}

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css' };
const server = http.createServer((req, res) => {
  const file = req.url === '/' ? '/index.html' : req.url.split('?')[0];
  const full = path.join(__dirname, 'public', path.normalize(file).replace(/^(\.\.[\/\\])+/, ''));
  fs.readFile(full, (err, data) => {
    if (err) { res.writeHead(404); res.end('Não encontrado'); return; }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(full)] || 'text/plain' });
    res.end(data);
  });
});

const wss = new WebSocketServer({ server });
wss.on('connection', ws => {
  ws.on('message', raw => {
    let msg; try { msg = JSON.parse(raw); } catch { return; }
    if (msg.type === 'join' && !players.has(ws)) addPlayer(ws, msg.cls, msg.name);
    else handleAction(ws, msg);
    broadcast();
  });
  ws.on('close', () => {
    const p = players.get(ws);
    if (p) say(p.name + ' saiu.');
    players.delete(ws);
    broadcast();
  });
});

setInterval(() => { monstersTick(); broadcast(); }, 900);

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => console.log('Masmorra rodando na porta ' + PORT));
