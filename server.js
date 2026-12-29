const http = require('http')
const mineflayer = require('mineflayer')
const { MC_HOST, MC_PORT = 25565, MC_USER = 'McClite', MC_AUTH = 'offline', MC_VERSION, PASS, PORT = 3000 } = process.env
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
  bot.on('error', e => { log(e.message); console.log(e.stack) })
  bot.on('kicked', r => log('Kicked: ' + JSON.stringify(r)))
  bot.on('end', () => { log('Disconnected. Tap Join to return.'); bot = null })
}

const living = e => ['hostile', 'mob', 'animal', 'ambient', 'water_creature', 'passive'].includes(e.type)

// Blocks around the player, for the 3D view
function world () {
  if (!bot?.entity) return {}
  const b = bot.entity.position.floored(), o = [b.x - 12, b.y - 4, b.z - 12], pal = ['air'], cells = []
  for (let y = 0; y < 12; y++) for (let z = 0; z < 25; z++) for (let x = 0; x < 25; x++) {
    const n = bot.blockAt(b.offset(x - 12, y - 4, z - 12), false)?.name || 'air'
    const name = n.endsWith('air') ? 'air' : n
    let i = pal.indexOf(name)
    if (i < 0) i = pal.push(name) - 1
    cells.push(i)
  }
  return { o, pal, cells }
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
  const eye = [p.x, p.y + 1.62, p.z]
  const mobs = Object.values(bot.entities).filter(e => living(e) && e.position.distanceTo(p) < 8)
    .map(e => [e.position.x - p.x, e.position.z - p.z, e.position.y - p.y])
  return { chat, map, mobs, eye, yaw: bot.entity.yaw, hp: bot.health, food: bot.food, pos: p.floored(), item: bot.heldItem?.name || 'empty hand' }
}

async function act (a, v) {
  if (a === 'join') return join()
  if (!bot?.entity) return
  const me = bot.entity, p = me.position
  const ahead = y => bot.blockAt(p.offset(-Math.sin(me.yaw), y, -Math.cos(me.yaw)))
  if (['forward', 'back', 'left', 'right', 'jump'].includes(a)) bot.setControlState(a, v === '1')
  if (a === 'turn') await bot.look(me.yaw + +v, 0, true)
  if (a === 'dig' && !bot.targetDigBlock) {
    const b = [ahead(1), ahead(0), ahead(-1)].find(b => b && bot.canDigBlock(b))
    if (b) await bot.dig(b)
  }
  if (a === 'place') {
    const floor = ahead(-1)
    if (floor && bot.heldItem) await bot.placeBlock(floor, floor.position.offset(0, 1, 0).minus(floor.position))
  }
  if (a === 'hit') {
    const e = bot.nearestEntity(e => living(e) && e.position.distanceTo(p) < 4)
    if (e) bot.attack(e)
  }
  if (a === 'eat' && bot.heldItem) await bot.consume()
  if (a === 'next') {
    const items = bot.inventory.items()
    const i = items.findIndex(x => x.name === bot.heldItem?.name)
    if (items.length) await bot.equip(items[(i + 1) % items.length], 'hand')
  }
  if (a === 'say' && v) bot.chat(v.slice(0, 200))
}

const page = `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>McClite</title>
<style>body{margin:auto;max-width:420px;padding:8px;font:16px sans-serif;background:#1d2b1f;color:#eee;user-select:none}
canvas{width:100%;background:#000}#c{width:50%;display:block;margin:6px auto}div.g{display:grid;grid-template-columns:repeat(3,1fr);gap:6px}
button,input{font:inherit;padding:14px;border:0;border-radius:4px;touch-action:none}input{width:100%;box-sizing:border-box;margin-top:6px}</style>
<canvas id="v" width="160" height="100" style="image-rendering:pixelated"></canvas><canvas id="c" width="300" height="300"></canvas><p id="i">Tap Join</p><div class="g" id="g"></div>
<input id="s" placeholder="Chat, then press Enter"><pre id="l" style="white-space:pre-wrap"></pre>
<script>
const send=(a,v='')=>fetch('/a?a='+a+'&v='+encodeURIComponent(v),{method:'POST'})
for(const [t,a,v] of [['Turn left','turn',.4],['Forward','forward'],['Turn right','turn',-.4],['Left','left'],['Back','back'],['Right','right'],['Jump','jump'],['Dig','dig'],['Place','place'],['Hit','hit'],['Eat','eat'],['Next item','next'],['Join','join']]){
const b=document.createElement('button');b.textContent=t;g.append(b)
if(['forward','back','left','right','jump'].includes(a)){b.onpointerdown=()=>send(a,1);b.onpointerup=b.onpointercancel=b.onpointerleave=()=>send(a,0)}else b.onclick=()=>send(a,v)}
s.onkeydown=e=>{if(e.key=='Enter'){send('say',s.value);s.value=''}}
const x=c.getContext('2d')
async function tick(){try{const d=await(await fetch('/s')).json();l.textContent=d.chat.join('\\n')
if(d.map){P=d;draw()
d.map.forEach(([n,h],k)=>{let hue=0;for(const ch of n)hue=(hue*31+ch.charCodeAt(0))%360
if(/grass|leaves/.test(n))hue=110;if(/water/.test(n))hue=220;if(/dirt|log|plank/.test(n))hue=30
x.fillStyle=n=='air'?'#000':'hsl('+hue+','+(/stone/.test(n)?5:45)+'%,'+(40+h*5)+'%)';x.fillRect(k%15*20,(k/15|0)*20,20,20)})
x.fillStyle='red';for(const [a,b] of d.mobs)x.fillRect(146+a*20,146+b*20,8,8)
x.save();x.translate(150,150);x.rotate(-d.yaw);x.fillStyle='#fff';x.beginPath();x.moveTo(0,-12);x.lineTo(8,9);x.lineTo(-8,9);x.fill();x.restore()
i.textContent='Health '+Math.round(d.hp)+', food '+d.food+', holding '+d.item+', at '+d.pos.x+' '+d.pos.y+' '+d.pos.z}}catch{}setTimeout(tick,300)}
tick()
let W,P
const C=[[/water/,[50,100,220]],[/lava/,[240,110,20]],[/leaves/,[50,120,40]],[/grass_block|moss/,[95,160,60]],[/log|wood|plank/,[150,110,65]],[/dirt|mud/,[130,90,60]],[/sand/,[215,200,140]],[/deepslate|black/,[70,70,75]],[/stone|ore|cobble|gravel/,[130,130,130]],[/snow|white|quartz/,[230,230,235]]]
const rgb=n=>(C.find(c=>c[0].test(n))||[0,[160,120,160]])[1]
const g3=v.getContext('2d'),img=g3.createImageData(160,100)
function draw(){if(!W||!P)return
const [ex,ey,ez]=P.eye,fx=-Math.sin(P.yaw),fz=-Math.cos(P.yaw),depth=[]
for(let j=0;j<100;j++)for(let i=0;i<160;i++){const sx=(i/160-.5)*1.6,sy=.5-j/100
const d=[fx-fz*sx,sy,fz+fx*sx],q=[ex-W.o[0],ey-W.o[1],ez-W.o[2]],m=q.map(Math.floor),st=d.map(Math.sign),dl=d.map(a=>Math.abs(1/a))
const t=d.map((a,k)=>(a>0?m[k]+1-q[k]:q[k]-m[k])*dl[k]||Infinity)
let col=[135,190,235],far=99
for(let n=0;n<50;n++){const k=t[0]<t[1]?(t[0]<t[2]?0:2):(t[1]<t[2]?1:2),at=t[k];m[k]+=st[k];t[k]+=dl[k]
if(m[0]<0||m[0]>24||m[1]<0||m[1]>11||m[2]<0||m[2]>24)break
const id=W.cells[m[1]*625+m[2]*25+m[0]];if(id){const l=[.8,1,.6][k]*Math.max(.35,1-at/30);col=rgb(W.pal[id]).map(c=>c*l);far=at;break}}
depth.push(far);img.data.set([...col,255],(j*160+i)*4)}
g3.putImageData(img,0,0)
g3.fillStyle='red'
for(const [x,z,y] of P.mobs){const a=x*fx+z*fz,b=z*fx-x*fz;if(a<.5)continue
const i=Math.round(80+b/a*100),j=Math.round(50-(y+1-1.62)/a*100),h=Math.min(60,100/a)
if(i>=0&&i<160&&j>=0&&j<100&&depth[j*160+i]>a)g3.fillRect(i-h/4,j-h/2,h/2,h)}
g3.fillStyle='#fff';g3.fillRect(79,49,2,2)}
async function load(){try{const n=await(await fetch('/w')).json();if(n.cells)W=n}catch{}setTimeout(load,1000)}
load()
</script>`

http.createServer(async (req, res) => {
  const given = Buffer.from((req.headers.authorization || '').slice(6), 'base64').toString().split(':').slice(1).join(':')
  if (PASS && given !== PASS) return res.writeHead(401, { 'WWW-Authenticate': 'Basic realm="McClite"' }).end()
  seen = Date.now()
  const u = new URL(req.url, 'http://x')
  if (u.pathname === '/w') {
    res.writeHead(200, { 'Content-Encoding': 'gzip', 'Content-Type': 'application/json' })
    return res.end(require('zlib').gzipSync(JSON.stringify(world())))
  }
  if (u.pathname === '/s') return res.end(JSON.stringify(state()))
  if (u.pathname === '/a' && req.method === 'POST') {
    try { await act(u.searchParams.get('a'), u.searchParams.get('v')) } catch (e) { log(u.searchParams.get('a') + ' failed: ' + e.message) }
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
