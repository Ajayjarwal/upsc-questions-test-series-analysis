const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const test = require('node:test');
const path = require('node:path');
const source = fs.readFileSync(__dirname+'/../js/mapping-storage.js','utf8')+'\n'+fs.readFileSync(path.join(__dirname, '../js/app.js'), 'utf8');
new vm.Script(source);
function app() {
  const events={};
  const context = vm.createContext({
    events,
    TextEncoder, URL, URLSearchParams, structuredClone,
    location: {hostname: 'localhost', search: ''},
    setTimeout: () => 0, clearTimeout() {},
    localStorage: {getItem() { return null; }},
    document: {getElementById() { return {}; }, addEventListener(type,fn) { (events[type]??=[]).push(fn); }},
    window: {scrollTo() {}}
  });
  vm.runInContext(source.slice(0, source.lastIndexOf('\nrender();')), context);
  vm.runInContext(`
    render=()=>{};toast=()=>{};
    const question={no:1,text:'Original',subject:'Science',topic:'Test',options:{A:'Yes',B:'No'},answer:'A'};
    const original={id:'old',title:'Original',questions:[question]};
    S.packs=[structuredClone(original)];rebuild();
    const disk=new Map([['old',structuredClone(original)]]),progress=new Map();
    S.store={
      savePack:async p=>disk.set(p.id,structuredClone(p)),
      deletePack:async p=>disk.delete(p.id),
      saveProg:async (id,items)=>progress.set(id,structuredClone(items))
    };
    function menuHtml(){
      const dialog={},originalGetter=document.getElementById;
      document.getElementById=()=>dialog;
      try{drawUiMenu();return dialog.innerHTML;}finally{document.getElementById=originalGetter;}
    }
    function importFixture(id='new') {
      S.imp={text:'retry input',parsed:{id,title:'Replacement',questions:[{...question,text:'Replacement'}]},dups:[{no:1,choice:'new',old:{uid:'old:1'}}]};
    }
  `, context);
  return code => vm.runInContext(code, context);
}
test('review marks toggle without changing selections, progress or bookmarks', () => {
  const run=app();
  assert.equal(run(`(()=>{startQuiz(['old:1'],{mode:'practice'});doPick('B');const before=JSON.stringify(S.prog);markForReview();const marked=markedCount(S.quiz)===1&&S.quiz.sel['old:1']==='B'&&answeredCount(S.quiz)===0&&viewQuiz().includes('aria-pressed="true"')&&palette(S.quiz).includes('Question 1, marked for review');markForReview();return marked&&markedCount(S.quiz)===0&&before===JSON.stringify(S.prog)&&saveSet.size===0&&progress.size===0&&!viewQuiz().includes('class="opt right"')})()`),true);
});
test('keyboard activation of review controls never checks a selected Practice answer', () => {
  const run=app();
  assert.equal(run(`(()=>{startQuiz(['old:1'],{mode:'practice'});doPick('A');for(const act of ['markreview','reviewmarked'])for(const key of ['Enter',' '])events.keydown.forEach(fn=>fn({key,target:{tagName:'BUTTON',dataset:{act}},preventDefault(){throw Error('Native review control activation must remain available')}}));return !S.quiz.res['old:1']&&Object.keys(S.prog).length===0})()`),true);
});
test('Mark for review stays on the question in both modes across all spaces', () => {
  const run=app();
  assert.equal(run(`Object.keys(SPACES).every(space=>['practice','exam'].every(mode=>{S.space=space;const id=scopedPackId('review-paper');S.packs=[{id,questions:[question,{...question,no:2}]}];rebuild();S.prog={};const u=id+':1';startQuiz([u,id+':2'],{mode});doPick('A');S.quiz.rn[u]='My reasoning';markForReview();const Q=S.quiz;return Q.i===0&&!viewQuiz().includes('data-act="marknext"')&&markedCount(Q)===1&&(mode==='exam'?Q.ans[u]:Q.sel[u])==='A'&&Q.rn[u]==='My reasoning'&&Object.keys(S.prog).length===0&&!Q.res[u]&&!Q.skp[u]}))`),true);
});
test('marked navigation cycles and dismisses submission confirmation', () => {
  const run=app();
  assert.equal(run(`(()=>{S.packs[0].questions.push({...question,no:2},{...question,no:3});rebuild();startQuiz(['old:1','old:2','old:3'],{mode:'exam'});markForReview();goTo(2);markForReview();goTo(0);S.confirmFin=true;goToMarked();if(S.quiz.i!==2||S.confirmFin)return false;goToMarked();if(S.quiz.i!==0)return false;goTo(2);markForReview();goToMarked();if(S.quiz.i!==0)return false;goTo(2);markForReview();goToMarked();return S.quiz.i===0&&markedCount(S.quiz)===2})()`),true);
});
test('review flags do not change scoring or reveal answers before exam submission', () => {
  const run=app();
  assert.equal(run(`(()=>{S.packs[0].questions.push({...question,no:2});rebuild();startQuiz(['old:1','old:2'],{mode:'exam'});doPick('A');markForReview();goTo(1);markForReview();const hidden=!viewQuiz().includes('class="opt right"')&&!viewQuiz().includes('<span class="label">Solution</span>');const reminder=finishModal(S.quiz,true).includes('2 questions are still marked for review');finishQuiz();const Q=S.quiz;goToMarked();const review=Q.rv===0&&viewReview().includes('Marked for review');markForReview();return hidden&&reminder&&review&&Q.res['old:1'].ok&&Q.res['old:2'].skipped&&S.prog['old:1'].a===1&&S.prog['old:2'].sk===1&&markedCount(Q)===2&&viewResult().includes('Review marked (2)')})()`),true);
});
test('marks reset for new attempts and never enter saved backups', () => {
  const run=app();
  assert.equal(run(`(()=>{startQuiz(['old:1'],{mode:'practice'});markForReview();if(buildBackup().includes('marked'))return false;startQuiz(['old:1'],{mode:'exam'});goToMarked();return markedCount(S.quiz)===0&&S.quiz.i===0&&!palette(S.quiz).includes('class="review-marker"')})()`),true);
});
test('marking daily revision questions does not count as reviewing or skipping', () => {
  const run=app();
  assert.equal(run(`(()=>{S.packs[0].questions.push({...question,no:2});rebuild();S.prog={'old:1':{a:1,w:1,m:1,l:'w',t:1},'old:2':{a:1,w:1,m:1,l:'w',t:1}};const before=JSON.stringify(S.prog);startDailyReview();markForReview();finishQuiz();return before===JSON.stringify(S.prog)&&dailyPlan().done===0&&dailyPlan().items.length===2&&!S.quiz})()`),true);
});
test('failed replacement save preserves original questions and retry input', async () => {
  const run=app();
  assert.equal(await run(`(async()=>{importFixture();S.store.savePack=async()=>{throw Error('offline')};try{await applyImport(false)}catch(e){}return disk.has('old')&&S.byUid.has('old:1')&&S.imp.text==='retry input'&&!S.importing})()`), true);
});
test('replacement saves before cleanup; failed cleanup can be retried', async () => {
  const run=app();
  assert.equal(await run(`(async()=>{importFixture();S.store.deletePack=async()=>{throw Error('offline')};try{await applyImport(false)}catch(e){}return disk.has('old')&&disk.has('new')&&!!S.imp.parsed})()`), true);
  assert.equal(await run(`(async()=>{S.store.deletePack=async p=>disk.delete(p.id);await applyImport(false);return !disk.has('old')&&disk.has('new')&&S.byUid.has('new:1')&&!S.imp.parsed})()`), true);
});
test('same-set duplicate cleanup does not remove newly saved questions', async () => {
  const run=app();
  assert.equal(await run(`(async()=>{importFixture('old');await applyImport(false);return disk.get('old').questions.length===1&&S.byUid.get('old:1').text==='Replacement'})()`), true);
});
test('changed and removed questions lose progress; unchanged questions retain it', async () => {
  const run=app();
  assert.equal(await run(`(async()=>{S.packs[0].questions.push({...question,no:2},{...question,no:3});S.prog={'old:1':{a:5,b:1},'old:2':{a:2,b:1},'old:3':{a:3},'other:1':{a:7}};await addPack({id:'old',title:'New',questions:[{...question,text:'Changed'},{...question,no:2,options:{B:'No',A:'Yes'}}]},false);return !S.prog['old:1']&&!S.prog['old:3']&&S.prog['old:2'].a===2&&S.prog['other:1'].a===7&&Object.keys(progress.get('old')).join()==='2'})()`), true);
});
test('changed answer or option text invalidates progress', () => {
  const run=app();
  assert.equal(run(`!sameQuestion(question,{...question,answer:'B'})&&!sameQuestion(question,{...question,options:{A:'Changed',B:'No'}})`), true);
});
test('first skip schedules tomorrow and resets consecutive-day clearing', () => {
  const run=app();
  assert.equal(run(`(()=>{S.prog={'old:1':{a:0,sk:0,cd:['2020-01-01'],bx:5}};recordSkip('old:1');const p=S.prog['old:1'];return p.dd===addDays(dayKey(),1)&&dueDay(p)===p.dd&&p.cd.length===0&&p.bx===1&&viewHome().includes('Daily revision')})()`), true);
});
test('legacy skipped-only questions enter due review; untouched questions do not', () => {
  const run=app();
  assert.equal(run(`(()=>{S.prog={'old:1':{a:0,sk:1,m:1,t:new Date(2020,0,1).getTime()}};return dueList().length===1&&dueDay({a:0,sk:0,b:1})===null})()`), true);
});
test('CAPF imports use a separate ID even when a Static test has the same source ID', async () => {
  const run=app();
  assert.equal(await run(`(async()=>{S.space='capf';const id=scopedPackId('old');await addPack({id,title:'CAPF PYQ',questions:[question]},false);return id==='capf::old'&&disk.has('old')&&disk.has('capf::old')&&S.qs.length===1&&S.qs[0].packId==='capf::old'&&spacePacks().length===1})()`),true);
  assert.equal(run(`(()=>{S.space='static';rebuild();return S.qs.length===1&&S.qs[0].packId==='old'})()`),true);
});
test('all four spaces isolate questions, bookmarks and mistakes', () => {
  const run=app();
  assert.equal(run(`(()=>{S.packs=Object.keys(SPACES).map(space=>({id:scopedPackId('paper',space),questions:[question]}));S.prog={};for(const p of S.packs)S.prog[p.id+':1']={a:1,b:1,m:1};return Object.keys(SPACES).every(space=>{S.space=space;rebuild();return S.qs.length===1&&packSpace(S.qs[0].packId)===space&&bookmarks().length===1&&openMistakes().length===1})})()`),true);
});
test('CAPF backup and analysis preserve the exam namespace', () => {
  const run=app();
  assert.equal(run(`(()=>{S.packs=[{id:'capf::paper',title:'CAPF',questions:[question]}];S.prog={'capf::paper:1':{a:1,l:'c'}};return parseBackup(buildBackup()).packs[0].id==='capf::paper'&&buildAnalysis().includes('capf,CAPF,1,')})()`),true);
});
test('CAPF uses Static-style quiz screens without month controls', () => {
  const run=app();
  assert.equal(run(`(()=>{S.space='capf';return monthBlock({})===''&&viewHome().includes('CAPF PYQ Practice')&&emptyBank().includes('CAPF PYQ JSON')&&menuHtml().indexOf('data-v="cse"')<menuHtml().indexOf('data-v="capf"')})()`),true);
});
test('imports accept alternative answer keys and reject invalid options', () => {
  const run=app();
  assert.equal(run(`(()=>{const parse=answer=>parseImport(JSON.stringify({subject:'CAPF',questions:[{question:'Alternative key',options:{A:'One',B:'Two',C:'Three'},answer}]}));return [['A','C'],'A or C','A/C',[1,3]].every(key=>{const r=parse(key);return !r.errors.length&&acceptedAnswers(r.questions[0]).join()==='A,C'})&&parse(['A','F']).errors.length===1&&parse([]).errors.length===1&&parse('all').errors.length===1&&parse('B').questions[0].answer==='B'})()`),true);
});
test('practice allows one selection and hides the accepted key until Check Answer', () => {
  const run=app();
  assert.equal(run(`(()=>{S.packs=[{id:'old',questions:[{...question,answer:['A','B']}]}];rebuild();startQuiz(['old:1'],{mode:'practice'});doPick('A');doPick('B');const before=viewQuiz();const oneSelection=(before.match(/aria-checked="true"/g)||[]).length===1;doCheck();const after=viewQuiz();return oneSelection&&!before.includes('Answer key accepts')&&!before.includes('opt right')&&S.quiz.res['old:1'].ok&&after.includes('Answer key accepts A or B')&&(after.match(/class="opt right"/g)||[]).length===2})()`),true);
});
test('either accepted option earns credit, other options are incorrect', () => {
  const run=app();
  assert.equal(run(`(()=>{S.packs=[{id:'old',questions:[{...question,options:{A:'One',B:'Two',C:'Three'},answer:['A','C']}]}];rebuild();return recordAnswer('old:1','A').ok&&recordAnswer('old:1','C').ok&&!recordAnswer('old:1','B').ok})()`),true);
});
test('exam hides alternatives until submission and scores either answer correctly', () => {
  const run=app();
  assert.equal(run(`(()=>{S.packs=[{id:'old',questions:[{...question,answer:['A','B']}]}];rebuild();startQuiz(['old:1'],{mode:'exam'});doPick('B');const hidden=!viewQuiz().includes('Answer key accepts');finishQuiz();S.quiz.rv=0;return hidden&&S.quiz.res['old:1'].ok&&viewReview().includes('Answer key accepts A or B')})()`),true);
});
test('backup, notebook export and reimport preserve accepted alternatives', () => {
  const run=app();
  assert.equal(run(`(()=>{S.packs=[{id:'old',questions:[{...question,answer:['A','B']}]}];rebuild();const restored=parseBackup(buildBackup());return restored.packs[0].questions[0].answer.join()==='A,B'&&mdFor(S.qs).includes('A) Yes or B) No')&&sameQuestion({...question,answer:['B','A']},{...question,answer:['A','B']})&&!sameQuestion(question,{...question,answer:['A','B']})})()`),true);
});
test('daily queue prioritizes overdue, confident errors, repeats and uncertain correct answers', () => {
  const run=app();
  assert.equal(run(`(()=>{const yesterday=new Date(Date.now()-86400000).getTime(),today=dayKey();const base={a:1,t:yesterday,dd:addDays(today,3)};S.packs=[{id:'old',questions:Array.from({length:6},(_,i)=>({...question,no:i+1}))}];rebuild();S.prog={'old:1':{...base,l:'c',dd:addDays(today,-2)},'old:2':{...base,l:'w',cf:'s',m:1},'old:3':{...base,l:'w',w:2,m:1},'old:4':{...base,l:'c',cf:'g'},'old:5':{...base,l:'c',dd:today},'old:6':{...base,l:'c',cf:'s'}};return dailyPlan().items.map(x=>x.q.no).join()==='1,2,3,4,5'&&dailyPlan().target===5})()`),true);
});
test('daily queue excludes fresh questions and anything practised today', () => {
  const run=app();
  assert.equal(run(`(()=>{const today=dayKey();return dailyReason({a:0,sk:0})===null&&dailyReason({a:1,l:'w',cf:'s',t:Date.now(),dd:today})===null&&dailyReason({a:1,l:'w',cf:'s',dr:today,t:1})===null&&dailyReason({a:1,l:'c',cf:'h',t:1,dd:addDays(today,2)}).label==='Correct with uncertainty'})()`),true);
});
test('daily queue caps work at 10 in all spaces, deduplicates and retains overflow', () => {
  const run=app();
  assert.equal(run(`Object.keys(SPACES).every(space=>{S.space=space;const id=scopedPackId('limit-check');S.packs=[{id,questions:Array.from({length:40},(_,i)=>({...question,no:i+1}))}];rebuild();S.prog={};for(const q of S.qs)S.prog[q.uid]={a:1,w:3,m:1,l:'w',cf:'s',t:1};S.prog[id+':1'].dr=dayKey();S.prog[id+':2'].dr=dayKey();const plan=dailyPlan();if(!(plan.done===2&&plan.target===10&&plan.items.length===8&&plan.later===30&&new Set(plan.items.map(x=>x.q.uid)).size===8))return false;for(let no=3;no<=10;no++)S.prog[id+':'+no].dr=dayKey();const complete=dailyPlan();return complete.done===10&&complete.target===10&&complete.items.length===0&&complete.later===30})`),true);
});
test('daily answers and explicit skips count once and persist with normal progress', async () => {
  const run=app();
  assert.equal(await run(`(async()=>{S.prog={'old:1':{a:1,c:0,w:1,sk:0,m:1,t:1,l:'w'}};startDailyReview();doPick('A');doCheck();await flush();return dailyPlan().done===1&&dailyPlan().items.length===0&&progress.get('old')['1'].dr===dayKey()})()`),true);
});
test('ending daily revision early leaves unchecked questions and progress untouched', () => {
  const run=app();
  assert.equal(run(`(()=>{S.packs=[{id:'old',questions:[question,{...question,no:2}]}];rebuild();S.prog={'old:1':{a:1,c:0,w:1,sk:0,m:1,t:1,l:'w'},'old:2':{a:1,c:0,w:1,sk:0,m:1,t:1,l:'w'}};startDailyReview();doPick('A');doCheck();const untouched=JSON.stringify(S.prog['old:2']);finishQuiz();return JSON.stringify(S.prog['old:2'])===untouched&&dailyPlan().items.length===1&&dailyPlan().done===1&&S.quiz.res['old:2'].deferred})()`),true);
});
test('a daily skip counts only after a question is checked', () => {
  const run=app();
  assert.equal(run(`(()=>{
    S.packs[0].questions.push({...question,no:2});rebuild();
    S.prog={'old:1':{a:1,w:1,m:1,t:1,l:'w'},'old:2':{a:1,w:1,m:1,t:1,l:'w'}};
    startDailyReview();
    const uid=S.quiz.uids[0];doSkip();
    if(dailyPlan().done!==0||S.prog[uid].sk)return false;
    doPick('A');doCheck();finishQuiz();
    const p=S.prog[uid];
    return p.dr===dayKey()&&p.sk===1&&dailyPlan().done===2&&!!dailyReason(p,addDays(dayKey(),1));
  })()`),true);
});
test('daily queue is isolated by space, keeps dates in backups and does not reveal keys', () => {
  const run=app();
  assert.equal(run(`(()=>{S.packs=[{id:'old',questions:[{...question,answer:['A','B']}]},{id:'capf::old',questions:[question]}];rebuild();S.prog={'old:1':{a:1,m:1,l:'w',t:1,dr:dayKey()},'capf::old:1':{a:1,m:1,l:'w',t:1}};S.space='capf';rebuild();const plan=dailyPlan();const preview=viewDaily();return plan.done===0&&plan.items.length===1&&plan.items[0].q.packId==='capf::old'&&!preview.includes('Answer key accepts')&&!preview.includes('Solution')&&parseBackup(buildBackup()).progress.old['1'].dr===dayKey()})()`),true);
});
test('reasoning survives navigation and grading and cannot be edited after reveal', async () => {
  const run=app();
  assert.equal(await run(`(async()=>{S.packs[0].questions.push({...question,no:2});rebuild();startQuiz(['old:1','old:2'],{mode:'practice'});doPick('A');events.input.forEach(fn=>fn({target:{id:'reasoning',value:'I ruled out B because <script>alert(1)</script>'}}));goTo(1);goTo(0);const before=viewQuiz();doCheck();events.input.forEach(fn=>fn({target:{id:'reasoning',value:'Changed after reveal'}}));await flush();const p=S.prog['old:1'];return before.includes('I ruled out B')&&p.rn.includes('<script>')&&p.first.reason===p.rn&&S.quiz.rn['old:1']===p.rn&&viewQuiz().includes('&lt;script&gt;')&&!viewQuiz().includes('<script>')&&progress.get('old')['1'].rn===p.rn})()`),true);
});
test('reasoning is optional and exam notes are saved only on submission', () => {
  const run=app();
  assert.equal(run(`(()=>{startQuiz(['old:1'],{mode:'exam'});doPick('A');S.quiz.rn['old:1']='An explanation';const before=!S.prog['old:1']&&!viewQuiz().includes('Your reasoning before reveal');finishQuiz();S.quiz.rv=0;return before&&S.prog['old:1'].rn==='An explanation'&&viewReview().includes('An explanation')})()`),true);
});
test('first outcome stays unchanged while repeat results accumulate separately', () => {
  const run=app();
  assert.equal(run(`(()=>{const first=recordAnswer('old:1','B',{reason:'First thought'});const again=recordAnswer('old:1','A',{reason:'Revised thought'});recordAnswer('old:1','B');const p=S.prog['old:1'],stats=performanceStats();return first.attemptType==='first'&&again.attemptType==='repeat'&&!p.first.ok&&p.first.reason==='First thought'&&stats.first.a===1&&stats.first.c===0&&stats.repeat.a===2&&stats.repeat.c===1})()`),true);
});
test('legacy attempts remain unknown and their new repeats are tracked', () => {
  const run=app();
  assert.equal(run(`(()=>{S.prog={'old:1':{a:5,c:4,w:1,sk:0}};const out=recordAnswer('old:1','A');const stats=performanceStats();return out.attemptType==='repeat'&&!S.prog['old:1'].first&&stats.unknown===1&&stats.first.a===0&&stats.repeat.a===1&&stats.repeat.c===1})()`),true);
});
test('first skips remain distinct from later answers and deferred daily questions are excluded', () => {
  const run=app();
  assert.equal(run(`(()=>{recordSkip('old:1');recordAnswer('old:1','A');const stats=performanceStats();const summary=sessionPerformance([{attemptType:'first',skipped:true},{attemptType:'repeat',ok:true},{deferred:true,skipped:true}]);return stats.first.sk===1&&stats.first.a===0&&stats.repeat.a===1&&stats.repeat.c===1&&summary.first.sk===1&&summary.repeat.a===1})()`),true);
});
test('session statistics classify mixed first and repeat answers', () => {
  const run=app();
  assert.equal(run(`(()=>{S.packs[0].questions.push({...question,no:2});rebuild();S.prog['old:2']={a:1,c:0,w:1,sk:0};startQuiz(['old:1','old:2'],{mode:'exam'});doPick('A');goTo(1);doPick('B');finishQuiz();const stats=sessionPerformance(Object.values(S.quiz.res));return stats.first.a===1&&stats.first.c===1&&stats.repeat.a===1&&stats.repeat.c===0&&viewResult().includes('This session: first attempts vs repeats')})()`),true);
});
test('first and repeat history and reasoning round-trip through backup and stay isolated by space', () => {
  const run=app();
  assert.equal(run(`(()=>{recordAnswer('old:1','B',{reason:'My reasoning'});recordAnswer('old:1','A');const b=parseBackup(buildBackup());S.packs.push({id:'capf::other',questions:[question]});S.space='capf';rebuild();return b.progress.old['1'].first.reason==='My reasoning'&&b.progress.old['1'].repeat.a===1&&performanceStats().first.a===0&&performanceStats().repeat.a===0&&buildAnalysis().includes('first_result')})()`),true);
});
function yearFixture(run) {
  run(`S.space='capf';S.packs=[{id:'capf::a',title:'Paper part A',questions:[{...question,year:'2021'},{...question,no:2,year:'2020'}]},{id:'capf::b',title:'Paper part B',questions:[{...question,year:'2021'}]},{id:'static-paper',title:'Other',questions:[{...question,year:'2021'}]}];rebuild();S.prog={'capf::a:1':{a:1,c:1,l:'c'},'capf::b:1':{a:1,w:1,l:'w',x:'B'}};`);
}
test('CAPF year attempts include only that year across files, including answered questions', () => {
  const run=app();yearFixture(run);
  assert.equal(run(`(()=>{S.newMode='exam';attemptPyqYear('2021');return S.quiz.uids.length===2&&S.quiz.uids.includes('capf::a:1')&&S.quiz.uids.includes('capf::b:1')&&S.quiz.mode==='exam'&&S.quiz.label==='2021'})()`),true);
});
test('CAPF year review filters and navigation work across source files', () => {
  const run=app();yearFixture(run);
  assert.equal(run(`(()=>{reviewPyqYear('2021');const all=trList();const html=viewTest();S.tr.f='bad';const wrong=trList();return all.list.length===2&&html.includes('CAPF PYQs · 2021')&&html.includes('Paper part A')&&wrong.list.length===1&&wrong.list[0].uid==='capf::b:1'&&viewTest().includes('Wrong')})()`),true);
});
test('year metadata takes precedence over a unique title year; ambiguous and absent years stay unassigned', () => {
  const run=app();
  assert.equal(run(`(()=>{S.packs=[{id:'x',title:'CAPF 2020'},{id:'y',title:'CAPF 2020–2021'},{id:'z',title:'CAPF PYQs'}];return pyqYear({packId:'x',year:'2021'})==='2021'&&pyqYear({packId:'x'})==='2020'&&pyqYear({packId:'y'})==='unknown'&&pyqYear({packId:'z'})==='unknown'})()`),true);
});
test('CAPF replaces the old test sections while Static keeps them', () => {
  const run=app();yearFixture(run);
  assert.equal(run(`(()=>{const capf=viewHome();S.space='static';rebuild();const original=viewHome();return capf.includes('CAPF PYQs by year')&&!capf.includes('Tests not attempted yet')&&!capf.includes('<h2>Review a test</h2>')&&capf.indexOf('data-v="2021"')<capf.indexOf('data-v="2020"')&&original.includes('Tests not attempted yet')&&original.includes('<h2>Review a test</h2>')&&!original.includes('CAPF PYQs by year')})()`),true);
});
test('import year fills missing metadata without overwriting explicit years', async () => {
  const run=app();
  assert.equal(await run(`(async()=>{S.space='capf';S.imp={year:'2021',parsed:{id:'capf::new',title:'CAPF',questions:[{...question},{...question,no:2,year:'2020'}]},dups:[]};await applyImport(false);const q=disk.get('capf::new').questions;return q[0].year==='2021'&&q[1].year==='2020'})()`),true);
});
test('year attempts are unavailable outside exam spaces and missing year groups remain usable', () => {
  const run=app();
  assert.equal(run(`(()=>{S.packs=[{id:'capf::new',title:'CAPF',questions:[question]}];S.space='capf';rebuild();attemptPyqYear('unknown');const works=S.quiz.uids.length===1&&S.quiz.label==='Year not set';S.quiz=null;S.space='static';rebuild();attemptPyqYear('2021');return works&&S.quiz===null})()`),true);
});
test('paper and top-level year import metadata are retained', () => {
  const run=app();
  assert.equal(run(`(()=>{const q={question:'Example',options:{A:'One',B:'Two'},answer:'A'};return parseImport(JSON.stringify({subject:'CAPF',paper:{year:2021},questions:[q]})).questions[0].year==='2021'&&parseImport(JSON.stringify({subject:'CAPF',year:2020,questions:[q]})).questions[0].year==='2020'})()`),true);
});
test('CSE has the full exam platform and keeps year attempts separate from CAPF', () => {
  const run=app();yearFixture(run);
  assert.equal(run(`(()=>{S.packs.push({id:'cse::paper',title:'CSE PYQ 2021',questions:[{...question,year:'2021'}]});S.space='cse';rebuild();const home=viewHome();attemptPyqYear('2021');const isolated=S.quiz.uids.join()==='cse::paper:1'&&S.quiz.kind==='CSE year PYQ';reviewPyqYear('2021');return isolated&&home.includes('CSE PYQ Practice')&&home.includes('Daily revision')&&home.includes('First attempts vs repeat practice')&&home.includes('CSE PYQs by year')&&header().includes('data-v="import"')&&viewTest().includes('CSE PYQs · 2021')&&!home.includes('reserved for later')})()`),true);
});
test('year-wise PYQs are the final home section in both exam spaces', () => {
  const run=app();yearFixture(run);
  assert.equal(run(`(()=>{S.packs.push({id:'cse::paper',title:'CSE 2020',questions:[{...question,year:'2020'}]});return ['capf','cse'].every(space=>{S.space=space;rebuild();const html=viewHome();return html.lastIndexOf('<section class="card">')===html.indexOf('<section class="card"><div class="row sp"><h2>'+spaceName()+' PYQs by year')&&html.indexOf(spaceName()+' PYQs by year')>html.indexOf('Memory Heatmap')&&!html.includes('Tests not attempted yet')&&!html.includes('<h2>Review a test</h2>')})})()`),true);
});
test('CSE imports support optional year metadata and preserve exam identity in backup', async () => {
  const run=app();
  assert.equal(await run(`(async()=>{S.space='cse';S.imp={year:'2020',parsed:{id:scopedPackId('new'),title:'CSE PYQs',questions:[question]},dups:[]};await applyImport(false);const backup=parseBackup(buildBackup());return disk.get('cse::new').questions[0].year==='2020'&&backup.packs.some(p=>p.id==='cse::new')&&pyqYearQuestions('2020').length===1})()`),true);
});
test('CSE compacts blank question lines without changing stored text or other spaces', () => {
  const run=app();
  assert.equal(run(String.raw`(()=>{const raw='Prompt\n\n\n1. First statement\n\n2. Second statement\n\nSelect an option';S.packs[0].questions[0].text=raw;S.space='cse';const compact=questionDisplayText(raw);const table=fmtQ('| A | B |\n|---|---|\n| One | Two |\n\n| C | D |\n|---|---|\n| Three | Four |');S.space='static';return compact==='Prompt\n1. First statement\n2. Second statement\nSelect an option'&&S.packs[0].questions[0].text===raw&&questionDisplayText(raw)===raw&&(table.match(/<table>/g)||[]).length===2})()`),true);
});
test('all spaces use ordered topic cards with correct counts and selections', () => {
  const run=app();
  assert.equal(run(`Object.keys(SPACES).every(space=>{S.space=space;const items=[{...question,topic:'Early Medieval India'},{...question,no:2,topic:'Delhi Sultanate'},{...question,no:3,topic:'Bhakti Movement'},{...question,no:4,topic:'Delhi Sultanate'}];const g=groupBySubject(items),o={subjects:new Set(['Science']),topics:new Set(['Science›Bhakti Movement'])};const html=topicGroups(o,g,['Science']);return html.includes('topic-grid')&&(html.match(/class="topic-card"/g)||[]).length===3&&html.indexOf('Bhakti Movement')<html.indexOf('Delhi Sultanate')&&html.indexOf('Delhi Sultanate')<html.indexOf('Early Medieval India')&&html.includes('2 questions</span>')&&html.includes('aria-pressed="true" data-act="topic" data-v="Science›Bhakti Movement"')&&!html.includes('class="chip"')})`),true);
});
test('notebook overview counts open mistakes once per question and only in the active space', () => {
  const run=app();
  assert.equal(run(`(()=>{S.space='cse';S.packs=[{id:'cse::demo',questions:[{...question,subject:'Polity'},{...question,no:2,subject:'Polity'},{...question,no:3,subject:'Geography'},{...question,no:4,subject:'Geography'}]},{id:'capf::demo',questions:[question]}];S.prog={'cse::demo:1':{m:1,w:9},'cse::demo:2':{m:1,sk:2},'cse::demo:3':{m:1,w:1},'cse::demo:4':{m:0,w:3},'capf::demo:1':{m:1,w:1}};rebuild();const rows=notebookSubjects();return rows.length===2&&rows[0].subject==='Polity'&&rows[0].count===2&&rows[1].count===1&&notebookOverview().includes('2 subjects · Polity leads with 2')})()`),true);
});

test('practice home uses only active-space data and leaves the bank and progress unchanged', () => {
  const run=app();
  assert.equal(run(`(()=>{
    S.packs=[{id:'cse::paper',title:'CSE 2021',questions:[{...question,year:'2021'}]},{id:'capf::paper',questions:[question,{...question,no:2}]}];
    S.prog={'cse::paper:1':{a:1,c:1,m:0},'capf::paper:1':{a:1,w:1,m:1}};
    DASH.open=false;
    const before=JSON.stringify({packs:S.packs,prog:S.prog});
    for(const space of Object.keys(SPACES)){
      S.space=space;rebuild();const html=viewHome(),head=header(),menu=menuHtml();
      if(!head.includes('Current practice section')||!head.includes('>'+spaceName()+'</span>')||head.includes('data-v="cse"')||!menu.includes('data-v="'+space+'"'))return false;
      if(html.includes('Demo data')||html.includes('Design preview')||html.includes('Sample questions'))return false;
      if((['cse','csat'].includes(space))!==html.includes('data-feature-act="search-open"'))return false;
      if(isExamSpace()&&html.indexOf('First attempts vs repeat practice')>html.indexOf(spaceName()+' PYQs by year'))return false;
    }
    return before===JSON.stringify({packs:S.packs,prog:S.prog});
  })()`),true);
});
test('menu preserves account status, escapes email, and exposes sign out only for cloud storage', () => {
  const run=app();
  assert.equal(run(`(()=>{
    S.ready=true;S.storage='cloud';S.user={email:'a<&@example.com'};
    const cloud=menuHtml();
    S.storage='browser';const local=menuHtml();
    S.storage='account';const account=menuHtml();
    return cloud.includes('a&lt;&amp;@example.com')&&cloud.includes('data-act="signout"')&&!local.includes('data-act="signout"')&&local.includes('Saved in this browser only')&&account.includes('Saved to your Claude account');
  })()`),true);
});

test('CSAT imports, backups and progress remain isolated when another section has the same test ID',async()=>{
  const run=app();
  assert.equal(await run(`(async()=>{
    S.packs.push({id:'cse::old',title:'CSE',questions:[question]});S.prog={'old:1':{a:2,c:1},'cse::old:1':{a:3,c:2}};
    const before=JSON.stringify(S.prog);S.space='csat';
    S.imp={year:'2021',parsed:{id:scopedPackId('old'),title:'CSAT',questions:[{...question,subject:'Quantitative Aptitude',topic:'Percentages'}]},dups:[]};
    await applyImport(false);const backup=parseBackup(buildBackup());
    return disk.has('old')&&disk.has('csat::old')&&S.qs.length===1&&S.qs[0].packId==='csat::old'&&S.qs[0].year==='2021'&&JSON.stringify(S.prog)===before&&backup.packs.some(p=>p.id==='csat::old')&&buildAnalysis().includes('cse,CSE,1,');
  })()`),true);
});

test('CSAT year-wise practice, exam, review and daily revision use only CSAT questions',()=>{
  const run=app();
  assert.equal(run(`(()=>{
    S.packs=[{id:'csat::a',title:'CSAT 2021 A',questions:[{...question,year:'2021'},{...question,no:2,year:'2020'}]},{id:'csat::b',title:'CSAT 2021 B',questions:[{...question,year:'2021'}]},{id:'cse::a',questions:[{...question,year:'2021'}]}];
    S.space='csat';rebuild();S.prog={'csat::a:1':{a:1,w:1,m:1,l:'w',t:1},'cse::a:1':{a:1,w:1,m:1,l:'w',t:1}};
    const home=viewHome();
    for(const mode of ['practice','exam']){S.newMode=mode;attemptPyqYear('2021');if(S.quiz.mode!==mode||S.quiz.kind!=='CSAT year PYQ'||S.quiz.uids.join()!=='csat::a:1,csat::b:1')return false;}
    reviewPyqYear('2021');S.tr.f='bad';
    return viewTest().includes('CSAT PYQs · 2021')&&trList().list.length===1&&dailyPlan().items.length===1&&dailyPlan().items[0].q.packId==='csat::a'&&home.includes('CSAT PYQ Practice')&&home.includes('First attempts vs repeat practice')&&home.includes('CSAT PYQs by year')&&!home.includes('Tests not attempted yet')&&!home.includes('<h2>Review a test</h2>')&&home.indexOf('CSAT PYQs by year')>home.indexOf('First attempts vs repeat practice')&&emptyBank().includes('CSAT PYQ JSON')&&menuHtml().includes('data-v="csat"');
  })()`),true);
});

test('CSAT uses compact question spacing and ordered subtopic cards without changing imported text',()=>{
  const run=app();
  assert.equal(run(String.raw`(()=>{S.space='csat';const raw='Read the passage\n\n\nQuestion';const items=[{...question,topic:'Percentages'},{...question,no:2,topic:'Ratio and proportion'}];const html=topicGroups({subjects:new Set(['Science']),topics:new Set()},groupBySubject(items),['Science']);return questionDisplayText(raw)==='Read the passage\nQuestion'&&html.indexOf('Percentages')<html.indexOf('Ratio and proportion')&&html.includes('topic-card')&&raw==='Read the passage\n\n\nQuestion'})()`),true);
});

test('CSAT source tags inherit from a file, allow per-question overrides, and validate unknown values',()=>{
  const run=app();
  assert.equal(run(`(()=>{
    S.space='csat';const q={no:1,subject:'Numeracy',question:'A question',options:{A:'One',B:'Two'},answer:'A'};
    for(const defaults of [{source_exam:' capf '},{exam:'CAPF'},{paper:{source_exam:'CAPF'}},{meta:{exam:'CAPF'}}]){
      const r=parseImport(JSON.stringify({...defaults,questions:[q,{...q,no:2,source_exam:'cse'}]}));
      if(r.errors.length||r.questions[0].source_exam!=='CAPF'||r.questions[1].source_exam!=='CSE')return false;
    }
    const invalid=parseImport(JSON.stringify({source_exam:'CAPF',questions:[{...q,source_exam:'UPSC'},{...q,no:2,source_exam:0},{...q,no:3,source_exam:'CSE'}]}));
    const legacy=parseImport(JSON.stringify({questions:[q]}));S.space='static';
    return invalid.errors.length===2&&invalid.questions.length===1&&invalid.questions[0].source_exam==='CSE'&&!legacy.questions[0].source_exam&&parseImport(JSON.stringify({exam:'Other exam',questions:[q]})).questions.length===1;
  })()`),true);
});

test('CSAT source filters select regular, smart and year-wise questions without hiding untagged legacy data',()=>{
  const run=app();
  assert.equal(run(`(()=>{
    S.space='csat';S.packs=[{id:'csat::paper',questions:[{...question,source_exam:'CSE',year:'2021'},{...question,no:2,source_exam:'CAPF',year:'2021'},{...question,no:3,year:'2021'}]}];rebuild();
    S.prog=Object.fromEntries(S.qs.map(q=>[q.uid,{a:1,w:1,m:1,t:1,l:'w'}]));const before=JSON.stringify(S.prog);
    if(pool().length!==3||pyqYearQuestions('2021').length!==3)return false;
    for(const [source,no] of [['CSE',1],['CAPF',2],['untagged',3]]){
      S.sel.sourceExam=source;S.pyqSource={sourceExam:source};
      if(pool().length!==1||pool()[0].no!==no||smartPool('',{sourceExam:source}).length!==1||pyqYearQuestions('2021')[0].no!==no)return false;
      attemptPyqYear('2021');if(S.quiz.uids.join()!=='csat::paper:'+no)return false;
    }
    S.pyqSource={sourceExam:''};S.sel.sourceExam='';
    return pool().length===3&&JSON.stringify(S.prog)===before&&prefsBlock(S.sel,3).includes('Source exam')&&sourceExamBadge(S.qs[0]).includes('CSE');
  })()`),true);
});

test('source metadata persists through saving, rebuilding and backup, and retagging preserves answer history',async()=>{
  const run=app();
  assert.equal(await run(`(async()=>{
    S.space='csat';const id='csat::source',q={...question,source_exam:'CSE'};
    S.packs=[{id,title:'CSAT',questions:[q]}];rebuild();S.prog={[id+':1']:{a:2,c:1,w:1,m:1,l:'w'}};
    const before=JSON.stringify(S.prog);await addPack({id,title:'CSAT',questions:[{...q,source_exam:'CAPF'}]},false);
    const b=parseBackup(buildBackup());
    return disk.get(id).questions[0].source_exam==='CAPF'&&S.qs[0].source_exam==='CAPF'&&b.packs[0].questions[0].source_exam==='CAPF'&&before===JSON.stringify(S.prog)&&b.progress[id]['1'].a===2;
  })()`),true);
});

test('the downloadable CSAT example parses and the import screen reports its recognized sources',()=>{
  const run=app(),text=fs.readFileSync(path.join(__dirname,'../examples/csat-source-exam.json'),'utf8');
  run("S.space='csat'");
  assert.equal(run(`(()=>{const r=parseImport(${JSON.stringify(text)});S.imp.parsed=r;const html=importPreview();return !r.errors.length&&r.questions[0].source_exam==='CAPF'&&r.questions[1].source_exam==='CSE'&&html.includes('CSE: 1')&&html.includes('CAPF: 1')&&JSON.stringify(JSON.parse(importTemplate()))===JSON.stringify(JSON.parse(${JSON.stringify(text)}))})()`),true);
});

test('Current Affairs displays saved solution images without a manual upload control', () => {
  const run=app();
  const html=run(`S.space='ca';solution({...question,packId:'ca::old',uid:'ca::old:1',
    src:[],simg:[{src:'images/solution.png',cap:'Existing illustration'}]})`);
  assert.match(html,/images\/solution\.png/);
  assert.doesNotMatch(html,/Add image to solution|type="file"/);
});

test('PDF export is confined to exam sections and applies selected topics and print options', () => {
  const run=app();
  assert.equal(run(`Object.keys(SPACES).every(space=>{
    S.space=space;
    const html=header();
    const button=html.indexOf('data-act="pdf-export"');
    return isExamSpace()?button>html.indexOf('data-v="import"')&&html.includes('aria-haspopup="dialog"'):button===-1;
  })`),true);
  assert.equal(run(String.raw`(()=>{
    S.space='cse';
    const bank=groupBySubject([
      {...question,subject:'Science',topic:'Zoology',text:'Exclude this',no:1},
      {...question,subject:'Science',topic:'Botany',text:'Include this',no:2,year:'2023',exp:'Details\n![Image](figure.png)',src:['Source A']},
      {...question,subject:'Economy',topic:'Banking',text:'Also include this',no:3}
    ]);
    const state={step:2,bank,subjects:new Set(['Science','Economy']),topics:new Set(['Science›Botany','Economy›Banking'])};
    const choices=exportChoices(state);
    const html=buildExamPdf(selectedExportQuestions(state),{
      ...defaultExportSettings(),orientation:'landscape',paper:'Letter',columns:'1',size:'12',theme:'navy',images:false,answers:false
    });
    return choices.map(row=>row.label).join(',')==='Banking,Botany,Zoology'
      && html.includes('size:Letter landscape') && html.includes('.pdf-flow{columns:1') && html.includes('font:12pt')
      && html.includes('<h1>Economy · Science</h1>') && html.includes('<h2>Botany</h2>') && !html.includes('<h2>Science</h2>') && html.includes('Also include this') && html.includes('Source A') && html.includes('Details')
      && !html.includes('Exclude this') && !html.includes('<img') && !html.includes('<strong>Answer:</strong>');
  })()`),true);
});

test('PDF title uses the subject and DPSP questions appear before Fundamental Rights', () => {
  const run=app();
  const html=run(`buildExamPdf([
    {...question,subject:'Polity',topic:'Fundamental Rights',text:'Rights prompt',year:'2024'},
    {...question,subject:'Polity',topic:'DPSP',text:'DPSP prompt',year:'2021'}
  ],defaultExportSettings())`);
  assert.match(html, /<title>Polity<\/title>/);
  assert.match(html, /<h1>Polity<\/h1>/);
  assert.match(html, /<h2>DPSP<\/h2>[\s\S]*DPSP prompt[\s\S]*<h2>Fundamental Rights<\/h2>[\s\S]*Rights prompt/);
  assert.doesNotMatch(html, /<h2>Polity<\/h2>|Question Bank/);
});

test('zero-answer Practice and Exam sessions leave existing progress and the notebook untouched',()=>{
  const run=app();
  assert.equal(run(`['practice','exam'].every(mode=>{
    const old={a:1,l:'c',c:1,sk:0};
    S.prog={'old:1':old};
    startQuiz(['old:1'],{mode});doSkip();
    if(!finishModal(S.quiz,mode==='exam').includes('Discard session'))return false;
    finishQuiz();
    return !S.quiz&&JSON.stringify(S.prog)===JSON.stringify({'old:1':{a:1,l:'c',c:1,sk:0}})&&openMistakes().length===0&&saveSet.size===0;
  })`),true);
});
test('confidence review keeps correct and incorrect tagged results and supports filtered navigation',()=>{
  const run=app();
  assert.equal(run(`(()=>{
    S.packs[0].questions[0].exp=['- This answer uses *emphasis*.','    - Supporting detail'].join(String.fromCharCode(10));
    S.packs[0].questions.push({...question,no:2},{...question,no:3});rebuild();
    startQuiz(S.qs.map(q=>q.uid),{mode:'exam'});
    const Q=S.quiz;
    Q.ans={'old:1':'A','old:2':'B','old:3':'B'};
    Q.cf={'old:1':'s','old:2':'g','old:3':'s'};
    finishQuiz();
    Q.reviewConfidence='s';Q.rv=0;
    const before=viewReview();
    if(!before.includes('data-act="rcf"')||!before.includes('>Correct<')||!before.includes('<em>emphasis</em>')||!before.includes('Supporting detail')||before.includes('data-act="rgoto" data-v="1"'))return false;
    if(!stepReview(Q,1)||Q.rv!==2||!viewReview().includes('>Wrong<'))return false;
    S.tr={pid:'old',f:'bad',confidence:'s'};
    return trList().list.map(q=>q.no).join(',')==='3'&&viewTest().includes('data-act="trcf"');
  })()`),true);
});
test('imported question text, options and solutions render italic markup while escaping other tags',()=>{
  const run=app();
  assert.equal(run(`(()=>{
    const parsed=parseImport(JSON.stringify([{subject:'Science',question:'Which *species* is **bold**? <img src=x>',options:{A:'_Species A_',B:'B'},answer:'A',explanation:'See <i>the description</i>.'}]));
    if(parsed.questions.length!==1)return false;
    const q=parsed.questions[0],prompt=fmtQ(q.text);
    return prompt.includes('<em>species</em>')&&prompt.includes('<strong>bold</strong>')&&prompt.includes('&lt;img src=x&gt;')&&reviewOptions(q).includes('<em>Species A</em>')&&solution(q).includes('<em>the description</em>');
  })()`),true);
});
