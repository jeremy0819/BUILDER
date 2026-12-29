/* A factual, local-only summary for the PM home and daily case overview. */
(function(root){
  "use strict";
  var ROUTES={site:["基地與量體","dashboard.html"],product:["產品與財務","evaluator.html"],people:["地主整合","os-simulator.html"],decision:["策略決策","report.html"]};
  /* 今天的日期用使用者的時區；期限是 YYYY-MM-DD，直接比字串。 */
  function today(){var d=new Date();return d.getFullYear()+"-"+String(d.getMonth()+1).padStart(2,"0")+"-"+String(d.getDate()).padStart(2,"0");}
  function overdue(task,now){return !!(task&&task.due&&task.status!=="done"&&task.due<(now||today()));}
  function dueText(task,now){return task.due?task.due+(overdue(task,now)?"（已逾期）":""):"未設定期限";}
  function stageText(stage){
    var titles=typeof WORKLOGIC==="undefined"?{}:WORKLOGIC.STAGE_TITLES;
    return stage?stage+(titles[stage]?" "+titles[stage]:""):"階段未設定";
  }
  /* 列表上分得出是哪塊地：面積、容積率、最近一次計算的日期。沒有的就不列。 */
  function siteText(rec){
    var P=((rec&&rec.engine)||{}).params||{},snap=(rec&&rec.snap)||{},out=[];
    if(P.基地面積>0)out.push("基地 "+Number(P.基地面積).toLocaleString("zh-TW")+" ㎡");
    if(P.容積率>0)out.push("容積率 "+Number((P.容積率*100).toFixed(2))+"%");
    if(snap.computed_at)out.push(String(snap.computed_at).slice(0,10)+" 計算");
    return out.join("，");
  }
  function model(rec,facts,provenance,lastStep){
    if(!rec)return null;
    var snap=rec.snap||{}, view=rec.view||{}, wf=rec.wf||{}, project=wf.project||{};
    var step=Object.prototype.hasOwnProperty.call(ROUTES,lastStep)?lastStep:"site";
    var issues=[];
    if(!rec.engine)issues.push({text:"缺少可重算的案件輸入；請匯入完整案件資料",href:"workspace.html#cases"});
    if(provenance&&provenance.stale)issues.push({text:"Core 快照使用舊版本，需重新計算",href:"dashboard.html#site-massing-host"});
    if(rec.engine&&!snap.input_hash)issues.push({text:"尚無可核對的 Core 計算快照",href:"dashboard.html#site-massing-host"});
    var warningCount=Array.isArray(view.warnings)?view.warnings.length:(Number.isInteger(snap.warnings_n)?snap.warnings_n:0);
    var tasks=Array.isArray(wf.tasks)?wf.tasks:[],late=tasks.filter(function(t){return overdue(t);}),stuck=tasks.filter(function(t){return t&&t.status==="blocked";});
    if(late.length)issues.push({text:"有 "+late.length+" 項任務已逾期，最早的是「"+late.sort(function(a,b){return a.due.localeCompare(b.due);})[0].title+"」",href:"os-simulator.html#workflow-task"});
    if(stuck.length)issues.push({text:"有 "+stuck.length+" 項任務標記為卡住",href:"os-simulator.html#workflow-task"});
    if(facts&&facts.source==="snapshot"&&facts.total>0)issues.push(facts.rows&&!facts.rows.length
      ?{text:"還沒有地主清冊，先到「地籍與產權清冊」逐筆登打",href:"dashboard.html#land-roster"}
      :{text:"同意數目前僅有快照彙總，請核對逐戶紀錄",href:"os-simulator.html#workflow-board"});
    /* 提醒看完也不會消失（例如共同負擔比偏高），排最後才不會一直擋住做得完的事。 */
    if(warningCount>0)issues.push({text:"Core 健檢有 "+warningCount+" 項提醒",href:"dashboard.html#workflow-mass"});
    var next=issues[0]||{text:"繼續上次開啟的工作",href:ROUTES[step][1]};
    return {name:String(snap.code_name||project.code_name||"未命名案件"),stage:stageText(project.stage),
      step:ROUTES[step][0],resume:ROUTES[step][1],next:next,issues:issues,
      metrics:{return_rate:view.return_rate??snap.return_rate??null,shared_cost_ratio:view.shared_cost_ratio??snap.shared_cost_ratio??null,
        agreed:facts&&facts.agreed!=null?facts.agreed:null,total:facts&&facts.total!=null?facts.total:null},
      consentSource:facts&&facts.source||"unknown",computedAt:snap.computed_at||null,
      coreVersion:snap.core_version||null,inputHash:snap.input_hash||null};
  }
  function percent(value){return typeof value==="number"&&Number.isFinite(value)?(value*100).toFixed(1)+"%":"—";}
  root.PMWorkflow={model:model,percent:percent,routes:ROUTES,overdue:overdue,dueText:dueText,stageText:stageText,siteText:siteText};
  if(typeof module!=="undefined"&&module.exports)module.exports=root.PMWorkflow;
})(typeof self!=="undefined"?self:this);
