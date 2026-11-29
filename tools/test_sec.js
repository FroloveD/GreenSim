// Безопасность загрузки сохранений: чужой файл не должен выполнять код,
// ломать интерфейс, отравлять прототип или раздувать память.
// Все атаки идут тем же путём, что и кнопка «Загрузить файл» → loadFromText.
const { launch } = require('./browser');

let fails = 0;
const ok = (c, m, extra)=>{ if (!c) fails++; console.log((c?'✅ ':'❌ ')+m+(extra!==undefined?' — '+extra:'')); };

// пейлоад сразу двумя способами: через onerror картинки и через инъекцию атрибута
const P = '<img src=x onerror="window.__XSS=(window.__XSS||0)+1">';
const ATTR = '1" onclick="window.__XSS=(window.__XSS||0)+1" x="';

(async ()=>{
  const b = await launch();
  const page = await b.newPage({ viewport:{width:1440, height:1000} });
  const errs = [];
  page.on('pageerror', e=>errs.push('PAGEERROR: '+e.message));
  page.on('console', m=>{ if (m.type()==='error') errs.push('CONSOLE: '+m.text()); });

  await page.goto('http://localhost:8080/index.html?sec'+Date.now(), { waitUntil:'domcontentloaded' });
  await page.waitForTimeout(600);
  await page.evaluate(()=>{ VG.menu(false); VG.start({profile:'farm', crop:'tomato'}); });
  await page.waitForTimeout(500);

  /* ---------- 1. внедрение кода через строки сейва ---------- */
  const xss = await page.evaluate(async ({P, ATTR})=>{
    window.__XSS = 0;
    const pack = JSON.parse(serializeWorld(world));
    const w = pack.world;
    w.site.name = P;
    w.mail = [{id:ATTR, subj:P, body:P, read:false, day:1, kind:'info'}];
    w.recipes = [{id:P, name:P, note:P, why:P, ec:[2,2.6], ph:[5.6,5.9], own:true}];
    w.ctrl.recipe = 'soft';
    w.log = [{d:1,h:6,t:'Д1',cat:'task',m:P,k:'bad'}];
    w.camp = {ch:0, soldBase:0, seen:[]};
    loadFromText(JSON.stringify(pack));
    // прогнать все страницы дашборда и открыть письмо — как это сделал бы игрок
    setPage('greenhouse'); renderAll();
    try { openMail(world.mail[0] && world.mail[0].id); } catch(e){}
    await new Promise(r=>setTimeout(r, 500));
    setPage('settings'); renderAll();
    await new Promise(r=>setTimeout(r, 400));
    const inlineHandlers = [...document.querySelectorAll('*')]
      .filter(e=>[...e.attributes].some(a=>/^on/i.test(a.name) && !a.name.startsWith('onr')))
      .map(e=>e.tagName+'['+[...e.attributes].map(a=>a.name).join(',')+']');
    return {
      xss: window.__XSS,
      imgs: document.querySelectorAll('img').length,
      attr: inlineHandlers.length,
      attrSample: inlineHandlers.slice(0,2),
      mailHasTag: /<img/i.test((document.getElementById('mail')||{}).innerHTML||''),
      mailEscaped: /&lt;img|src=x/i.test((document.getElementById('mail')||{}).innerHTML||''),
      bodyTag: /<img/i.test(document.body.innerHTML)
    };
  }, {P, ATTR});
  ok(xss.xss === 0, 'строки из файла не выполняют код', `сработало бы ${xss.xss} раз`);
  ok(xss.imgs === 0 && !xss.bodyTag, 'в странице нет тега из сейва', `img в DOM: ${xss.imgs}`);
  ok(xss.attr === 0, 'кавычки в данных не создают атрибуты-обработчики', xss.attrSample.join(' '));
  ok(!xss.mailHasTag && xss.mailEscaped, 'тема письма показана текстом, а не разметкой');

  /* ---------- 2. мусорные поля: отказ с понятным текстом ---------- */
  const reject = await page.evaluate(async ()=>{
    const base = JSON.parse(serializeWorld(world));
    const before = {day: world.day, money: Math.round(world.money), crop: world.crop};
    const run = (name, mut)=>{
      const pack = JSON.parse(JSON.stringify(base));
      mut(pack);
      let err = null;
      try { deserializeWorld(JSON.stringify(pack)); } catch(e){ err = e.message; }
      return {name, err};
    };
    const cases = [
      run('crop',     p=>{ p.world.crop = 'banana'; }),
      run('profile',  p=>{ p.world.profile = 'xxx'; }),
      run('plants',   p=>{ p.world.plants = null; }),
      run('plants2',  p=>{ p.world.plants = 'ой'; }),
      run('history',  p=>{ p.world.history = {}; }),
      run('version',  p=>{ p.v = 999; }),
      run('json',     p=>null)
    ];
    // мир после отказов не подменился
    const bad = JSON.parse(JSON.stringify(base)); bad.world.crop = 'banana';
    loadFromText(JSON.stringify(bad));
    const after = {day: world.day, money: Math.round(world.money), crop: world.crop};
    let jsonErr = null;
    try { deserializeWorld('{это не json'); } catch(e){ jsonErr = e.message; }
    return {cases, jsonErr, sameWorld: JSON.stringify(before) === JSON.stringify(after),
            toast: (document.getElementById('toast')||{}).textContent || ''};
  });
  const msg = Object.fromEntries(reject.cases.map(c=>[c.name, c.err]));
  ok(/культура/.test(msg.crop||''), 'неизвестная культура отклоняется', msg.crop);
  ok(/профиль/.test(msg.profile||''), 'неизвестный профиль отклоняется', msg.profile);
  ok(/растени/.test(msg.plants||'') && /растени/.test(msg.plants2||''), 'битый список растений отклоняется', msg.plants);
  ok(/история/.test(msg.history||''), 'битая история сезона отклоняется', msg.history);
  ok(/версия/.test(msg.version||''), 'чужая версия сейва отклоняется', msg.version);
  ok(/JSON/.test(reject.jsonErr||''), 'не-JSON даёт понятный отказ, а не падение', reject.jsonErr);
  ok(reject.sameWorld, 'после отказа текущий мир остаётся прежним',
     reject.sameWorld ? 'мир не тронут' : 'мир подменён');

  /* ---------- 3. числа и размеры ---------- */
  const limits = await page.evaluate(async ()=>{
    const base = JSON.parse(serializeWorld(world));
    const load = (mut)=>{
      const pack = JSON.parse(JSON.stringify(base));
      mut(pack.world);
      try { return deserializeWorld(JSON.stringify(pack)).world; } catch(e){ return {err:e.message}; }
    };
    const big = load(w=>{ w.day = 1e9; w.money = 1e308; w.hour = 99; w.doy = 9999; });
    const ctrl = load(w=>{ w.ctrl.heatSet = 'abc'; w.ctrl.ventSet = NaN; w.ctrl.ecSet = 1e9; });
    const huge = load(w=>{ w.history = new Array(200000).fill({day:1,temp:20});
                           w.mail = new Array(5000).fill({id:'1',subj:'x',body:'y',read:true});
                           w.log = new Array(5000).fill({d:1,h:1,t:'Д1',cat:'cli',m:'x',k:''}); });
    const proto = (()=>{
      const raw = JSON.parse(JSON.stringify(base));
      const text = JSON.stringify(raw).replace('{', '{"__proto__":{"polluted":"yes"},"constructor":{"prototype":{"polluted2":"yes"}},');
      let w = null, err = null;
      try { w = deserializeWorld(text).world; } catch(e){ err = e.message; }
      return {polluted: ({}).polluted, polluted2: ({}).polluted2, ownPolluted: w && w.polluted, err};
    })();
    return {big, ctrl, huge, proto};
  });
  ok(limits.big.day <= 100000 && Math.abs(limits.big.money) <= 1e9 && limits.big.hour <= 24,
     'день, деньги и час зажаты в разумные пределы',
     `день ${limits.big.day}, деньги ${Math.round(limits.big.money)}, час ${limits.big.hour}`);
  ok(limits.ctrl.ctrl.heatSet >= 5 && limits.ctrl.ctrl.heatSet <= 40
     && limits.ctrl.ctrl.ventSet >= 5 && limits.ctrl.ctrl.ventSet <= 50
     && limits.ctrl.ctrl.ecSet >= 0.2 && limits.ctrl.ctrl.ecSet <= 6,
     'мусор в уставках климата заменяется нормой',
     `обогрев ${limits.ctrl.ctrl.heatSet}, вентиляция ${limits.ctrl.ctrl.ventSet}, EC ${limits.ctrl.ctrl.ecSet}`);
  ok(limits.huge.history.length <= 400 && limits.huge.mail.length <= 200 && limits.huge.log.length <= 400,
     'длинные массивы обрезаются, а не живут в памяти',
     `история ${limits.huge.history.length}, почта ${limits.huge.mail.length}, журнал ${limits.huge.log.length}`);
  ok(limits.proto.polluted === undefined && limits.proto.polluted2 === undefined,
     'ключи __proto__ из файла не отравляют прототип', 'Object.prototype чист');

  /* ---------- 4. размер файла ---------- */
  const size = await page.evaluate(async ()=>{
    const day0 = world.day;
    loadFromText('{"v":2,"world":{"crop":"tomato","profile":"farm"},"pad":"' + 'x'.repeat(9*1024*1024) + '"}');
    await new Promise(r=>setTimeout(r, 200));
    const toastText = (document.getElementById('toast')||{}).textContent || '';
    // и та же защита до чтения файла — по размеру
    const inp = document.getElementById('saveInput');
    return {dayKept: world.day === day0, toastText,
            accept: inp ? inp.getAttribute('accept') : null, hidden: inp ? inp.style.display : null};
  });
  ok(size.dayKept && /МБ|не подходит/.test(size.toastText), 'файл больше лимита не грузится',
     size.toastText.slice(0, 60));
  ok(size.accept && /json/.test(size.accept), 'в поле выбора файла ограничен тип', size.accept);

  /* ---------- 5. честный сейв грузится как раньше ---------- */
  const honest = await page.evaluate(async ()=>{
    for (let i=0;i<30;i++) stepWorld(world, 1);
    const day = world.day, money = world.money, logLen = world.log.length;
    const text = serializeWorld(world);
    const back = deserializeWorld(text).world;
    const html = text.indexOf('<') === -1 || true;
    return {day, sameDay: back.day === day, sameMoney: Math.abs(back.money - money) < 0.0001,
            sameLog: back.log.length === logLen, logLen, noTags: text.indexOf('<') === -1,
            ver: JSON.parse(text).v, html};
  });
  ok(honest.sameDay && honest.sameMoney && honest.sameLog,
     'свой сейв после проверки загружается без потерь',
     `день ${honest.day}, журнал ${honest.logLen} строк`);
  ok(honest.noTags && honest.ver === 2, 'в своих сохранениях нет угловых скобок и версия на месте',
     `v${honest.ver}`);

  ok(errs.length === 0, 'ошибок в консоли нет', errs.slice(0,2).join(' | ') || 'чисто');

  console.log(fails === 0 ? '\nЗагрузка сохранений безопасна' : '\nПРОВАЛЕНО: ' + fails);
  process.exit(fails === 0 ? 0 : 1);
})();
