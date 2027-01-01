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
let cache={}
try{cache=JSON.parse(localStorage.getItem('omher-phone-1')||'{}')||{}}catch{}
if(new URLSearchParams(location.search).has('still'))cache={}
const state=Object.assign({language:'English',medium:'Medium',theme:'Dark',motion:true,alerts:true,approvals:true,questions:true,errors:true,finished:false,drafts:{},extra:[],lines:{},resolved:[],expanded:{218:true,'218-2':true},search:false},cache)
const save=()=>{if(sample)return;try{localStorage.setItem('omher-phone-1',JSON.stringify(state))}catch{}}
const phone=$('#phone'),dlg=$('dialog'),page=$('#page')
phone.insertAdjacentHTML('afterbegin',companions())
let path='',parts=[],base='',sheet='',thread='',id='',chatKey='',homeFilter='All',q='',jobFilter='All',scrolls={},file=null,toastTimer,following=true,playing=false
const sample=new URLSearchParams(location.search).has('still')
if(sample)document.body.classList.add('still')
// Layout and persistent preferences
function syncSettings(){
 const light=state.theme==='Light'||state.theme==='System'&&matchMedia('(prefers-color-scheme:light)').matches
 document.documentElement.classList.toggle('light',light)
 document.documentElement.style.setProperty('--size',({Medium:16,Large:18,Small:15}[state.medium]||16)+'px')
 document.body.classList.toggle('paused',document.hidden||!state.motion)
}
let layoutWidth=0,restHeight=0,keyboard=false,settleViewport,suspended=false
function viewport(){
 const v=window.visualViewport
 if(!v||Math.abs(v.scale-1)>.001)return
 // iOS shrinks and pans the visual viewport while the keyboard animates.
 // Move the chat with it, but clip the last full-height sky instead of
 // squeezing the movie. A real width change starts a new layout.
 const editing=document.activeElement?.matches('textarea,input,[contenteditable="true"]')
 const width=Math.round(v.width)
 // On launch and resume WebKit can report a short layout as well as a
 // short visual viewport. The safe-area padding may still be zero or
 // differ from the lost height. Never extend a Safari tab under its bars.
 const app=navigator.standalone===true||matchMedia('(display-mode: standalone), (display-mode: fullscreen)').matches
 let frame=app?Math.max(innerHeight,document.documentElement.clientHeight,v.height):v.height
 const wholePhone=app&&Math.abs(screen.width-width)<=1&&width<=480&&screen.height>width
 const top=wholePhone?parseFloat(getComputedStyle(page).paddingTop)||0:0
 if(wholePhone&&screen.height>frame&&screen.height-frame<=Math.max(64,top+4))frame=screen.height
 const statusOnly=wholePhone&&frame-v.height<=Math.max(50,top+3)
 if(width!==layoutWidth){
  layoutWidth=width
  keyboard=false
  restHeight=editing?Math.max(frame,document.documentElement.clientHeight):frame
 }
 const covered=restHeight-v.height
 keyboard=!statusOnly&&covered>1&&(editing||keyboard)
 // Blur can precede the last resize frames. Let them finish before
 // accepting a small residual change from Safari's own toolbar.
 clearTimeout(settleViewport)
 if(keyboard&&!editing&&covered<96)settleViewport=setTimeout(()=>{keyboard=false;viewport()},300)
 if(!keyboard)restHeight=frame
 // Safari tabs must still respect the space occupied by browser controls.
 const snapshot=app&&(document.hidden||suspended)
 const typing=keyboard&&!snapshot
 const full=Math.max(restHeight,frame)
 const height=app&&!typing?full:v.height
 document.documentElement.toggleAttribute('data-full-window',app&&!typing)
 phone.style.setProperty('--covered',Math.max(0,full-height)+'px')
 phone.toggleAttribute('data-keyboard',typing)
 document.documentElement.style.setProperty('--height',height+'px')
 // A translated ancestor also composites the title. Position the page and
 // the top-layer dialog separately and keep their offset on whole pixels.
 document.documentElement.style.setProperty('--offset',(app&&!typing?0:Math.round(v.offsetTop))+'px')
 if(following&&$('.stream'))toEnd()
}
window.visualViewport?.addEventListener('resize',viewport)
window.visualViewport?.addEventListener('scroll',viewport)
window.addEventListener('resize',viewport)
matchMedia('(display-mode: standalone), (display-mode: fullscreen)').addEventListener?.('change',viewport)
for(const event of ['focusin','focusout'])phone.addEventListener(event,()=>requestAnimationFrame(viewport))
window.addEventListener('pagehide',()=>{suspended=true;viewport()})
window.addEventListener('pageshow',()=>{suspended=false;viewport()})
document.addEventListener('visibilitychange',()=>{syncSettings();viewport()})
// Hash routes work from both a local file and a static server.
function go(s,replace=false){
 if(replace){history.replaceState(null,'','#/'+s);render()}
 else if(location.hash==='#/'+s)render()
 else location.hash='/'+s
}
function show(s){go(path+'?sheet='+s,true)}
function dismiss(){go(path,true)}
function toast(s){const n=$('#notice');n.textContent=s;n.hidden=false;clearTimeout(toastTimer);toastTimer=setTimeout(()=>n.hidden=true,2300)}
// A cold launch may resolve one saved pin. Keep its header interactive
// while the bridge starts. Explicit navigation always wins over late replies.
let launch=location.hash?'skip':'waiting'
let launchTimer,launchSequence=0
function cancelLaunch(){
 clearTimeout(launchTimer);launchTimer=undefined
 launch='skip';launchSequence++
}
function launchFallback(){
 cancelLaunch()
 if(!location.hash)render()
}
function launchShared(){
 if(location.hash){if(launch!=='skip')cancelLaunch();return}
 if(launch!=='waiting')return
 if(launchTimer===undefined)launchTimer=setTimeout(launchFallback,10000)
 const status=L.store.getState()
 if(!status.botsRead||status.conn!=='open')return
 if(L.hermes()?.name!=='default')return cancelLaunch()
 launch='pending'
 const current=++launchSequence
 void L.sharedThread().then(row=>{
  if(current!==launchSequence||location.hash)return
  if(!row?.thread||row.thread==='main')return launchFallback()
  cancelLaunch()
  L.pinnedId=row.thread
  go('chat/default/'+row.thread,true)
 }).catch(()=>{if(current===launchSequence)launchFallback()})
}
// Never pass a URL-supplied personal thread to the native store. Only the
// row confirmed by the same-origin pin endpoint may become a writable chat.
function sharedRoute(bot,session){
 return bot==='default'&&!!L.pinnedId&&session===L.pinnedId&&session!=='main'
}
function render(){
 if(voiceRun&&voiceRun.hash!==location.hash)cancelVoice()
 launchShared()
 if(launch==='waiting'||launch==='pending'){
  if(base!=='opening'){
   base='opening';path='';sheet=''
   if(dlg.open){releaseNative?.();releaseNative=null;dlg.close()}
   phone.classList.add('direct')
   $('nav').hidden=true
   page.setAttribute('aria-busy','true')
   page.innerHTML=chatHeader('Retarded Hermes',true)
   document.title='Retarded Hermes · omher'
  }
  return
 }
 page.removeAttribute('aria-busy')
 const prior=path
 const [target,args='']=location.hash.replace(/^#\/?/,'').split('?')
 path=target||'home';sheet=new URLSearchParams(args).get('sheet')||''
 parts=path.split('/');base=parts[0];id=parts[1]||'h';thread=parts[2]||'main'
 if(!['home','fleet','watch','chat','needs','settings','profile'].includes(base)){go('home',true);return}
 if((base==='chat'&&(!sharedRoute(id,thread)||parts.length!==3))||
    (base==='watch'&&(id==='default'||id.startsWith('fleet:nuc1:')))){
  if(L.pinnedId)return go('chat/default/'+L.pinnedId,true)
  history.replaceState(null,'',location.pathname+location.search)
  launch='waiting';return render()
 }
 if(['watch','chat'].includes(base)&&L.store.getState().botsRead&&!L.known(id)){go('home',true);return}
 if(base==='watch'&&L.writable(id)){go('home',true);return}
 if(base==='chat'&&L.store.getState().botsRead&&!L.writable(id)){go('home',true);return}
 if(parts.length>4||parts[3]&&!/^[a-zA-Z0-9_.-]+$/.test(parts[3])||!/^[a-zA-Z0-9_.:-]+$/.test(thread)){go('home',true);return}
 chatKey=id+'/'+thread
 if(prior!==path){if($('.scroll'))scrolls[prior]=$('.scroll').scrollTop;if(playing){speechSynthesis.cancel();playing=false}file=null}
 phone.classList.toggle('direct',base==='chat')
 dlg.classList.toggle('drawer',sheet==='drawer'&&base==='chat')
 const hold=dlg.open&&!!sheet&&prior===path&&dlg.dataset.sheet===sheet
 dlg.dataset.sheet=sheet
 if(dlg.open&&!hold){releaseNative?.();releaseNative=null;dlg.close()}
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
 if(sheet&&!hold)showSheet()
 document.title=(base==='chat'||base==='watch'?L.name(id):base==='profile'?'Profile':tabs.find(t=>t[0]===base)?.[2]||'Chats')+' · omher'
}
function navigation(){
 $('nav').hidden=base==='chat'
 if(base==='chat')return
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
// The approved phone face stays local to this classic script. Share one image
// across message rows instead of copying the picture into every message.
const eclipsePicture='data:image/svg+xml,'+encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256" fill="none">
<defs>
 <linearGradient id="silver" x1="0" y1=".3" x2=".99" y2=".78">
 <stop stop-color="#fafdff"/><stop offset=".13" stop-color="#647089"/><stop offset=".26" stop-color="white"/><stop offset=".44" stop-color="#97acc8"/><stop offset=".68" stop-color="white"/><stop offset=".77" stop-color="#a8b6d4"/><stop offset="1" stop-color="#fafdff"/></linearGradient>
 <linearGradient id="gleam" x1=".09" y1="1" x2=".72" y2="0">
 <stop stop-color="#060a1b"/><stop offset=".18" stop-color="#778cad"/><stop offset=".39" stop-color="#f8fcff"/><stop offset=".52" stop-color="#b9d7ee"/><stop offset=".64" stop-color="#596784"/><stop offset=".79" stop-color="#b6cdeb"/><stop offset=".93" stop-color="#fff"/></linearGradient>
 <radialGradient id="rim"><stop offset=".3" stop-color="#020306"/><stop offset=".55" stop-color="#0d1119"/><stop offset=".61" stop-color="#52617d"/><stop offset=".65" stop-color="white"/><stop offset=".77" stop-color="#7a9dcf" stop-opacity=".28"/><stop offset="1" stop-color="#6b8bde" stop-opacity="0"/></radialGradient>
 <radialGradient id="flare"><stop stop-color="white"/><stop offset=".15" stop-color="#d8edff"/><stop offset=".39" stop-color="#8fc3ff" stop-opacity=".68"/><stop offset="1" stop-color="#88b2ff" stop-opacity="0"/></radialGradient>
 <filter id="bloom" x="-100%" y="-100%" width="300%" height="300%"><feGaussianBlur stdDeviation="4.2"/></filter>
 <path id="star" d="M0-22C1-6 3-2 16 0C3 2 1 6 0 22C-1 6-3 2-16 0C-3-2-1-6 0-22" fill="#fff"/>
 <g id="orb">
 <circle cx="128" cy="128" r="99" fill="url(#rim)"/>
 <ellipse cx="128" cy="128" rx="124" ry="27" stroke="url(#silver)" stroke-width="4"/>
 <path d="M8 129Q17 106 120 104Q222 102 249 126Q180 109 8 129Z" fill="url(#silver)"/>
 <path d="M48 119C49 72 87 44 130 47Q74 52 48 119M124 205Q202 206 205 121Q213 210 124 205" fill="#c7dfff"/>
 <circle cx="128" cy="128" r="66" fill="#020305" stroke="url(#gleam)" stroke-width="12"/>
 <circle cx="128" cy="128" r="58" fill="#010104" stroke="url(#silver)" stroke-width="2"/>
 <path d="M63 129A65 65 0 0 1 193 129C177 44 90 50 63 129Z" fill="#fafdff"/>
 <path d="M81 109Q94 85 120 81Q95 82 81 109" fill="#7786ab"/>
 <path d="M4 125C11 166 231 163 252 126C236 176 17 181 4 125Z" fill="#111827"/>
 <path d="M4 125C24 151 209 151 252 126C217 173 20 171 4 125Z" fill="url(#gleam)"/>
 <path d="M5 127C37 158 226 154 251 126C237 171 15 169 5 127" fill="url(#silver)"/>
 <path d="M25 138C75 160 214 150 246 131Q222 152 132 154Q50 154 25 138Z" fill="#fff"/>
 <path d="M8 132C25 176 232 182 250 133C228 190 15 176 8 132" fill="#d7eaff"/>
 <path d="M14 130C51 145 84 137 126 143S177 145 243 129C145 166 121 141 65 145Q30 144 14 130Z" fill="#e9f7ff" opacity=".85"/>
 <path d="M42 127C50 75 86 51 128 49Q163 48 182 73Q159 59 125 61Q66 59 42 127" fill="url(#silver)" opacity=".95"/>
 <path d="M40 121Q63 49 130 45Q69 44 40 121M132 45Q197 51 198 123Q201 46 132 45M45 163Q125 210 200 156Q142 222 45 163Z" fill="url(#silver)"/>
 <path d="M34 130Q80 125 96 96Q74 135 34 130M177 93Q200 119 235 121Q195 123 177 93" fill="white" opacity=".7"/>
 <path d="M28 153Q55 172 125 173Q52 176 28 153Z" fill="#fbfcff"/>
 </g>
</defs>
<g transform="rotate(-24 128 128)">
 <use href="#orb" filter="url(#bloom)" opacity=".66"/>
 <use href="#orb"/>
</g>
<circle cx="191" cy="126" r="37" fill="url(#flare)"/>
<use href="#star" transform="translate(191 126)scale(1.15)"/>
<circle cx="77" cy="89" r="17" fill="url(#flare)"/>
<use href="#star" transform="translate(77 89)scale(.58)"/>
<use href="#star" transform="translate(189 53)scale(.94)"/>
<use href="#star" transform="translate(69 202)scale(.95)"/>
<use href="#star" transform="translate(42 100)scale(.57)"/>
<use href="#star" transform="translate(199 181)scale(.61)"/>
<use href="#star" transform="translate(117 42)scale(.45)"/>
<circle cx="101" cy="38" r="1.9" fill="white"/>
<circle cx="44" cy="75" r="2.5" fill="white"/>
<circle cx="167" cy="205" r="2" fill="white"/>
<circle cx="214" cy="151" r="1.5" fill="white"/>
</svg>`)
let faceRevision, faceRequest=0
function personalFace(bot) {
 const rev=bot.avatar_rev??null
 if(rev===faceRevision)return
 faceRevision=rev
 const request=++faceRequest
 const set=src=>phone.style.setProperty('--personal-picture','url("'+src+'")')
 if(rev===null){set(eclipsePicture);return}
 phone.style.removeProperty('--personal-picture')
 // The native picture wins. Never insert a stale reply or a remote URL.
 void L.store.actions.avatarOf(bot.name).then(({rev:actual,data})=>{
  if(request!==faceRequest||actual!==rev)return
  if(/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/]+=*$/.test(data))set(data)
 }).catch(()=>{if(request===faceRequest)faceRevision=undefined})
}
function avatarFor(id,online=true){
 const k=id==='dot'?'dot':L.kindOf(id)
 if(k==='dot')return '<span class="avatar dot">'+Art.icon('dot')+'</span>'
 if(k==='reviewer'){const n=(L.name(id).match(/(\d)/)||[,'2'])[1];return '<span class="avatar review r'+n+'">'+Art.icon('review')+'</span>'}
 if(id==='default'&&k==='h'){
  const bot=L.bots().find(b=>b.name===id&&!b.host)
  if(bot){
   personalFace(bot)
   return '<span class="avatar"><span aria-hidden="true" style="width:100%;height:100%;border-radius:50%;background:var(--personal-picture,none) center/cover no-repeat"></span><i class="'+(online?'green':'gray')+'"></i></span>'
  }
 }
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
 if(head?.name==='default'&&homeFilter!=='Reviewers'&&!(homeFilter==='Offline'&&botOnline(head))&&!(homeFilter==='Working'&&!botOnline(head))){
  const pinned=head.name==='default'
  const name=pinned?'Retarded Hermes':head.display_name
  const text=pinned?'':lastText(head)
  if(matches(name+' '+text)){
   const bold=text.split(/(?<=[.!?])\s/)[0].slice(0,90)
   const rest=text.slice(bold.length).trim()
   h+=btn('openShared','<div class="row">'+avatarFor(head.name,botOnline(head))+'<div class="grow"><strong>'+E(name)+'</strong><div class="smallBadge rose">'+ic('pin')+'Pinned · '+E(machineLabel(head))+'</div></div><time>'+E(head.name==='default'?'':lastTime(head))+'</time></div>'+(text?'<p class="clamp">'+(bold?'<b>'+E(bold)+'</b> ':'')+E(rest.slice(0,220))+'</p>':pinned?'':'<p class="muted">No messages yet.</p>'),'featured')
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
const chatThread=()=>thread
const chatKeyOf=()=>L.threadKey(id,thread)
const group=(inner,cls='')=>'<div class="message '+cls+'">'+inner+'</div>'
function reply(text,name,time,liveId=null){
 if(base==='chat'){
  return group('<div class="body">'+text+'</div><div class="actions">'+
   btn('copy',ic('copy'),'','Copy reply')+
   btn('listen',ic('volume'),'','Listen to reply')+
   btn('message',ic('more'),'','More message actions')+
   '<time>'+E(time)+'</time></div>')
 }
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
 const draftText=state.drafts[chatKey]??''
 const clip=file?'<div id="clip"><span class="grow ellip">'+E(file.name)+'</span>'+btn('remove',ic('close'),'','Remove attachment')+'</div>':''
 return '<form class="compose">'+clip+
  btn('sheet:attach',ic('plus'),'','Attach')+
  '<textarea rows="1" maxlength="4000" id="input" autocomplete="off" aria-label="Message '+E(L.name(id))+'" placeholder="Message Hermes">'+E(draftText)+'</textarea>'+
  btn('sheet:model','','providerButton','Provider, model and reasoning')+
  btn('sheet:voice',ic('mic'),'','Dictate a message')+
  btn('send',ic('send'),'send','Send message')+'</form>'
}
function fit(){
 const field=$('#input')
 if(!field)return
 field.style.height='44px';field.style.height=Math.max(44,field.scrollHeight)+'px'
 $('.send').disabled=!field.value.trim()&&!file
}
function chatHeader(top,opening=false){
 const count=opening?0:issues().length
 const menu=btn(opening?'goto:home':'sheet:drawer',ic('menu')+(count?'<span class="alertDot"></span>':''),'menuButton',opening?'Chats':'Menu'+(count?', '+count+' needs attention':''))
 const heading='<span class="conversationTitle ellip" style="text-align:center">'+E(top)+'</span>'
 return '<header class="header chat minimal">'+menu+heading+btn(opening?'goto:settings':'sheet:model',ic('tune'),'',opening?'Settings':'Model and reasoning')+'</header>'
}
function drawer(){
 const pending=issues().length
 const command=(act,icon,label,value='')=>btn(act,ic(icon)+'<span class="ellip">'+E(label)+'</span>'+(value?'<small>'+E(value)+'</small>':''),'drawerRow')
 return [
  command('openShared','pin','Retarded Hermes'),
  command('goto:home','agents','Agents & reviewers'),
  command('goto:fleet','layers','Fleet Watch'),
  command('goto:needs','bell','Approvals & questions',pending?String(pending):''),
  command('sheet:usage','usage','Usage'),
  command('goto:settings','tune','Settings'),
  title('Conversation'),
  command('sheet:model','stars','Model & reasoning'),
  command('sheet:history','search','Find in chat'),
  command('sheet:work','activity','Work log'),
  command('sheet:attach','file','Files & photos'),
  command('sheet:voice','mic','Dictation'),
  title('Tools'),
  command('sheet:skills','bolt','Skills'),
  command('sheet:commands','terminal','Commands'),
  command('sheet:plugins','plugins','Plugins'),
 ].join('')
}
function usageBody(data){
 const output=[]
 const meter=(label,value)=>'<div class="row usageRow">'+row(E(label))+'<b>'+E(value)+'</b></div>'
 for(const provider of data.providers||[]){
  const windows=provider.windows||[]
  output.push(title(E(provider.id)))
  if(!windows.length)output.push(meter('Status',provider.state||'Unavailable'))
  for(const w of windows){
   const stale=w.stale||provider.state==='stale'||(w.resets_at&&w.resets_at*1000<=Date.now())
   const value=stale?'Awaiting update':Number.isFinite(w.used_percent)?w.used_percent+'% used':w.limited?'Limited':'No reading'
   output.push(meter(w.label,value))
  }
 }
 for(const api of data.api_providers||[]){
  output.push(title(E(api.provider)))
  for(const [name,v] of [['Today',api.day],['This month',api.month]]){
   if(Number.isFinite(v?.calls))output.push(meter(name,v.calls+' calls'))
  }
 }
 return output.join('')||'<p>No usage records available.</p>'
}
// Read only what the current phone relay already lists. Picks become drafts.
function draftShortcut(value,command){
 if(!sharedRoute(id,thread)||base!=='chat')return
 const existing=state.drafts[chatKey]||''
 if(command&&(existing.trim()||file))return 'Finish the current draft before starting a command.'
 const next=value+' '+existing
 if(next.length>4000)return 'This draft is too long for the shortcut.'
 state.drafts[chatKey]=next
 save();dismiss()
 const input=$('#input')
 input.focus();input.setSelectionRange(value.length+1,value.length+1)
}
async function shortcuts(kind){
 const names={skills:'Skills',commands:'Commands',plugins:'Plugins'}
 const plugins=kind==='plugins'
 const command=kind==='commands'
 sheetFrame(names[kind],search('quickSearch','','Search '+names[kind].toLowerCase())+
  '<p class="muted" id="quickHint" role="status">Checking available items…</p><div id="quickRows"></div>')
 const target=$('#quickRows'),hint=$('#quickHint'),field=$('#quickSearch')
 try{
  const a=L.store.actions
  const entries=plugins?await a.pluginsList(id):command?await a.slashCommands(id,true):await a.skills(id,true)
  if(!target.isConnected)return
  const draw=()=>{
   const q=field.value.trim().toLowerCase()
   target.replaceChildren()
   for(const item of entries){
    const name=String(item.name||'')
    if(!name||!(name+' '+(item.description||'')).toLowerCase().includes(q))continue
    const value=plugins?name:(command?'/':'$')+name.replace(/^[/\x24]/,'')
    if(!plugins&&!/^[/\x24][a-z0-9._:-]+$/i.test(value))continue
    const el=document.createElement(plugins?'div':'button')
    el.className='choice'
    el.innerHTML=row('<b>'+E(value)+'</b>',E(item.description||item.hint||''))+
      (plugins?'<small>'+(item.enabled?'Enabled':'Disabled')+'</small>':ic('plus'))
    if(!plugins)el.onclick=()=>{
     const problem=draftShortcut(value,command)
     if(problem)hint.textContent=problem
    }
    target.append(el)
   }
   hint.textContent=!entries.length?'No items returned by this connection.':!target.childElementCount?'No matches.':plugins?'Installed on the connected bot.':'Choose a shortcut to add it to your draft.'
  }
  field.oninput=draw
  draw()
 }catch{hint.textContent='The list could not be loaded. Reopen to retry.'}
}
function historySheet(){
 const items=(L.chatOf(chatKeyOf())?.items||[]).filter(it=>it.kind==='assistant'||it.kind==='user')
 sheetFrame('Find in chat',search('quickSearch','','Search this conversation')+'<div id="quickRows"></div>')
 const field=$('#quickSearch'),target=$('#quickRows')
 const draw=()=>{
  const q=field.value.trim().toLowerCase()
  target.replaceChildren()
  for(let n=items.length-1;n>=0;n--){
   const item=items[n],text=L.plain(item.text||'')
   if(!text.toLowerCase().includes(q))continue
   const el=document.createElement('button')
   el.className='choice'
   el.innerHTML=row(item.kind==='assistant'?'Retarded Hermes':'You',E(text.slice(0,140)))+'<time>'+E(L.clock(item.ts))+'</time>'
   el.onclick=()=>{
    dismiss()
    const current=(L.chatOf(chatKeyOf())?.items||[]).filter(it=>it.kind==='assistant'||it.kind==='user')
    const at=current.findIndex(x=>x===item||!!item.id&&x.id===item.id)
    const bubble=document.querySelectorAll('.stream > .bubble,.stream > .message:has(.actions)')[at]
    if(!bubble)return toast('This message is no longer loaded.')
    bubble.scrollIntoView({block:'center'});checkFollow()
   }
   target.append(el)
  }
  if(!target.childElementCount)target.textContent=q?'No matches.':'No messages loaded.'
 }
 field.oninput=draw;draw()
}
function usageSheet(){
 if(L.phonePage?.()){
  const busy=!!(state.drafts[chatKey]?.trim()||file)
  return sheetFrame('Usage',busy?'<p>Finish the current draft to prepare a usage request.</p>':
   '<p>The phone relay supports a usage request in the conversation. Review the command before sending.</p>',
   busy?btn('dismiss','Back to chat','primary'):btn('draftUsage','Draft /usage','primary'))
 }
 sheetFrame('Usage','<section id="usageStatus" aria-live="polite">Checking usage…</section>')
 const target=$('#usageStatus')
 void L.store.actions.usage().then(data=>{
  target.innerHTML=usageBody(data)
 }).catch(()=>{target.textContent='Usage unavailable. Check your connection and try again.'})
}
function chat(){
 const direct=base==='chat'
 const b=L.bots().find(x=>x.name===id)
 const m=b?L.machineOf(b.name):null
 const off=!!b&&!direct&&!botOnline(b)
 const agent=parts[3]
 const top=direct?'Retarded Hermes':agent?'Subagent '+agent:'Watch only'
 const back=thread.startsWith('job')||base==='watch'&&thread.startsWith('job')?'fleet':'home'
 const head=direct?chatHeader(top):'<header class="header chat">'+btn('goto:'+back,ic('left'),'','Back')+avatarFor(id,!off)+row('<strong>'+E(L.name(id))+'</strong>',E(top))+btn('sheet:work',ic('activity'),'','Open work log')+'</header>'
 if(off){
  const seen=m?.updated?L.ago(m.updated):''
  return head+'<div class="scroll"><div class="empty">'+ic('offline')+'<h2>'+E(L.name(id))+' is offline</h2><p>'+(seen?'Last seen '+E(seen)+'. ':'')+'The chat will resume when the machine reconnects.</p>'+btn('retry',ic('refresh')+'Retry connection','primary')+btn('relay','Ask Retarded Hermes','outline')+'</div></div>'
 }
 return head+'<div class="scroll stream">'+(direct?transcript():watched())+'</div>'+btn('latest',ic('down')+'Jump to latest').replace('<button','<button id="jump" hidden')+(direct?composer():'<div class="watchLabel">'+ic('eye')+'Watch only · '+(L.kindOf(id)==='dot'?'Fleet coordinator':'OMH live stream')+'</div>')
}
function checkFollow(){const s=$('.stream');if(!s)return;const distance=s.scrollHeight-s.scrollTop-s.clientHeight;following=distance<($('#jump').hidden?46:12);$('#jump').hidden=following}
function toEnd(){const s=$('.stream');if(s){$('#jump').hidden=true;s.scrollTop=s.scrollHeight;following=true}}
function send(){
 if(voiceRun)return
 const msg=$('#input')?.value.trim()||''
 if(!msg&&!file)return
 if(!sharedRoute(id,thread)||!L.writable(id)||base!=='chat')return
 const text=msg
 delete state.drafts[chatKey];save()
 const a=L.store.actions
 const goSend=async()=>{
  if(file){
   const f=file
   file=null
   const chips=L.chipsFor([f],0)
   await a.threadSendWithFiles(id,thread,text,chips)
   return
  } else await a.threadSend(id,thread,text)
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
 return header('Fleet',live+btn('openShared',ic('chats'),'','Talk to Retarded Hermes'))+
 '<div class="scroll">'+chips(['All','Running','Review','Done'],jobFilter,'jobs')+
 '<div class="heading edge">Jobs <span class="muted">'+list.length+'</span><span class="grow"></span>'+btn('fold',ic('compact')+'Collapse all')+'</div>'+
 (list.length?list.map((j,i)=>jobCard(j,i===0)).join(''):'<div class="empty">'+ic('layers')+'<h2>'+(feed.feed?'No jobs':'Loading jobs…')+'</h2>'+(feed.error?'<p>'+E(feed.error)+'</p>':'')+'</div>')+'</div>'
}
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

// Render a bounded, acyclic Mermaid TD flowchart.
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
  const kind=it.kind==='approval'?'Approval':it.kind==='secure'?'Secure request':'Question'
  const key=JSON.stringify([a.bot,it.id,it.request_id])
  out.push({key,kind,color:it.kind==='approval'?'amber':'violet',from:L.name(bot),time:L.clock(it.ts),name:it.title||it.question||'Question',body:it.command||it.question||'',action:'Review',act:'ask:'+encodeURIComponent(key),bot:a.bot,item:it})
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
function issues(){return liveIssues().filter(i=>i.item||!state.resolved.includes(i.key))}
let showHistory=false,reviewKey=''
function inbox(){
 const all=liveIssues()
 const list=showHistory?all.filter(i=>!i.item&&state.resolved.includes(i.key)):issues()
 return header('Needs you',btn('history',ic(showHistory?'inbox':'history')+(showHistory?'Open':'History'),'rose'))+'<div class="scroll">'+
 (list.length?list.map(i=>rows('<div class="cardBody"><div class="row"><span class="smallBadge '+i.color+'">'+dot(i.color)+i.kind+'</span><small class="grow">'+E(i.from)+'</small><time>'+E(i.time)+'</time></div><h3>'+E(i.name)+'</h3><p>'+E(i.body)+'</p><div class="actionsRow">'+(showHistory?btn('restore:'+i.key,'Reopen','outline'):btn(i.act,i.action,'outline')+(i.item?'':btn('resolve:'+i.key,'Dismiss','actionBtn')))+'</div></div>')).join(''):'<div class="empty">'+ic('check')+'<h2>'+(showHistory?'No history yet':'All caught up')+'</h2>'+(showHistory?'Dismissed items appear here.':'New questions, approvals and failures will appear here.')+'</div>')+'</div>'
}
function toggle(key,name,icon=''){
 return btn('toggle:'+key,(icon?ic(icon):'')+row(name)+'<span class="switch"></span>','item').replace('<button','<button role="switch" aria-checked="'+!!state[key]+'"')
}
function settings(){
 const h=L.hermes()
 return header('Settings')+'<div class="scroll">'+title('Appearance')+
 rows(entry('sheet:theme','moon','Theme',state.theme)+entry('sheet:medium','text','Text size',state.medium)+toggle('motion','Rose Tide motion','stars'))+
 title('Phone')+rows(entry('sheet:phoneSettings','tune','Phone preferences','Language, sound & alerts'))+
 title('Chat')+rows(entry('sheet:defaultVoice','mic','Dictation','Phone keyboard')+entry('sheet:connect','gateway','Connection',L.store.getState().conn==='open'?'Connected':'Offline'))+
 title('Profiles')+rows(L.bots().map(b=>entry('goto:profile/'+b.name,'computer',E(b.display_name),E(b.description||'').slice(0,32))).join(''))+
 '<p class="footnote">Profiles are saved on NUC 1 through OMH. SOUL.md is never changed here.</p></div>'
}
// Bottom sheets use the native modal dialog focus boundary.
// The bot owns the catalog. Each thread owns its active route and its supported levels.
function modelRoute(store,bot,session,key){
 const data=store.getState()
 const options=data.models?.[bot]
 const chat=data.chats[key]
 const main=session?null:options?.current
 const model=chat?.model||main?.model||''
 const provider=chat?.provider||main?.provider||''
 const same=options?.current?.model===model&&options?.current?.provider===provider
 const reasoning=chat?.reasoning||main?.reasoning||''
 const wire=chat?.reasoning?chat.reasoningWire:main?.reasoning_wire
 const levels=(session?chat?.reasoningLevels:options?.reasoning_levels)??(same?options?.reasoning_levels:undefined)??[]
 const choices=(options?.providers||[]).flatMap(group=>(group.models||[]).map(value=>({model:value,provider:group.slug,name:group.name})))
 return {chat,options,model,provider,reasoning,wire,levels,choices}
}
async function saveModelChoice(store,bot,session,key,change){
 if(session)await store.actions.threadSetModel(bot,session,change)
 else await store.actions.setModel(change,bot)
 const result=modelRoute(store,bot,session,key)
 if(result.chat?.modelDecision?.status==='deferred')return 'Queued by Hermes. Reopen after this turn to check the active route.'
 if(change.model&&(result.model!==change.model||result.provider!==change.provider)||
    change.reasoning&&result.reasoning!==change.reasoning)return 'Hermes did not confirm the change. Check the current values or try again.'
 return 'Updated for this conversation.'
}
async function modelSheet(){
 const bot=id,session=chatThread(),key=chatKeyOf(),store=L.store
 const read=()=>modelRoute(store,bot,session,key)
 const previous=read().options
 const closeIfStale=()=>base!=='chat'||id!==bot||chatThread()!==session||sheet!=='model'||!target.isConnected
 sheetFrame('Model & reasoning','<div id="picker" aria-live="polite">Loading supported choices…</div>')
 const target=$('#picker')
 const retry=message=>{target.innerHTML='<p role="status">'+E(message)+'</p>'+btn('reloadModel',ic('refresh')+'Refresh','choice')}
 try{
  await store.actions.loadModels(bot)
  if(closeIfStale())return
  if(!read().options||read().options===previous)return retry('The model list could not be refreshed.')
  paint()
 }catch{if(!closeIfStale())retry('The model list is unavailable. Check the connection.')}
 function paint(feedback=''){
  const route=read()
  const {chat,model,provider,reasoning,wire,levels,choices}=route
  if(!chat?.loaded||chat.openError||store.getState().conn!=='open'||!L.writable(bot))return retry('Open a connected conversation to choose its model.')
  const selected=choices.findIndex(item=>item.model===model&&item.provider===provider)
  const option=(index,label,current)=>'<option value="'+index+'"'+(current?' selected':'')+'>'+E(label)+'</option>'
  const providers=[...new Map(choices.map(item=>[item.provider,item.name||item.provider]))]
  const currentProvider=providers.findIndex(([slug])=>slug===provider)
  const providerList=providers.map(([,label],index)=>option(index,label,currentProvider===index)).join('')
  const modelsFor=slug=>choices.map((item,index)=>item.provider===slug?option(index,item.model,selected===index):'').join('')
  const levelList=levels.map((level,index)=>option(index,level,reasoning===level)).join('')
  const block=(label,id,options,enabled)=>'<label class="routeField"><span>'+label+'</span><select class="select" id="'+id+'"'+(enabled?'':' disabled')+'>'+options+'</select>'+ic('down')+'</label>'
  const detail=wire&&wire!==reasoning?' · Sent as '+E(wire):''
  target.innerHTML='<p class="routeScope">'+(session?'Retarded Hermes':'Default chat')+detail+'</p><div class="routeFields">'+
    block('Provider','routeProvider',(currentProvider<0?option(-1,provider||'Current provider',true):'')+providerList,providers.length>0)+
    block('Model','routeModel',(selected<0?option(-1,model||'No model reported',true):'')+modelsFor(provider),currentProvider>=0)+
    block('Reasoning','routeEffort',(!levels.includes(reasoning)?option(-1,reasoning||'No level reported',true):'')+levelList,levels.length>0)+
    '</div><p class="muted" role="status" id="routeStatus"></p><div class="routeActions">'+btn('reloadModel',ic('refresh')+'Refresh','actionBtn')+'<button class="primary" id="routeApply" disabled>Apply</button></div>'
  const models=$('#routeModel'),effort=$('#routeEffort'),apply=$('#routeApply'),status=$('#routeStatus')
  const modelChanged=()=>Number(models.value)!==selected&&!!choices[Number(models.value)]
  const levelChanged=()=>levels[Number(effort.value)]&&levels[Number(effort.value)]!==reasoning
  const update=()=>{
   effort.disabled=!levels.length||modelChanged()
   apply.disabled=!modelChanged()&&!levelChanged()
   status.textContent=modelChanged()?'Apply the model first to check its reasoning levels.':
    !levels.length?'No adjustable reasoning levels reported for this route.':''
  }
  const providerField=$('#routeProvider')
  providerField.onchange=()=>{
   const slug=providers[Number(providerField.value)]?.[0]
   models.innerHTML=(selected<0&&slug===provider?option(-1,model||'No model reported',true):'')+
     (slug?modelsFor(slug):option(-1,model||'Current model',true))
   models.disabled=!slug
   effort.value=String(levels.indexOf(reasoning))
   update()
  }
  models.onchange=effort.onchange=update
  update()
  if(feedback)status.textContent=feedback
  apply.onclick=async()=>{
   if(closeIfStale()||apply.disabled||!L.writable(bot))return
   const latest=read()
   if(store.getState().conn!=='open'||latest.chat?.sessionId!==chat.sessionId||latest.model!==model||
      latest.provider!==provider||latest.reasoning!==reasoning||latest.options!==route.options)return retry('The conversation changed. Refresh before applying.')
   const next=choices[Number(models.value)]
   const change=modelChanged()?{model:next.model,provider:next.provider}:{reasoning:levels[Number(effort.value)]}
   if(!change.model&&!change.reasoning)return
   for(const elem of target.querySelectorAll('select,button'))elem.disabled=true
   status.textContent='Waiting for Hermes…'
   try{
    const message=await saveModelChoice(store,bot,session,key,change)
    if(!closeIfStale())paint(message)
   }catch{if(!closeIfStale())retry('Could not verify this change. Refresh to check the active route.')}
  }
 }
}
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
 '<p class="footnote">Saved through OMH profile settings on NUC 1. A backup is kept before each save. SOUL.md is not changed. Profile edits leave the active model alone.</p>'+
 '<div class="actionsRow">'+btn('pfsave','Save profile','primary')+'</div></div>'
}
const profileDraft={}

function sheetFrame(name,body,foot=''){
 dlg.innerHTML='<section class="sheet"><div class="sheetHead"><h2 class="grow" id="sheetTitle" tabindex="-1">'+name+'</h2>'+btn('dismiss',ic('close'),'','Close')+'</div><div class="sheetBody">'+body+'</div>'+(foot?'<div class="sheetFoot">'+foot+'</div>':'')+'</section>'
 if(!dlg.open)dlg.showModal()
 $('#sheetTitle').focus({preventScroll:true})
}
let releaseNative=null
async function nativeSheet(label,issue){
 sheetFrame(label,'<div class="nativePhone" aria-live="polite">Opening…</div>')
 const host=$('.nativePhone')
 try{
  const native=await L.loadNative()
  if(!host.isConnected)return
  if(issue){
   releaseNative=native.mountRequest(host,issue.bot,issue.item.id,issue.item.request_id)
   return
  }
  const cap=value=>value[0].toUpperCase()+value.slice(1)
  releaseNative=native.mountPreferences(host,(theme,text)=>{
   if(theme)state.theme=cap(theme)
   if(text)state.medium=cap(text)
   syncSettings();save()
  })
 }catch{host.textContent='This panel is unavailable. Close and retry after reconnecting.'}
}
// Dictation stays on this device. Never let an unsupported browser silently
// choose its network recognizer or install a language pack.
let voiceRun=null,voiceCaret=null
function localSpeech(){
 if(!window.isSecureContext)return null
 const Speech=window.SpeechRecognition||window.webkitSpeechRecognition
 return Speech?.prototype&&'processLocally' in Speech.prototype?Speech:null
}
function keyboardVoice(){
 if(sheet)dismiss()
 $('#input')?.focus()
 toast('Tap the microphone on your keyboard to dictate.')
}
function openVoice(){
 const input=$('#input')
 if(!input||!sharedRoute(id,thread)||base!=='chat')return
 if(!localSpeech())return keyboardVoice()
 voiceCaret={key:chatKey,at:input.selectionEnd}
 show('voice')
}
function cancelVoice(){
 const run=voiceRun
 if(!run)return
 voiceRun=null
 clearTimeout(run.timer)
 try{run.speech.abort()}catch{}
}
function leaveVoice(){
 if(!voiceRun)return
 cancelVoice()
 if(sheet==='voice'&&dlg.open)dismiss()
}
function voiceCurrent(run){
 return voiceRun===run&&run.hash===location.hash&&run.key===chatKey&&
  sheet==='voice'&&dlg.open&&!document.hidden&&document.hasFocus()&&
  sharedRoute(id,thread)&&L.writable(id)&&!!$('#input')
}
function voiceFailed(run){
 if(run!==voiceRun)return
 const here=voiceCurrent(run)
 cancelVoice()
 if(here)keyboardVoice()
}
function finishVoice(run){
 if(run!==voiceRun)return
 if(!voiceCurrent(run))return cancelVoice()
 clearTimeout(run.timer)
 voiceRun=null
 const words=run.words.trim()
 if(!words)return keyboardVoice()
 const draft=state.drafts[run.key]??''
 dismiss()
 const input=$('#input')
 if(!input||draft!==run.text||input.value!==draft)return toast('Draft changed. Dictate again.')
 const before=draft.slice(0,run.at),after=draft.slice(run.at)
 const addition=(/\S$/.test(before)?' ':'')+words+(/^\S/.test(after)?' ':'')
 if(draft.length+addition.length>input.maxLength)return toast('Not enough space. Shorten the draft first.')
 input.setRangeText(addition,run.at,run.at,'end')
 input.dispatchEvent(new Event('input',{bubbles:true}))
 input.focus()
}
function stopVoice(){
 const run=voiceRun
 if(!run||run.stopping)return
 run.stopping=true
 clearTimeout(run.timer)
 run.timer=setTimeout(()=>voiceFailed(run),5000)
 sheetFrame('Finishing dictation','<p role="status">Preparing your draft…</p>',btn('dismiss','Cancel','outline'))
 try{run.speech.stop()}catch{voiceFailed(run)}
}
function startVoice(){
 if(voiceRun||sheet!=='voice'||!dlg.open||base!=='chat'||document.hidden||!document.hasFocus()||
    !sharedRoute(id,thread)||!L.writable(id))return
 const input=$('#input'),Speech=localSpeech()
 if(!input||!Speech)return keyboardVoice()
 if(playing){window.speechSynthesis?.cancel();playing=false}
 let speech
 try{
  speech=new Speech()
  speech.processLocally=true
  if(speech.processLocally!==true)return keyboardVoice()
  speech.continuous=false
  speech.interimResults=false
  speech.lang=navigator.language
 }catch{return keyboardVoice()}
 const text=input.value
 const at=voiceCaret?.key===chatKey?Math.min(voiceCaret.at,text.length):text.length
 voiceCaret=null
 const run={speech,key:chatKey,hash:location.hash,text,at,words:''}
 voiceRun=run
 const controls=btn('stopVoice','Stop','primary')+btn('dismiss','Cancel','outline')
 sheetFrame('Dictation','<p id="voiceStatus" role="status">Starting microphone…</p>',controls)
 speech.onstart=()=>{
  // A browser permission prompt can outlive the sheet that requested it.
  if(run!==voiceRun||run.stopping){try{speech.abort()}catch{};return}
  if(!voiceCurrent(run))return cancelVoice()
  $('#voiceStatus').textContent='Listening…'
 }
 speech.onresult=e=>{
  if(run!==voiceRun)return
  if(!voiceCurrent(run))return cancelVoice()
  run.words=Array.from(e.results).filter(row=>row.isFinal).map(row=>row[0].transcript).join(' ')
 }
 speech.onend=()=>finishVoice(run)
 speech.onerror=speech.onnomatch=()=>voiceFailed(run)
 run.timer=setTimeout(stopVoice,60000)
 try{speech.start()}catch{voiceFailed(run)}
}
window.addEventListener('blur',leaveVoice)
window.addEventListener('pagehide',leaveVoice)
document.addEventListener('visibilitychange',()=>{if(document.hidden)leaveVoice()})
dlg.addEventListener('close',()=>{if(!dlg.open)cancelVoice()})
function showSheet(){
 if(['model','attach','voice','drawer','usage','history','skills','commands','plugins','message'].includes(sheet)&&base!=='chat'&&!(base==='watch'&&sheet==='message'))return dismiss()
 const f=sheetFrame
 switch(sheet){
  case 'model':return void modelSheet()
  case 'drawer':
   return f('Menu',drawer())
  case 'usage':return usageSheet()
  case 'skills':case 'commands':case 'plugins':return void shortcuts(sheet)
  case 'history':return historySheet()
  case 'review':{
   const issue=liveIssues().find(item=>item.item&&encodeURIComponent(item.key)===reviewKey)
   if(!issue)return f('Request','<p>This request is no longer pending.</p>')
   return void nativeSheet(E(issue.kind),issue)
  }
  case 'voice':return localSpeech()?f('Dictate a message','<p>Your browser turns speech into text on this device. Review your draft before sending.</p>',btn('startVoice','Start dictation','primary')+btn('keyboard','Use keyboard','outline')):keyboardVoice()
  case 'defaultVoice':
   return f('Dictation','<p>Use the chat microphone for on-device dictation when available. You can also use your keyboard microphone. Check the draft before sending.</p>',btn('dismiss','Done','primary'))
  case 'attach':if(L.remoteOnly?.())return f('Files & photos','<p>This connection does not accept attachments from the phone.</p>');return f('Attach',choose('pick:photo','photo','Photo library')+choose('pick:camera','camera','Take a photo')+choose('pick:file','file','Browse files')+'')
  case 'work':return f('Work log',workLog())
  case 'message':return f('Message actions',choose('sheet:work','activity','Open work log'))
  case 'phoneSettings':return void nativeSheet('Phone preferences')
  case 'theme':case 'medium':
   return f(sheet==='theme'?'Theme':'Text size',(sheet==='theme'?['System','Light','Dark']:['Small','Medium','Large']).map(v=>choose('set:'+v,'',v,'',v===state[sheet])).join(''))
  case 'connect':
   return f('Connection','<p>'+(L.store.getState().conn==='open'?'Connected to Retarded Hermes on NUC 1 over Tailscale.':'Not connected.')+'</p>'+rows(L.bots().filter(b=>b.host).map(b=>entry('goto:watch/'+b.name,'computer',E(b.display_name),botOnline(b)?'Online':'Offline')).join('')))
  default:return dismiss()
 }
}

function draft(s){
 if(!L.pinnedId)return toast('Open Retarded Hermes first')
 const key='default/'+L.pinnedId
 state.drafts[key]=(state.drafts[key]?state.drafts[key]+'\n':'')+s
 save();go('chat/'+key,true);$('#input').focus();toEnd()
}
function act(action,el){
 // The remainder is the intact control value, including fleet and session IDs.
 const [name,v]=action.split(/:([\s\S]*)/,2)
 switch(name){
  case 'openShared':{
   const before=location.hash
   if(L.pinnedId){go('chat/default/'+L.pinnedId,!!sheet);break}
   void L.sharedThread().then(row=>{
    if(location.hash!==before)return
    if(!row)return toast('Shared conversation unavailable')
    L.pinnedId=row.thread
    go('chat/default/'+row.thread,!!sheet)
   }).catch(()=>{if(location.hash===before)toast('Shared conversation unavailable')})
   break
  }
  case 'goto':go(v,!!sheet);break
  case 'sheet':if(v==='voice')openVoice();else show(v);break
  case 'startVoice':startVoice();break
  case 'stopVoice':stopVoice();break
  case 'dismiss':dismiss();break
  case 'draftUsage':draftShortcut('/usage',true);break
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
  case 'set':
   if(sheet==='theme')L.store.actions.setTheme(v.toLowerCase())
   if(sheet==='medium')L.store.actions.setLook({text:v.toLowerCase()})
   state[sheet]=v;save();syncSettings();dismiss();break
  case 'keyboard':dismiss();$('#input')?.focus();break
  case 'reloadModel':if(sheet==='model')void modelSheet();break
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
    if(playing){speechSynthesis.cancel();playing=false;return}
    const u=new SpeechSynthesisUtterance(body.innerText)
    const prior=el.innerHTML
    const label=el.getAttribute('aria-label')
    playing=true;el.innerHTML=ic('pause')+(label?'':'Stop')
    if(label)el.setAttribute('aria-label','Stop listening')
    u.onend=u.onerror=e=>{
     playing=false;el.innerHTML=prior
     if(label)el.setAttribute('aria-label',label)
     if(e.type==='error'&&e.error!=='interrupted')toast('Voice is unavailable on this device')
    }
    speechSynthesis.speak(u)
   }else toast('Voice is unavailable on this device')
   break
  }
  case 'message':show('message');break
  case 'pick':{
   const input=$('#upload');input.value='';input.accept=v==='file'?'':'image/*'
   if(v==='camera')input.setAttribute('capture','environment');else input.removeAttribute('capture')
   input.click();break
  }
  case 'remove':file=null;render();break
  case 'latest':toEnd();break
  case 'failure':{
   const step=dlg.querySelector('details[data-fail="true"]')
   if(step){step.open=true;step.scrollIntoView({block:'center'})}
   break
  }
  case 'relay':{const h=L.hermes();draft('Can you check the connection to '+L.name(id)+'?');break}
  case 'send':send();break
  case 'retry':
   el.disabled=true;el.innerHTML='<span class="spin"></span> Connecting…'
   void L.store.actions.reloadBots().then(()=>{render();toast(botOnline(L.bots().find(b=>b.name===id)||{status:'offline',host:true})?L.name(id)+' is online':'Still offline')}).catch(()=>{render();toast('Could not check the connection')})
   break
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
  case 'ask':reviewKey=v;show('review');break
 }
}
document.addEventListener('click',e=>{
 const b=e.target.closest('[data-act]')
 if(b?.dataset.act==='startVoice'&&!e.isTrusted)return
 if(b){e.preventDefault();act(b.dataset.act,b)}
 else if(e.target===dlg)dismiss()
})
document.addEventListener('input',e=>{
 const field=e.target
 if(field.id==='input'){state.drafts[chatKey]=field.value;save();fit();if(following)toEnd()}
 if(field.id==='search'){q=field.value.trim();$('#results').innerHTML=homeList()}
})
document.addEventListener('change',e=>{
 const {id,value,files}=e.target
 if(id==='upload'&&files?.length&&e.target.dataset.profile){const f=files[0];const r=new FileReader();r.onload=()=>{profileDraft[window.__pf||id]={...(profileDraft[window.__pf||id]||{}),avatar:String(r.result)};toast('Picture selected. Save to apply.')};r.readAsDataURL(f);e.target.dataset.profile=''}
 else if(id==='upload'&&files?.length&&base==='chat'){file=files[0];fileName=files[0].name;dismiss()}
})
document.addEventListener('submit',e=>{e.preventDefault();if(base==='chat'&&e.target.matches('form.compose'))send()})
dlg.addEventListener('cancel',e=>{e.preventDefault();dismiss()})
let touchY
dlg.addEventListener('touchstart',e=>{touchY=e.target.closest('.sheetHead')||e.target.classList.contains('sheet')?e.touches[0].clientY:null},{passive:true})
dlg.addEventListener('touchend',e=>{if(touchY!=null&&e.changedTouches[0].clientY-touchY>60)dismiss();touchY=null},{passive:true})
window.roseRender=()=>{
 const active=document.activeElement
 // Typing should not hide a streamed reply. Leave the input, selection and
 // software keyboard alone while updating only the conversation.
 if(active?.id==='input'&&base==='chat'&&!sheet){
  const stream=$('.stream')
  if(!stream)return
  const pos=stream.scrollTop
  stream.innerHTML=transcript()
  if(following)toEnd()
  else {stream.scrollTop=pos;checkFollow()}
  return
 }
 if(['quickSearch','search','pfName','pfDesc','pfTitle'].includes(active?.id))return
 render()
}
window.addEventListener('hashchange',render)
matchMedia('(prefers-color-scheme:light)').addEventListener('change',syncSettings)
syncSettings();viewport();render()
document.fonts.ready.then(()=>{fit();if(following)toEnd()})
