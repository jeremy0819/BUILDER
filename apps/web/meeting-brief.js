/* Printable meeting projection of recorded facts and an explicitly entered agenda. */
(function(root){
  "use strict";
  /* 會議上看得到投報率，也要看得到它是用什麼條件算的。只讀已存的輸入，不換算也不推論。 */
  var ASSUMED=["基地面積","容積率","建蔽率","獎勵率","住宅單價","營造單價","公設比","地上樓層","標準樓板","計容比",
    "地下樓層","地下樓板","戶數","車位數","車位單價","容積移轉費用","地主分配比例","拆除費用","鑽探費用","鄰房鑑定費用","其他工程費用"];
  function fields(){return root.CaseBus&&root.CaseBus.FIELDS||[];}
  function withUnit(f,value){return Number(value).toLocaleString("zh-TW",{maximumFractionDigits:2})+(f.unit==="%"?"%":" "+f.unit);}
  /* 地點存在這台裝置的地圖資料裡，不在案件檔。讀不到就不列。 */
  function place(pid){
    try{var saved=JSON.parse(root.localStorage.getItem("uros.land.v1")||"null");return String(saved.cases[pid].label||"");}
    catch(e){return "";}
  }
  function inputs(rec){
    if(!rec.engine||!fields().length)return [];
    var form=root.CaseBus.formOf(rec)||{},where=place(rec.pid);
    var rows=(where?[["地點",where]]:[]).concat([["案件類型",(rec.engine.case_type==="危老"?"危老重建":"都市更新")+(rec.engine.mode?"，"+rec.engine.mode:"")]]);
    if(root.ConsentRules){
      var rule=root.ConsentRules.rule(rec.engine.case_type,(rec.snap||{}).consent_route,rec.engine.mode);
      rows.push(["同意門檻",rule.label+"："+rule.text]);
    }
    fields().filter(function(f){return ASSUMED.indexOf(f.k)>=0;}).forEach(function(f){
      var value=form[f.k];
      if(value!=null&&value!==""&&!(f.unit==="萬"&&!Number(value)))rows.push([f.label,withUnit(f,value)]);
    });
    var skipped=(root.CaseBus.COSTS||[]).filter(function(f){return f.short&&!Number(form[f.k]);}).map(function(f){return f.short;});
    if(skipped.length)rows.push(["沒有算進去的費用",skipped.join("、")]);
    var from=rec.price_source;
    rows.push(["房價來源",from&&Number(from.value)===Number(form.住宅單價)?String(from.text):"自己填的，沒有記錄出處和月份"]);
    rows.push(["貸款條件",rec.loan?String(rec.loan):"沒有記錄。到首頁按「調整試算條件」再存一次就會帶出"]);
    return rows;
  }
  /* 預設值連數字一起列。 */
  function defaults(rec){
    var form=rec.engine&&fields().length?root.CaseBus.formOf(rec)||{}:{};
    return fields().filter(function(f){return (rec.defaults||[]).indexOf(f.k)>=0;}).map(function(f){
      var value=form[f.k];
      return f.label+(value!=null&&value!==""?" "+withUnit(f,value):"");
    });
  }
  /* 法規條件的狀態來自案件自己的來源紀錄（rule-status.js），這裡只轉述。 */
  function rules(rec){return rec.engine&&root.RuleStatus&&fields().length?root.RuleStatus.of(rec):[];}
  /* 策略頁最近一次的判定（只存在這台裝置）。條件或版本改過就不能再用，要說出來。 */
  function verdict(rec,note,core){
    if(!rec.engine)return {text:"這個案件沒有可重算的輸入，不能判定。",why:[]};
    if(!note)return {text:"還沒有分析。到「策略決策」按「產生策略分析」。",why:[]};
    if(note.hash!==(rec.snap||{}).input_hash||(core&&note.core!==core))
      return {text:"上次（"+String(note.at).slice(0,10)+"）的判定是 "+note.verdict+"，但條件或計算版本之後改過，要重新分析才算數。",why:[]};
    var n=function(v){return v==null?"沒有資料":Math.round(v).toLocaleString("zh-TW")+" 萬";};
    return {text:note.verdict+"（方向參考，完工機率沒有校準）。期望值："+Object.keys(note.ev||{}).map(function(k){return k+" "+n(note.ev[k]);}).join("、")+"。",
      why:(note.loss||[]).map(function(t){return "整案照目前的條件會虧錢："+t;}).concat(note.reasons||[],
        (note.inputs||[]).length?["判定時填的金額（萬）："+note.inputs.map(function(x){return x[0]+" "+Number(x[1]).toLocaleString("zh-TW");}).join("、")]:[])};
  }
  /* 送件或找銀行之前，這個網站沒有做的事。固定清單，不判斷這一案缺哪些。 */
  var PREPARE=["造價報價單，要寫明是哪一個月的價格。本站的營造單價和車位單價沒有記錄月份","自備款要多少、從哪裡來。本站沒有算",
    "逐月現金流、還款來源和預售進度。本站的利息只用平均動用比例估，不是逐月算","稅後利潤。本站的利潤是稅前，公司所得稅要另外算",
    "更新前的土地價值，要由估價師估","信託、起造人和營造廠的資格文件"];
  /* 遮姓名：清冊和接觸紀錄裡出現過的編號或姓名，換成「地主 3 號」這類代號。長的先換，免得只換到一半。 */
  function masker(rec){
    var wf=rec.wf||{},names={};
    (wf.stakeholders||[]).forEach(function(s){names[s&&s.stakeholder_id]=1;names[s&&s.name]=1;});
    (wf.consent_events||[]).forEach(function(e){names[e&&e.stakeholder_id]=1;});
    (Array.isArray(rec.roster)?rec.roster:[]).forEach(function(r){names[r&&r.土地所有權人]=1;});
    var list=Object.keys(names).filter(function(n){return n&&n!=="undefined"&&n!=="null"&&n.length>1;});
    var order=list.slice().sort(function(a,b){return b.length-a.length;});
    return function(text){return order.reduce(function(t,n){return t.split(n).join("地主 "+(list.indexOf(n)+1)+" 號");},String(text));};
  }
  function model(rec,activity,baseline,agenda,facts,provenance){
    if(!rec)return null;
    var wf=rec.wf||{},snap=rec.snap||{},view=rec.view||{},pulse=root.ProjectPulse.model(rec,activity,baseline);
    var tasks=Array.isArray(wf.tasks)?wf.tasks:[];
    var actions=tasks.filter(function(t){return t&&t.status!=="done";}).slice().sort(function(a,b){return String(a.due||"9999").localeCompare(String(b.due||"9999"));});
    var topics=String(agenda||"").split(/\r?\n/).map(function(s){return s.trim();}).filter(Boolean).slice(0,8);
    return {name:String(snap.code_name||(wf.project||{}).code_name||"未命名案件"),stage:root.PMWorkflow.stageText((wf.project||{}).stage),
      inputs:inputs(rec),defaults:defaults(rec),rules:rules(rec),warnings:view.warnings||[],
      need:snap.consent_required||null,
      consent:facts&&facts.agreed!=null&&facts.total!=null?facts.agreed+" / "+facts.total+" 戶":"未記錄",
      consentSource:facts&&facts.source==="recorded-events"?"逐戶事件":"案件快照，需核對",
      returnRate:root.PMWorkflow.percent(view.return_rate??snap.return_rate),costRatio:root.PMWorkflow.percent(view.shared_cost_ratio??snap.shared_cost_ratio),
      coreNote:(provenance&&provenance.stale?"Core 快照版本已過期；需重算。":"Core 快照")+" · "+(snap.core_version||"版本未記錄")+" · "+(String(snap.input_hash||"").replace(/^sha256:/,"").slice(0,12)||"input_hash 未記錄"),
      baseline:pulse.reviewedAt,changes:pulse.reviewedAt?pulse.changes:pulse.recent,changeCount:pulse.changeCount,
      activityAvailable:pulse.activityAvailable,blocked:pulse.blocked,actions:actions,topics:topics};
  }
  function mount(){
    var $=function(id){return document.getElementById(id);},bus=root.CaseBus,rec;
    try{rec=bus.activeRecord();}catch(e){rec=null;}
    $("meeting-empty").hidden=!!rec;$("meeting-case").hidden=!rec;if(!rec)return;
    var pid=rec.pid,baseKey="uros.meeting_baseline."+pid,agendaKey="uros.meeting_agenda."+pid,activity=null,activityReady=false,activityAvailable=true;
    function stored(key){try{return localStorage.getItem(key)||"";}catch(e){return "";}}
    $("meeting-agenda-input").value=stored(agendaKey);
    var hide=$("meeting-mask"),mask=masker(rec);
    hide.addEventListener("change",render);
    function list(id,rows,empty,format){var ul=$(id);ul.replaceChildren();if(!rows.length){var li=document.createElement("li");li.textContent=empty;ul.appendChild(li);return;}
      rows.forEach(function(row){var li=document.createElement("li");format(li,row);if(hide.checked)li.textContent=mask(li.textContent);ul.appendChild(li);});}
    function when(ts){var d=new Date(ts);return Number.isFinite(d.getTime())?d.toLocaleString("zh-TW",{year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit"}):"時間未記錄";}
    function render(){
      var m=model(rec,activityAvailable?activity:null,stored(baseKey),$("meeting-agenda-input").value,bus.consentFacts(rec),bus.provenance(rec));
      $("meeting-name").textContent=m.name;$("meeting-generated").textContent="檢視時間："+when(new Date().toISOString());
      $("meeting-stage").textContent=m.stage;$("meeting-consent").textContent=m.consent+(m.need?"，最少要 "+m.need+" 戶同意":"")+" · "+m.consentSource;
      $("meeting-inputs").replaceChildren();
      m.inputs.forEach(function(row){
        var box=document.createElement("div"),dt=document.createElement("dt"),dd=document.createElement("dd");
        dt.textContent=row[0];dd.textContent=row[1];if(row[1].length>24)box.className="is-long";box.append(dt,dd);$("meeting-inputs").appendChild(box);
      });
      $("meeting-defaults").textContent=!m.inputs.length?"這個案件沒有可重算的輸入。":
        m.defaults.length?"還是預設值、不是這塊地的資料："+m.defaults.join("、")+"。":"案件沒有留下哪些欄位是預設值的紀錄，或都已改過。";
      var note=null;try{note=JSON.parse(stored("uros.analysis.last."+pid)||"null");}catch(e){console.warn("讀不到上次的判定：",e.message);}
      var judged=verdict(rec,note,(root.UROS_VERSION||{}).core);
      $("meeting-verdict").textContent=judged.text;
      $("meeting-verdict-why").hidden=!judged.why.length;
      list("meeting-verdict-why",judged.why,"",function(li,t){li.textContent=t;});
      $("meeting-rules-title").textContent=m.rules.length?root.RuleStatus.title(m.rules):"法規條件：這個案件沒有可列的輸入";
      list("meeting-rules",m.rules,"沒有資料。",function(li,r){li.textContent=(r.ok?"已確認":"待確認")+"　"+r.label+(r.text?" "+r.text:"")+"（"+r.why+"）";});
      list("meeting-warnings",m.warnings,"Core 沒有提出提醒。",function(li,text){li.textContent="Core 提醒："+text;});
      $("meeting-return-label").textContent=bus.returnLabelOf(rec.engine);
      $("meeting-return").textContent=m.returnRate+(rec.engine?"（"+bus.returnCaveat(rec.engine)+"）":"");$("meeting-cost").textContent=m.costRatio;$("meeting-core-note").textContent=m.coreNote;
      list("meeting-prepare",PREPARE,"",function(li,t){li.textContent=t;});
      $("meeting-baseline").textContent=!activityReady?"正在讀取操作紀錄…":!activityAvailable?"操作紀錄讀不到，變更清單可能不完整。":m.baseline?"上次會議基準："+when(m.baseline)+" · 其後 "+m.changeCount+" 項已登錄變更":"尚未設定上次會議基準；以下是最近六筆已登錄紀錄。";
      $("meeting-mark").disabled=!activityReady||!activityAvailable;
      list("meeting-changes",m.changes.slice(0,12),m.baseline?"基準之後沒有已登錄的變更。":"尚無可顯示的變更紀錄。",function(li,row){
        li.textContent=row.text+" · "+when(row.ts)+" · "+(row.source==="Activity"?"操作紀錄":row.source);
      });
      list("meeting-blockers",m.blocked,"目前沒有人工標記為卡住的任務。",function(li,t){li.textContent=(t.title||"未命名任務")+" · "+(t.owner_role||"未指定負責人")+" · "+root.PMWorkflow.dueText(t);});
      list("meeting-topics",m.topics,"尚未填寫本次待決策議題。",function(li,s){li.textContent=s;});
      list("meeting-actions",m.actions.slice(0,12),"尚無未完成任務。",function(li,t){li.textContent=(t.title||"未命名任務")+" · "+(root.ProjectPulse.status[t.status]||"狀態未設定")+" · "+(t.owner_role||"未指定負責人")+" · "+root.PMWorkflow.dueText(t);});
    }
    $("meeting-mark").onclick=function(){try{localStorage.setItem(baseKey,new Date().toISOString());render();}catch(e){$("meeting-baseline").textContent="無法儲存會議基準；請檢查瀏覽器本機儲存。";}};
    $("meeting-agenda-input").addEventListener("input",function(){try{localStorage.setItem(agendaKey,this.value);}catch(e){$("meeting-agenda-status").textContent="本機草稿未能儲存。";}render();});
    $("meeting-print").onclick=function(){root.print();};
    render();
    if(root.CaseStore&&root.CaseStore.listActivity)root.CaseStore.listActivity(pid).then(function(rows){activity=rows;activityReady=true;render();}).catch(function(){activityAvailable=false;activityReady=true;render();});
    else{activityAvailable=false;activityReady=true;render();}
  }
  root.MeetingBrief={model:model,verdict:verdict,masker:masker};
  if(typeof module!=="undefined"&&module.exports)module.exports=root.MeetingBrief;
  if(typeof document!=="undefined"){if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",mount);else mount();}
})(typeof self!=="undefined"?self:this);
