// Each triple is one current transfer. No timers synthesize activity.
const Flow=(()=>{
  function setup(){
    const btn=document.querySelector('#skySwitch')
    let mode=new URLSearchParams(location.search).get('sky')==='iris'?'iris':'rose'
    function choose(){
      document.querySelector('.sky').dataset.sky=mode
      btn.textContent=mode==='rose'?'Rose Tide':'Iris Aurora'
      btn.setAttribute('aria-label','Change sky, currently '+btn.textContent)
    }
    btn.onclick=()=>{mode=mode==='rose'?'iris':'rose';choose()}
    choose()
  }
  function track(attrs,path,x,y,u,v){
    return '<g '+attrs+'><title></title>'+['base','bloom','core','glint'].map(k=>'<path class="'+k+'" d="'+path+'"/>').join('')+
      '<circle cx="'+x+'" cy="'+y+'" r="2.7"/><circle cx="'+u+'" cy="'+v+'" r="2.7"/></g>'
  }
  function signal(a,b,kind,tone,path,long){
    return '<i hidden data-edge="'+a+':'+b+'" class="pulse wire-'+kind+(long?' long':'')+'" style="--wire:var(--'+tone+');offset-path:path(\''+path+'\')"></i>'
  }
  function paint(stage,snap,stale,replay){
    const traffic=new Map()
    for(const [a,b,id] of snap.packets){
      const key=a+':'+b
      if(!traffic.has(key))traffic.set(key,[])
      traffic.get(key).push(id)
    }
    for(const pulse of stage.querySelectorAll('.pulse')){
      const key=pulse.dataset.edge
      const line=stage.querySelector('g[data-edge="'+key+'"]')
      const offline=key.split(':').some(k=>snap.machines[k.split('-')[0]]?.online===false)
      const items=traffic.get(key)||[]
      const count=offline||(stale&&!replay)?0:items.length
      line.classList.toggle('broken',offline)
      line.classList.toggle('sending',count>0)
      line.classList.toggle('still',replay)
      line.style.setProperty('--weight',Math.min(4,1.65+.8*Math.log2(count||1)))
      const title=line.querySelector('title')
      title.textContent=offline?'Offline':stale&&!replay?'Stale feed':count?count+' in flight · '+[...new Set(items)].join(', '):'Idle'
      pulse.hidden=!count||replay
      pulse.dataset.volume=count
      pulse.dataset.jobs=items.join(', ')
      pulse.style.setProperty('--size',Math.min(7,3+count)+'px')
    }
  }
  return {setup,track,signal,paint}
})()
