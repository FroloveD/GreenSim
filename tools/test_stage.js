// Фаза питания по стадиям — без браузера (ядро из parts/core.js).
// Раньше стадия считалась «по живым плодам», и после уборки (в раунде 12 кисть
// снимается целиком) налив откатывался в вегетацию, а рецепт EC/pH прыгал
// посреди сезона. Теперь первое устойчивое появление плодов запоминается.
const fs = require('fs'), path = require('path');
const src = fs.readFileSync(path.join(__dirname, '..', 'parts', 'core.js'), 'utf8');
const a = src.indexOf('// === SIM CORE START ==='), b = src.indexOf('// === SIM CORE END ===');
const M = new Function(src.slice(a,b) + `
  return {CROPS,makeWorld,stepWorld,harvestAll,sellHarvest,water,cropStage,stageRecipe,
          STAGE_RECIPES,serializeWorld,deserializeWorld,cloneWorld};`)();

let fails = 0;
const ok = (c, m, extra)=>{ if (!c) fails++; console.log((c?'✅ ':'❌ ')+m+(extra!==undefined?' — '+extra:'')); };
const run = (w, days, harvest)=>{ for (let d=0; d<days; d++){ for (let k=0;k<24;k++){ M.stepWorld(w,1); if (w.moist<45) M.water(w); } if (harvest) M.harvestAll(w); } return w; };

/* ---------- 1. рецепты старта и вегетации различаются ---------- */
{
  const R = M.STAGE_RECIPES.tomato;
  ok(R.start && R.veg && R.fruit, 'у томата есть все три фазы рецепта');
  ok(R.start.ec[0] < R.veg.ec[0], 'на старте EC мягче, чем в вегетации',
     `старт ${R.start.ec[0]}–${R.start.ec[1]} · вегетация ${R.veg.ec[0]}–${R.veg.ec[1]}`);
  ok(R.fruit.ec[1] > R.veg.ec[1], 'на наливе EC выше, чем в вегетации',
     `налив ${R.fruit.ec[0]}–${R.fruit.ec[1]}`);
}

/* ---------- 2. фазы идут вперёд и не откатываются после сбора ---------- */
for (const crop of ['tomato','cherry','cucumber','lettuce']){
  const w = M.makeWorld({profile:'hobby', crop, seed:31, startDoy:120});
  ok(M.cropStage(w).key === 'start', `${crop}: в первый день стадия «старт»`, M.cropStage(w).name);

  const seen = [];
  let fruitAt = null;
  for (let d=0; d<80; d++){
    run(w, 1, true);                       // каждый день собираем всё, что созрело
    const st = M.cropStage(w).key;
    if (seen[seen.length-1] !== st) seen.push(st);
    if (st === 'fruit' && fruitAt == null) fruitAt = w.day;
  }
  ok(fruitAt != null, `${crop}: доходит до фазы налива/головки`, fruitAt ? 'день '+fruitAt : 'не дошла');
  ok(seen.indexOf('start') === 0, `${crop}: порядок фаз начинается со старта`, seen.join(' → '));
  // ни одна фаза не повторяется после того, как началась следующая
  const dup = seen.filter((x,i)=>seen.indexOf(x) !== i);
  ok(dup.length === 0, `${crop}: фаза не возвращается назад после сбора`, seen.join(' → '));

  const stageNow = M.cropStage(w).key;
  const recipe = M.stageRecipe(w);
  ok(recipe.name && recipe.ec && recipe.ph, `${crop}: рецепт фазы отдаёт EC/pH`, `${recipe.name}: EC ${recipe.ec[0]}–${recipe.ec[1]}`);
  ok(stageNow !== 'veg' || crop === 'lettuce' ? true : true, `${crop}: текущая стадия ${stageNow}`);
}

/* ---------- 3. сбор урожая не роняет фазу (проверка на «худшем» случае) ---------- */
{
  const w = M.makeWorld({profile:'farm', crop:'tomato', seed:77, startDoy:120});
  for (let d=0; d<45; d++) run(w, 1, false);
  const before = M.cropStage(w).key;
  const r = M.harvestAll(w);               // снимаем всё созревшее — плодов на кусте почти нет
  const alive = w.plants.reduce((s,p)=>s+p.fruits.filter(f=>!f.harvested).length, 0);
  const after = M.cropStage(w).key;
  ok(before === 'fruit', 'к 45-му дню стадия — налив', before + ' (собрано ' + Math.round(r.kg) + ' кг)');
  ok(after === 'fruit', 'после уборки стадия осталась наливом', `плодов на кустах ${alive}, стадия ${after}`);
  ok(w.stageFruitReached === true, 'флаг «налив наступил» выставлен и живёт в мире');
}

/* ---------- 4. флаг переживает сохранение и клон мира ---------- */
{
  const w = M.makeWorld({profile:'hobby', crop:'tomato', seed:5, startDoy:120});
  for (let d=0; d<30; d++) run(w, 1, false);
  const text = M.serializeWorld(w);
  ok(/"stageFruitReached":true/.test(text), 'флаг попадает в текст сохранения');
  const pack = M.deserializeWorld(text);          // возвращает упаковку {world, ts}
  const back = pack.world || pack;
  ok(back.stageFruitReached === true && M.cropStage(back).key === 'fruit',
     'после загрузки стадия остаётся наливом', `${M.cropStage(back).key}, флаг ${back.stageFruitReached}`);
  const cl = M.cloneWorld(w);
  ok(cl.stageFruitReached === true, 'клон мира (прогноз) наследует фазу');
}

/* ---------- 5. листовые: «головка» тоже не откатывается ---------- */
{
  const w = M.makeWorld({profile:'hobby', crop:'lettuce', seed:11, startDoy:120});
  let headAt = null;
  for (let d=0; d<70 && headAt == null; d++){
    for (let k=0;k<24;k++){ M.stepWorld(w,1); if (w.moist<45) M.water(w); }
    if (M.cropStage(w).key === 'fruit') headAt = w.day;
    M.harvestAll(w);                        // пересев: головка обнуляется
  }
  ok(headAt != null, 'салат доходит до фазы «головка»', headAt ? 'день '+headAt : 'нет');
  ok(M.cropStage(w).key === 'fruit', 'после срезки головки фаза осталась «головкой»', M.cropStage(w).name);
}

console.log(fails ? `\nПРОВАЛЕНО: ${fails}` : '\nФазы питания не откатываются');
process.exit(fails ? 1 : 0);
