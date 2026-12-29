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
  bot.on('blockUpdate', () => changes++)
  bot.on('chunkColumnLoad', () => changes++)
  bot.on('death', () => log('You died'))
  bot.on('error', e => { log(e.message); console.log(e.stack) })
  bot.on('kicked', r => log('Kicked: ' + JSON.stringify(r)))
  bot.on('end', () => { log('Disconnected. Tap Join to return.'); bot = null })
}

const living = e => ['hostile', 'mob', 'animal', 'ambient', 'water_creature', 'passive'].includes(e.type)

// Rebuild the world data only after moving or a block change
let changes = 0, cacheKey = '', cache
function packedWorld () {
  const key = bot?.entity ? bot.entity.position.floored() + ':' + changes : ''
  if (key !== cacheKey || !cache) { cacheKey = key; cache = require('zlib').gzipSync(JSON.stringify(world())) }
  return cache
}

// Blocks around the player, for the 3D view
function world () {
  if (!bot?.entity) return {}
  const b = bot.entity.position.floored(), o = [b.x - 12, b.y - 4, b.z - 12], pal = ['air'], cells = []
  for (let y = 0; y < 12; y++) for (let z = 0; z < 25; z++) for (let x = 0; x < 25; x++) {
    const n = bot.blockAt(b.offset(x - 12, y - 4, z - 12), false)?.name || 'air'
    const name = /air$|short_grass|tall_grass|fern|flower|torch|bush|vine|^snow$/.test(n) ? 'air' : n
    let i = pal.indexOf(name)
    if (i < 0) i = pal.push(name) - 1
    cells.push(i)
  }
  return { o, pal, cells }
}

function state () {
  if (!bot?.entity) return { chat }
  const me = bot.entity, p = me.position
  const near = Object.values(bot.entities).filter(e => e !== me && (e.type === 'player' || living(e)) && e.position.distanceTo(p) < 16)
    .map(e => ({ id: e.id, x: e.position.x, y: e.position.y, z: e.position.z, yaw: e.yaw, name: e.username || '' }))
  return { chat, near, eye: [p.x, p.y + 1.62, p.z], yaw: me.yaw, hp: bot.health, food: bot.food, pos: p.floored(), item: bot.heldItem?.name || 'empty hand' }
}

async function act (a, v) {
  if (a === 'join') return join()
  if (!bot?.entity) return
  const me = bot.entity, p = me.position
  const ahead = y => bot.blockAt(p.offset(-Math.sin(me.yaw), y, -Math.cos(me.yaw)))
  if (['forward', 'back', 'left', 'right', 'jump'].includes(a)) bot.setControlState(a, v === '1')
  if (a === 'input') {
    const n = v.split(',').map(Number)
    ;['forward', 'back', 'left', 'right', 'jump'].forEach((k, i) => bot.setControlState(k, n[i] === 1))
    await bot.look(n[5], n[6], true)
  }
  if (a === 'turn') await bot.look(me.yaw + +v, 0, true)
  if (a === 'look') await bot.look(+v.split(',')[0], +v.split(',')[1], true)
  if (a === 'dig' && !bot.targetDigBlock) {
    const b = bot.blockAtCursor(5)
    if (b && bot.canDigBlock(b)) await bot.dig(b, 'ignore')
    else log('Aim the + at a nearby block')
  }
  if (a === 'place') {
    const b = bot.blockAtCursor(5), f = [[0,-1,0],[0,1,0],[0,0,-1],[0,0,1],[-1,0,0],[1,0,0]][b?.face]
    if (!bot.heldItem) log('Hold a block first (tap Item)')
    else if (f) await bot.placeBlock(b, me.position.offset(...f).minus(me.position))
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

const page = `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="mobile-web-app-capable" content="yes"><title>McClite</title>
<style>body{margin:0;overflow:hidden;background:#000;color:#fff;font:14px sans-serif;user-select:none;touch-action:none}
#v canvas{position:fixed;inset:0;width:100%;height:100%}#v b,p,pre,button,input,#j{position:fixed;margin:0}#v b{left:50%;top:50%;z-index:1}
p{left:8px;top:6px;z-index:1}pre{left:8px;top:28px;z-index:1;white-space:pre-wrap;max-width:55%;pointer-events:none}
button{width:62px;height:48px;border:0;border-radius:10px;background:#0007;color:#fff;z-index:2;touch-action:none}
input{right:80px;top:6px;width:30%;z-index:2}#j{left:20px;bottom:20px;width:130px;height:130px;border-radius:50%;background:#fff3;z-index:2}</style>
<div id="v"><b>+</b></div><p id="i">Tap Join</p><pre id="l"></pre><div id="j"></div><input id="s" placeholder="Chat">
<script src="https://cdnjs.cloudflare.com/ajax/libs/three.js/r128/three.min.js"></script>
<script>
const send=(a,v='')=>fetch('/a?a='+a+'&v='+encodeURIComponent(v),{method:'POST'})
for(const [t,a,x,y] of [['Jump','jump',8,20],['Dig','dig',78,20],['Place','place',8,76],['Hit','hit',78,76],['Eat','eat',8,132],['Item','next',78,132],['Join','join',8,-1]]){
const b=document.createElement('button');b.textContent=t;b.style.right=x+'px';b.style[y<0?'top':'bottom']=(y<0?6:y)+'px';document.body.append(b)
if(a=='jump'){b.onpointerdown=()=>send(a,1);b.onpointerup=b.onpointercancel=()=>send(a,0)}else b.onpointerdown=()=>send(a)}
s.onkeydown=e=>{if(e.key=='Enter'){send('say',s.value);s.value='';s.blur()}}
const held={}
const move=(x,y)=>{for(const [a,on] of [['forward',y<-25],['back',y>25],['left',x<-25],['right',x>25]])if(!!held[a]!=on){held[a]=on;send(a,on?1:0)}}
j.onpointerdown=e=>j.setPointerCapture(e.pointerId)
j.onpointermove=e=>{if(j.hasPointerCapture(e.pointerId)){const r=j.getBoundingClientRect();move(e.clientX-r.x-65,e.clientY-r.y-65)}}
j.onpointerup=j.onpointercancel=()=>move(0,0)
setInterval(()=>{for(const a in held)if(held[a])send(a,1)},1000)
let ly=0,lp=0,drag,sent=0
v.onpointerdown=e=>{v.setPointerCapture(e.pointerId);drag=[e.clientX,e.clientY]}
v.onpointermove=e=>{if(!drag)return;ly-=(e.clientX-drag[0])*.006;lp=Math.max(-1.5,Math.min(1.5,lp-(e.clientY-drag[1])*.006));drag=[e.clientX,e.clientY]
if(Date.now()-sent>150){sent=Date.now();send('look',ly+','+lp)}}
v.onpointerup=v.onpointercancel=()=>{drag=0;send('look',ly+','+lp)}
const R=new THREE.WebGLRenderer({antialias:false});R.setSize(innerWidth*.6,innerHeight*.6,false);v.prepend(R.domElement)
const S=new THREE.Scene();S.background=new THREE.Color(0x8fc4f0);S.fog=new THREE.Fog(0x8fc4f0,8,15)
const cam=new THREE.PerspectiveCamera(75,innerWidth/innerHeight,.1,40);cam.rotation.order='YXZ'
const k=document.createElement('canvas');k.width=k.height=16;const c=k.getContext('2d')
for(let x=0;x<16;x++)for(let y=0;y<16;y++){const n=190+Math.random()*65|0;c.fillStyle='rgb('+n+','+n+','+n+')';c.fillRect(x,y,1,1)}
const tex=new THREE.CanvasTexture(k);tex.magFilter=THREE.NearestFilter
const mat=new THREE.MeshBasicMaterial({map:tex,vertexColors:true,side:THREE.DoubleSide})
const COL=[[/water/,0x3264dc],[/lava/,0xf06e14],[/leaves/,0x327828],[/grass_block|moss/,0x5fa03c],[/log|wood|plank/,0x96703f],[/dirt|mud/,0x825a3c],[/sand/,0xd7c88c],[/deepslate|black/,0x46464b],[/stone|ore|cobble|gravel/,0x8a8a8a],[/snow|white|quartz/,0xe6e6eb]]
const colour=n=>new THREE.Color((COL.find(a=>a[0].test(n))||[0,0xa078a0])[1])
const F=[[[1,0,0],[1,0,0, 1,0,1, 1,1,1, 1,1,0],.8],[[-1,0,0],[0,0,0, 0,0,1, 0,1,1, 0,1,0],.8],[[0,1,0],[0,1,0, 1,1,0, 1,1,1, 0,1,1],1],[[0,-1,0],[0,0,0, 1,0,0, 1,0,1, 0,0,1],.5],[[0,0,1],[0,0,1, 1,0,1, 1,1,1, 0,1,1],.65],[[0,0,-1],[0,0,0, 1,0,0, 1,1,0, 0,1,0],.65]]
let mesh,last=''
function build(W){const P=[],C=[],U=[],top=W.pal.map(colour)
const at=(x,y,z)=>y>11?0:(x<0||x>24||z<0||z>24||y<0)?1:W.cells[y*625+z*25+x]
for(let y=0;y<12;y++)for(let z=0;z<25;z++)for(let x=0;x<25;x++){const id=at(x,y,z);if(!id)continue
for(const [d,q,l] of F){if(at(x+d[0],y+d[1],z+d[2]))continue
let col=top[id];if(/grass_block/.test(W.pal[id])&&d[1]!=1)col=colour('dirt')
for(const n of [0,1,2,0,2,3]){P.push(x+q[n*3],y+q[n*3+1],z+q[n*3+2]);C.push(col.r*l,col.g*l,col.b*l);U.push(n==1||n==2?1:0,n>1?1:0)}}}
const G=new THREE.BufferGeometry()
for(const [n,a,m] of [['position',P,3],['color',C,3],['uv',U,2]])G.setAttribute(n,new THREE.Float32BufferAttribute(a,m))
if(mesh){S.remove(mesh);mesh.geometry.dispose()}
mesh=new THREE.Mesh(G,mat);mesh.position.set(...W.o);S.add(mesh)}
const others=new Map()
function person(e){const o=new THREE.Group(),m=col=>new THREE.MeshBasicMaterial({color:col})
const add=(w,h,d,y,col)=>{const b=new THREE.Mesh(new THREE.BoxGeometry(w,h,d),m(col));b.position.y=y;o.add(b)}
if(e.name){add(.5,.75,.25,.4,0x3b4a9c);add(.55,.7,.3,1.1,0x1fa3a3);add(.45,.45,.45,1.68,0xd9a066)
const t=document.createElement('canvas');t.width=256;t.height=48;const q=t.getContext('2d');q.font='32px sans-serif';q.textAlign='center';q.fillStyle='#fff';q.fillText(e.name,128,34)
const n=new THREE.Sprite(new THREE.SpriteMaterial({map:new THREE.CanvasTexture(t)}));n.scale.set(2,.375,1);n.position.y=2.2;o.add(n)}
else add(.6,1.2,.6,.6,0xc0392b)
o.position.set(e.x,e.y,e.z);S.add(o);return o}
let eye,yaw=0,prev=0
function frame(t){requestAnimationFrame(frame);
if(eye){cam.position.lerp(eye,.2);cam.rotation.set(lp,ly,0)}
for(const o of others.values())o.position.lerp(o.userData.to,.25)
R.render(S,cam)}
requestAnimationFrame(frame)
async function tick(){try{const d=await(await fetch('/s')).json();l.textContent=d.chat.join('\\n')
if(d.eye){const first=!eye;eye=new THREE.Vector3(...d.eye);if(first){ly=d.yaw;cam.position.copy(eye)}
const ids=new Set()
for(const e of d.near){ids.add(e.id);let o=others.get(e.id);if(!o){o=person(e);others.set(e.id,o)}o.userData.to=new THREE.Vector3(e.x,e.y,e.z);o.rotation.y=e.yaw}
for(const [id,o] of others)if(!ids.has(id)){S.remove(o);others.delete(id)}
i.textContent='Health '+Math.round(d.hp)+', food '+d.food+', holding '+d.item+', at '+d.pos.x+' '+d.pos.y+' '+d.pos.z}}catch{}setTimeout(tick,200)}
async function load(){try{const t=await(await fetch('/w')).text(),W=JSON.parse(t);if(W.cells&&t!==last){last=t;build(W)}}catch{}setTimeout(load,1000)}
tick();load()
</script>`

http.createServer(async (req, res) => {
  const given = Buffer.from((req.headers.authorization || '').slice(6), 'base64').toString().split(':').slice(1).join(':')
  if (PASS && given !== PASS) return res.writeHead(401, { 'WWW-Authenticate': 'Basic realm="McClite"' }).end()
  seen = Date.now()
  const u = new URL(req.url, 'http://x')
  if (u.pathname === '/w') {
    res.writeHead(200, { 'Content-Encoding': 'gzip', 'Content-Type': 'application/json' })
    return res.end(packedWorld())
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
