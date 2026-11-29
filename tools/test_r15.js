// Раунд 15: плавные переходы камеры, разворот длинных панелей,
// уставки обогрева и вентиляции прямо в панели «Климат».
const { launch } = require('./browser');

let fails = 0;
const ok = (c, m, extra)=>{ if (!c) fails++; console.log((c?'✅ ':'❌ ')+m+(extra!==undefined?' — '+extra:'')); };

(async ()=>{
  const b = await launch();
  const page = await b.newPage({ viewport:{width:1440, height:1000} });
  const errs = [];
  page.on('pageerror', e=>errs.push('PAGEERROR: '+e.message));
  page.on('console', m=>{ if (m.type()==='error') errs.push('CONSOLE: '+m.text()); });

  await page.goto('http://localhost:8080/index.html?r15'+Date.now(), { waitUntil:'domcontentloaded' });
  await page.waitForTimeout(600);
  await page.evaluate(()=>{ VG.menu(false); VG.start({profile:'farm', crop:'tomato'}); });
  await page.waitForTimeout(600);

  /* ---------- 1. полёт камеры: длина и мягкие концы ---------- */
  const fly = await page.evaluate(async ()=>{
    // реальный клик: какая длительность у перехода
    cam.mode = 'free';
    document.querySelector('#camBar [data-view="bed"]').click();
    const dur = camTween ? camTween.dur : null;
    const realStart = performance.now();
    let frames = 0;
    while (camTween && performance.now() - realStart < 2000){
      await new Promise(r=>requestAnimationFrame(r)); frames++;
    }
    const realMs = Math.round(performance.now() - realStart);
    // кривая: прокручиваем tween вручную шагами по 0,1 с — так кадры не влияют на замер
    camTween = null; cam.mode = 'free';
    cam.dist = 6.5; cam.zoom = 1; cam.pitch = 0.1;
    cam.target = {x:-1, y:0.2, z:-1};
    camTo({yaw:cam.yaw, pitch:0.2, dist:2, zoom:1, tx:2, ty:0.75, tz:1.05}, 1.0);
    const dists = [6.5], ts = [];
    for (let i=0;i<10;i++){ camStep(0.1); dists.push(+cam.dist.toFixed(3)); ts.push(camTween ? +camTween.t.toFixed(2) : 1); }
    const steps = dists.slice(1).map((d,i)=>+(dists[i]-d).toFixed(3));   // сколько прошли за шаг
    return {dur, realMs, frames, dists, steps, ts,
            endsAt:cam.dist, atTarget:Math.abs(cam.dist-2) < 0.01,
            arrived:{x:+cam.target.x.toFixed(2), z:+cam.target.z.toFixed(2)},
            doneAfter: ts[ts.length-1]};
  });
  ok(fly.dur >= 0.7 && fly.dur <= 0.9, 'переход вида длится около 0,75 с', `${fly.dur} с, ${fly.frames} кадров`);
  ok(fly.realMs >= 700, 'медленный кадр не телепортирует камеру — переход не короче заданного',
     `${fly.realMs} мс реального времени`);
  // smoothstep: на обоих концах шаг маленький, в середине — большой
  const st = fly.steps;
  ok(st[0] < st[4] && st[0] < st[5] && st[9] < st[4] && st[9] < st[5],
     'камера трогается и останавливается мягко, а в середине идёт быстрее',
     `шаги: ${st.join(' ')}`);
  ok(fly.steps.every(v=>v > -0.01), 'движение только вперёд, без откатов');
  ok(fly.doneAfter === 1 && fly.atTarget, 'к концу секунды камера стоит точно в цели', `dist ${fly.endsAt}`);

  /* ---------- 2. смена проекции — затухание, а не щелчок ---------- */
  const fade = await page.evaluate(async ()=>{
    const cv = document.querySelector('canvas'), cx = cv.getContext('2d');
    const px = ()=>{
      const d = cx.getImageData(Math.round(cv.width/2), Math.round(cv.height/2), 1, 1).data;
      return Math.round((d[0]+d[1]+d[2])/3);
    };
    // прокручиваем переход сами: так замер не зависит от частоты кадров в headless
    const run = (max)=>{ let n=0; while (projPhase !== 0 && n++ < max) projStep(0.05); return n; };
    const before = px();
    document.querySelector('#camBar [data-view="top"]').click();
    const phase0 = projPhase;
    // живой кадр: движок рисует затемнение сам
    await new Promise(r=>setTimeout(r,140));
    const liveDark = px();
    projStep(0.05); projStep(0.05); projStep(0.05);        // 0,15 с — ещё не догасли
    const half = {fade:+projFade.toFixed(2), mode:cam.mode, phase:projPhase};
    run(40);
    const topDone = {mode:cam.mode, fade:+projFade.toFixed(2), phase:projPhase};
    const dark = px();
    document.querySelector('#camBar [data-view="front"]').click();
    projStep(0.05); projStep(0.05);
    const frontMid = {mode:cam.mode, fade:+projFade.toFixed(2)};
    run(40);
    const frontDone = {mode:cam.mode, fade:+projFade.toFixed(2)};
    document.querySelector('#camBar [data-view="plant"]').click();
    run(40);
    const plantDone = {mode:cam.mode, fade:+projFade.toFixed(2), plant:cam.plant};
    return {before, phase0, liveDark, half, topDone, dark, frontMid, frontDone, plantDone};
  });
  ok(fade.phase0 === 1 && fade.liveDark < fade.before - 8,
     'смена проекции начинается с гашения, а не с подмены кадра',
     `фаза ${fade.phase0}, яркость ${fade.before} → ${fade.liveDark}`);
  ok(fade.topDone.mode === 'top' && fade.topDone.fade === 0 && fade.topDone.phase === 0,
     'вид «сверху» проявляется до конца', `${fade.topDone.mode}, fade ${fade.topDone.fade}`);
  ok(fade.liveDark < fade.before - 8, 'во время гашения сцена реально темнеет',
     `яркость центра ${fade.before} → ${fade.liveDark}`);
  ok(fade.frontMid.mode !== 'front' && fade.frontMid.fade > 0.4
     && fade.frontDone.mode === 'front' && fade.frontDone.fade === 0,
     'переход между ортопроекциями тоже гасится: вид меняется только в темноте',
     `пока гасим — ${fade.frontMid.mode} (fade ${fade.frontMid.fade}), потом ${fade.frontDone.mode}`);
  ok(fade.plantDone.mode === 'plant' && fade.plantDone.fade === 0,
     'и обратно в перспективу — через то же затухание', `${fade.frontDone.mode} → ${fade.plantDone.mode}`);

  /* ---------- 3. листание кустов идёт полётом, а не скачком ---------- */
  const pots = await page.evaluate(async ()=>{
    cam.mode = 'free'; cam.yaw = 2.9;
    const btn = document.querySelector('#camBar [data-view="plant"]');
    btn.click();
    await new Promise(r=>setTimeout(r, 900));
    const first = {plant:cam.plant, x:+cam.target.x.toFixed(2)};
    btn.click();
    const tween = camTween ? {dur:+camTween.dur.toFixed(2),
      dx:+(camTween.to.x - camTween.from.x).toFixed(2),
      dz:+(camTween.to.z - camTween.from.z).toFixed(2)} : null;
    await new Promise(r=>setTimeout(r, 900));
    return {first, tween, second:{plant:cam.plant, x:+cam.target.x.toFixed(2)}, yaw:+cam.yaw.toFixed(2)};
  });
  ok(pots.tween && pots.tween.dur >= 0.5, 'переход на соседний куст тоже анимирован', pots.tween ? pots.tween.dur+' с' : 'мгновенно');
  ok(pots.tween && Math.hypot(pots.tween.dx, pots.tween.dz) > 0.02 && pots.second.plant === 1
     && Math.abs(pots.second.x - pots.first.x) > 0.01,
     'камера едет к другому кусту, а не остаётся на месте',
     `сдвиг ${pots.tween && Math.hypot(pots.tween.dx, pots.tween.dz).toFixed(2)} м, куст ${pots.first.plant} → ${pots.second.plant}`);

  /* ---------- 4. разворот панелей ---------- */
  const zoom = await page.evaluate(async ()=>{
    const out = {btns:[...document.querySelectorAll('[data-zoom]')].map(b=>b.dataset.zoom)};
    document.querySelector('[data-zoom="why"]').click();
    await new Promise(r=>setTimeout(r,200));
    const body = document.getElementById('zoomBody');
    out.why = {
      open: document.getElementById('panelZoom').classList.contains('on'),
      title: document.getElementById('zoomTitle').textContent,
      text: body.textContent.trim().slice(0, 40),
      full: body.textContent.trim().length,
      panelText: document.getElementById('diagnosis').textContent.trim().length,
      same: body.innerHTML === document.getElementById('diagnosis').innerHTML
    };
    // содержимое обновляется вместе с игрой
    const before = body.textContent;
    world.moist = 9; world.temp = 31; renderAll();
    await new Promise(r=>setTimeout(r,150));
    out.refreshed = body.textContent !== before;
    document.getElementById('zoomClose').click();
    await new Promise(r=>setTimeout(r,150));
    out.closed = !document.getElementById('panelZoom').classList.contains('on');
    // клик по фону тоже закрывает
    document.querySelector('[data-zoom="finance"]').click();
    await new Promise(r=>setTimeout(r,150));
    const m = document.getElementById('panelZoom');
    m.dispatchEvent(new MouseEvent('click', {bubbles:true}));
    await new Promise(r=>setTimeout(r,100));
    out.backdropClosed = !m.classList.contains('on');
    // риски: разбор открывается кликом, перерисовка его не схлопывает,
    // а панель под сценой — с раунда 22 — повторяет то же состояние
    document.querySelector('[data-zoom="risks"]').click();
    await new Promise(r=>setTimeout(r,200));
    world.moist = 20; renderAll();                 // появился риск про сухую землю
    await new Promise(r=>setTimeout(r,200));
    const first = () => [...document.querySelectorAll('#zoomBody details[data-risk]')][0];
    const hasDetails = !!first();
    if (hasDetails) first().querySelector('summary').click();
    await new Promise(r=>setTimeout(r,120));
    const key = hasDetails ? first().dataset.risk : '';
    world.moist = 19; renderAll(); renderAll();    // тот же риск, другие цифры
    await new Promise(r=>setTimeout(r,150));
    const d2 = [...document.querySelectorAll('#zoomBody details[data-risk]')].find(x=>x.dataset.risk === key);
    const twin = document.querySelector(`#alerts details[data-risk="${key}"]`);
    out.risks = {hasDetails, kept:!!(d2 && d2.open),
                 synced: !!(twin && twin.open),
                 panelGrew: document.body.classList.contains('risk-open')};
    document.getElementById('zoomClose').click();
    return out;
  });
  // в раунде 16 добавилась кнопка журнала — проверяем именно три левые панели
  ok(['why','finance','risks'].every(k=>zoom.btns.includes(k)),
     'кнопка «развернуть» есть у трёх левых панелей', zoom.btns.join(', '));
  ok(zoom.why.open && zoom.why.title === 'Почему так', '«Почему так» открывается крупной карточкой', zoom.why.title);
  ok(zoom.why.same && zoom.why.full > 100, 'в карточке весь текст панели, а не обрезанный кусок',
     `${zoom.why.full} символов`);
  ok(zoom.refreshed, 'пока карточка открыта, текст обновляется вместе с игрой');
  ok(zoom.closed && zoom.backdropClosed, 'карточка закрывается кнопкой и кликом по фону');
  ok(zoom.risks.hasDetails && zoom.risks.kept, 'раскрытый разбор риска в карточке не схлопывается');
  ok(zoom.risks.synced && zoom.risks.panelGrew,
     'клик по разбору в карточке раскрывает тот же разбор в панели и даёт ей место');

  /* ---------- 5. обогрев и вентиляция на главном экране ---------- */
  const kc = await page.evaluate(async ()=>{
    const heat = document.getElementById('mcHeat'), vent = document.getElementById('mcVent');
    const r = heat.getBoundingClientRect();
    const out = {
      present: !!heat && !!vent,
      visible: r.width > 40 && r.height > 0,
      inClimate: !!heat.closest('[data-p="climate"]'),
      step: heat.step, min: heat.min, max: heat.max,
      init: {h:+heat.value, v:+vent.value, world:{h:world.ctrl.heatSet, v:world.ctrl.ventSet}},
      lbl: document.getElementById('mcHeatV').textContent
    };
    heat.value = '21.5'; heat.oninput();
    vent.value = '27.5'; vent.oninput();
    out.live = {h:world.ctrl.heatSet, v:world.ctrl.ventSet, lbl:document.getElementById('mcHeatV').textContent};
    heat.onchange(); vent.onchange();
    await new Promise(r=>setTimeout(r,350));                  // несколько тиков игры
    out.afterTicks = {h:+document.getElementById('mcHeat').value, world:world.ctrl.heatSet};
    // «Параметры» показывают те же числа и наоборот
    setPage('settings'); renderAll();
    out.inSettings = {heat:+(document.getElementById('s_heat')||{}).value,
                      vent:+(document.getElementById('s_vent')||{}).value};
    const sh = document.getElementById('s_heat');
    if (sh){ sh.value = '17.5'; sh.oninput(); }
    setPage('greenhouse'); renderAll();
    await new Promise(r=>setTimeout(r,150));
    out.backToMain = {slider:+document.getElementById('mcHeat').value, world:world.ctrl.heatSet};
    return out;
  });
  ok(kc.present && kc.visible && kc.inClimate, 'ползунки обогрева и вентиляции стоят в панели «Климат»');
  ok(kc.step === '0.5' && kc.init.h === kc.init.world.h && kc.init.v === kc.init.world.v,
     'они показывают текущие уставки и шагают по 0,5 °C', `${kc.init.h} / ${kc.init.v}, шаг ${kc.step}`);
  ok(kc.live.h === 21.5 && /21,5/.test(kc.live.lbl), 'перетаскивание сразу меняет уставку и подпись', kc.live.lbl);
  ok(kc.afterTicks.h === 21.5 && kc.afterTicks.world === 21.5,
     'перерисовка панели не сбрасывает ползунок', `${kc.afterTicks.h} °C`);
  ok(kc.inSettings.heat === 21.5 && kc.inSettings.vent === 27.5, '«Параметры» показывают те же значения',
     `${kc.inSettings.heat} / ${kc.inSettings.vent}`);
  ok(kc.backToMain.slider === 17.5 && kc.backToMain.world === 17.5,
     'правка в «Параметрах» доезжает до главного экрана', `${kc.backToMain.slider} °C`);

  /* ---------- 6. телефон ---------- */
  await page.setViewportSize({ width:390, height:844 });
  await page.waitForTimeout(400);
  const phone = await page.evaluate(async ()=>{
    const heat = document.getElementById('mcHeat');
    const r = heat.getBoundingClientRect();
    const panel = heat.closest('[data-p="climate"]');
    // в доке панель климата открывается шторкой
    const out = {w:Math.round(r.width), visibleNow:r.width>0 && r.height>0,
                 sheetHidden:!panel || getComputedStyle(panel.closest('.col')).display};
    const dockBtn = [...document.querySelectorAll('#dock button')].find(b=>b.dataset.sheet==='climate');
    if (dockBtn) dockBtn.click();
    await new Promise(r=>setTimeout(r,300));
    const r2 = heat.getBoundingClientRect();
    out.sheet = {w:Math.round(r2.width), h:Math.round(r2.height)};
    // разворот панели на телефоне
    document.querySelector('[data-zoom="why"]').click();
    await new Promise(r=>setTimeout(r,200));
    const sheet = document.querySelector('#panelZoom .sheet').getBoundingClientRect();
    out.zoom = {open:document.getElementById('panelZoom').classList.contains('on'),
                fits:sheet.width <= 390 && sheet.height <= 844};
    document.getElementById('zoomClose').click();
    out.scrollX = document.documentElement.scrollWidth > innerWidth + 1;
    return out;
  });
  ok(phone.sheet.w > 100, 'на телефоне ползунки работают в шторке дока', `${phone.sheet.w}px`);
  ok(phone.zoom.open && phone.zoom.fits, 'карточка разворота влезает в экран телефона');
  ok(!phone.scrollX, 'страница по горизонтали не едет');
  await page.setViewportSize({ width:1440, height:1000 });

  ok(errs.length === 0, 'ошибок в консоли нет', errs.slice(0,3).join(' | ') || 'чисто');
  console.log(fails ? `\nПРОВАЛЕНО: ${fails}` : '\nКамера, разворот панелей и уставки климата в порядке');
  process.exit(fails ? 1 : 0);
})();
