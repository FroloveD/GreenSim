// Проверка разделения бытового и производственного отопления.
const fs=require('fs'), path=require('path');
const src=fs.readFileSync(path.join(__dirname,'..','parts','core.js'),'utf8');
const a=src.indexOf('// === SIM CORE START ==='), b=src.indexOf('// === SIM CORE END ===');
const M=new Function(src.slice(a,b)+'\nreturn {PROFILES,CROPS,makeWorld,climateTick,buyItem,equipInstalled};')();
let fails=0;
const ok=(v,m)=>{if(!v)fails++;console.log((v?'✅ ':'❌ ')+m);};
const prep=w=>{
  w.temp=0; w.out.temp=-5; w.out.ppfd=0; w.out.rh=60;
  w.light.meanLeaf=0; w.light.lampOn=false; w.light.stripOn=false;
  w.rh=60; w.act={vent:0}; w.ctrl.heatManualOn=true;
  w.auto.full.on=false;
};
ok(['balcony','room','hobby'].every(id=>M.PROFILES[id].heating==='apartment'),
  'балкон и обе комнатные конфигурации используют квартирный радиатор');
ok(M.PROFILES.balcony.heatPerM2===M.PROFILES.room.heatPerM2,
  'балкон получает такую же удельную мощность квартирного радиатора, как комната');
ok(['farm','agro'].every(id=>M.PROFILES[id].heating==='greenhouse'),
  'производственные профили используют автономное отопление теплицы');
{
  const heated=M.makeWorld({profile:'balcony',crop:'tomato',seed:41});
  const cold=M.makeWorld({profile:'balcony',crop:'tomato',seed:41});
  prep(heated); prep(cold);
  heated.power=false; heated.equip.heater.ok=false;
  cold.power=false; cold.equip.heater.ok=false; cold.ctrl.heatManualOn=false;
  M.climateTick(heated,0.25,M.CROPS.tomato);
  M.climateTick(cold,0.25,M.CROPS.tomato);
  ok(heated.temp>cold.temp,'квартирный радиатор продолжает греть без игрового электричества и независимо от состояния котла');
  ok(!M.equipInstalled(heated,'heater'),'котёл не числится установленным оборудованием квартиры');
}
{
  const w=M.makeWorld({profile:'room',crop:'tomato',seed:42});
  w.money=1000;
  const bought=M.buyItem(w,'heaterMini');
  prep(w);
  M.climateTick(w,0.25,M.CROPS.tomato);
  ok(bought.ok && w.has.heatBoost,'дополнительный электрообогреватель доступен для комнаты');
  ok(w.heatUse>0.5,'дополнительный обогреватель учитывается в электрическом потреблении');
  w.power=false;
  M.climateTick(w,0.25,M.CROPS.tomato);
  ok(w.heatUse===0,'при отключении электричества дополнительный обогреватель отключается');
  ok(!M.buyItem(w,'ups').ok,'ИБП для котельной не предлагается бытовому помещению');
}
{
  const w=M.makeWorld({profile:'farm',crop:'tomato',seed:43});
  prep(w);
  ok(M.equipInstalled(w,'heater'),'в теплице котёл является установленным оборудованием');
  w.equip.heater.ok=false;
  M.climateTick(w,0.25,M.CROPS.tomato);
  ok(w.heatUse===0,'неисправный котёл прекращает отопление теплицы');
  ok(!M.buyItem(w,'heaterMini').ok,'бытовой электрообогреватель не продаётся для производственной теплицы');
  ok(M.buyItem(w,'ups').ok,'резервное питание котельной доступно для теплицы');
}
console.log(fails?'ПРОВАЛЕНО: '+fails:'Проверка отопления пройдена');
process.exit(fails?1:0);
