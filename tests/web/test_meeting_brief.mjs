import assert from 'node:assert/strict';
globalThis.self=globalThis;
await import('../../apps/web/pm-workflow.js');
await import('../../apps/web/project-pulse.js');
await import('../../apps/web/meeting-brief.js');
const Brief=globalThis.MeetingBrief;

const rec={snap:{code_name:'合成案件',core_version:'0.6.0',input_hash:'sha256:test'},view:{return_rate:0.181,shared_cost_ratio:0.42},
  wf:{project:{stage:'S3',stage_history:[{stage:'S3',ts:'2026-10-01T08:00:00Z'}]},
    tasks:[{title:'確認文件',status:'blocked',owner_role:'代書',due:'2026-10-08'},{title:'重算財務',status:'doing',owner_role:'規劃',due:'2026-10-06'},{title:'已辦',status:'done'}],
    consent_events:[{event_id:'e1',stakeholder_id:'A01',kind:'contacted',ts:'2026-10-02T08:00:00Z'}]}};
const activity=[{key:1,kind:'edit',field:'營造單價',before:20,after:21,ts:'2026-10-03T08:00:00Z'}];
const m=Brief.model(rec,activity,'2026-10-02T09:00:00Z','是否採 A 方案\n是否重估成本',
  {agreed:1,total:3,source:'recorded-events'},{stale:true});
assert.equal(m.name,'合成案件');
assert.equal(m.stage,'S3');
assert.equal(m.consent,'1 / 3 戶');
assert.equal(m.returnRate,'18.1%');
assert.equal(m.changeCount,1);
assert.equal(m.changes[0].source,'Activity');
assert.equal(m.blocked.length,1);
assert.equal(m.actions.length,2);
assert.equal(m.actions[0].title,'重算財務');
assert.deepEqual(m.topics,['是否採 A 方案','是否重估成本']);
assert.match(m.coreNote,/需重算/);
assert.equal(Brief.model(rec,null,null,'',{source:'snapshot'},{}).activityAvailable,false);
assert.equal(Brief.model(null,[],null,'',null,null),null);

// 會議上問得出答案的假設要列數字：公設比、地下室、預設值，還有地點和同意門檻。
await import('../../apps/web/consent-rules.js');await import('../../apps/web/case-bus.js');
const Bus=globalThis.CaseBus,form=Object.assign(Bus.defaults(),{基地面積:1000,容積率:225,住宅單價:70,戶數:30,consent_route:'renewal_area'});
const made=Bus.buildRecord({engine:Bus.buildEngine(form),result:{},input_hash:'sha256:0123456789abcdef',consent_route:'renewal_area',defaults:['建蔽率','公設比','地下樓層']});
globalThis.localStorage={getItem:k=>k==='uros.land.v1'?JSON.stringify({cases:{[made.pid]:{label:'測試市測試區'}}}):null};
const full=Brief.model(made,[],null,'',{source:'snapshot'},{}),rows=Object.fromEntries(full.inputs);
assert.equal(rows.地點,'測試市測試區');
assert.match(rows.同意門檻,/更新地區內：超過四分之三/);
assert.equal(rows.公設比,'33%');
assert.equal(rows.地下幾層,'3 層');
assert.deepEqual(full.defaults,['建蔽率 50%','地下幾層 3 層','公設比 33%']);
assert.equal(rows.建蔽率,'50%','建蔽率從存下來的樓板推回來');
assert.match(rows.房價來源,/沒有記錄出處/);assert.match(rows.貸款條件,/再存一次/);
const mask=Brief.masker({wf:{stakeholders:[{stakeholder_id:'測試地主2'},{stakeholder_id:'測試地主21'}],consent_events:[]},roster:[{土地所有權人:'測試地主3'}]});
assert.equal(mask('拜訪測試地主21、測試地主2和測試地主3'),'拜訪地主 2 號、地主 1 號和地主 3 號','長的名字先換');
assert.equal(rows.沒有算進去的費用,'拆除、鑽探、鄰房鑑定');
assert.ok(!('容積移轉費用' in rows),'沒填的費用不列成 0 萬');
const jointForm=Object.assign({},form,{mode:'合建',地主分配比例:55,拆除費用:800,鑽探費用:30});
const joint=Bus.buildRecord({engine:Bus.buildEngine(jointForm),result:{},input_hash:'sha256:1'}),jointRows=Object.fromEntries(Brief.model(joint,[],null,'',{},{}).inputs);
assert.deepEqual([jointRows.地主分配比例,jointRows.拆除費用,jointRows.沒有算進去的費用],['55%','800 萬','鄰房鑑定']);
assert.ok(!/sha256|abcdef/.test(full.coreNote)&&/0123456789ab/.test(full.coreNote),'溯源碼只留前 12 碼');
console.log('Meeting Brief recorded-source, baseline, agenda, and action checks passed');
