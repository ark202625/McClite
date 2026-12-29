const http = require('http')
const mineflayer = require('mineflayer')
const { MC_HOST, MC_PORT = 25565, MC_USER = 'McClite', MC_AUTH = 'microsoft', MC_VERSION, PASS, PORT = 3000 } = process.env
if (!MC_HOST) throw new Error('Set MC_HOST')
if (process.env.RENDER && !PASS) throw new Error('Set PASS: a Render page is public')

let bot = null, chat = [], seen = Date.now()
const log = t => { chat.push(String(t)); chat = chat.slice(-6); console.log(String(t)) }

function join () {
  if (bot) return
  log('Joining ' + MC_HOST + ':' + MC_PORT + ' with ' + MC_AUTH + ' sign-in...')
  bot = mineflayer.createBot({ host: MC_HOST, port: +MC_PORT, username: MC_USER, auth: MC_AUTH, version: MC_VERSION || false, viewDistance: 'tiny' })
  bot.once('spawn', () => log('Joined the server'))
  bot.on('messagestr', log)
  bot.on('death', () => log('You died'))
  bot.on('error', e => log(e.message))
  bot.on('kicked', r => log('Kicked: ' + JSON.stringify(r)))
  bot.on('end', () => { log('Disconnected. Tap Join to return.'); bot = null })
}

function state () {
  if (!bot?.entity) return { chat }
  const p = bot.entity.position, map = []
  for (let z = -7; z <= 7; z++) for (let x = -7; x <= 7; x++) {
    let name = 'air', h = 0
    for (let y = 3; y >= -6; y--) {
      const b = bot.blockAt(p.offset(x, y, z))
      if (b && !b.name.endsWith('air')) { name = b.name; h = y; break }
    }
    map.push([name, h])
  }
  const mobs = Object.values(bot.entities).filter(e => e !== bot.entity && e.position.distanceTo(p) < 8)
    .map(e => [e.position.x - p.x, e.position.z - p.z])
  return { chat, map, mobs, yaw: bot.entity.yaw, hp: bot.health, food: bot.food, pos: p.floored(), item: bot.heldItem?.name || 'empty hand' }
}

async function act (a, v) {
  if (a === 'join') return join()
  if (!bot?.entity) return
  const me = bot.entity, p = me.position
  const ahead = y => bot.blockAt(p.offset(-Math.sin(me.yaw), y, -Math.cos(me.yaw)))
  if (['forward', 'back', 'left', 'right', 'jump'].includes(a)) bot.setControlState(a, v === '1')
  if (a === 'turn') await bot.look(me.yaw + +v, 0, true)
  if (a === 'dig') {
    const b = [ahead(1), ahead(0), ahead(-1)].find(b => b && bot.canDigBlock(b))
    if (b) await bot.dig(b)
  }
  if (a === 'place') {
    const floor = ahead(-1)
    if (floor && bot.heldItem) await bot.placeBlock(floor, floor.position.offset(0, 1, 0).minus(floor.position))
  }
  if (a === 'hit') {
    const e = bot.nearestEntity(e => e !== me && e.type !== 'player' && e.position.distanceTo(p) < 4)
    if (e) bot.attack(e)
  }
  if (a === 'eat') await bot.consume()
  if (a === 'next') {
    const items = bot.inventory.items()
    const i = items.findIndex(x => x.name === bot.heldItem?.name)
    if (items.length) await bot.equip(items[(i + 1) % items.length], 'hand')
  }
  if (a === 'say' && v) bot.chat(v.slice(0, 200))
}

const page = `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>McClite</title>
<style>body{margin:auto;max-width:420px;padding:8px;font:16px sans-serif;background:#1d2b1f;color:#eee;user-select:none}
canvas{width:100%;background:#000}div.g{display:grid;grid-template-columns:repeat(3,1fr);gap:6px}
button,input{font:inherit;padding:14px;border:0;border-radius:4px;touch-action:none}input{width:100%;box-sizing:border-box;margin-top:6px}</style>
<canvas id="c" width="300" height="300"></canvas><p id="i">Tap Join</p><div class="g" id="g"></div>
<input id="s" placeholder="Chat, then press Enter"><pre id="l" style="white-space:pre-wrap"></pre>
<script>
const send=(a,v='')=>fetch('/a?a='+a+'&v='+encodeURIComponent(v),{method:'POST'})
for(const [t,a,v] of [['Turn left','turn',.4],['Forward','forward'],['Turn right','turn',-.4],['Left','left'],['Back','back'],['Right','right'],['Jump','jump'],['Dig','dig'],['Place','place'],['Hit','hit'],['Eat','eat'],['Next item','next'],['Join','join']]){
const b=document.createElement('button');b.textContent=t;g.append(b)
if(['forward','back','left','right','jump'].includes(a)){b.onpointerdown=()=>send(a,1);b.onpointerup=b.onpointercancel=b.onpointerleave=()=>send(a,0)}else b.onclick=()=>send(a,v)}
s.onkeydown=e=>{if(e.key=='Enter'){send('say',s.value);s.value=''}}
const x=c.getContext('2d')
async function tick(){try{const d=await(await fetch('/s')).json();l.textContent=d.chat.join('\\n')
if(d.map){d.map.forEach(([n,h],k)=>{let hue=0;for(const ch of n)hue=(hue*31+ch.charCodeAt(0))%360
if(/grass|leaves/.test(n))hue=110;if(/water/.test(n))hue=220;if(/dirt|log|plank/.test(n))hue=30
x.fillStyle=n=='air'?'#000':'hsl('+hue+','+(/stone/.test(n)?5:45)+'%,'+(40+h*5)+'%)';x.fillRect(k%15*20,(k/15|0)*20,20,20)})
x.fillStyle='red';for(const [a,b] of d.mobs)x.fillRect(146+a*20,146+b*20,8,8)
x.save();x.translate(150,150);x.rotate(-d.yaw);x.fillStyle='#fff';x.beginPath();x.moveTo(0,-12);x.lineTo(8,9);x.lineTo(-8,9);x.fill();x.restore()
i.textContent='Health '+Math.round(d.hp)+', food '+d.food+', holding '+d.item+', at '+d.pos.x+' '+d.pos.y+' '+d.pos.z}}catch{}setTimeout(tick,600)}
tick()
</script>`

http.createServer(async (req, res) => {
  const given = Buffer.from((req.headers.authorization || '').slice(6), 'base64').toString().split(':').slice(1).join(':')
  if (PASS && given !== PASS) return res.writeHead(401, { 'WWW-Authenticate': 'Basic realm="McClite"' }).end()
  seen = Date.now()
  const u = new URL(req.url, 'http://x')
  if (u.pathname === '/s') return res.end(JSON.stringify(state()))
  if (u.pathname === '/a' && req.method === 'POST') {
    try { await act(u.searchParams.get('a'), u.searchParams.get('v')) } catch (e) { log(e.message) }
    return res.end()
  }
  res.setHeader('Content-Type', 'text/html'); res.end(page)
}).listen(PORT)

// Stop moving if the phone drops; leave after 2 idle minutes so it never AFKs
setInterval(() => {
  const idle = Date.now() - seen
  if (bot?.entity && idle > 2000) bot.clearControlStates()
  if (bot && idle > 120000) bot.quit()
}, 1000)
