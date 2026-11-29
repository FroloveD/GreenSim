// Раунд 24: фоновая музыка/атмосфера — шесть сцен, свой синтез, отдельный ключ.
// Проверяем: набор сцен, значение по умолчанию, миграцию старых настроек,
// сохранение выбора, запуск и остановку подложки, реактивный слой только в «Теплице»
// и наличие переключателя в «Параметрах».
const { launch } = require('./browser');

let fails = 0;
const ok = (c, m, extra)=>{ if (!c) fails++; console.log((c?'✅ ':'❌ ')+m+(extra!==undefined?' — '+extra:'')); };

(async ()=>{
  const b = await launch();
  const page = await b.newPage({ viewport:{width:1440, height:1000} });
  const errs = [];
  page.on('pageerror', e=>errs.push('PAGEERROR: '+e.message));
  page.on('console', m=>{ if (m.type()==='error') errs.push('CONSOLE: '+m.text()); });

  await page.goto('http://localhost:8080/index.html?r24='+Date.now(), { waitUntil:'domcontentloaded' });
  await page.waitForTimeout(500);

  /* ---------- 1. набор сцен ---------- */
  const list = await page.evaluate(()=>{
    const ps = SFX.presets();
    return {n:ps.length, ids:ps.map(p=>p.id), labels:ps.map(p=>p.label),
            def:SFX.preset, label:SFX.presetLabel(),
            notes:ps.every(p=>typeof p.note === 'string' && p.note.length > 3)};
  });
  ok(list.n === 6, 'сцен ровно шесть', list.ids.join(', '));
  ok(JSON.stringify(list.ids) === JSON.stringify(['off','lounge','nature','rain','greenhouse','night']),
     'состав сцен: тишина, лаунж, природа, дождь, теплица, ночной сад');
  ok(list.def === 'greenhouse', 'по умолчанию играет «Теплица» — как раньше вёл себя фон', list.def);
  ok(list.label === 'Теплица · вентиляция и воздух', 'подпись сцены берётся из списка', list.label);
  ok(list.notes, 'у каждой сцены есть пояснение для подсказки');

  /* ---------- 2. события не зависят от сцены ---------- */
  await page.mouse.click(700, 520);
  await page.waitForTimeout(250);
  const armed = await page.evaluate(()=>({ st:SFX.state(), names:SFX.names().length }));
  ok(armed.st.armed && armed.st.running, 'первый клик разбудил звук', JSON.stringify(armed.st));
  ok(armed.st.bed === true, 'сцена сразу заиграла после первого клика');
  ok(armed.names >= 10, 'событийных звуков по-прежнему не меньше десяти', armed.names);

  /* ---------- 3. переключение сцены ---------- */
  const sw = await page.evaluate(async ()=>{
    const out = {};
    for (const id of ['rain','night','lounge','nature','off','greenhouse']){
      SFX.setPreset(id);
      await new Promise(r=>setTimeout(r, 120));
      out[id] = { preset: SFX.preset, bed: SFX.state().bed };
    }
    out.bad = SFX.setPreset('несуществующая');
    out.store = JSON.parse(localStorage.getItem('vg_sound_v1')||'{}');
    return out;
  });
  ok(sw.rain.preset==='rain' && sw.night.preset==='night' && sw.lounge.preset==='lounge' && sw.nature.preset==='nature',
     'каждая сцена включается по имени');
  ok(sw.off.preset === 'off' && sw.off.bed === false, '«Без фонового звука» останавливает подложку');
  ok(sw.greenhouse.bed === true, 'возврат к «Теплице» снова запускает подложку');
  ok(sw.bad === 'off', 'неизвестное имя сцены не ломает звук — падаем в тишину', sw.bad);
  ok(sw.store.preset === 'off', 'выбор сцены уходит в отдельный ключ настроек', JSON.stringify(sw.store));

  /* ---------- 4. реактивный слой только в «Теплице» ---------- */
  const react = await page.evaluate(async ()=>{
    SFX.setPreset('greenhouse');
    await new Promise(r=>setTimeout(r, 150));
    for (let i=0;i<40;i++){ SFX.ambient({fan:0.9, drip:0.4}); await new Promise(r=>setTimeout(r, 20)); }
    const hum = SFX.ambState();
    for (let i=0;i<40;i++){ SFX.ambient({fan:0, drip:0}); await new Promise(r=>setTimeout(r, 20)); }
    const quiet = SFX.ambState();
    SFX.setPreset('rain');
    await new Promise(r=>setTimeout(r, 150));
    for (let i=0;i<40;i++){ SFX.ambient({fan:0.9, drip:0.4}); await new Promise(r=>setTimeout(r, 20)); }
    const rain = SFX.ambState();
    SFX.setPreset('greenhouse');
    return {hum, quiet, rain};
  });
  ok(react.hum.gain > 0, 'в «Теплице» гул набирает громкость от форточек', 'gain '+react.hum.gain.toFixed(4));
  ok(react.quiet.gain < react.hum.gain*0.5, 'без вентиляции гул притухает', react.hum.gain.toFixed(4)+' → '+react.quiet.gain.toFixed(4));
  ok(react.rain.gain === 0, 'в чужой сцене мир на подложку не влияет', 'gain '+react.rain.gain);

  /* ---------- 5. громкость не перезапускает сцену ---------- */
  const vol = await page.evaluate(async ()=>{
    SFX.setPreset('night');
    await new Promise(r=>setTimeout(r, 150));
    const before = SFX.state();
    SFX.setVol(0.3);
    await new Promise(r=>setTimeout(r, 60));
    const after = SFX.state();
    const stored = JSON.parse(localStorage.getItem('vg_sound_v1')||'{}');
    SFX.setVol(0.7);
    return {before, after, stored};
  });
  ok(vol.before.bed && vol.after.bed, 'смена громкости не гасит сцену');
  ok(vol.stored.vol === 0.3 && vol.stored.preset === 'night', 'громкость и сцена хранятся вместе', JSON.stringify(vol.stored));

  /* ---------- 6. выключение звука целиком ---------- */
  const offAll = await page.evaluate(async ()=>{
    SFX.setOn(false);
    await new Promise(r=>setTimeout(r, 150));
    const off = SFX.state();
    SFX.setOn(true);
    await new Promise(r=>setTimeout(r, 200));
    return {off, back:SFX.state()};
  });
  ok(offAll.off.bed === false, 'выключение звука гасит и подложку');
  ok(offAll.back.bed === true && offAll.back.on, 'включение возвращает сцену');

  /* ---------- 7. переключатель в «Параметрах» ---------- */
  const ui = await page.evaluate(()=>{
    // карточки «Параметров» рисуются только внутри сезона
    VG.start({campaign:false, profile:'farm', crop:'tomato'});
    setPage('settings'); renderAll();
    const c = [...document.querySelectorAll('.card')].find(x=>x.querySelector('#sndPreset'));
    if (!c) return {found:false};
    const sel = c.querySelector('#sndPreset');
    if (!sel) return {found:true, sel:false};
    sel.value = 'lounge';
    sel.dispatchEvent(new Event('change', {bubbles:true}));
    return {found:true, sel:true, opts:sel.options.length, chosen:SFX.preset,
            card: document.querySelectorAll('#sndPreset').length,
            text:c.textContent.replace(/\s+/g,' ').slice(0,80)};
  });
  ok(ui.found && ui.sel, 'в карточке «Звук» есть выпадающий список сцены');
  ok(ui.opts === 6, 'в списке шесть сцен', ui.opts);
  ok(ui.chosen === 'lounge', 'выбор в списке сразу переключает сцену', ui.chosen);

  /* ---------- 8. выбор переживает перезагрузку ---------- */
  await page.reload({ waitUntil:'domcontentloaded' });
  await page.waitForTimeout(400);
  const after = await page.evaluate(()=>({ preset:SFX.preset, label:SFX.presetLabel(),
                                           store: JSON.parse(localStorage.getItem('vg_sound_v1')||'{}') }));
  ok(after.preset === 'lounge' && after.store.preset === 'lounge', 'сцена переживает перезагрузку', after.preset);
  ok(/Лаунж/.test(after.label), 'подпись после перезагрузки та же', after.label);

  /* ---------- 9. старые настройки мигрируют ---------- */
  const migr = await page.evaluate(async ()=>{
    const out = {};
    for (const [name, cfg] of [['oldOn', {on:true, vol:0.5, amb:true}], ['oldOff', {on:true, vol:0.5, amb:false}]]){
      localStorage.setItem('vg_sound_v1', JSON.stringify(cfg));
      // повторяем разбор настроек как при загрузке страницы: перезагрузка ниже
      out[name] = cfg;
    }
    return out;
  });
  await page.evaluate(()=>localStorage.setItem('vg_sound_v1', JSON.stringify({on:true, vol:0.5, amb:false})));
  await page.reload({ waitUntil:'domcontentloaded' });
  await page.waitForTimeout(400);
  const migOff = await page.evaluate(()=>SFX.preset);
  await page.evaluate(()=>localStorage.setItem('vg_sound_v1', JSON.stringify({on:true, vol:0.5, amb:true})));
  await page.reload({ waitUntil:'domcontentloaded' });
  await page.waitForTimeout(400);
  const migOn = await page.evaluate(()=>SFX.preset);
  ok(migOff === 'off', 'старый выключенный фон читается как «тишина»', migOff);
  ok(migOn === 'greenhouse', 'старый включённый фон читается как «Теплица»', migOn);

  ok(errs.length === 0, 'ошибок в консоли нет', errs.join(' | ') || 'чисто');
  console.log(fails ? `\nПРОВАЛЕНО: ${fails}` : '\nФоновые сцены в порядке');
  await b.close();
  process.exit(fails ? 1 : 0);
})();
