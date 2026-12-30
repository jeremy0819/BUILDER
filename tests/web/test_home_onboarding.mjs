import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import Home from '../../apps/web/home-onboarding.js';

let passed=0;
const check=(value,label)=>{assert.ok(value,label);passed++;};
const read=name=>readFileSync(new URL('../../apps/web/'+name,import.meta.url),'utf8');

for(const name of ['map','chart','users','signpost','plus','arrow','reset','folder','pencil','play'])
  check(Home.icon(name).includes('aria-hidden="true"')&&Home.icon(name).includes('focusable="false"'),name+' icon is decorative');
for(const name of ['constructor','toString','__proto__','<img onerror=alert(1)>'])check(Home.icon(name)==='','unknown or untrusted icon name cannot become markup');
check(!/fetch\(|localStorage|CaseStore|recompute\(|https?:.*src=/.test(read('home-onboarding.js')),'component has no data/network/calculation side effects');

const html=read('index.html');
check(!/\$\("btn-go"\)\.textContent\s*=/.test(html),'dynamic commands preserve their icons');
check(html.indexOf('home-onboarding.js')<html.indexOf('var Home ='),'component loads before the controller');
check(/B\.BASIC\.forEach\(function\(b\)\{ f\[b\.k\] = ""; \}\)/.test(html),'the four basic numbers start empty');
check(html.includes('location.hash === "#entry" && new URLSearchParams(location.search).get("new") !== "1" && 接既有()'),'a saved case is loaded only from its own edit link');
check(/<div id="results" hidden>/.test(html),'no empty result grid before the numbers are filled');
check(!/快速評估|entry-progress|steps-box|11 關/.test(html),'step tracks and the two-click save are gone');
const menu=html.slice(html.indexOf('id="more-menu"'),html.indexOf('</header>'));
check(menu.indexOf('id="forget-all"')<menu.indexOf('class="sbx-old"')&&
  ['simulator.html','guide.html','whitepaper.html','briefing.html','evaluator.html'].every(f=>menu.indexOf(f)>menu.indexOf('class="sbx-old"')),'old and teaching pages sit in one folded group');

const site=read('dashboard.html');
check(!/DEMO_CASE|demo-case/.test(site)&&/btn-demo/.test(html),'the demo case is only added by its button on the homepage');
check(site.includes('function openNewCase(){ location.href="index.html?new=1#entry"; }'),'Workspace new-case command enters new mode, not editing');
for(const page of ['dashboard.html','evaluator.html','os-simulator.html','overview.js','executive-dashboard.js'])
  check(!/uros\.active_case|order\s*\|\|\s*\[\]\)\s*\[0\]|order\[0\]/.test(read(page)),page+' never opens a stored case on its own');
console.log('HOME ONBOARDING: '+passed+' passed');
