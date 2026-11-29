/* =========================================================================
   РЕНДЕР: свои камеры (сверху / фронт / грядка / растение / свободно)
   ========================================================================= */
const canvas = document.getElementById('scene');
const ctx = canvas.getContext('2d');
let W = 0, H = 0, DPR = 1;

function resize(){
  const cw = canvas.clientWidth || window.innerWidth || 0;
  const ch = canvas.clientHeight || window.innerHeight || 0;
  if (cw < 2 || ch < 2) return false;           // контейнер ещё не разложен
  DPR = Math.min(2, window.devicePixelRatio||1);
  W = cw; H = ch;
  canvas.width = Math.round(W*DPR); canvas.height = Math.round(H*DPR);
  ctx.setTransform(DPR,0,0,DPR,0,0);
  return true;
}
// canvas мог получить размер уже после загрузки (iframe/превью) — чиним на каждом кадре
function ensureSize(){
  const cw = canvas.clientWidth, ch = canvas.clientHeight;
  if (cw > 1 && ch > 1 && (cw !== W || ch !== H)) { resize(); _view = null; }
}
window.addEventListener('resize', resize);

/* Камера. Все перспективные виды (грядка / растение / свободный) используют одно
   состояние: точку взгляда target, наклон pitch, дистанцию dist и зум.
   Кнопки вида лишь ПЕРЕВОДЯТ камеру в нужное положение — плавно (camTween),
   поэтому при перетаскивании ничего не прыгает.                          */
const cam = {
  mode:'free',
  yaw:-0.62, pitch:0.26, dist:7.4, zoom:1.05, plant:0,
  target:{x:2, y:1.1, z:1.5},
  vel:{yaw:0, pitch:0}
};
const CAM_HOME = {yaw:-0.62, pitch:0.26, dist:7.4, zoom:1.05, target:{x:2, y:1.1, z:1.5}};
/* Наклон камеры. Отрицательный — взгляд снизу вверх (на крышу и небо),
   положительный — сверху вниз. Раньше минимум был 0.05, то есть из
   домашнего ракурса (0.26) вверх оставалось всего ~12° — и поворот
   «упирался» почти сразу.                                          */
const PITCH_MIN = -0.32, PITCH_MAX = 1.32;
const CAM_FLOOR_Y = 0.18;      // ниже этого камера не опускается
let camTween = null;

/* положение камеры для вида: то, куда её нужно поставить */
function camPreset(mode){
  if (mode === 'bed')   return {yaw:cam.yaw, pitch:0.20, dist:4.2, zoom:1, target:{x:2, y:0.75, z:1.05}};
  if (mode === 'plant'){
    const p = selPlant(), C = CROPS[world.crop];
    const y = Math.max(0.5, Math.min(C.ridgeY||1.6, plantBaseY(world) + 0.06 + p.nPhy*C.internode*0.8)*0.55);
    return {yaw:cam.yaw, pitch:0.12, dist:1.9, zoom:1, target:{x:p.x, y, z:p.z}};
  }
  return {yaw:CAM_HOME.yaw, pitch:CAM_HOME.pitch, dist:CAM_HOME.dist, zoom:CAM_HOME.zoom, target:{...CAM_HOME.target}};
}
/* Плавный переход камеры к положению (кнопки вида, «Растение», сброс).
   Переход длится 0,75 с и идёт по smoothstep: разгон и торможение мягкие,
   без рывка в начале и «щелчка» в конце. Угол доворачивается коротким путём —
   иначе при листании кустов камера уезжала через всю теплицу.             */
const CAM_FLIGHT = 0.75;
function shortYaw(from, to){
  let d = (to - from) % (Math.PI*2);
  if (d > Math.PI) d -= Math.PI*2;
  if (d < -Math.PI) d += Math.PI*2;
  return from + d;
}
function camTo(to, dur){
  const dst = {yaw:to.yaw, pitch:to.pitch, dist:to.dist, zoom:to.zoom,
               x:(to.tx!==undefined?to.tx:to.x), y:(to.ty!==undefined?to.ty:to.y),
               z:(to.tz!==undefined?to.tz:to.z)};
  dst.yaw = shortYaw(cam.yaw, dst.yaw);
  // далёкий переход чуть длиннее близкого: скачок из «сверху» в «растение»
  // не должен пролетать за то же время, что и поворот на пять градусов
  const span = Math.abs(dst.yaw - cam.yaw) + Math.abs(dst.dist - cam.dist)*0.9
             + Math.abs(dst.x - cam.target.x)*0.5 + Math.abs(dst.z - cam.target.z)*0.5;
  const d = dur || clamp(CAM_FLIGHT*(0.78 + 0.22*Math.min(1, span/2.2)), 0.55, CAM_FLIGHT*1.15);
  camTween = {t:0, dur:d, to:dst,
    from:{yaw:cam.yaw, pitch:cam.pitch, dist:cam.dist, zoom:cam.zoom,
          x:cam.target.x, y:cam.target.y, z:cam.target.z}};
  cam.vel.yaw = 0; cam.vel.pitch = 0;
}
/* Переход между ортопроекцией (сверху/фронт) и перспективой нельзя проехать
   камерой: это разные проекции, и раньше вид просто «щёлкал». Теперь сцена
   мягко гаснет (0,16 с), кадр меняется и так же мягко проявляется (0,24 с). */
let projFade = 0, projPhase = 0, projPending = null;
function projTransition(fn){
  if (projPhase === 1){ projPending = fn; return; }   // уже гасим — подменим действие
  projPending = fn; projPhase = 1;
}
function projStep(dt){
  if (projPhase === 1){
    projFade = Math.min(1, projFade + dt/0.16);
    if (projFade >= 1){
      if (projPending) projPending();
      projPending = null; projPhase = -1;
    }
  } else if (projPhase === -1){
    projFade = Math.max(0, projFade - dt/0.24);
    if (projFade <= 0){ projFade = 0; projPhase = 0; }
  }
}

function camStep(dt){
  if (camTween){
    camTween.t += dt;
    const k = clamp(camTween.t/camTween.dur, 0, 1);
    const e = k*k*(3-2*k);                 // smoothstep: мягко на обоих концах
    const f = camTween.from, t = camTween.to;
    cam.yaw   = lerp(f.yaw, t.yaw, e);
    cam.pitch = lerp(f.pitch, t.pitch, e);
    cam.dist  = lerp(f.dist, t.dist, e);
    cam.zoom  = lerp(f.zoom, t.zoom, e);
    cam.target = {x:lerp(f.x,t.x,e), y:lerp(f.y,t.y,e), z:lerp(f.z,t.z,e)};
    if (k >= 1) camTween = null;
    return;
  }
  // инерция после отпускания мыши/пальца
  if (Math.abs(cam.vel.yaw) > 1e-4 || Math.abs(cam.vel.pitch) > 1e-4){
    cam.yaw += cam.vel.yaw;
    cam.pitch = clamp(cam.pitch + cam.vel.pitch, PITCH_MIN, PITCH_MAX);
    cam.vel.yaw *= 0.88; cam.vel.pitch *= 0.88;
    if (Math.abs(cam.vel.yaw) < 1e-4 && Math.abs(cam.vel.pitch) < 1e-4) cam.vel = {yaw:0, pitch:0};
  }
}
/* сдвиг точки взгляда (панорама правой кнопкой / двумя пальцами) */
function camPan(dx, dz){
  const m = 1.8;
  cam.target.x = clamp(cam.target.x + dx, -m, 4 + m);
  cam.target.z = clamp(cam.target.z + dz, -m, 3 + m);
}
let dataLayer = false;
let _halftonePat = null;                  // раскраска кроны по освещённости

/* шкала освещённости: тёмно-синий → голубой → зелёный → жёлтый → красный */
function heatColor(v){
  const t = clamp(v, 0, 1);
  const stops = [[10,26,70],[24,110,180],[46,186,124],[238,216,72],[236,84,58]];
  const f = t*(stops.length-1), i = Math.min(stops.length-2, Math.floor(f)), w = f-i;
  const a = stops[i], b = stops[i+1];
  return `rgb(${Math.round(a[0]+(b[0]-a[0])*w)},${Math.round(a[1]+(b[1]-a[1])*w)},${Math.round(a[2]+(b[2]-a[2])*w)})`;
}

function selPlant(){ return world.plants[cam.plant] || world.plants[0]; }

/* Описание активной камеры. Перспектива — для свободного вида,
   ортогональные проекции — для плана и фронта. */
function buildView(){
  const p = selPlant();
  const C = CROPS[world.crop];
  if (cam.mode === 'top'){
    const S = Math.min(W/5.4, H/4.6)*cam.zoom;
    return {ortho:true, kind:'top', S, cx:2, cy:1.5};
  }
  if (cam.mode === 'front'){
    // вписываем и ширину (4 м), и высоту конструкции (~3.3 м)
    const S = Math.min(W/5.4, (H*0.80)/3.5)*cam.zoom;
    return {ortho:true, kind:'front', S, cx:2, baseY:Math.min(H*0.90, H*0.5 + 3.3*S*0.5)};
  }
  const pp = clamp(cam.pitch, PITCH_MIN, PITCH_MAX);
  const d = cam.dist/cam.zoom;
  if (cam.mode === 'bed'){
    return persp(liftTarget({x:2, y:0.75, z:1.05}, d, pp), d, cam.yaw, pp);
  }
  if (cam.mode === 'plant'){
    const y = Math.min(C.ridgeY||1.6, plantBaseY(world) + 0.06 + p.nPhy*C.internode*0.8)*0.55;
    return persp(liftTarget({x:p.x, y:Math.max(0.5,y), z:p.z}, d, pp), d, cam.yaw, pp);
  }
  return persp(liftTarget(cam.target, d, pp), d, cam.yaw, pp);
}
/* высота узла на текущем растении с учётом ёмкости (см. plantBaseY в core) */
function nodeYw(C, i){ return nodeY(C, i, plantBaseY(world)); }

/* Каким будет положение камеры при данном ракурсе: точка взгляда + dist
   назад по направлению взгляда. При отрицательном наклоне камера уходит
   ниже пола, поэтому точку взгляда поднимаем — камера остаётся у земли,
   а сцена «запрокидывает голову». Дистанция и фокусное при этом не меняются,
   так что это честный поворот, без подъезда и скачков масштаба.          */
function liftTarget(t, dist, pitch){
  if (pitch >= 0) return t;
  const camY = t.y + dist*Math.sin(pitch);
  if (camY >= CAM_FLOOR_Y) return t;
  return {x:t.x, y:CAM_FLOOR_Y - dist*Math.sin(pitch), z:t.z};
}
function persp(target, dist, yaw, pitch){
  // фокусное подбираем по «узкой» стороне: на телефоне в портрете сцена иначе
  // ужимается до пятачка посреди экрана
  const portrait = H > W*1.15;
  const fit = (portrait ? Math.min(W*1.35, H*0.8) : Math.min(W*1.15, H))/700;
  // на телефоне снизу кадр занимают панель камеры и док: поднимаем оптический
  // центр, иначе сцена (особенно при взгляде вверх) прячется под кнопками
  const oy = portrait ? H*0.075 : 0;
  return {ortho:false, target, dist, yaw, pitch, f:780*clamp(fit, 0.45, 1.25), oy};
}

let _view = null;                       // инициализируется лениво (world создаётся позже)
function refreshView(){ _view = buildView(); }

function project(p){
  if (!_view) refreshView();
  const v = _view;
  if (v.ortho){
    if (v.kind === 'top'){
      const s = v.S;
      return {x: W/2 + (p.x - v.cx)*s, y: H/2 + (p.z - v.cy)*s, s, z: -p.y};
    }
    const s = v.S;
    return {x: W/2 + (p.x - v.cx)*s, y: v.baseY - p.y*s, s, z: p.z};
  }
  const dx = p.x-v.target.x, dy = p.y-v.target.y, dz = p.z-v.target.z;
  const cy = Math.cos(v.yaw), sy = Math.sin(v.yaw);
  const x1 = dx*cy - dz*sy, z1 = dx*sy + dz*cy;
  const cp = Math.cos(v.pitch), sp = Math.sin(v.pitch);
  const y2 = dy*cp - z1*sp, z2 = dy*sp + z1*cp;
  const zz = z2 + v.dist;
  const s = v.f/Math.max(0.25, zz);
  return {x: W/2 + x1*s, y: H/2 - (v.oy||0) - y2*s, s, z: zz};
}
function depthOf(p){ return project(p).z; }

/* ---------- примитивы ---------- */
function poly(pts3, fill, stroke, lw){
  if (!pts3 || pts3.length<3) return;
  ctx.beginPath();
  for (let i=0;i<pts3.length;i++){
    const q = project(pts3[i]);
    if (i===0) ctx.moveTo(q.x,q.y); else ctx.lineTo(q.x,q.y);
  }
  ctx.closePath();
  if (fill){ ctx.fillStyle = fill; ctx.fill(); }
  if (stroke){ ctx.strokeStyle = stroke; ctx.lineWidth = lw||1; ctx.stroke(); }
}
function line3(a,b,color,lw){
  const pa = project(a), pb = project(b);
  ctx.beginPath(); ctx.moveTo(pa.x,pa.y); ctx.lineTo(pb.x,pb.y);
  ctx.strokeStyle = color; ctx.lineWidth = lw||1; ctx.stroke();
}
function dot3(p, r, fill, stroke, lw){
  const q = project(p);
  const rr = Math.max(1, r*q.s);
  ctx.beginPath(); ctx.arc(q.x,q.y,rr,0,6.2832);
  if (fill){ ctx.fillStyle = fill; ctx.fill(); }
  if (stroke){ ctx.strokeStyle = stroke; ctx.lineWidth = lw||2; ctx.stroke(); }
  return q;
}

function skyColor(){
  // палитра Borderlands: днём — горчичное небо с рыжиной, ночью — глухой сине-фиолетовый
  const day = clamp(Math.sin((world.hour-5.2)/13.5*Math.PI), 0, 1);
  const dawn = clamp(1-Math.abs(world.hour-6.4)/2.2,0,1);
  const cloud = world.light.cloud||0;
  const r = lerp(26, 224, day)+18*dawn-40*cloud;
  const g = lerp(18, 168, day)+12*dawn-34*cloud;
  const b = lerp(32, 66, day)-6*dawn-18*cloud;
  return `rgb(${Math.max(0,r)|0},${Math.max(0,g)|0},${Math.max(0,b)|0})`;
}
function drawBackground(){
  const g = ctx.createLinearGradient(0,0,0,H*0.75);
  g.addColorStop(0, skyColor());
  g.addColorStop(1, '#5a3a12');
  ctx.fillStyle = g; ctx.fillRect(0,0,W,H);
  // «лучи» — грубые клинья из центра кадра, как в комиксе
  const day = clamp(Math.sin((world.hour-5.2)/13.5*Math.PI), 0, 1);
  if (day > 0.05 && !(world.profile==='room'||world.profile==='balcony')){
    ctx.save();
    ctx.globalAlpha = 0.16*day;
    ctx.fillStyle = '#fff0b0';
    const cx = W*0.5, cy = H*0.30;
    for (let i=0;i<11;i++){
      const a0 = i/11*6.2832 + world.hour*0.05, a1 = a0 + 0.14;
      ctx.beginPath(); ctx.moveTo(cx,cy);
      ctx.lineTo(cx+Math.cos(a0)*W, cy+Math.sin(a0)*W);
      ctx.lineTo(cx+Math.cos(a1)*W, cy+Math.sin(a1)*W);
      ctx.closePath(); ctx.fill();
    }
    ctx.restore();
  }
  // полутон: точки в небе (паттерн кэшируется, иначе это 40 000 заливок на кадр)
  if (!_halftonePat){
    const pc = document.createElement('canvas'); pc.width = 8; pc.height = 8;
    const px = pc.getContext('2d');
    px.fillStyle = '#2a1400'; px.fillRect(1,1,2,2); px.fillRect(5,5,2,2);
    _halftonePat = ctx.createPattern(pc, 'repeat');
  }
  ctx.save(); ctx.globalAlpha = 0.13; ctx.fillStyle = _halftonePat;
  ctx.fillRect(0,0,W,H);
  ctx.restore();
}

function leafColor(lf){
  if (dataLayer) return heatColor(lf.Iabs/700);
  const L = clamp(lf.Iabs/420, 0, 1);
  // желтеют только старые листья на свету; в тени лист остаётся тёмно-зелёным
  const ageYellow = clamp((lf.age-45)/25, 0, 1) * clamp(1-lf.relLight*1.2, 0.25, 1);
  const Lq = Math.round(L*3)/3;           // 4 плоских тона вместо градиента
  let r = lerp(38, 152, Lq), g = lerp(74, 222, Lq), b = lerp(42, 96, Lq);
  r = lerp(r, 150, ageYellow*0.45); g = lerp(g, 138, ageYellow*0.30); b = lerp(b, 52, ageYellow*0.40);
  if (lf.dead){ r=92; g=80; b=44; }
  return `rgb(${r|0},${g|0},${b|0})`;
}

/* ---------- основная сцена ---------- */
function drawScene(){
  refreshView();
  drawBackground();
  const C = CROPS[world.crop];
  const interior = (world.profile==='room' || world.profile==='balcony');
  const items = [];
  const orthoTop = _view.ortho && _view.kind==='top';

  // земля: заливка от линии горизонта вниз (в экранных координатах — устойчиво)
  if (!_view.ortho){
    // линия горизонта. Наклон вниз — как раньше (светлое «за стеклом» держится
    // в кадре). Наклон вверх — уходит вниз кадра, чтобы вверху было небо, а не пол.
    const yHor = H/2 - (_view.oy||0) + _view.f*Math.abs(Math.tan(_view.pitch));
    const top = Math.max(0, Math.min(H, yHor));
    const g = ctx.createLinearGradient(0, Math.max(0,yHor - H*0.1), 0, H);
    g.addColorStop(0, '#4a2f14');
    g.addColorStop(0.4, '#33200f');
    g.addColorStop(1, '#1d1208');
    ctx.fillStyle = g;
    ctx.fillRect(0, top, W, H-top);          // при взгляде сверху земля занимает весь кадр
    if (yHor > 0 && yHor < H){
      ctx.strokeStyle = '#0a0806'; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.moveTo(0, yHor); ctx.lineTo(W, yHor); ctx.stroke();
    }
  }
  // пол теплицы
  poly([{x:0,y:0,z:0},{x:CFG.floorW,y:0,z:0},{x:CFG.floorW,y:0,z:CFG.floorD},{x:0,y:0,z:CFG.floorD}],
       '#2b1c0e','#0a0806',2.5);
  if (interior && !_view.ortho){
    // потолок: без него при взгляде снизу вверх комната выглядела как открытая
    // площадка — стена обрывалась в небо. Рисуем до растений: они ближе.
    poly([{x:0,y:2.7,z:0},{x:CFG.floorW,y:2.7,z:0},
          {x:CFG.floorW,y:2.7,z:CFG.floorD},{x:0,y:2.7,z:CFG.floorD}],
         '#6b4d23','#0a0806',3.5);
    for (let i=1;i<4;i++){
      const z = i*(CFG.floorD/4);
      line3({x:0,y:2.68,z},{x:CFG.floorW,y:2.68,z}, '#0f0a05', 2.5);
    }
    for (let i=1;i<3;i++){
      const x = i*(CFG.floorW/3);
      line3({x,y:2.68,z:0},{x,y:2.68,z:CFG.floorD}, '#0f0a05', 2);
    }
    // лампа на потолке — ориентир: видно, что смотрим вверх
    poly([{x:1.55,y:2.66,z:1.35},{x:2.45,y:2.66,z:1.35},{x:2.45,y:2.66,z:1.65},{x:1.55,y:2.66,z:1.65}],
         '#2a1d0e','#0a0806',2);
    // Задняя стена балкона — глухая, с дверью в комнату. Солнце приходит
    // с передней стороны (остекление лоджии), поэтому растения стоят к нему
    // кроной: раньше окно висело здесь, за спиной у камеры.
    poly([{x:0,y:2.7,z:CFG.floorD},{x:CFG.floorW,y:2.7,z:CFG.floorD},
          {x:CFG.floorW,y:0,z:CFG.floorD},{x:0,y:0,z:CFG.floorD}],
       '#7a5426','#0a0806',3.5);
    const dayL = clamp(Math.sin((world.hour-5.2)/13.5*Math.PI), 0, 1);
    // дверь в комнату: проём, наличник, тёмное стекло и ручка
    poly([{x:2.32,y:2.08,z:CFG.floorD-0.03},{x:3.52,y:2.08,z:CFG.floorD-0.03},
          {x:3.52,y:0,z:CFG.floorD-0.03},{x:2.32,y:0,z:CFG.floorD-0.03}],
       '#5a3d1c','#0a0806',3.5);
    poly([{x:2.44,y:1.96,z:CFG.floorD-0.05},{x:3.40,y:1.96,z:CFG.floorD-0.05},
          {x:3.40,y:0.06,z:CFG.floorD-0.05},{x:2.44,y:0.06,z:CFG.floorD-0.05}],
       `rgba(${Math.round(lerp(24,96,dayL))},${Math.round(lerp(18,78,dayL))},${Math.round(lerp(12,52,dayL))},.92)`,
       '#0a0806',2.5);
    poly([{x:2.44,y:1.02,z:CFG.floorD-0.06},{x:3.40,y:1.02,z:CFG.floorD-0.06},
          {x:3.40,y:0.98,z:CFG.floorD-0.06},{x:2.44,y:0.98,z:CFG.floorD-0.06}],
       '#0a0806', null, 0);
    poly([{x:3.26,y:1.12,z:CFG.floorD-0.06},{x:3.34,y:1.12,z:CFG.floorD-0.06},
          {x:3.34,y:0.96,z:CFG.floorD-0.06},{x:3.26,y:0.96,z:CFG.floorD-0.06}],
       '#c8a860', null, 0);
    // тёплый пол — доски
    for (let i=0;i<7;i++){
      const z0 = i*(CFG.floorD/7)+0.05, z1 = z0 + CFG.floorD/7 - 0.06;
      poly([{x:0.05,y:0.002,z:z0},{x:CFG.floorW-0.05,y:0.002,z:z0},
            {x:CFG.floorW-0.05,y:0.002,z:z1},{x:0.05,y:0.002,z:z1}],
           i%2? '#3a2712':'#452e16', '#1a1108', 1);
    }
    // солнце из остекления ложится пятном на пол у передней стены
    if (dayL > 0.02){
      poly([{x:0.35,y:0.004,z:0.12},{x:CFG.floorW-0.35,y:0.004,z:0.12},
            {x:CFG.floorW-0.35,y:0.004,z:1.15},{x:0.35,y:0.004,z:1.15}],
           `rgba(255,226,150,${(0.16*dayL).toFixed(3)})`, null, 0);
    }
  }

  // желоба (2 ряда) — только в теплице
  if (!interior) for (let r=0;r<2;r++){
    const z0 = 0.78+r*1.05, z1 = z0+0.28;
    items.push({z: depthOf({x:2,y:0.16,z:(z0+z1)/2}), draw(){
      poly([{x:0.25,y:0.16,z:z0},{x:3.75,y:0.16,z:z0},{x:3.75,y:0.16,z:z1},{x:0.25,y:0.16,z:z1}],
           '#4a3a1e','#0a0806',2);
      poly([{x:0.25,y:0,z:z0},{x:3.75,y:0,z:z0},{x:3.75,y:0.16,z:z0},{x:0.25,y:0.16,z:z0}],'#2a1d0e','#0a0806',2);
    }});
  }

  // каркас
  if (!orthoTop && !interior){
    for (let i=0;i<=4;i++){
      const x = i*(CFG.floorW/4);
      const a0={x,y:0,z:0}, a1={x,y:CFG.eaveY,z:0};
      const b0={x,y:0,z:CFG.floorD}, b1={x,y:CFG.eaveY,z:CFG.floorD};
      items.push({z:depthOf({x,y:1.2,z:0}), draw(){
        line3(a0,a1,'#0a0806',4.5); line3(a0,a1,'#d8cba8',2); }});
      items.push({z:depthOf({x,y:1.2,z:CFG.floorD}), draw(){
        line3(b0,b1,'#0a0806',4); line3(b0,b1,'#b9ab8a',1.7); }});
    }
    items.push({z: depthOf({x:2,y:2.5,z:1.5})*0.99, draw(){
      line3({x:0,y:CFG.eaveY,z:0},{x:CFG.floorW,y:CFG.eaveY,z:0},'#0a0806',3);
      line3({x:0,y:CFG.eaveY,z:CFG.floorD},{x:CFG.floorW,y:CFG.eaveY,z:CFG.floorD},'#0a0806',3);
      line3({x:0,y:CFG.ridgeY,z:CFG.floorD/2},{x:CFG.floorW,y:CFG.ridgeY,z:CFG.floorD/2},'#0a0806',5);
      line3({x:0,y:CFG.ridgeY,z:CFG.floorD/2},{x:CFG.floorW,y:CFG.ridgeY,z:CFG.floorD/2},'#e8d9b0',2.2);
      for (let i=0;i<=4;i++){
        const x = i*(CFG.floorW/4);
        line3({x,y:CFG.eaveY,z:0},{x,y:CFG.ridgeY,z:CFG.floorD/2},'#0a0806',2.4);
        line3({x,y:CFG.eaveY,z:CFG.floorD},{x,y:CFG.ridgeY,z:CFG.floorD/2},'#0a0806',2.4);
      }
    }});
  }

  // досветка: светильники видны всегда, когда лампа есть — иначе по выключенной
  // лампе некуда щёлкнуть. Горит — тёплый блик, выключена — серый корпус.
  if (hasLight(world)){
    const lit = lightLit(world);
    if (world.has.panel){
      // панель — одна широкая плита под коньком, а не четыре точечных светильника:
      // её видно сразу, по ней же и кликается (lampSpots разнесены вдоль плиты)
      const y = CFG.ridgeY-0.34, x0 = 0.35, x1 = 3.45, z0 = 1.15, z1 = 1.95;
      items.push({z: depthOf({x:1.9, y, z:1.55}), draw(){
        poly([{x:x0,y,z:z0},{x:x1,y,z:z0},{x:x1,y,z:z1},{x:x0,y,z:z1}],
             lit ? 'rgba(255,241,200,.9)' : 'rgba(70,64,54,.95)');
        const a = project({x:x0,y,z:z0}), b = project({x:x1,y,z:z0});
        ctx.strokeStyle = lit ? 'rgba(120,100,60,.55)' : 'rgba(210,198,170,.5)';
        ctx.lineWidth = 1.2; ctx.stroke();
        if (!lit) return;
        // световой конус вниз — чтобы панель читалась как источник, а не как полка
        const q0 = project({x:1.9, y, z:z0}), q1 = project({x:1.9, y, z:z1});
        const g = ctx.createRadialGradient((a.x+b.x)/2, (q0.y+q1.y)/2, 8, (a.x+b.x)/2, (q0.y+q1.y)/2, 260);
        g.addColorStop(0,'rgba(255,236,170,.16)'); g.addColorStop(1,'rgba(255,236,170,0)');
        ctx.fillStyle = g; ctx.beginPath();
        ctx.ellipse((a.x+b.x)/2, (q0.y+q1.y)/2, 250, 170, 0, 0, 6.2832); ctx.fill();
      }});
    }
    for (let i=0;i<4 && !world.has.panel;i++){
      const x = 0.6+i*0.94;
      items.push({z: depthOf({x, y:CFG.ridgeY-0.42, z:1.5}), draw(){
        poly([{x:x-0.1,y:CFG.ridgeY-0.42,z:1.28},{x:x+0.1,y:CFG.ridgeY-0.42,z:1.28},
              {x:x+0.1,y:CFG.ridgeY-0.42,z:1.72},{x:x-0.1,y:CFG.ridgeY-0.42,z:1.72}],
              lit ? 'rgba(255,235,170,.85)' : 'rgba(64,58,48,.92)');
        if (!lit){                       // выключен: тёмный корпус с тонкой кромкой
          const q = project({x, y:CFG.ridgeY-0.42, z:1.5});
          ctx.strokeStyle = 'rgba(200,190,164,.45)'; ctx.lineWidth = 1;
          ctx.beginPath(); ctx.arc(q.x, q.y, Math.max(3, 0.02*q.s), 0, 6.2832); ctx.stroke();
          return;
        }
        const q = project({x, y:CFG.ridgeY-0.42, z:1.5});
        const g = ctx.createRadialGradient(q.x,q.y,2,q.x,q.y,150);
        g.addColorStop(0,'rgba(255,230,150,.12)'); g.addColorStop(1,'rgba(255,230,150,0)');
        ctx.fillStyle=g; ctx.beginPath(); ctx.arc(q.x,q.y,150,0,6.2832); ctx.fill();
      }});
    }
  }

  // растения
  for (let pi=0; pi<world.plants.length; pi++){
    const p = world.plants[pi];
    if (p.dead) continue;
    const isSel = pi===cam.plant;

    // ёмкость под растением: горшок с грунтом, бак с раствором, плита кокоса или корзина аэропоники
    items.push({z: depthOf({x:p.x, y:plantBaseY(world)-0.06, z:p.z}) + 0.02, draw(){
      drawVessel(p);
    }});

    // листовые: розетка целиком, без стебля и без «плодов»
    if (C.leafy){
      for (const l of lettuceRosette(p, C)){
        items.push({z: depthOf(l.cen), draw(){
          poly(l.corners, lettuceColor(l.lf, l.ring), '#0a0806', 1.5);
          line3(l.base, l.tip, 'rgba(12,10,6,.32)', 1);
        }});
      }
    }

    // стебель: начинается от поверхности ёмкости, а не от пола — иначе куст
    // «стоит за горшком» и с верхних ракурсов кажется, что он не в нём
    const mouth = plantBaseY(world);
    const pts = [{x:p.x, y:mouth - 0.01, z:p.z}];
    for (let i=0;i<=p.nPhy;i++){
      const ny = nodeYw(C,i);
      if (ny > mouth - 0.01) pts.push({x:p.x+Math.sin(i*0.4)*0.006, y:ny, z:p.z+Math.cos(i*0.4)*0.006});
    }
    if (!C.leafy){
      items.push({z: depthOf({x:p.x, y:1.0, z:p.z}), draw(){
        ctx.beginPath();
        for (let i=0;i<pts.length;i++){ const q = project(pts[i]); if(i===0) ctx.moveTo(q.x,q.y); else ctx.lineTo(q.x,q.y); }
        ctx.lineCap='round';
        ctx.strokeStyle = '#0a0806'; ctx.lineWidth = Math.max(3.4, 4.6 + p.nPhy*0.10); ctx.stroke();
        ctx.strokeStyle = isSel ? '#c8ea70' : '#8f9a54';
        ctx.lineWidth = Math.max(1.2, 1.6 + p.nPhy*0.06); ctx.stroke();
        if (p.nPhy < C.maxPhy) dot3({x:p.x, y:nodeYw(C,p.nPhy)+0.03, z:p.z}, 0.012, '#a8d06a');
      }});

      // листья
      for (const lf of p.leaves){
        if (lf.area < 2e-4 && !lf.dead) continue;
        const g = leafGeom(lf, C, p.x, nodeYw(C, lf.i), p.z);
        items.push({z: depthOf(g.cen), draw(){
          poly(g.corners, leafColor(lf), '#0a0806', 1.7);
          if (!lf.dead) line3(g.base, g.tip, 'rgba(12,10,6,.55)', 1.1);
        }});
      }
    }

    // плоды (у листовых головка уже нарисована розеткой)
    if (!C.leafy){
      for (const tr of p.trusses){
        for (let fi=0; fi<tr.fruits.length; fi++){
          const f = tr.fruits[fi];
          if (f.harvested) continue;
          const fr = clamp(f.mass/C.fruitSink, 0, 1);
          const r = 0.010 + 0.020*Math.cbrt(fr);
          const ang = 0.6+fi*1.05;
          const pos = {x:p.x+Math.cos(ang)*0.06*(1+fi*0.1),
                       y:nodeYw(C, tr.i+1) - fi*0.03,
                       z:p.z+Math.sin(ang)*0.06*(1+fi*0.1)};
          items.push({z: depthOf(pos), draw(){
            const q = project(pos);
            const rr = Math.max(1.5, r*q.s);
            // цел-шейдинг: плоская заливка + чёрный контур + один блик
            const base = f.rot ? '#a8823f' : (f.ripe ? '#e8472a' : '#8fc154');
            ctx.beginPath(); ctx.arc(q.x,q.y,rr,0,6.2832);
            ctx.fillStyle = base; ctx.fill();
            ctx.strokeStyle = '#0a0806'; ctx.lineWidth = rr>10 ? 2.4 : 1.6; ctx.stroke();
            if (rr > 4){
              ctx.beginPath(); ctx.arc(q.x-rr*0.32,q.y-rr*0.34,rr*0.32,0,6.2832);
              ctx.fillStyle = 'rgba(255,246,214,.75)'; ctx.fill();
            }
          }});
        }
      }
    }
  }

  items.sort((a,b)=>b.z-a.z);
  for (const it of items) it.draw();

  // стекло / стена комнаты (только в перспективных видах)
  if (!_view.ortho){
    if (interior){
      // перила балкона — передний план
      if (world.profile === 'balcony'){
        // Передняя стена — остекление лоджии: низкий парапет, выше стекло в рамах.
        // Свет идёт отсюда, растения обращены к нему кроной.
        const dl = clamp(Math.sin((world.hour-5.2)/13.5*Math.PI), 0, 1);
        // Нижняя часть — тоже стекло (в лоджиях ставят стеклянный фартук),
        // иначе глухой парапет закрывал бы растения от камеры.
        poly([{x:0,y:2.7,z:0.06},{x:CFG.floorW,y:2.7,z:0.06},
              {x:CFG.floorW,y:0.02,z:0.06},{x:0,y:0.02,z:0.06}],
             `rgba(196,226,250,${(0.03+0.11*dl).toFixed(3)})`,'#0a0806',2.2);
        // поручень и нижняя обвязка
        line3({x:0,y:0.02,z:0.06},{x:CFG.floorW,y:0.02,z:0.06},'#0a0806',3);
        line3({x:0,y:0.97,z:0.06},{x:CFG.floorW,y:0.97,z:0.06},'#0a0806',3.4);
        line3({x:0,y:0.97,z:0.06},{x:CFG.floorW,y:0.97,z:0.06},'#c8a860',2.0);
        // рамы: пять стоек и поперечина
        for (let i=0;i<=4;i++){
          const x = i*(CFG.floorW/4);
          line3({x,y:2.7,z:0.06},{x,y:0.02,z:0.06},'#0a0806',3.4);
          line3({x,y:2.7,z:0.06},{x,y:0.02,z:0.06},'#c8a860',1.5);
        }
        line3({x:0,y:1.86,z:0.06},{x:CFG.floorW,y:1.86,z:0.06},'#0a0806',2.8);
        line3({x:0,y:1.86,z:0.06},{x:CFG.floorW,y:1.86,z:0.06},'#c8a860',1.1);
      }
    } else {
      poly([{x:0,y:CFG.eaveY,z:CFG.floorD},{x:CFG.floorW,y:CFG.eaveY,z:CFG.floorD},
            {x:CFG.floorW,y:0,z:CFG.floorD},{x:0,y:0,z:CFG.floorD}],
           'rgba(150,210,235,.05)','#0a0806',2.2);
      poly([{x:0,y:CFG.eaveY,z:0},{x:0,y:CFG.ridgeY,z:CFG.floorD/2},
            {x:CFG.floorW,y:CFG.ridgeY,z:CFG.floorD/2},{x:CFG.floorW,y:CFG.eaveY,z:0}],
           'rgba(160,215,240,.04)','#0a0806',2.2);
    }
  } else if (_view.kind === 'front'){
    // разрез: контур теплицы и уровень грунта
    ctx.beginPath();
    const A=project({x:0,y:0,z:0}), B=project({x:CFG.floorW,y:0,z:0});
    ctx.moveTo(A.x,A.y); ctx.lineTo(B.x,B.y);
    ctx.strokeStyle='rgba(122,216,160,.35)'; ctx.lineWidth=1.5; ctx.stroke();
    const R=project({x:CFG.floorW/2,y:CFG.ridgeY,z:0}), L=project({x:0,y:CFG.eaveY,z:0}), Rr=project({x:CFG.floorW,y:CFG.eaveY,z:0});
    ctx.beginPath(); ctx.moveTo(L.x,L.y); ctx.lineTo(R.x,R.y); ctx.lineTo(Rr.x,Rr.y);
    ctx.strokeStyle='rgba(160,220,240,.28)'; ctx.stroke();
    // шкала высоты
    for (let h=0; h<=3; h++){
      const q = project({x:0,y:h,z:0});
      ctx.fillStyle='rgba(122,216,160,.5)'; ctx.font='9px ui-monospace,monospace';
      ctx.fillText(h+' м', q.x-30, q.y+3);
      line3({x:0,y:h,z:0},{x:0.08,y:h,z:0},'rgba(122,216,160,.4)',1);
    }
  } else if (orthoTop){
    // план: сетка 1 м и подписи рядов
    ctx.strokeStyle='rgba(122,216,160,.08)'; ctx.lineWidth=1;
    for (let x=0;x<=CFG.floorW;x++) line3({x,y:0,z:0},{x,y:0,z:CFG.floorD},'rgba(122,216,160,.09)',1);
    for (let z=0;z<=CFG.floorD;z++) line3({x:0,y:0,z},{x:CFG.floorW,y:0,z},'rgba(122,216,160,.09)',1);
    ctx.fillStyle='rgba(122,216,160,.45)'; ctx.font='9px ui-monospace,monospace';
    const q0 = project({x:0,y:0,z:CFG.floorD});
    ctx.fillText('ПЛАН · площадь сцены 4×3 м · рендер-выборка', q0.x, q0.y+16);
  }

  // эффекты сбора — поверх всей геометрии, но под интерфейсом сцены
  drawFx();

  // индикатор солнца
  const sun = world.light.sun || {x:0,y:1,z:0};
  const el = Math.asin(clamp(sun.y,-1,1));
  if (el > 0){
    const sx = W-104, sy = 96 - el*60;
    const gg = ctx.createRadialGradient(sx,sy,1,sx,sy,32);
    gg.addColorStop(0,'rgba(255,236,170,.9)'); gg.addColorStop(1,'rgba(255,210,120,0)');
    ctx.fillStyle = gg; ctx.beginPath(); ctx.arc(sx,sy,32,0,6.2832); ctx.fill();
    ctx.fillStyle='rgba(30,40,30,.8)'; ctx.font='10px ui-monospace,monospace';
    ctx.fillText('☀ '+(el*180/Math.PI).toFixed(0)+'°', sx-15, sy+46);
  }
  // легенда слоя освещённости
  if (dataLayer){
    const lx = Math.max(220, W-470), ly = 78, lw = 170, lh = 30;
    ctx.fillStyle = 'rgba(6,16,12,.9)'; ctx.strokeStyle = 'rgba(122,216,160,.3)'; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.roundRect ? ctx.roundRect(lx,ly,lw,lh,7) : ctx.rect(lx,ly,lw,lh);
    ctx.fill(); ctx.stroke();
    const grad = ctx.createLinearGradient(lx+10, 0, lx+lw-10, 0);
    for (let i=0;i<=4;i++) grad.addColorStop(i/4, heatColor(i/4));
    ctx.fillStyle = grad; ctx.fillRect(lx+10, ly+9, lw-20, 6);
    ctx.fillStyle = 'rgba(214,240,224,.85)'; ctx.font = '9px ui-monospace,monospace';
    ctx.fillText('СВЕТ НА ЛИСТЕ, µmol/м²·с', lx+10, ly+25);
    ctx.fillText('0', lx+8, ly+7); ctx.fillText('700+', lx+lw-30, ly+7);
  }

  // затухание при смене проекции
  if (projFade > 0.002){
    ctx.fillStyle = 'rgba(7,11,9,'+(projFade*0.94).toFixed(3)+')';
    ctx.fillRect(0, 0, W, H);
  }

  // подпись камеры
  ctx.fillStyle='rgba(122,216,160,.35)'; ctx.font='10px ui-monospace,monospace';
  const lbl = {top:'вид сверху · ортопроекция', front:'фронт · разрез', bed:'фокус: грядка', plant:'фокус: растение #'+(cam.plant+1), free:'свободное вращение'}[cam.mode];
  ctx.fillText(lbl, 14, H-14);
}

/* ---------- ёмкость под растением по системе выращивания ---------- */
/* Ёмкость в мировых координатах: два кольца (низ и верх), стенка между ними.
   Раньше горшок рисовался плоским силуэтом в экранных координатах и при
   взгляде сверху выглядел как ведро перед кустом. Теперь он честно
   разворачивается вместе с камерой, а куст растёт из его поверхности. */
const VESSEL = {
  soil: {rb:0.105, rt:0.125, h:0.17, mouth:0.17, wall:'#b5552a', rim:'#c96234', top:'#2f2213', soil:true},
  coco: {rb:0.185, rt:0.185, h:0.12, mouth:0.12, wall:'#6b4a2a', rim:'#8a6236', top:'#7a5530', drip:true},
  dwc:  {rb:0.140, rt:0.160, h:0.21, mouth:0.21, wall:'#dcd7c4', rim:'#efe9d8', top:'#3f93e0', water:0.09, hole:true},
  nft:  {rb:0.140, rt:0.160, h:0.18, mouth:0.18, wall:'#dcd7c4', rim:'#efe9d8', top:'#2f7fd0', water:0.07, hole:true},
  aero: {rb:0.125, rt:0.095, h:0.19, mouth:0.19, wall:'#e8e3d2', rim:'#f2eee0', top:'#2b2116', mist:true}
};
function vesselGeom(sys){ return VESSEL[sys] || VESSEL.soil; }
/* цвет грунта по влаге: 14% — сухая пыль, 55% — норма, 90% — тёмная мокрая земля */
function soilColor(m){
  const t = clamp(((m===undefined?55:m) - 10)/85, 0, 1);
  const lerpC = (a,b,k)=>Math.round(a + (b-a)*k);
  return 'rgb('+lerpC(138,58,t)+','+lerpC(112,40,t)+','+lerpC(72,24,t)+')';
}
function vesselMouth(sys){ return vesselGeom(sys).mouth; }

function drawVessel(p){
  const sys = world.sys || 'soil';
  const g = vesselGeom(sys);
  const ink = '#0a0806';
  const K = 16;
  ctx.lineJoin = 'round';
  const ringAt = (y, r)=>{
    const out = [];
    for (let i=0;i<K;i++){
      const t = i/K*6.2831853;
      out.push(project({x:p.x+Math.cos(t)*r, y, z:p.z+Math.sin(t)*r}));
    }
    return out;
  };
  const base = plantBaseY(world);          // поверхность субстрата = низ растения
  const bot = ringAt(base - g.h, g.rb), top = ringAt(base, g.rt);
  const loop = (pts)=>{ ctx.beginPath(); pts.forEach((q,i)=> i?ctx.lineTo(q.x,q.y):ctx.moveTo(q.x,q.y)); ctx.closePath(); };
  const quad = (a,b,c2,d)=>{ ctx.beginPath(); ctx.moveTo(a.x,a.y); ctx.lineTo(b.x,b.y); ctx.lineTo(c2.x,c2.y); ctx.lineTo(d.x,d.y); ctx.closePath(); ctx.fill(); };
  // корпус: заливаем дно, верх и боковые полоски между кольцами — так стенка
  // получается сплошной при любом ракурсе (с «правилом ненулевого обхода» на
  // двух вложенных эллипсах полоса не заливалась)
  ctx.fillStyle = g.wall;
  loop(bot); ctx.fill();
  loop(top); ctx.fill();
  for (let i=0;i<K;i++){
    const j = (i+1)%K;
    quad(bot[i], bot[j], top[j], top[i]);
  }
  // блик по левой стороне — плоский стиль
  ctx.save();
  ctx.fillStyle = 'rgba(255,240,190,.16)';
  for (let i=0;i<3;i++) quad(bot[i], bot[i+1], top[i+1], top[i]);
  ctx.restore();
  // контур: обод + нижняя дуга (дальняя дуга дна внутри корпуса не рисуется)
  ctx.strokeStyle = ink; ctx.lineWidth = 2.4;
  const cTop = project({x:p.x, y:base, z:p.z});
  ctx.beginPath();
  let started = false;
  for (let i=0;i<=K;i++){
    const q = bot[i%K];
    if (q.y > cTop.y){ if (!started){ ctx.moveTo(q.x,q.y); started = true; } else ctx.lineTo(q.x,q.y); }
    else started = false;
  }
  ctx.stroke();
  // тень-поддон под горшком
  loop(bot);
  ctx.fillStyle = 'rgba(0,0,0,.22)'; ctx.fill();
  // поверхность ёмкости (грунт / раствор / крышка)
  loop(top);
  // грунт: сухой — светлый и пыльный, политый — тёмный и влажный
  ctx.fillStyle = g.soil ? soilColor(world.moist) : g.top; ctx.fill();
  ctx.strokeStyle = ink; ctx.lineWidth = 2.6; ctx.stroke();
  // обод
  loop(top);
  ctx.strokeStyle = g.rim; ctx.lineWidth = 1.4; ctx.stroke();

  const c = project({x:p.x, y:base, z:p.z});
  const rr = Math.max(2, g.rt*c.s);
  if (g.drip){                                  // капельница над плитой кокоса
    ctx.beginPath(); ctx.moveTo(c.x, c.y - rr*2.6); ctx.lineTo(c.x, c.y - rr*0.5);
    ctx.strokeStyle = ink; ctx.lineWidth = 2.2; ctx.stroke();
    ctx.beginPath(); ctx.arc(c.x, c.y - rr*2.6, Math.max(1.4, rr*0.26), 0, 6.2832);
    ctx.fillStyle = '#57c8ff'; ctx.fill(); ctx.strokeStyle = ink; ctx.lineWidth = 1.4; ctx.stroke();
  }
  if (g.water){                                 // раствор и пузырьки аэратора
    for (let i=0;i<3;i++){
      const bx = c.x + (i-1)*rr*0.55, by = c.y + rr*0.35 - (i%2)*rr*0.25;
      ctx.beginPath(); ctx.arc(bx, by, Math.max(1, rr*0.13), 0, 6.2832);
      ctx.fillStyle = 'rgba(240,250,255,.8)'; ctx.fill();
    }
  }
  if (g.hole){                                  // отверстие в крышке под корни
    ctx.beginPath(); ctx.ellipse(c.x, c.y, rr*0.34, rr*0.14, 0, 0, 6.2832);
    ctx.fillStyle = '#2b2116'; ctx.fill();
  }
  if (g.mist){                                  // туман в корзине аэропоники
    for (let i=0;i<3;i++){
      const bx = c.x + (i-1)*rr*0.6, by = c.y + rr*0.5 - (i%2)*rr*0.3;
      ctx.beginPath(); ctx.arc(bx, by, Math.max(1, rr*0.16), 0, 6.2832);
      ctx.fillStyle = 'rgba(220,240,255,.75)'; ctx.fill();
    }
  }
  if (g.soil){                                  // земля: пара комков
    for (let i=0;i<3;i++){
      const a = 1.1 + i*2.1;
      ctx.beginPath();
      ctx.arc(c.x + Math.cos(a)*rr*0.45, c.y + Math.sin(a)*rr*0.16, Math.max(1, rr*0.13), 0, 6.2832);
      ctx.fillStyle = '#43301a'; ctx.fill();
    }
  }
}

/* ---------- салат: розетка, а не куст ----------
   Томат тянется вверх по стеблю, салат растёт листьями от самой земли: короткий
   черешок, широкая округлая пластина, внешние листья лежат, внутренние
   поднимаются и смыкаются в головку. Поэтому для листовых культур рисуем не
   «стебель с листьями» (это делало салат маленьким томатом), а кольца розетки. */
function lettuceRosette(p, C){
  const t = clamp(p.head/(C.headTarget||1), 0, 1.2);
  const out = [];
  const baseY = (typeof plantBaseY === 'function' ? plantBaseY(world) : 0) + 0.004;
  const nMax = Math.max(1, C.maxPhy-1);
  for (const lf of p.leaves){
    if (lf.dead || lf.area < 2e-4) continue;
    const ring = clamp(lf.i/nMax, 0, 1);                 // 0 — внешнее кольцо, 1 — центр
    const ang = lf.i*2.3999 + (p.id||0)*0.9;
    const len = 0.115 - 0.055*ring + 0.035*t;
    const wid = 0.105 - 0.045*ring + 0.020*t;
    const lift = -0.016 + 0.115*ring*ring + 0.045*t;     // внешние вниз, внутренние вверх
    const dirx = Math.cos(ang), dirz = Math.sin(ang);
    const y0 = baseY + 0.010 + 0.020*ring;
    const base = {x:p.x + dirx*0.010, y:y0, z:p.z + dirz*0.010};
    const tip  = {x:p.x + dirx*len, y:y0 + lift, z:p.z + dirz*len};
    const sx = -dirz, sz = dirx;
    // лист салата — лопатка с округлой вершиной: ширина набирается к середине
    // и снова падает к кончику, поэтому это многоугольник, а не четырёхугольник
    const U = [0, 0.26, 0.52, 0.78, 0.93, 1], W = [0.30, 0.76, 1, 0.95, 0.68, 0.22];
    const cs = [];
    for (let i=0;i<U.length;i++){
      const u = U[i], h = wid*0.5*W[i];
      const px = base.x + (tip.x-base.x)*u, py = base.y + lift*u*u, pz = base.z + (tip.z-base.z)*u;
      cs.push({x:px - sx*h, y:py, z:pz - sz*h});
    }
    for (let i=U.length-1;i>=0;i--){
      const u = U[i], h = wid*0.5*W[i];
      const px = base.x + (tip.x-base.x)*u, py = base.y + lift*u*u, pz = base.z + (tip.z-base.z)*u;
      cs.push({x:px + sx*h, y:py, z:pz + sz*h});
    }
    out.push({lf, ring, corners:cs, base, tip,
      cen:{x:(base.x+tip.x)/2, y:(base.y+tip.y)/2, z:(base.z+tip.z)/2}});
  }
  // головка: когда налилась, в центре смыкаются короткие светлые листья
  if (t > 0.35){
    const k = Math.round(3 + 4*clamp(t, 0, 1));
    for (let i=0;i<k;i++){
      const ang = i*2.3999 + 0.8;
      const len = 0.030 + 0.026*clamp(t,0,1);
      const dirx = Math.cos(ang), dirz = Math.sin(ang);
      const y0 = baseY + 0.030 + 0.010*clamp(t,0,1);
      const base = {x:p.x + dirx*0.008, y:y0, z:p.z + dirz*0.008};
      const tip  = {x:p.x + dirx*len, y:y0 + 0.026 + 0.026*clamp(t,0,1), z:p.z + dirz*len};
      const sx = -dirz, sz = dirx, hw = 0.026;
      out.push({lf:null, ring:1.4, head:true,
        corners:(function(){
          const cs = [];
          for (let j=0;j<5;j++){ const u = j/4, h = hw*(0.45 + 0.55*Math.sin(Math.PI*Math.min(1,u*1.15)));
            cs.push({x:base.x+(tip.x-base.x)*u - sx*h, y:base.y+(tip.y-base.y)*u, z:base.z+(tip.z-base.z)*u - sz*h}); }
          for (let j=4;j>=0;j--){ const u = j/4, h = hw*(0.45 + 0.55*Math.sin(Math.PI*Math.min(1,u*1.15)));
            cs.push({x:base.x+(tip.x-base.x)*u + sx*h, y:base.y+(tip.y-base.y)*u, z:base.z+(tip.z-base.z)*u + sz*h}); }
          return cs;
        })(),
        base, tip, cen:{x:(base.x+tip.x)/2, y:(base.y+tip.y)/2, z:(base.z+tip.z)/2}});
    }
  }
  return out;
}
/* цвет листа салата: внешние кольца темнее, головка почти жёлто-зелёная */
function lettuceColor(leaf, ring){
  if (leaf && leaf.dead) return '#77683a';
  const ramp = ['#3d6a32','#4a7d3a','#5c9243','#74a94e','#93c05c','#bcd97f','#d8ec9a'];
  return ramp[clamp(Math.round(ring*(ramp.length-1)), 0, ramp.length-1)];
}

/* ---------- эффекты сбора ----------
   Плод не исчезает бесследно: он подлетает вверх, уменьшается и тает, рядом
   всплывает «+12 г». Живёт чуть больше секунды — этого хватает, чтобы глаз
   поймал, что произошло, и не мешает следующему сбору. */
function drawFx(){
  if (typeof FX === 'undefined' || !FX.length) return;
  const now = (typeof performance !== 'undefined' ? performance.now() : Date.now());
  for (let i=FX.length-1; i>=0; i--){
    const f = FX[i];
    const age = (now - f.born)/1000;
    if (!(f.dur > 0) || age >= f.dur){ FX.splice(i,1); continue; }
    const t = clamp(age/f.dur, 0, 1);
    const rise = 1 - Math.pow(1-t, 2);                 // ease-out: резко вверх, мягко тает
    const q = project({x:f.pos.x, y:f.pos.y + 0.12*rise, z:f.pos.z});
    const r = Math.max(2, 0.020*q.s*(1 - 0.45*t));
    ctx.save();
    ctx.globalAlpha = 1 - t*t;
    ctx.beginPath(); ctx.arc(q.x, q.y, r, 0, 6.2832);
    ctx.fillStyle = f.col || '#e8472a'; ctx.fill();
    ctx.strokeStyle = '#0a0806'; ctx.lineWidth = 1.6; ctx.stroke();
    if (f.txt){
      const fs = Math.max(10, Math.round(0.026*q.s));
      ctx.font = '700 '+fs+'px "Trebuchet MS", Segoe UI, sans-serif';
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      const ty = q.y - fs*0.9 - 8*rise;
      ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(10,8,6,.85)';
      ctx.strokeText(f.txt, q.x, ty);
      ctx.fillStyle = '#f3e7c8'; ctx.fillText(f.txt, q.x, ty);
    }
    ctx.restore();
  }
}

/* ---------- клики по сцене ---------- */
/* центры светильников досветки: по ним же рисуется свет и ловится клик */
function lampSpots(){
  const out = [];
  if (!world || !hasLight(world)) return out;
  for (let i=0;i<4;i++) out.push({x:0.6+i*0.94, y:CFG.ridgeY-0.42, z:1.5});
  return out;
}
function hitTest(cx, cy){
  refreshView();
  const C = CROPS[world.crop];
  const rect = canvas.getBoundingClientRect();
  const x = cx-rect.left, y = cy-rect.top;
  // 0) горшок: клик по ёмкости — полить (вода на всю грядку, зона одна)
  {
    const base = plantBaseY(world), g = vesselGeom(world.sys || 'soil');
    for (const p of world.plants){
      if (p.dead) continue;
      const q = project({x:p.x, y:base - g.h*0.5, z:p.z});
      const rr = Math.max(13, g.rt*q.s*1.05);
      if (Math.hypot(q.x-x, q.y-y) < rr) return {kind:'pot', plant:p};
    }
  }
  // 0б) светильник досветки — клик включает и выключает лампу
  for (const sp of lampSpots()){
    const q = project(sp);
    const rr = Math.max(11, 0.075*q.s);
    if (Math.hypot(q.x-x, q.y-y) < rr) return {kind:'lamp'};
  }
  // 1) плоды
  for (const p of world.plants) for (const tr of p.trusses){
    for (let fi=0; fi<tr.fruits.length; fi++){
      const f = tr.fruits[fi];
      if (f.harvested || !f.ripe) continue;
      const ang = 0.6+fi*1.05;
      const pos = {x:p.x+Math.cos(ang)*0.06*(1+fi*0.1), y:nodeYw(C, tr.i+1)-fi*0.03, z:p.z+Math.sin(ang)*0.06*(1+fi*0.1)};
      const q = project(pos);
      const rr = Math.max(6, 0.03*q.s);
      if (Math.hypot(q.x-x, q.y-y) < rr+5) return {kind:'fruit', plant:p, fruit:f};
    }
  }
  // 2) листья
  for (const p of world.plants) for (const lf of p.leaves){
    if (lf.dead) continue;
    const g = leafGeom(lf, C, p.x, nodeYw(C, lf.i), p.z);
    if (pointInPoly(x,y,g.corners.map(project))) return {kind:'leaf', plant:p, leaf:lf};
  }
  // 3) растение
  let best=null, bd=1e9;
  for (const p of world.plants){
    const q = project({x:p.x, y:nodeYw(C, Math.min(p.nPhy,8))*0.5, z:p.z});
    const d = Math.hypot(q.x-x, q.y-y);
    if (d<bd){ bd=d; best=p; }
  }
  if (best && bd<64) return {kind:'plant', plant:best};
  return null;
}
/* подробности органа для всплывающей карточки */
function organInfo(hit){
  if (!hit) return null;
  const C = CROPS[world.crop];
  if (hit.kind==='pot'){
    const st = soilState(world);
    const d = waterDose(world);
    return {title:'Горшок', rows:[
      ['влага', Math.round(world.meas && world.meas.moist!==undefined ? world.meas.moist : world.moist)+'% ('+st.word+')'],
      ['полив', d.litres+' л из бака'],
      ['клик', 'полить грядку']
    ]};
  }
  if (hit.kind==='lamp'){
    const lit = lightLit(world), glow = lampGlow(world), warm = lampWarm(world);
    const rows = [
      ['лампа', lightName(world)],
      ['состояние', lit ? 'горит' : (world.ctrl.lampEnabled ? 'включена, но нет электричества' : 'выключена')],
      ['свет', lit ? '+' + Math.round(lampPPFDOf(world)*glow) + ' µmol/м²·с' : '0 µmol/м²·с'],
      ['корпус', lampBodyWord(world)],
      ['клик', lit ? 'выключить лампу' : 'включить лампу']
    ];
    // корпус остывает: он уже не светит, но ещё греет — это стоит показать числом
    if (warm > 0.03){
      // сколько минут до «остыл»: экспонента с постоянной tau, ниже 5% считаем холодным
      const minutesLeft = Math.max(1, Math.round(lampTauMin(world)*Math.log(Math.max(0.0501, warm)/0.05)));
      rows.splice(4, 0, ['тепло от корпуса', '+' + nf(lampHeatKW(world),2) + ' кВт, остынет за ~' + minutesLeft + ' мин']);
    }
    return {title:'Досветка', rows};
  }
  if (hit.kind==='fruit'){
    const f = hit.fruit;
    const grams = (f.mass/C.fruitSink)*C.fruitFresh*1000;
    return {title:'Плод', rows:[
      ['масса', Math.round(grams)+' г'],
      ['состояние', f.rot ? 'вершинная гниль' : (f.ripe ? 'спелый — можно снять' : 'зелёный')],
      ['кисть', '№'+(hit.plant.trusses.findIndex(t=>t.fruits.includes(f))+1)]
    ]};
  }
  if (hit.kind==='leaf'){
    const lf = hit.leaf;
    return {title:'Лист', rows:[
      ['возраст', Math.round(lf.age)+' дн'],
      ['площадь', lf.area.toFixed(3)+' м²'],
      ['свет', Math.round(lf.Iabs)+' µmol/м²·с'],
      ['ассимиляция', (lf.A||0).toFixed(1)+' µmol/м²·с'],
      ['ярус', 'фитомер '+lf.i]
    ]};
  }
  const p = hit.plant;
  const np = world.plants.indexOf(p)+1;
  const laiP = p.leaves.filter(l=>!l.dead).reduce((a,l)=>a+l.area,0);
  return {title:'Растение #'+np, rows:[
    ['фитомеров', p.nPhy],
    ['листьев', p.leaves.filter(l=>!l.dead).length],
    ['площадь листьев', laiP.toFixed(2)+' м²'],
    ['плодов', p.fruits.filter(f=>!f.harvested).length],
    ['углерод', p.carbonStatus.toFixed(1)]
  ]};
}

function pointInPoly(x,y,pts){
  let inside=false;
  for (let i=0,j=pts.length-1;i<pts.length;j=i++){
    const xi=pts[i].x, yi=pts[i].y, xj=pts[j].x, yj=pts[j].y;
    if (((yi>y)!==(yj>y)) && (x < (xj-xi)*(y-yi)/(yj-yi)+xi)) inside=!inside;
  }
  return inside;
}
