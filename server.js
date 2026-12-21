const http = require('http'), fs = require('fs'), path = require('path'), crypto = require('crypto');
const dir = path.join(__dirname, 'app/src/main/assets');
const B = require(path.join(dir, 'engine.js'));
const rooms = new Map();

function state(room, i) {
  return {
    code: room.code, me: i, size: room.size, opts: room.opts,
    names: room.seats.map(s => s.name),
    game: room.game ? B.view(room.game, i) : null
  };
}
function send(room) {
  room.used = Date.now();
  room.seats.forEach((s, i) => s.res && s.res.write('data: ' + JSON.stringify(state(room, i)) + '\n\n'));
}
// advances bots and finished tricks, one step at a time
function tick(room) {
  send(room);
  const g = room.game;
  if (!g || room.timer) return;
  const seat = room.seats[g.turn];
  if (g.phase !== 'collect' && !(g.phase === 'play' && seat.bot)) return;
  room.timer = setTimeout(() => {
    room.timer = null;
    if (g.phase === 'collect') B.collect(g);
    else B.play(g, g.turn, B.botMove(B.view(g, g.turn)));
    tick(room);
  }, g.phase === 'collect' ? 1600 : 800);
}
const clean = name => String(name || 'Игрок').slice(0, 16);
const newSeat = name => ({ name: clean(name), token: crypto.randomBytes(12).toString('hex'), res: null, bot: false });

function api(url, body) {
  if (url === '/create') {
    if (rooms.size >= 500) return { error: 'Сервер переполнен' };
    let code;
    do code = String(crypto.randomInt(1000, 10000)); while (rooms.has(code));
    const opts = {};
    for (const k of Object.keys(B.DEFAULTS)) opts[k] = k === 'limit' ? 12 : !!(body.opts || {})[k];
    const room = { code, size: [2, 3, 4].includes(body.size) ? body.size : 2, opts, seats: [newSeat(body.name)], game: null, used: Date.now() };
    rooms.set(code, room);
    return { code, token: room.seats[0].token };
  }
  const room = rooms.get(String(body.code));
  if (!room) return { error: 'Комната не найдена' };
  if (url === '/join') {
    if (room.game || room.seats.length >= room.size) return { error: 'Мест нет или игра уже идёт' };
    const seat = newSeat(body.name);
    room.seats.push(seat);
    send(room);
    return { code: room.code, token: seat.token };
  }
  const i = room.seats.findIndex(s => s.token === body.token);
  if (i < 0) return { error: 'Вы не в этой комнате' };
  if (url === '/start' && i === 0 && !room.game) {
    while (room.seats.length < room.size) room.seats.push({ name: 'Бот ' + room.seats.length, bot: true });
    room.game = B.create(room.size, room.opts);
  } else if (url === '/play' && room.game) {
    const error = B.play(room.game, i, body.cards);
    if (error) return { error };
  } else if (url === '/next' && room.game) B.next(room.game);
  tick(room);
  return { ok: true };
}

const server = http.createServer((req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  if (req.method === 'OPTIONS') return res.end();
  const u = new URL(req.url, 'http://x');
  if (req.method === 'GET' && u.pathname === '/events') {
    const room = rooms.get(u.searchParams.get('code'));
    const i = room ? room.seats.findIndex(s => s.token && s.token === u.searchParams.get('token')) : -1;
    if (i < 0) { res.statusCode = 404; return res.end(); }
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache' });
    room.seats[i].res = res;
    res.write('data: ' + JSON.stringify(state(room, i)) + '\n\n');
    return;
  }
  if (req.method === 'POST') {
    let raw = '';
    req.on('data', d => { raw += d; if (raw.length > 4000) req.destroy(); });
    req.on('end', () => {
      let out;
      try { out = api(u.pathname, JSON.parse(raw)); } catch { out = { error: 'Неверный запрос' }; }
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify(out));
    });
    return;
  }
  const file = { '/': 'index.html', '/engine.js': 'engine.js' }[u.pathname];
  if (!file) { res.statusCode = 404; return res.end(); }
  res.setHeader('Content-Type', (file.endsWith('js') ? 'text/javascript' : 'text/html') + '; charset=utf-8');
  fs.createReadStream(path.join(dir, file)).pipe(res);
});
setInterval(() => {
  for (const [code, r] of rooms) if (Date.now() - r.used > 2 * 3600e3) { clearTimeout(r.timer); rooms.delete(code); }
  for (const r of rooms.values()) r.seats.forEach(s => s.res && s.res.write(': ping\n\n'));
}, 25000).unref();
server.listen(process.env.PORT || 3000, () => console.log('Буркозел: порт ' + (process.env.PORT || 3000)));
