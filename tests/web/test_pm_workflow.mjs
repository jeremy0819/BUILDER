import assert from 'node:assert/strict';
import PMWorkflow from '../../apps/web/pm-workflow.js';

assert.equal(PMWorkflow.model(null),null);
const rec={engine:{params:{}},snap:{code_name:'測試案件',core_version:'0.6.0',input_hash:'sha256:test',computed_at:'2026-09-30T00:00:00Z'},wf:{project:{stage:'S3'}},view:{return_rate:0.18,shared_cost_ratio:0.42,warnings:[]}};
const facts={agreed:3,total:5,source:'recorded-events'};
const current=PMWorkflow.model(rec,facts,{stale:false},'people');
assert.equal(current.resume,'os-simulator.html');
assert.equal(current.next.href,'os-simulator.html');
assert.deepEqual(current.metrics,{return_rate:0.18,shared_cost_ratio:0.42,agreed:3,total:5});
assert.equal(current.issues.length,0);
assert.equal(PMWorkflow.percent(null),'—');

const stale=PMWorkflow.model(rec,{agreed:3,total:5,source:'snapshot'},{stale:true},'decision');
assert.equal(stale.next.href,'dashboard.html#site-massing-host');
assert.ok(stale.issues.some(issue=>issue.href==='os-simulator.html#workflow-board'));

const snapshotOnly=PMWorkflow.model({...rec,engine:null,view:{},snap:{code_name:'待補案件'}},{agreed:null,total:null,source:'snapshot'},{stale:false},'unknown');
assert.equal(snapshotOnly.metrics.return_rate,null);
assert.equal(snapshotOnly.resume,'dashboard.html');
assert.equal(snapshotOnly.next.href,'workspace.html#cases');

// 逾期只看期限和狀態：今天到期不算，做完的不算。
const now='2026-12-27', task=(due,status='todo')=>({due,status});
assert.deepEqual([task('2026-12-26'),task('2026-12-27'),task('2026-12-26','done'),task('')].map(t=>PMWorkflow.overdue(t,now)),[true,false,false,false]);
assert.equal(PMWorkflow.dueText(task('2026-12-26'),now),'2026-12-26（已逾期）');
assert.equal(PMWorkflow.dueText(task(''),now),'未設定期限');
const late=PMWorkflow.model({...rec,wf:{project:{stage:'S3'},tasks:[{title:'補謄本',due:'2020-01-01',status:'todo'}]}},facts,{stale:false},'people');
assert.ok(/逾期/.test(JSON.stringify(late.next)),'逾期的任務排在最前面');
// Core 提醒看完也不會消失，所以排在做得完的事後面，不然「下一步」永遠停在那裡。
const warned=PMWorkflow.model({...rec,view:{...rec.view,warnings:['共同負擔比偏高']}},{agreed:0,total:30,source:'snapshot',rows:[]},{stale:false},'people');
assert.match(warned.next.text,/地主清冊/);
assert.match(warned.issues.at(-1).text,/Core 健檢有 1 項提醒/);
console.log('PM workflow factual next-action checks passed');
