let floor = makeFloor(1);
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
