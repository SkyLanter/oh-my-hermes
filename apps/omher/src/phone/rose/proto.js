'use strict'
const L=window.ROSE
const $=s=>document.querySelector(s)
const ic=Art.icon, E=v=>String(v??'').replace(/[&<>"']/g,c=>'&#'+c.charCodeAt(0)+';')
const dot=(c='green')=>'<i class="dotmark '+c+'"></i>'
const badge=(s,c='green')=>'<span class="smallBadge '+c+'">'+dot(c)+s+'</span>'
const arrow=()=>ic('right').replace('class="i','class="i smallArrow')
const btn=(act,label,cls='',aria='')=>'<button data-act="'+E(act)+'" class="'+cls+'"'+(aria?' aria-label="'+E(aria)+'"':'')+'>'+label+'</button>'
const rows=html=>'<div class="panel">'+html+'</div>'
const row=(name,small='')=>'<span class="grow">'+name+(small?'<small>'+small+'</small>':'')+'</span>'
const title=t=>'<div class="heading">'+t+'</div>'
const choose=(act,icon,name,body='',on=false)=>btn(act,(icon?ic(icon):'')+row(name,body)+(on?ic('check'):''),'choice'+(on?' on':''))
const entry=(act,icon,name,value)=>btn(act,ic(icon)+row(name)+(value?'<small>'+value+'</small>':'')+arrow(),'item')
const header=(title,extra='')=>'<header class="header"><h1>'+title+'</h1>'+extra+'</header>'
const escName={h:'Retarded Hermes',dot:'Dot',s2:'Slave 2',s3:'Slave 3',s4:'Slave 4',r2:'Reviewer · Slave 2',r3:'Reviewer · Slave 3',r4:'Reviewer · Slave 4'}
const tabs=[['home','chats','Chats'],['fleet','layers','Fleet'],['needs','bell','Needs you'],['settings','tune','Settings']]
const models=[['DeepSeek V4.1 Flash 1214','DeepSeek']]
const voices=['Dictate a message','Voice conversation','Live voice']
let cache={}
try{cache=JSON.parse(localStorage.getItem('omher-phone-1')||'{}')||{}}catch{}
if(new URLSearchParams(location.search).has('still'))cache={}
const state=Object.assign({language:'English',medium:'Medium',theme:'Dark',motion:true,alerts:true,approvals:true,questions:true,errors:true,finished:false,models:{},efforts:{},voice:1,drafts:{},extra:[],lines:{},resolved:[],expanded:{218:true,'218-2':true},search:false},cache)
const save=()=>{if(sample)return;try{localStorage.setItem('omher-phone-1',JSON.stringify(state))}catch{}}
const phone=$('#phone'),dlg=$('dialog'),page=$('#page')
phone.insertAdjacentHTML('afterbegin',companions())
let path='',parts=[],base='',sheet='',thread='',id='',chatKey='',homeFilter='All',q='',provider='All',modelQ='',jobFilter='All',tick=0,scrolls={},file=null,toastTimer,following=true,playing=false
const sample=new URLSearchParams(location.search).has('still')
if(sample)document.body.classList.add('still')
if(sample&&new URLSearchParams(location.search).has('draft'))state.drafts['h/main']='How can we restore the collection script on NUC 1?'
// Layout and persistent preferences
function syncSettings(){
 const light=state.theme==='Light'||state.theme==='System'&&matchMedia('(prefers-color-scheme:light)').matches
 document.documentElement.classList.toggle('light',light)
 document.documentElement.style.setProperty('--size',({Medium:16,Large:18,Small:15}[state.medium]||16)+'px')
 document.body.classList.toggle('paused',document.hidden||!state.motion)
}
function viewport(){
 const v=window.visualViewport
 if(!v||v.scale!==1)return
 document.documentElement.style.setProperty('--height',v.height+'px')
 if(innerWidth<601){document.body.style.height=v.height+'px';document.body.style.transform='translateY('+v.offsetTop+'px)';dlg.style.height=v.height+'px';dlg.style.top=v.offsetTop+'px'}
 else {document.body.style.cssText='';dlg.style.cssText=''}
 if(following&&$('.stream'))toEnd()
}
window.visualViewport?.addEventListener('resize',viewport)
window.visualViewport?.addEventListener('scroll',viewport)
document.addEventListener('visibilitychange',syncSettings)
// Hash routes work from both a local file and a static server.
function go(s,replace=false){
 if(replace){history.replaceState(null,'','#/'+s);render()}
 else if(location.hash==='#/'+s)render()
 else location.hash='/'+s
}
function show(s){go(path+'?sheet='+s,true)}
function dismiss(){go(path,true)}
function toast(s){const n=$('#notice');n.textContent=s;n.hidden=false;clearTimeout(toastTimer);toastTimer=setTimeout(()=>n.hidden=true,2300)}
function render(){
 const prior=path
 const [target,args='']=location.hash.replace(/^#\/?/,'').split('?')
 path=target||'home';sheet=new URLSearchParams(args).get('sheet')||''
 parts=path.split('/');base=parts[0];id=parts[1]||'h';thread=parts[2]||'main'
 if(!['home','fleet','watch','chat','needs','settings','profile'].includes(base)){go('home',true);return}
 if(['watch','chat'].includes(base)&&L.store.getState().botsRead&&!L.known(id)){go('home',true);return}
 if(base==='watch'&&L.writable(id)){go('chat/'+id+'/'+thread,true);return}
 if(base==='chat'&&L.store.getState().botsRead&&!L.writable(id)){go('watch/'+id,true);return}
 if(parts.length>4||parts[3]&&!/^[a-zA-Z0-9_.-]+$/.test(parts[3])||!/^[a-zA-Z0-9_.:-]+$/.test(thread)){go('home',true);return}
 chatKey=id+'/'+thread
 if(prior!==path){if($('.scroll'))scrolls[prior]=$('.scroll').scrollTop;if(playing){speechSynthesis.cancel();playing=false}file=null}
 const hold=dlg.open&&!!sheet&&prior===path
 if(dlg.open&&!hold)dlg.close()
 if(true){
  const pos=prior===path?$('.scroll')?.scrollTop:scrolls[path]
  page.innerHTML=base==='home'?home():base==='fleet'?fleet():base==='needs'?inbox():base==='settings'?settings():base==='profile'?profilePage():chat()
  if($('.scroll'))$('.scroll').scrollTop=pos||0
  if($('.stream')){
   fit()
   if(pos==null)toEnd()
   $('.stream').onscroll=checkFollow;checkFollow()
  }
 }
 navigation()
 if(sheet&&(!hold||sheet==='threads'))showSheet()
 document.title=(base==='chat'||base==='watch'?L.name(id):base==='profile'?'Profile':tabs.find(t=>t[0]===base)?.[2]||'Chats')+' · omher'
}
function navigation(){
 const current=base==='chat'?'home':base==='watch'?(parts[3]||thread.startsWith('job')?'fleet':'home'):base
 const count=issues().length
 $('nav').innerHTML=tabs.map(([key,icon,name])=>'<a href="#/'+key+'" '+(current===key?'aria-current="page"':'')+'>'+ic(icon)+name+(key==='needs'&&count?'<em>'+count+'</em>':'')+'</a>').join('')
}
function chips(list,current,action){
 return '<div class="chips">'+list.map(s=>btn(action+':'+s,s,current===s?'on':'').replace('<button','<button aria-pressed="'+(current===s)+'"')).join('')+'</div>'
}
function search(k,val,placeholder){
 return '<label class="search">'+ic('search')+'<input type="search" id="'+k+'" aria-label="'+placeholder+'" value="'+E(val)+'" placeholder="'+placeholder+'"></label>'
}
// Chats and machine-scoped reviewer links. Live data from ROSE.
function avatarFor(id,online=true){
 const k=id==='dot'?'dot':L.kindOf(id)
 if(k==='dot')return '<span class="avatar dot">'+Art.icon('dot')+'</span>'
 if(k==='reviewer'){const n=(L.name(id).match(/(\d)/)||[,'2'])[1];return '<span class="avatar review r'+n+'">'+Art.icon('review')+'</span>'}
 const n=k==='h'?1:Math.max(1,Math.min(4,+(L.name(id).match(/(\d)/)||[,2])[1]))
 return '<span class="avatar jelly j'+n+'"><svg viewBox="0 0 64 64" aria-hidden="true"><use href="#bot'+n+'"/></svg><i class="'+(online?'green':'gray')+'"></i></span>'
}

function home(){
 return '<header class="header"><img class="logo" src="'+(window.__ROSE_WING__||'assets/wing.svg')+'" alt=""><h1>Chats</h1>'+L.connBadge()+btn('find',ic(state.search?'close':'search'),'','Search chats')+'</header><div class="scroll">'+
 (state.search?search('search',q,'Search bots and messages'):'')+chips(['All','Working','Reviewers','Offline'],homeFilter,'filter')+'<div id="results">'+homeList()+'</div></div>'
}
function botOnline(b){
 const m=L.machineOf(b.name)
 if(m)return m.online
 return b.status!=='offline'||!b.host
}
function lastText(b){
 const chat=L.chatOf(b.name)
 if(chat?.turn)return L.plain(chat.turn.status||'Working')
 const items=chat?.items||[]
 for(let i=items.length-1;i>=0;i--){const it=items[i];if(it.kind==='assistant'||it.kind==='user')return L.plain(it.text)}
 return L.plain(b.description||'')
}
function lastTime(b){
 const chat=L.chatOf(b.name)
 const items=chat?.items||[]
 for(let i=items.length-1;i>=0;i--){const it=items[i];if(it.ts)return L.clock(it.ts)}
 return ''
}
function machineLabel(b){
 const m=L.machineOf(b.name)
 if(m)return m.id==='nuc1'?'NUC 1':m.name
 if(!b.host)return 'NUC 1'
 const p=b.host.peer||''
 return /^nuc\d$/.test(p)?'NUC '+p.slice(3):(b.host.label||p)
}
function reviewerMachine(b){
 const label=b.display_name||b.name
 const m=label.match(/slave\s*(\d)/i)||b.name.match(/nuc(\d)/i)|| (b.host?.peer||'').match(/nuc(\d)/)
 if(m)return 'Slave '+m[1]
 return b.host?.label||machineLabel(b)
}
function homeList(){
 const all=L.bots()
 const matches=s=>!q||s.toLowerCase().includes(q.toLowerCase())
 let h=''
 const head=L.hermes()
 if(head&&homeFilter!=='Reviewers'&&!(homeFilter==='Offline'&&botOnline(head))&&!(homeFilter==='Working'&&!botOnline(head))){
  const text=head.name==='default'?'Retarded Hermes Main':lastText(head)
  if(matches(head.display_name+' '+text)){
   const bold=text.split(/(?<=[.!?])\s/)[0].slice(0,90)
   const rest=text.slice(bold.length).trim()
   h+=btn(head.name==='default'?'openShared':'goto:chat/'+head.name+'/main','<div class="row">'+avatarFor(head.name,botOnline(head))+'<div class="grow"><strong>'+E(head.display_name)+'</strong><div class="smallBadge rose">'+ic('pin')+'Pinned · '+E(machineLabel(head))+'</div></div><time>'+E(head.name==='default'?'':lastTime(head))+'</time></div>'+(text?'<p class="clamp">'+(bold?'<b>'+E(bold)+'</b> ':'')+E(rest.slice(0,220))+'</p>':'<p class="muted">No messages yet.</p>'),'featured')
  }
 }
 const dot=all.find(b=>L.kindOf(b.name)==='dot')
 if(dot&&['All','Working'].includes(homeFilter)&&matches(dot.display_name+' dot coordinator')){
  h+=btn('goto:watch/'+dot.name,avatarFor('dot')+row('<strong>'+E(dot.display_name)+'</strong>','Main coordinator'+(lastText(dot)?' · '+E(lastText(dot).slice(0,60)):''))+arrow(),'row homeDot')
 }
 const slaves=all.filter(b=>L.kindOf(b.name)==='slave').sort((a,b)=>((a.display_name.match(/(\d)/)||[0,9])[1])-((b.display_name.match(/(\d)/)||[0,9])[1]))
 const reviewers=all.filter(b=>L.kindOf(b.name)==='reviewer')
 const others=all.filter(b=>b!==head&&b!==dot&&!slaves.includes(b)&&!reviewers.includes(b))
 const groups=[]
 for(const s of slaves){
  const n=(s.display_name.match(/(\d)/)||[])[1]
  const mine=reviewers.filter(r=>reviewerMachine(r)==='Slave '+n)
  groups.push({slave:s,reviewers:mine})
 }
 const used=new Set(groups.flatMap(g=>g.reviewers))
 const loose=reviewers.filter(r=>!used.has(r))
 let cards=''
 for(const g of groups){
  const s=g.slave,online=botOnline(s),task=online?(lastText(s)||'Idle'):('Last seen '+ (L.machineOf(s.name)?.updated?L.ago(L.machineOf(s.name).updated):'offline'))
  if(homeFilter==='Offline'&&online||homeFilter==='Working'&&!online)continue
  const revText=g.reviewers.map(r=>r.display_name+' '+lastText(r)).join(' ')
  if(!matches(s.display_name+' '+task+' '+revText))continue
  let content=''
  if(homeFilter!=='Reviewers')content+=btn('goto:watch/'+s.name,avatarFor(s.name,online)+row('<div class="row"><strong>'+E(s.display_name)+'</strong><span class="grow"></span>'+badge(online?(s.running||L.chatOf(s.name)?.turn?'Working':'Online'):'Offline',online?(s.running||L.chatOf(s.name)?.turn?'green':'green'):'gray')+'</div>',E(task)),'row bot')
  for(const r of g.reviewers){
   content+=btn('goto:watch/'+r.name,avatarFor(r.name)+'<span class="grow">Reviewer · '+E(reviewerMachine(r))+'</span><small class="ellip">'+E(lastText(r).slice(0,42)||'Watch only')+'</small>'+arrow(),'row reviewLink')
  }
  if(content)cards+='<div class="machine">'+content+'</div>'
 }
 if(loose.length&&homeFilter!=='Working'){
  for(const r of loose){
   if(!matches(r.display_name))continue
   cards+='<div class="machine">'+btn('goto:watch/'+r.name,avatarFor(r.name)+'<span class="grow">'+E(r.display_name)+' · '+E(reviewerMachine(r))+'</span><small>'+E(lastText(r).slice(0,28))+'</small>'+arrow(),'row reviewLink')+'</div>'
  }
 }
 if(cards)h+='<div class="heading edge">'+(homeFilter==='Reviewers'?'Reviewers':'Machines')+btn('goto:fleet','View jobs '+arrow())+'</div>'+cards
 if(others.length&&homeFilter==='All'){
  let oc=''
  for(const b of others){
   if(!matches(b.display_name+' '+lastText(b)))continue
   oc+=btn('goto:watch/'+b.name,avatarFor(b.name,botOnline(b))+row('<strong>'+E(b.display_name)+'</strong>',E(lastText(b).slice(0,70)))+arrow(),'row bot')
  }
  if(oc)h+='<div class="heading edge">Other bots</div><div class="machine">'+oc+'</div>'
 }
 if(!all.length)return '<div class="empty">'+ic('chats')+'<h2>'+(L.store.getState().botsRead?'No bots yet':'Loading chats…')+'</h2></div>'
 return h||'<div class="empty">'+ic('search')+'<h2>No matching chats</h2>'+btn('clear','Show all chats','outline')+'</div>'
}
// Writable destination: the Retarded Hermes chat. Other bots and fleet sessions are watch only.
const chatBot=()=>id
const chatThread=()=>thread==='main'?null:thread
const chatKeyOf=()=>thread==='main'?id:L.threadKey(id,thread)
const threadList=()=>{
 const rows=L.store.getState().threads[id]||[]
 const main={id:'main',name:'Main chat',preview:L.plain(lastOf(id)||'').slice(0,90),time:''}
 const listed=[main,...rows.map(r=>({id:r.thread,name:r.title||'Thread',preview:L.plain(r.preview||''),time:L.clock(r.last||r.started_at),running:r.running}))]
 if(rows.length)return listed
 const feed=L.fleet().feed
 const nuc=feed&&feed.machines.find(m=>m.id==='nuc1')
 const sessions=(nuc&&nuc.sessions||[]).filter(s=>s.source==='local'&&s.title).sort((a,b)=>(b.updated||0)-(a.updated||0)).slice(0,12)
 return listed.concat(sessions.map(s=>({id:'sess:'+s.id,name:s.title,preview:L.plain(s.preview||'').slice(0,90),time:L.clock(s.updated),session:true})))
}
function lastOf(bot){
 const c=L.chatOf(bot);const items=c?.items||[]
 for(let i=items.length-1;i>=0;i--){if(items[i].kind==='assistant')return items[i].text}
 return ''
}
const selectedModel=()=>{
 const c=L.chatOf(chatKeyOf())||L.chatOf(id)
 const name=c?.model||L.bots().find(b=>b.name===id)?.model||'DeepSeek V4.1 Flash 1214'
 return [prettyModel(name), c?.provider||'']
}
function prettyModel(m){
 if(/1214/.test(m))return 'DeepSeek V4.1 Flash 1214'
 return m||'DeepSeek V4.1 Flash 1214'
}
const group=(inner,cls='')=>'<div class="message '+cls+'">'+inner+'</div>'
function reply(text,name,time,liveId=null){
 return group('<div class="msghead">'+avatarFor(name)+'<span class="grow">'+E(L.name(name))+'</span><time>'+E(time)+'</time></div><div class="body"'+(liveId==null?'':' data-live="'+liveId+'"')+'>'+text+'</div><div class="actions">'+btn('copy',ic('copy')+'Copy')+btn('listen',ic('volume')+'Listen')+btn('message',ic('more'),'more','More message actions')+'</div>')
}
function workSummary(key){
 const c=L.chatOf(key)
 const steps=c?L.stepsOf(c.items):[]
 if(c?.turn)steps.push(...c.turn.steps.filter(s=>!steps.some(x=>x.id===s.id)))
 const failed=steps.filter(s=>s.ok===false).length
 return {steps,failed}
}
function workButton(key){
 const {steps,failed}=workSummary(key)
 if(!steps.length&&!L.chatOf(key)?.turn)return ''
 const active=!!L.chatOf(key)?.turn
 const label=failed?failed+' of '+steps.length+' failed':active?'Live steps':steps.length+' completed'
 return btn('sheet:work',ic(failed?'alert':'activity')+row('Work log')+'<small>'+label+'</small>'+arrow(),'workLink '+(failed?'bad':'rose'))
}
function dayLabel(ts){
 const d=new Date(ts*1000),now=new Date()
 if(d.toDateString()===now.toDateString())return 'Today'
 const y=new Date(now.getTime()-86400000)
 if(d.toDateString()===y.toDateString())return 'Yesterday'
 return d.toLocaleDateString('en-US',{month:'short',day:'numeric'})
}
function diagramFor(code){try{return mermaidSvg(code)}catch(e){return null}}
function transcript(){
 const key=chatKeyOf()
 L.ensureOpen(id,chatThread())
 const c=L.chatOf(key)
 if(!c||!c.loaded)return '<div class="empty">'+avatarFor(id)+'<h2>Loading chat…</h2></div>'
 let html='',day=''
 const items=c.items||[]
 for(const it of items){
  if(it.ts){const d=dayLabel(it.ts);if(d!==day){day=d;html+='<div class="date">'+E(d)+'</div>'}}
  if(it.kind==='user')html+='<div class="bubble">'+E(it.text)+'</div>'
  else if(it.kind==='assistant')html+=reply(L.md(it.text,diagramFor),id,L.clock(it.ts))
  else if(it.kind==='approval'||it.kind==='clarify')html+=group('<div class="msghead">'+avatarFor(id)+'<span class="grow">'+E(L.name(id))+'</span><time>'+E(L.clock(it.ts))+'</time></div><div class="body"><p>'+E(it.title||it.question||'')+'</p></div>')
  else if(it.kind==='system'||it.kind==='briefNotice')html+='<div class="date">'+E(L.plain(it.text||it.title||''))+'</div>'
 }
 if(c.turn&&c.turn.streaming)html+=reply(L.md(c.turn.streaming,diagramFor),id,'now')
 if(!items.length&&!c.turn)html+='<div class="empty">'+avatarFor(id)+'<h2>'+(thread==='main'?'No messages yet':'New thread')+'</h2>Message '+E(L.name(id))+' to begin.</div>'
 html+=workButton(key)
 return html
}
function composer(){
 const model=selectedModel()
 const key=chatKeyOf()
 const draftText=state.drafts[chatKey]??''
 return '<form class="compose">'+(file?'<div id="clip"><span class="grow ellip">'+E(file.name)+'</span>'+btn('remove',ic('close'),'','Remove attachment')+'</div>':'')+'<textarea rows="1" maxlength="4000" id="input" autocomplete="off" aria-label="Message '+E(L.name(id))+'" placeholder="Message '+E(L.name(id))+'…">'+E(draftText)+'</textarea><div class="flexbar">'+btn('sheet:attach',ic('plus'),'','Attach')+btn('sheet:model',(/deepseek/i.test(model[0]+model[1])?Art.model:ic('stars'))+E(model[0])+ic('down'),'model',model[0])+btn('sheet:voice',ic('mic'),'','Voice options')+btn('send',ic('send'),'send','Send message')+'</div></form>'
}
function fit(){
 const field=$('#input')
 if(!field)return
 field.style.height='44px';field.style.height=Math.max(44,field.scrollHeight)+'px'
 $('.send').disabled=!field.value.trim()&&!file
}
function chat(){
 const direct=base==='chat'
 const b=L.bots().find(x=>x.name===id)
 const m=b?L.machineOf(b.name):null
 const off=!!b&&!direct&&!botOnline(b)
 const agent=parts[3]
 const top=direct?(threadList().find(t=>t.id===thread)?.name||'Main chat'):agent?'Subagent '+agent:'Watch only'
 const back=thread.startsWith('job')||base==='watch'&&thread.startsWith('job')?'fleet':'home'
 const head='<header class="header chat">'+btn('goto:'+back,ic('left'),'','Back')+avatarFor(id,!off)+row('<strong>'+E(L.name(id))+'</strong>',E(top))+(direct?btn('sheet:threads','Threads','threads'):btn('sheet:work',ic('activity'),'','Open work log'))+'</header>'
 if(off){
  const seen=m?.updated?L.ago(m.updated):''
  return head+'<div class="scroll"><div class="empty">'+ic('offline')+'<h2>'+E(L.name(id))+' is offline</h2><p>'+(seen?'Last seen '+E(seen)+'. ':'')+'The chat will resume when the machine reconnects.</p>'+btn('retry',ic('refresh')+'Retry connection','primary')+btn('relay','Ask Retarded Hermes','outline')+'</div></div>'
 }
 return head+'<div class="scroll stream">'+(direct?transcript():watched())+'</div>'+btn('latest',ic('down')+'Jump to latest').replace('<button','<button id="jump" hidden')+(direct?composer():'<div class="watchLabel">'+ic('eye')+'Watch only · '+(L.kindOf(id)==='dot'?'Fleet coordinator':'OMH live stream')+'</div>')
}
function checkFollow(){const s=$('.stream');if(!s)return;const distance=s.scrollHeight-s.scrollTop-s.clientHeight;following=distance<($('#jump').hidden?46:12);$('#jump').hidden=following}
function toEnd(){const s=$('.stream');if(s){$('#jump').hidden=true;s.scrollTop=s.scrollHeight;following=true}}
function send(){
 const msg=$('#input')?.value.trim()||''
 if(!msg&&!file)return
 if(!L.writable(id)||base!=='chat')return
 const text=msg
 delete state.drafts[chatKey];save()
 const a=L.store.actions
 const goSend=async()=>{
  if(file){
   const f=file
   file=null
   const chips=L.chipsFor([f],0)
   if(thread!=='main')await a.threadSendWithFiles(id,thread,text,chips)
   else await a.sendWithFiles(text,chips)
   return
  } else if(thread!=='main')await a.threadSend(id,thread,text)
   else await a.send(text)
 }
 void goSend().catch(e=>toast(String(e&&e.message||e||'Not sent')))
 render();toEnd()
}
let fileName=''

// Fleet tree from the live fleet readers (via the Rust phone helper).
function ridOf(t){const m=String(t||'').match(/rid:([a-zA-Z0-9_.-]+)/);return m?m[1]:''}
function liveJobs(){
 const feed=L.fleet().feed
 if(!feed)return []
 const jobs=new Map()
 for(const m of feed.machines){
  if(m.id==='nuc1')continue
  for(const t of m.tasks||[]){
   if(['archived'].includes(t.status))continue
   const key=ridOf(t.title)||t.id
   const j=jobs.get(key)||{id:key,name:'',mode:'Done',leads:[],tasks:[],sessions:[]}
   j.tasks.push({...t,machine:m})
   if(!j.leads.includes(m))j.leads.push(m)
   jobs.set(key,j)
  }
  for(const s of m.sessions||[]){
   const rid=ridOf(s.title)
   if(!rid && s.source!=='kanban')continue
   if(s.source==='subagent' && !rid)continue
   const key=rid||('s-'+m.id+'-'+s.id)
   const j=jobs.get(key)||{id:key,name:'',mode:'Done',leads:[],tasks:[],sessions:[]}
   j.sessions.push({...s,machine:m})
   if(!j.leads.includes(m))j.leads.push(m)
   jobs.set(key,j)
  }
 }
 const out=[]
 for(const j of jobs.values()){
  const titles=[...j.tasks.map(t=>t.title),...j.sessions.map(s=>s.title)]
  const named=titles.map(t=>String(t||'').replace(/\[rid:[^\]]+\]\s*/,'').replace(/^TESTS\s+/i,'').trim()).filter(t=>t && !/^subagent:/i.test(t) && !/^context:/i.test(t))
  j.name=(named[0]||titles[0]||j.id).replace(/\[rid:[^\]]+\]\s*/,'').slice(0,80)
  const st=j.tasks.map(t=>t.status)
  const recent=Math.max(0,...j.sessions.map(s=>s.updated||0),...j.tasks.map(t=>t.created_at||0))
  const running=st.some(x=>x==='running')||j.sessions.some(s=>s.source!=='subagent'&&Date.now()/1000-(s.updated||0)<900)
  const review=j.tasks.some(t=>/review/i.test(t.assignee||'')&&t.status!=='done'&&t.status!=='archived')||titles.some(t=>/review/i.test(t))&&running
  j.mode=review?'Review':running?'Running':st.some(x=>x==='review')?'Review':'Done'
  j.updated=recent
  const back=(j.name.match(/Backlog\s+(\d+)/i)||[])[1]
  j.short=back?('#'+back):(j.id.startsWith('s-')?j.id.slice(-4):j.id.replace(/^dot-astra-\d+-\d+-/,'#').replace(/^astra-wf-\d+-/,'')).slice(0,18)
  out.push(j)
 }
 const rank=m=>m==='Running'?0:m==='Review'?1:2
 out.sort((a,b)=>rank(a.mode)-rank(b.mode)||(b.updated||0)-(a.updated||0))
 const now=Date.now()/1000
 return out.filter(j=>{
  if(/^local-[0-9a-f]+$/i.test(j.name||''))return false
  if(j.mode==='Running'||j.mode==='Review')return now-(j.updated||0)<6*3600 || j.tasks.some(t=>t.status==='running'||t.status==='review')
  return now-(j.updated||0)<6*3600
 }).slice(0,12)
}
function jobById(jid){return liveJobs().find(j=>j.id===jid)}
function activeJob(){
 const jid=thread.startsWith('job')?thread.slice(3):''
 return jobById(jid)||liveJobs()[0]||{id:'',name:'',mode:'Done',leads:[],tasks:[],sessions:[]}
}
function leadSessions(j,m){
 return j.sessions.filter(s=>s.machine.id===m.id&&s.source!=='subagent')
}
function childSessions(j,m){
 return j.sessions.filter(s=>s.machine.id===m.id&&s.source==='subagent')
}
function batchLive(j,m){
 const kids=childSessions(j,m)
 const lead=leadSessions(j,m)[0]
 const total=Math.max(kids.length, lead?lead.children||0:0)
 const statuses=kids.map(s=>Date.now()/1000-(s.updated||0)<180?'Active':'Done')
 while(statuses.length<total)statuses.push(j.mode==='Done'?'Done':'Idle')
 const active=statuses.filter(x=>x==='Active').length
 const done=statuses.filter(x=>x==='Done').length
 return {total,active,done,idle:total-done-active,statuses,kids}
}
function agentState(b,k){
 const st=b.statuses[k-1]||'Idle'
 return st==='Done'?['Done','green']:st==='Active'?['Active','rose']:['Idle','gray']
}
function agentTitle(j,k,b){
 const s=b&&b.kids?b.kids[k-1]:null
 return s?L.plain(s.title).replace(/^Subagent:\s*/,'').slice(0,60):'Subagent '+String(k).padStart(2,'0')
}
function agentRow(j,m,k,b){
 const num=String(k).padStart(2,'0'), [status,c]=agentState(b,k)
 const sid=b.kids[k-1]?.id||num
 return btn('goto:watch/fleet:'+m.id+':'+sid+'/job'+j.id,dot(c)+'<small>'+num+'</small>'+row(E(agentTitle(j,k,b)))+'<small class="'+c+'">'+status+'</small>'+arrow(),'agent')
}
function counts(j,m){
 if(!m.online)return 'Offline'
 const b=batchLive(j,m)
 return b.active+' active · '+b.done+' done · '+b.idle+' idle'
}
function children(j,m,b){
 const key=j.id+'-'+m.id
 const max=state.expanded['all'+key]?b.total:3
 return Array.from({length:Math.min(max,b.total)},(_,i)=>agentRow(j,m,i+1,b)).join('')+
 (b.total>3?btn('all:'+key,max===3?'All '+b.total+' subagents '+ic('down'):'Show fewer '+ic('up'),'viewAll'):'')
}
function twist(act,text,cls,aria,open){return btn(act,text,cls,aria).replace('<button','<button aria-expanded="'+!!open+'"')}
function lead(j,m){
 const k=j.id+'-'+m.id,b=batchLive(j,m),isOpen=m.online&&state.expanded[k]
 const leadS=leadSessions(j,m)[0]
 const target=leadS?'fleet:'+m.id+':'+leadS.id:''
 const n=(m.name.match(/(\d)/)||[,'2'])[1]
 return '<div class="lead">'+btn(target?'goto:watch/'+target+'/job'+j.id:'goto:fleet',avatarFor('s'+n,m.online)+row('<b>'+E(m.name)+'</b>','<span data-count="'+E(k)+'">'+E(counts(j,m))+'</span>'),'grow')+
 (m.online&&b.total?twist('expand:'+k,ic(isOpen?'up':'down'),'','Subagents on '+E(m.name),isOpen):'')+'</div>'+
 (isOpen?'<div class="kids" data-kids="'+E(k)+'">'+children(j,m,b)+'</div>':'')
}
function percent(j){
 const all=j.tasks
 if(!all.length)return j.mode==='Done'?100:0
 const done=all.filter(t=>t.status==='done'||t.status==='archived').length
 return Math.round(done*100/all.length)
}
function jobCard(j,first){
 const open=(j.id in state.expanded)?state.expanded[j.id]:!!first,p=percent(j)
 const review=j.leads[0]
 return rows(twist('expand:'+j.id,'<div class="row"><span class="id">'+E(j.short)+'</span><span class="grow"></span>'+badge(j.mode,j.mode==='Running'?'rose':j.mode==='Review'?'violet':'green')+ic(open?'up':'down')+'</div><strong>'+E(j.name)+'</strong><div class="line"><span class="progress grow"><i style="width:'+p+'%"></i></span><small>'+p+'%</small></div>','job','',open)+
 (open?j.leads.map(m=>lead(j,m)).join(''):''))
}
function fleet(){
 const feed=L.fleet()
 const all=liveJobs()
 const list=all.filter(j=>jobFilter==='All'||j.mode===jobFilter)
 const live=feed.feed?'<span class="smallBadge rose"><i class="dotmark rose"></i>Live</span>':'<span class="smallBadge gray"><i class="dotmark gray"></i>'+(feed.error?'Unavailable':'Loading')+'</span>'
 const h=L.hermes()
 return header('Fleet',live+btn('goto:chat/'+(h?h.name:'default')+'/main',ic('chats'),'','Talk to Retarded Hermes'))+
 '<div class="scroll">'+chips(['All','Running','Review','Done'],jobFilter,'jobs')+
 '<div class="heading edge">Jobs <span class="muted">'+list.length+'</span><span class="grow"></span>'+btn('fold',ic('compact')+'Collapse all')+'</div>'+
 (list.length?list.map((j,i)=>jobCard(j,i===0)).join(''):'<div class="empty">'+ic('layers')+'<h2>'+(feed.feed?'No jobs':'Loading jobs…')+'</h2>'+(feed.error?'<p>'+E(feed.error)+'</p>':'')+'</div>')+'</div>'
}
function updateTree(){}
function watched(){
 if(id.startsWith('fleet:'))return fleetStream()
 const b=L.bots().find(x=>x.name===id)
 L.ensureOpen(id,null)
 const c=L.chatOf(id)
 if(!c||!c.loaded)return '<div class="empty">'+avatarFor(id)+'<h2>Loading…</h2></div>'
 let html='',day=''
 for(const it of c.items||[]){
  if(it.ts){const d=dayLabel(it.ts);if(d!==day){day=d;html+='<div class="date">'+E(d)+'</div>'}}
  if(it.kind==='user')html+='<div class="bubble">'+E(it.text)+'</div>'
  else if(it.kind==='assistant')html+=reply(L.md(it.text,diagramFor),id,L.clock(it.ts))
 }
 if(c.turn&&c.turn.streaming)html+=reply(L.md(c.turn.streaming,diagramFor),id,'now')
 if(!html)html='<div class="empty">'+avatarFor(id)+'<h2>No messages yet</h2><p>'+E(b?.description||'')+'</p></div>'
 return html+workButton(id)
}
const streamCache={}
function fleetStream(){
 const [,m,sid]=id.split(':')
 const key=m+'/'+sid
 if(!streamCache[key]||Date.now()-(streamCache[key].at||0)>4000){
  streamCache[key]={...(streamCache[key]||{}),at:Date.now()}
  L.fleetSession(m,sid).then(v=>{streamCache[key]={at:Date.now(),v};if(base==='watch'&&id==='fleet:'+m+':'+sid)render()})
 }
 const v=streamCache[key].v
 const j=activeJob()
 const titleLine=j.id?'<div class="row jobLink">'+btn('job:'+j.id,ic('layers')+E(j.short)+' · '+E(j.name)+arrow(),'rose')+'</div>':''
 if(!v)return titleLine+'<div class="empty">'+ic('activity')+'<h2>Loading stream…</h2></div>'
 const msgs=v.messages||[]
 let html=titleLine
 for(const msg of msgs){
  if(msg.role==='user')html+='<div class="bubble">'+E(msg.text)+'</div>'
  else if(msg.role==='assistant')html+=reply(L.md(msg.text,diagramFor),id,L.clock(msg.at))
  else if(msg.role==='tool')html+='<div class="tool"><div class="line">'+ic('file')+row(E(msg.tool||'Tool'))+'</div><pre>'+E(String(msg.text||'').slice(0,1200))+'</pre></div>'
 }
 if(!msgs.length)html+='<div class="empty"><h2>No messages in this session</h2></div>'
 return html
}

let token=0
const phrases=['I’m replaying the boundary event against the saved cursor.','Only one copy made it into the session log. I’ll check the next reconnect.','The next batch starts after the cursor. I’m comparing the event IDs.']
function tokenText(){const t=phrases[Math.floor(token/24)%3].split(' ');return t.slice(0,sample?t.length:token%24+1).join(' ')}
function liveCall(){
 const step=tick%12
 return '<div class="tool"><div class="line">'+(step<8?'<i class="spin"></i>':ic('check'))+row('Run tests')+'<small class="'+(step<8?'rose':'green')+'">'+(step<8?'Running':'Passed')+'</small></div><pre>cargo test '+['reconnect','replay_cursor','resume_session'][Math.floor(tick/12)%3]+(step>=8?'\n6 passed · 0 failed':'')+'</pre></div>'
}
// Update only the fields affected by a tick. Keep focus and the scroll anchor intact.
if(false)setInterval(()=>{
 if(document.hidden||!['fleet','watch'].includes(base))return
 token++
 const tokens=$('#tokens')
 if(tokens&&tokens.textContent!==tokenText()){
  tokens.textContent=tokenText()
  if(following)toEnd()
 }
 if(token%6)return
 tick++
 if(base==='fleet')updateTree()
 if(base==='watch'&&parts[3]&&up(id[1])&&activeJob().id===218&&id.startsWith('s')&&!sheet){
  const now=agentState(batch(activeJob(),Number(id[1])),Number(parts[3]))[0]
  const shown=tokens?'Active':$('.stream .empty')?'Idle':'Done'
  if(now!==shown)render()
 }
 if($('#liveCall')&&[0,8].includes(tick%12))$('#liveCall').innerHTML=liveCall()
 if($('#currentStep'))$('#currentStep').textContent=stepText()
},165)

// The sample needs no heavy runtime. Render a bounded, acyclic Mermaid TD flowchart.
function mermaidSvg(code){
 const src=String(code||'').split('\n').map(x=>x.trim()).filter(Boolean)
 if(!src.length||!/^flowchart|^graph/i.test(src[0]))return null
 return mapDiagram(src)
}
function mapDiagram(src){
 src=src||['flowchart TD','B[Boss] --> D[Dot]','B --> R[Retarded Hermes]','D --> L[Slave 2, 3 or 4]','R --> L','L --> T[Pack results + Reviewer]','T --> F[Dot review → Done]']
 const nodes={},edges=[]
 for(const l of src.slice(1)){
  const pair=l.split(' --> ').map(s=>{
   const m=s.match(/^(\w+)(?:\[(.+)\])?$/)
   if(!m)return null
   const key=m[1],label=m[2]||m[1]
   nodes[key]??={key,label,level:0}
   return nodes[key]
  })
  if(!pair[0]||!pair[1])continue
  pair[1].level=Math.max(pair[0].level+1,pair[1].level)
  edges.push(pair)
 }
 const list=Object.values(nodes)
 for(const a of list){
  const layer=list.filter(b=>b.level===a.level)
  a.x=(layer.indexOf(a)+.5)*326/layer.length;a.y=20+a.level*50
 }
 const links=edges.map(([a,b])=>'<path fill="none" stroke="var(--rose)" stroke-width="1.4" marker-end="url(#tip)" d="M'+a.x+' '+(a.y+14)+'C'+a.x+' '+(a.y+25)+' '+b.x+' '+(b.y-25)+' '+b.x+' '+(b.y-16)+'"/>').join('')
 const cards=list.map(a=>{
  const w=Math.max(76,a.label.length*7.7+24)
  return '<rect x="'+(a.x-w/2)+'" y="'+(a.y-14)+'" width="'+w+'" height="28" rx="9" fill="var(--chip)" stroke="var(--rule)"/><text x="'+a.x+'" y="'+(a.y+4.5)+'" fill="var(--ink)" text-anchor="middle" font-size="13">'+E(a.label)+'</text>'
 }).join('')
 return '<div class="map"><svg role="img" aria-label="Boss sends work to Dot or Retarded Hermes, then to an available lead. Tests and Dot review precede completion." viewBox="0 0 326 242"><defs><marker id="tip" viewBox="0 0 6 6" refX="5" refY="3" markerWidth="4" markerHeight="4" orient="auto"><path fill="var(--rose)" d="M0 0L6 3L0 6Z"/></marker></defs>'+links+cards+'</svg></div>'
}

function liveIssues(){
 const st=L.store.getState()
 const out=[]
 for(const a of L.asks()){
  const it=a.item
  const bot=a.bot.split('#')[0]
  const kind=it.kind==='approval'?'Approval':it.kind==='secure'?'Question':'Question'
  out.push({key:a.bot+'|'+it.id,kind,color:it.kind==='approval'?'amber':'violet',from:L.name(bot),time:L.clock(it.ts),name:it.title||it.question||'Question',body:it.command||it.question||'',action:it.kind==='approval'?'Review':'Reply',act:'ask:'+encodeURIComponent(a.bot+'|'+it.id),bot:a.bot,item:it})
 }
 for(const [bot,c] of Object.entries(st.chats)){
  const items=c.items||[]
  for(let i=items.length-1;i>=0;i--){
   const it=items[i]
   if(it.kind==='assistant'&&/\b(fail|failed|paused|error|missing)\b/i.test(it.text||'')){
    const text=L.plain(it.text)
    out.push({key:'fail|'+bot+'|'+it.id,kind:'Failure',color:'bad',from:L.name(bot.split('#')[0]),time:L.clock(it.ts),name:(()=>{const first=text.split(/(?<=[.!?])\s/)[0];return first.length>52?first.slice(0,52).replace(/\s+\S*$/,'')+'…':first})(),body:text,action:'Open chat',act:'goto:'+(L.writable(bot.split('#')[0])?'chat/':'watch/')+bot.split('#')[0]+'/main'})
    break
   }
  }
 }
 return out
}
function issues(){return liveIssues().filter(i=>!state.resolved.includes(i.key))}
let showHistory=false
function inbox(){
 const all=liveIssues()
 const list=showHistory?all.filter(i=>state.resolved.includes(i.key)):issues()
 return header('Needs you',btn('history',ic(showHistory?'inbox':'history')+(showHistory?'Open':'History'),'rose'))+'<div class="scroll">'+
 (list.length?list.map(i=>rows('<div class="cardBody"><div class="row"><span class="smallBadge '+i.color+'">'+dot(i.color)+i.kind+'</span><small class="grow">'+E(i.from)+'</small><time>'+E(i.time)+'</time></div><h3>'+E(i.name)+'</h3><p>'+E(i.body)+'</p><div class="actionsRow">'+(showHistory?btn('restore:'+i.key,'Reopen','outline'):btn(i.act,i.action,'outline')+btn('resolve:'+i.key,'Dismiss','actionBtn'))+'</div></div>')).join(''):'<div class="empty">'+ic('check')+'<h2>'+(showHistory?'No history yet':'All caught up')+'</h2>'+(showHistory?'Dismissed items appear here.':'New questions, approvals and failures will appear here.')+'</div>')+'</div>'
}
function toggle(key,name,icon=''){
 return btn('toggle:'+key,(icon?ic(icon):'')+row(name)+'<span class="switch"></span>','item').replace('<button','<button role="switch" aria-checked="'+!!state[key]+'"')
}
function settings(){
 const h=L.hermes()
 return header('Settings')+'<div class="scroll">'+title('Appearance')+
 rows(entry('sheet:theme','moon','Theme',state.theme)+entry('sheet:medium','text','Text size',state.medium)+entry('sheet:language','globe','Language',state.language)+toggle('motion','Rose Tide motion','stars'))+
 title('Notifications')+rows(toggle('alerts','Push alerts','bell')+entry('sheet:alerts','tune','Alert types',['errors','approvals','questions','finished'].filter(k=>state[k]).length+' of 4'))+
 title('Chat')+rows(entry('sheet:defaultVoice','mic','Voice mode',state.voice===0?'Dictation':'Conversation')+entry('sheet:connect','gateway','Connection',L.store.getState().conn==='open'?'Connected':'Offline'))+
 title('Profiles')+rows(L.bots().map(b=>entry('goto:profile/'+b.name,'computer',E(b.display_name),E(b.description||'').slice(0,32))).join(''))+
 '<p class="footnote">Profiles are saved on NUC 1 through OMH. SOUL.md is never changed here.</p></div>'
}
// Bottom sheets use the native modal dialog focus boundary.
function options(list,on){return list.map(v=>'<option'+(v===on?' selected':'')+'>'+v+'</option>').join('')}
function modelRows(){
 const list=models.map(([name,group],k)=>{
  if(provider!=='All'&&group!==provider||!(name+' '+group).toLowerCase().includes(modelQ.toLowerCase()))return ''
  const on=selectedModel()===models[k]
  const icon=group==='DeepSeek'?Art.model:ic(group==='OpenAI'?'dot':group==='Gemini'?'stars':'star')
  return btn('model:'+k,icon+row(name)+(on?ic('check'):''),'choice'+(on?' on':'')).replace('<button','<button aria-pressed="'+on+'"')
 }).join('')
 return list||'<div class="empty">No models found.<br>'+btn('resetSearch','Clear filters','outline')+'</div>'
}
function modelChooser(){
 return search('modelQ',modelQ,'Search models')+'<div class="line options"><select class="select grow" id="provider" aria-label="Provider">'+options(['All providers','DeepSeek','OpenAI','Claude','Gemini'],provider)+'</select>'+
 btn('resetModel','Reset','rose')+'</div><div class="models">'+modelRows()+'</div>'
}
const briefLog=['Read the schedule','Check the last run','Find the collector','Verify server time','Read the NUC 1 profile','Check the scripts folder','Read the brief settings','Find the last good snapshot','Check the job ID','Read the failure notice','Compare recent runs','Check for duplicate alerts','Find other collectors','Read saved preferences','Check the timer','Count missed updates','Read the pause policy','Check active runs','Pause this job','Confirm it is paused','Check the next run','Record the missing file','Save the event','Prepare the summary','Post the notice']
function stepText(){return ['Reading the saved cursor','Replaying session events','Checking test output'][Math.floor(tick/4)%3]+' · '+(tick%4+1)+'s'}
function logLine(k,name,command,out,fail=false){
 return '<details class="step" id="step'+k+'" '+(fail?'open':'')+'><summary>'+ (fail?'<span class="bad">'+ic('alert')+'</span>':'<span class="green">'+ic('check')+'</span>')+'<small>'+String(k).padStart(2,'0')+'</small>'+row(name)+ic('down')+'</summary><code>'+E(command)+'\n<span class="'+(fail?'bad':'green')+'">'+E(out)+'</span></code></details>'
}
function workLog(){
 const key=base==='chat'?chatKeyOf():id
 const {steps,failed}=workSummary(key)
 if(!steps.length)return '<div class="empty">'+ic('activity')+'<h2>No steps yet</h2><p>Steps appear here when '+E(L.name(id))+' uses tools.</p></div>'
 const first=steps.findIndex(s=>s.ok===false)
 return '<div class="line logTitle">'+row('<b class="'+(failed?'bad':'')+'">'+(failed?failed+' of '+steps.length+' failed':steps.length+' steps')+'</b>')+(first>=0?btn('failure','First failure '+ic('down'),'rose'):'')+'</div>'+
 steps.map((s,i)=>logLine(i+1,s.label||s.name||'Step',s.detail||s.name||'',s.ok===false?(s.error||'Failed'):s.endedAt?'Completed':'Running',s.ok===false).replace('id="step'+(i+1)+'"','id="step'+(i+1)+'" data-fail="'+(s.ok===false)+'"')).join('')
}
function profilePage(){
 const b=L.bots().find(x=>x.name===id)
 if(!b)return header('Profile')+'<div class="scroll"><div class="empty"><h2>Loading profile…</h2></div></div>'
 const d=profileDraft[b.name]||{}
 const name=d.name??b.display_name
 const desc=d.description??b.description??''
 return '<header class="header chat">'+btn('goto:settings',ic('left'),'','Back')+avatarFor(b.name,botOnline(b))+row('<strong>'+E(b.display_name)+'</strong>','Profile')+'</header><div class="scroll">'+
 title('Display name')+rows('<label class="item"><span class="grow">Name</span><input id="pfName" maxlength="64" value="'+E(name)+'" aria-label="Display name"></label>')+
 title('Title')+rows('<label class="item"><span class="grow">Bot title</span><input id="pfTitle" maxlength="64" value="'+E(d.title??b.title??'')+'" aria-label="Bot title"></label>')+
 title('Description')+rows('<label class="item" style="align-items:flex-start"><textarea id="pfDesc" rows="4" maxlength="500" aria-label="Description" style="width:100%;background:transparent;border:0;color:inherit;font:inherit">'+E(desc)+'</textarea></label>')+
 title('Avatar')+rows(btn('pfpick','Choose picture','item')+btn('pfclear','Use built-in face','item'))+
 '<p class="footnote">Saved through OMH profile settings on NUC 1. A backup is kept before each save. SOUL.md is not changed. Model stays DeepSeek V4.1 Flash 1214.</p>'+
 '<div class="actionsRow">'+btn('pfsave','Save profile','primary')+'</div></div>'
}
const profileDraft={}

function voiceOptions(){
 return choose('voice:0','mic',voices[0],'Turn speech into text. Review it before sending.',state.voice===0)+
 choose('voice:1','voice',voices[1],'Talk back and forth. Interrupt at any time.',state.voice===1)+
 '<div class="choice muted">'+ic('stars')+row('Live voice','Needs an OpenAI key. Usage is billed separately.')+'</div><p class="voiceNote">The microphone starts only after you choose a mode.</p>'
}
function sheetFrame(name,body,foot=''){
 dlg.innerHTML='<section class="sheet"><div class="sheetHead"><h2 class="grow" id="sheetTitle" tabindex="-1">'+name+'</h2>'+btn('dismiss',ic('close'),'','Close')+'</div><div class="sheetBody">'+body+'</div>'+(foot?'<div class="sheetFoot">'+foot+'</div>':'')+'</section>'
 if(!dlg.open)dlg.showModal()
 $('#sheetTitle').focus({preventScroll:true})
}
function showSheet(){
 if(['model','attach','threads','voice','speaking','message'].includes(sheet)&&base!=='chat'&&!(base==='watch'&&sheet==='message'))return dismiss()
 const f=sheetFrame
 switch(sheet){
  case 'model':
   return f('Choose model',modelChooser(),'<div class="line reason">'+row('Reasoning')+'<select aria-label="Reasoning" class="select" id="effort">'+options(['None','Minimal','Low','Medium','High','Extra high','Max'],state.efforts[chatKey]||'Low')+'</select></div>')
  case 'voice':
  case 'defaultVoice':
   return f('Voice mode',voiceOptions(),sheet==='defaultVoice'?btn('dismiss','Done','primary'):'<div class="actionsRow">'+btn('dismiss','Cancel','actionBtn')+btn('start','Start','primary')+'</div>')
  case 'speaking':
   return f(state.voice?'Voice conversation':'Dictation','<div class="talk">'+ic('voice')+'<h3>Listening</h3><p id="spoken"></p>'+(state.voice?'<p class="muted">Retarded Hermes · The reconnect tests passed on Slave 2.</p>':'')+'</div>',btn(state.voice?'dismiss':'useVoice',state.voice?'End':'Use in message','primary'))
  case 'threads':
   return f('Threads',threadList().map(t=>{
    const latest=state.lines['h/'+t.id]?.at(-1)
    return btn('thread:'+t.id,ic(t.id===thread?'check':'chats')+row('<b>'+E(t.name)+'</b>',E(latest?.text.slice(0,68)||t.preview))+'<time>'+E(latest?.time||t.time)+'</time>','choice'+(t.id===thread?' on':'')).replace('<button','<button aria-pressed="'+(t.id===thread)+'"')
   }).join(''),btn('create',ic('plus')+'New thread','primary'))
  case 'attach':return f('Attach',choose('pick:photo','photo','Photo library')+choose('pick:camera','camera','Take a photo')+choose('pick:file','file','Browse files')+'')
  case 'work':return f('Work log',workLog())
  case 'message':return f('Message actions',choose('sheet:work','activity','Open work log')+choose('feedback','alert','Not useful'))
  case 'brief':return f('15-minute brief','<p class="bad">Paused on NUC 1 at 2:50</p><p>The collector is missing from the scripts folder. The last run collected no new data.</p>'+rows(entry('log','activity','Work log','1 failure')),btn('draft','Ask Retarded Hermes','primary'))
  case 'approval':return f('Recovery test','<p>Use one slot on Slave 4 for about 5 minutes? This test checks whether a stalled job triggers a single alert.</p><p>Demo decision only.</p>','<div class="actionsRow">'+btn('decide:decline','Decline','actionBtn')+btn('decide:allow','Approve once','primary')+'</div>')
  case 'question':return f('Session range','<p>Choose the sessions for F-218 in this demo.</p>'+choose('decide:recent','clock','Last 7 days')+choose('decide:all','database','All saved sessions'))
  case 'alerts':return f('Alert types',rows(toggle('approvals','Approvals')+toggle('questions','Questions')+toggle('finished','Finished work')+toggle('errors','Errors'))+'<p>'+(state.alerts?'These are your preferred alerts.':'Push alerts are off. Your choices are saved.')+'</p>',btn('dismiss','Done','primary'))
  case 'language':return f('Language','<p>Choose a preference for the app. This preview stays in English.</p>'+['English','한국어','日本語','中文'].map(l=>choose('set:'+l,'',l,'',l===state.language)).join(''))
  case 'theme':case 'medium':
   return f(sheet==='theme'?'Theme':'Text size',(sheet==='theme'?['System','Light','Dark']:['Small','Medium','Large']).map(v=>choose('set:'+v,'',v,'',v===state[sheet])).join(''))
  case 'connect':
   return f('Connection','<p>'+(L.store.getState().conn==='open'?'Connected to Retarded Hermes on NUC 1 over Tailscale.':'Not connected.')+'</p>'+rows(L.bots().filter(b=>b.host).map(b=>entry('goto:watch/'+b.name,'computer',E(b.display_name),botOnline(b)?'Online':'Offline')).join('')))
  default:return dismiss()
 }
}

// These controls only change this local preview. No network transport is installed.
function draft(s){
 const key=base==='chat'?chatKey:'h/main'
 state.drafts[key]=(state.drafts[key]?state.drafts[key]+'\n':'')+s
 save();go('chat/'+key,true);$('#input').focus();toEnd()
}
function act(action,el){
 // The remainder is the intact control value, including fleet and session IDs.
 const [name,v]=action.split(/:([\s\S]*)/,2)
 switch(name){
  case 'openShared':{
   const before=location.hash
   void L.sharedThread().then(row=>{
    if(location.hash!==before)return
    if(!row)return toast('Shared conversation unavailable')
    go('chat/default/'+row.thread,false)
   }).catch(()=>{if(location.hash===before)toast('Shared conversation unavailable')})
   break
  }
  case 'goto':go(v,!!sheet);break
  case 'sheet':if(v==='model'){modelQ='';provider='All'}show(v);break
  case 'dismiss':dismiss();break
  case 'find':q='';state.search=!state.search;render();$('#search')?.focus();break
  case 'clear':homeFilter='All';q='';render();break
  case 'filter':homeFilter=v;render();break
  case 'jobs':jobFilter=v;render();break
  case 'job':state.expanded[v]=true;jobFilter='All';go('fleet');break
  case 'expand':case 'all':{
   const key=name==='all'?'all'+v:v
   state.expanded[key]=!state.expanded[key];save();render()
   if(name==='all'&&!state.expanded[key])$('[data-kids="'+CSS.escape(v)+'"]')?.scrollIntoView({block:'nearest'})
   break
  }
  case 'fold':state.expanded={};save();render();break
  case 'toggle':
   state[v]=!state[v];save();syncSettings();el.setAttribute('aria-checked',state[v]);break
  case 'set':state[sheet]=v;save();syncSettings();dismiss();break
  case 'voice':state.voice=+v;save();sheetFrame('Voice mode',voiceOptions(),$('.sheetFoot').innerHTML);break
  case 'start':show('speaking');break
  case 'useVoice':draft($('#spoken').textContent);break
  case 'model':state.models[chatKey]=+v;save();dismiss();break
  case 'resetModel':delete state.models[chatKey];delete state.efforts[chatKey];save();provider='All';modelQ='';showSheet();break
  case 'resetSearch':provider='All';modelQ='';showSheet();break
  case 'thread':if(String(v).startsWith('sess:'))go('watch/fleet:nuc1:'+String(v).slice(5),true);else go('chat/'+id+'/'+v,true);break
  case 'create':{
   void L.store.actions.newThread(id).then(k=>{if(k)go('chat/'+id+'/'+k,true)}).catch(e=>toast(String(e)))
   break
  }
  case 'copy':case 'listen':{
   const body=el.closest('.message').querySelector('.body')
   if(name==='copy'){
    function fallback(){
     const r=document.createRange();r.selectNodeContents(body)
     const sel=window.getSelection();sel.removeAllRanges();sel.addRange(r)
     try{if(document.execCommand('copy')){sel.removeAllRanges();toast('Copied');return}}catch{}
     toast('Text selected · choose Copy')
    }
    if(navigator.clipboard?.writeText)navigator.clipboard.writeText(body.innerText).then(()=>toast('Copied'),fallback)
    else fallback()
   }else if(window.speechSynthesis){
    if(playing){speechSynthesis.cancel();playing=false;el.innerHTML=ic('volume')+'Listen';return}
    const u=new SpeechSynthesisUtterance(body.innerText)
    playing=true;el.innerHTML=ic('pause')+'Stop'
    u.onend=u.onerror=e=>{playing=false;el.innerHTML=ic('volume')+'Listen';if(e.type==='error'&&e.error!=='interrupted')toast('Voice is unavailable on this device')}
    speechSynthesis.speak(u)
   }else toast('Voice is unavailable on this device')
   break
  }
  case 'message':show('message');break
  case 'feedback':dismiss();toast('Feedback noted in this preview');break
  case 'pick':{
   const input=$('#upload');input.value='';input.accept=v==='file'?'':'image/*'
   if(v==='camera')input.setAttribute('capture','environment');else input.removeAttribute('capture')
   input.click();break
  }
  case 'remove':file=null;render();break
  case 'latest':toEnd();break
  case 'inspect':show('brief');break
  case 'log':go('chat/h/main?sheet=work',true);break
  case 'failure':{
   const step=dlg.querySelector('details[data-fail="true"]')
   if(step){step.open=true;step.scrollIntoView({block:'center'})}
   break
  }
  case 'draft':draft('How can we restore the missing collection script on NUC 1?');break
  case 'relay':{const h=L.hermes();draft('Can you check the connection to '+L.name(id)+'?');break}
  case 'send':send();break
  case 'retry':
   el.disabled=true;el.innerHTML='<span class="spin"></span> Connecting…'
   void L.store.actions.reloadBots().then(()=>{render();toast(botOnline(L.bots().find(b=>b.name===id)||{status:'offline',host:true})?L.name(id)+' is online':'Still offline')}).catch(()=>{render();toast('Could not check the connection')})
   break
  case 'resetLink':state.reconnected=false;save();dismiss();toast('Slave 3 is offline in the demo');break
  case 'history':showHistory=!showHistory;render();break
  case 'pfpick':{window.__pf=id;const input=$('#upload');input.value='';input.accept='image/*';input.dataset.profile='1';input.click();break}
  case 'pfclear':profileDraft[id]={...(profileDraft[id]||{}),avatar:null};toast('Built-in face selected. Save to apply.');break
  case 'pfsave':{
   const b=L.bots().find(x=>x.name===id)
   const name=$('#pfName')?.value.trim()||''
   const desc=$('#pfDesc')?.value??''
   const title=$('#pfTitle')?.value.trim()??''
   if(!name){toast('Display name cannot be empty.');break}
   const d=profileDraft[id]||{}
   void L.saveProfile(id,{name,description:desc,title,avatar:d.avatar}).then(msg=>{toast(msg);delete profileDraft[id];void L.store.actions.reloadBots()}).catch(e=>toast(String(e&&e.message||e)))
   break
  }
  case 'restore':state.resolved=state.resolved.filter(k=>k!==v);save();render();break
  case 'resolve':state.resolved.push(v);save();render();toast('Moved to history');break
  case 'decide':{
   const key=sheet==='question'?'ask':'approve'
   if(!state.resolved.includes(key))state.resolved.push(key)
   save();dismiss();toast(({allow:'Approved once',decline:'Declined',recent:'Last 7 days',all:'All saved sessions'})[v]+' · Demo')
   break
  }
 }
}
document.addEventListener('click',e=>{
 const b=e.target.closest('[data-act]')
 if(b){e.preventDefault();act(b.dataset.act,b)}
 else if(e.target===dlg)dismiss()
})
document.addEventListener('input',e=>{
 const field=e.target
 if(field.id==='input'){state.drafts[chatKey]=field.value;save();fit();if(following)toEnd()}
 if(field.id==='search'){q=field.value.trim();$('#results').innerHTML=homeList()}
 if(field.id==='modelQ'){modelQ=field.value.trim();$('.models').innerHTML=modelRows()}
})
document.addEventListener('change',e=>{
 const {id,value,files}=e.target
 if(id==='provider'){provider=value==='All providers'?'All':value;$('.models').innerHTML=modelRows()}
 if(id==='effort'){state.efforts[chatKey]=value;save()}
 if(id==='upload'&&files?.length&&e.target.dataset.profile){const f=files[0];const r=new FileReader();r.onload=()=>{profileDraft[window.__pf||id]={...(profileDraft[window.__pf||id]||{}),avatar:String(r.result)};toast('Picture selected. Save to apply.')};r.readAsDataURL(f);e.target.dataset.profile=''}
 else if(id==='upload'&&files?.length&&base==='chat'){file=files[0];fileName=files[0].name;dismiss()}
})
document.addEventListener('submit',e=>{e.preventDefault();if(base==='chat')send()})
dlg.addEventListener('cancel',e=>{e.preventDefault();dismiss()})
let touchY
dlg.addEventListener('touchstart',e=>{touchY=e.target.closest('.sheetHead')||e.target.classList.contains('sheet')?e.touches[0].clientY:null},{passive:true})
dlg.addEventListener('touchend',e=>{if(touchY!=null&&e.changedTouches[0].clientY-touchY>60)dismiss();touchY=null},{passive:true})
window.roseRender=()=>{const a=document.activeElement; if(a&&(a.id==='input'||a.id==='search'||a.id==='pfName'||a.id==='pfDesc'||a.id==='modelQ'))return; render()}
window.addEventListener('hashchange',render)
matchMedia('(prefers-color-scheme:light)').addEventListener('change',syncSettings)
syncSettings();viewport();render()
document.fonts.ready.then(()=>{fit();if(following)toEnd()})
