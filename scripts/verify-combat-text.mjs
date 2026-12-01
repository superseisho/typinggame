// Real engine and StrictMode UI fixture; HP setup only keeps each scenario deterministic.
import assert from 'node:assert/strict';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE??'playwright');
const browser=await chromium.launch({headless:true,args:['--no-sandbox']});
const page=await browser.newPage();
const url=process.env.APP_URL??'http://127.0.0.1:4174/typinggame/';
const base=new URL('.',url).pathname;
const errors=[];page.on('pageerror',e=>errors.push(e.message));
if (process.env.SHORT_ANIMATION) await page.addInitScript(() => {
  document.addEventListener('DOMContentLoaded', () => {
    const style=document.createElement('style');
    style.textContent='.floating-combat-text { animation-duration: .01ms !important; }';
    document.head.append(style);
  });
});
async function fixture(enemyCount=3) {
  await page.goto(url);
  await page.evaluate(async ({base,enemyCount})=>{
    const React=(await import(base+'node_modules/.vite/deps/react.js')).default;
    const {createRoot}=(await import(base+'node_modules/.vite/deps/react-dom_client.js')).default;
    const {BattleStage}=await import(base+'src/components/BattleStage.tsx');
    const {createCombatState}=await import(base+'src/game/combat/createCombatState.ts');
    const {startCombat,tickCombat,resolveReadyAllyAttacks}=await import(base+'src/game/combat/combatEngine.ts');
    const {resolveEnemyDamage}=await import(base+'src/game/combat/enemyDamage.ts');
    const {resolveHealingAbility}=await import(base+'src/game/combat/healingAbility.ts');
    const {applyRunBuffs}=await import(base+'src/game/buffs/runBuffManager.ts');
    const {getEffectiveCharacter}=await import(base+'src/game/buffs/buffModifiers.ts');
    const {handleCombatTyping}=await import(base+'src/game/combat/handleCombatTyping.ts');
    const {selectEnemyTarget}=await import(base+'src/game/combat/enemyTarget.ts');
    const {ENEMIES_BY_ID}=await import(base+'src/data/enemies.ts');
    let state=startCombat(createCombatState(['enemy_guardian','enemy_guardian','crypt-warden'].slice(0,enemyCount)),0);
    state={...state,enemies:state.enemies.map(e=>({...e,currentHp:10000,actionRemainingMs:50000,actionDurationMs:50000}))};
    document.getElementById('root').style.display='none';
    const node=document.createElement('div');document.body.append(node);let root=createRoot(node);
    const render=()=>root.render(React.createElement(React.StrictMode,null,React.createElement('main',{className:'game-shell dungeon-shell dungeon-shell--combat'},
      React.createElement('header',{className:'topbar'},'FLOATING COMBAT TEXT DEBUG'),React.createElement(BattleStage,{combat:state,onSelectEnemyTarget:id=>{state=selectEnemyTarget(state,id);render();}}))));
    window.addEventListener('keydown',e=>{state=handleCombatTyping(state,e.key,Date.now());render();});
    window.textFixture={state:()=>state,render,restore:()=>{state=JSON.parse(JSON.stringify(state));root.unmount();root=createRoot(node);render();},effect:kind=>{
      if(kind==='overkill') {
        state={...state,enemies:state.enemies.map((e,i)=>i?e:{...e,currentHp:20,defenseMultiplier:30/ENEMIES_BY_ID[e.definitionId].defense})};
        state=resolveEnemyDamage(state,{targetIds:[state.enemies[0].instanceId],power:150,kind:'ally-attack',label:'Overkill',directCharacterDamage:true});
      } else if(kind==='enemy') {
        state={...state,party:state.party.map((p,i)=>({...p,currentHp:i?0:30})),enemies:state.enemies.map((e,i)=>i?e:{...e,actionRemainingMs:0,nextActionSkillId:'skill_attack',attackMultiplier:(100+getEffectiveCharacter(state,'warrior').stats.defense)/ENEMIES_BY_ID[e.definitionId].attack})};
        state=tickCombat(state,1,1);
      } else if(kind==='multihit') {
        state=applyRunBuffs(state,[{buffId:'relentless-fists',stacks:2},{buffId:'echoing-assault',stacks:1}]);
        state={...state,buffRngState:0,typing:{...state.typing,currentCombo:80},party:state.party.map(p=>({...p,attackCharge:p.definitionId==='martial-artist'?50:0}))};
        state=resolveReadyAllyAttacks(state,1);
      } else if(kind==='mage') {
        state={...state,party:state.party.map(p=>({...p,abilityCharge:p.definitionId==='mage'?29:0}))};
        // The input is supplied by the browser so this is a real Ability cast.
      } else if(kind==='revive') {
        state=applyRunBuffs(state,[{buffId:'mass-healing',stacks:1},{buffId:'resurrection',stacks:1},{buffId:'twin-miracle',stacks:1}]);
        state={...state,party:state.party.map(p=>({...p,currentHp:p.definitionId==='cleric'?p.currentHp:0}))};
        state=resolveHealingAbility(state,'cleric',50);
      } else if(kind==='dot') {
        state={...state,enemies:state.enemies.map((e,i)=>i?e:{...e,currentHp:20,burn:{remainingMs:5000,untilTickMs:1000,intervalMs:1000,damage:12,actorId:'mage'}})};
        state=tickCombat(state,2200,2200);
      }
      render();
    }};
    render();
  },{base,enemyCount});
  await page.locator('.party-panel').waitFor();
}
try {
  for(const [width,height] of [[1920,1080],[1536,864],[1366,768]]) {
    await page.setViewportSize({width,height});await fixture();
    await page.evaluate(()=>window.textFixture.effect('overkill'));
    await page.locator('.floating-combat-text--damage').waitFor();
    assert.deepEqual(await page.locator('.floating-combat-text--damage').allTextContents(),['120']);
    await page.evaluate(()=>window.textFixture.render());
    assert.equal(await page.locator('.floating-combat-text--damage').count(),1);
    const typing=await page.locator('.typing-panel').boundingBox();
    const rect=await page.locator('.floating-combat-text--damage').boundingBox();
    assert(rect.y+rect.height<typing.y,'Enemy text must not overlap typing');
    assert.equal(await page.locator('.floating-combat-text-layer').first().evaluate(e=>getComputedStyle(e).pointerEvents),'none');
    await page.locator('.enemy-target-hitarea').first().click({position:{x:20,y:20}});
    assert.equal((await page.evaluate(()=>window.textFixture.state())).targetEnemyId,'enemy_guardian-2');
    const char=(await page.locator('.typing-line mark').textContent()).trim();await page.keyboard.press(char);
    assert.equal((await page.evaluate(()=>window.textFixture.state())).typing.correctCharacterCount,1);
    await page.screenshot({path:`/tmp/combat-text-overkill-${width}.png`});
    await page.waitForTimeout(1050);assert.equal(await page.locator('.floating-combat-text').count(),0);
    await page.evaluate(()=>window.textFixture.restore());await page.waitForTimeout(50);
    assert.equal(await page.locator('.floating-combat-text').count(),0);
    await fixture();await page.evaluate(()=>window.textFixture.effect('enemy'));
    await page.locator('.floating-combat-text--ally').waitFor();
    assert.deepEqual(await page.locator('.floating-combat-text--ally').allTextContents(),['-100']);
    await fixture();await page.evaluate(()=>window.textFixture.effect('multihit'));
    await page.locator('.floating-combat-text').first().waitFor();
    assert.equal(await page.locator('.floating-combat-text').count(),9);
    assert.equal(new Set(await page.locator('.floating-combat-text').evaluateAll(nodes=>nodes.map(n=>n.dataset.combatTextId))).size,9);
    await page.waitForTimeout(80);await page.screenshot({path:`/tmp/combat-text-multihit-${width}.png`});
    await fixture();await page.evaluate(()=>window.textFixture.effect('mage'));
    await page.keyboard.press((await page.locator('.typing-line mark').textContent()).trim());
    await page.locator('.floating-combat-text').first().waitFor();
    assert.equal(await page.locator('[data-combat-text-source="ability"]').count(),3);
    await fixture();await page.evaluate(()=>window.textFixture.effect('revive'));
    await page.locator('.floating-combat-text--revive').first().waitFor();
    assert.equal(await page.locator('.floating-combat-text--revive').count(),3);
    assert.equal(await page.locator('.floating-combat-text--heal').count(),3);
    assert((await page.locator('.floating-combat-text--revive').allTextContents()).every(t=>t==='REVIVE +50'));
    assert.equal(await page.locator('[data-visual-state="down"]').count(),0);
    await page.waitForTimeout(80);await page.screenshot({path:`/tmp/combat-text-revive-${width}.png`});
    await fixture();await page.evaluate(()=>window.textFixture.effect('dot'));
    await page.locator('.floating-combat-text--dot').first().waitFor();
    assert.deepEqual(await page.locator('.floating-combat-text--dot').allTextContents(),['12','12']);
    console.log(JSON.stringify({width,height,overkill:120,lethal:-100,aoeHits:9,mageTargets:3,revives:3,healPulses:3,dot:[12,12],strictMode:true,historyReplay:false,input:true,targetClick:true}));
  }
  for (const width of [1366,700]) {
    await page.setViewportSize({width,height:900});
    for (const count of [1,2,3]) {
      await fixture(count);
      const positions=await page.locator('.enemy-unit').evaluateAll(nodes=>nodes.map(node=>{
        const sprite=node.querySelector('.enemy-avatar').getBoundingClientRect();
        const layer=node.querySelector('.floating-combat-text-layer').getBoundingClientRect();
        return {spriteCenter:sprite.x+sprite.width/2,textCenter:layer.x+layer.width/2};
      }));
      assert(positions.every(p=>Math.abs(p.spriteCenter-p.textCenter)<1),`Sprite/text alignment: ${width}px, ${count} enemies`);
    }
  }
  assert.deepEqual(errors,[]);
} finally {await browser.close();}
