// A full-screen sky with an inclined, moving accretion disk.
const vertex = '#version 300 es\nvoid main(){vec2 p=vec2((gl_VertexID<<1)&2,gl_VertexID&2);gl_Position=vec4(p*2.-1.,0.,1.);}';
const fragment = `#version 300 es
precision highp float;
uniform vec2 size;
uniform float clockTime;
out vec4 frag;
float hash(vec2 p) {
  vec3 q=fract(vec3(p.xyx)*vec3(.1031,.1030,.0973));
  q+=dot(q,q.yzx+33.33);
  return fract((q.x+q.y)*q.z);
}
float noise2(vec2 p) {
  vec2 i=floor(p), f=fract(p);
  f=f*f*(3.-2.*f);
  return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+1.),f.x),f.y);
}
// A moving cloud torus, a foreground current and a second, faint lensed image.
mat2 spin(float angle){
  float c=cos(angle),s=sin(angle);
  return mat2(c,s,-s,c);
}
float mist(vec2 q){
  float v=0.;
  mat2 rot=mat2(1.64,1.26,-1.26,1.64);
  float gain=.51;
  for(int i=0;i<6;i++){
    v+=gain*noise2(q);
    q=rot*q+vec2(1.33,5.79);
    gain*=.51;
  }
  return v;
}
float filament(float x,float width){
  return exp(-abs(x)/width);
}
uniform sampler2D plate;
vec3 skyAt(vec2 uv){
  return texture(plate,(vec2(442.,820.)+uv*vec2(116.,-116.))/vec2(899.,1750.)).rgb;
}
// Two counter-rotating cloud bands follow the foreground gas into the horizon.
vec3 weather(vec2 p,vec3 sky,float phase){
  float radius=length(p);
  vec2 path=spin(.41+.066*sin(phase+p.y*.7))*p;
  path.x+=.62*sin(path.y*.83-phase);
  path.y+=.32*cos(.86*path.x+phase);
  vec2 cycle=vec2(cos(phase),sin(phase));
  float broad=mist(path*vec2(.45,.85)+cycle*.48);
  float fingers=mist(path*vec2(.75,2.1)+broad*2.5+cycle.yx*.72);
  float fine=mist(path*vec2(1.6,5.0)+fingers*2.75+cycle*.93);
  float density=smoothstep(.29,.85,.52*broad+.33*fingers+.15*fine);
  float ridge=filament(fingers+.22*(fine-.5)-.58,.044);
  float brightness=(.037+.14*density)*density+ridge*.13*density+.085*max(0.,fine-.58);
  float pulse=.76+.23*sin(1.3*path.y-2.*phase+3.*broad);
  float veil=smoothstep(1.62,2.9,radius);
  // Streaks are short-lived knots along the plasma currents.
  vec2 advected=p+.21*cycle+.085*vec2(sin(phase*2.+p.y),cos(phase*2.+p.x));
  vec2 cell=floor(advected*4.);
  float seed=hash(cell);
  vec2 d=fract(advected*4.)-.16-.68*vec2(hash(cell+15.),hash(cell-3.));
  float dust=exp(-length(d)*17.)*smoothstep(.68,.99,seed);
  float flutter=.59+.41*cos(phase*2.+seed*24.);
  return sky+veil*(brightness*pulse+flutter*dust*.66)*vec3(.97,.95,1.);
}

// A periodic velocity field carries the highlights around the photon ring.
// The far stars scintillate independently; the original sky stays fixed.
vec3 night(vec2 p,float t) {
  const float tau=6.28318530718;
  float phase=tau*fract(t/8.);
  vec3 base=skyAt(p);
  float r=length(p);
  float energy=dot(base,vec3(.2126,.7152,.0722));
  float glint=sin(phase*2.+19.*p.x+7.*p.y)*sin(phase*3.-5.*p.y);
  vec3 sky=base+base*(1.-base)*glint*.68*smoothstep(.045,.28,energy);
  if(r>1.65) sky=weather(p,sky,phase);
  if(r>2.66) return sky;
  float a=atan(p.y,p.x+.00001);
  float belt=smoothstep(.91,1.17,r)*(1.-smoothstep(1.92,2.38,r));
  float omega=phase+.22*sin(phase+r*2.);
  vec2 flow=spin(log(max(.75,r))*2.12-omega)*p;
  float gas=mist(flow*3.21);
  float thread=mist(flow*7.3+gas*1.47);
  // Keep the silhouette stable while individual wisps travel tangentially.
  float twist=.125*sin(phase-r+.87)+.11*sin(2.*a-2.*phase+r*3.8)+.057*(gas-.5);
  vec2 v=spin(twist*belt)*p*(1.+belt*(thread-.5)*.052);
  vec3 color=skyAt(v);
  float lum=dot(color,vec3(.2126,.7152,.0722));
  vec2 edge=spin(-.43)*p;
  vec2 orbit=vec2(edge.x,(edge.y+.33)/.52);
  float arc=filament(length(orbit)-1.08,.22)*(1.-smoothstep(-.15,.05,edge.y));
  float beam=sin(4.*atan(orbit.y,orbit.x+.00001)-3.*phase);
  float caustic=filament(r-2.22,.074)*(.5+.5*sin(3.*a-phase));
  float highlights=(gas-.5)*1.61+(thread-.5)*.77+.24*sin(4.*a-3.*phase);
  float hot=exp(-length((p-vec2(.91,-.14))*vec2(3.,4.)));
  float small=exp(-length((p-vec2(-.41,-.4))*vec2(8.,10.)));
  float shine=.17*hot*sin(phase*2.)+.26*small*sin(3.*phase-.6);
  float moving=lum*(1.-lum)*(highlights*belt+.78*arc*beam+.69*caustic);
  // A sparse stream of point lights orbiting in the inclined disk.
  float dust=0.;
  if(r>.78 && r<2.18){
    vec2 st=spin(-phase)*p;
    vec2 cell=floor(st*9.);
    vec2 d=fract(st*9.)-.16-.68*vec2(hash(cell+17.),hash(cell-21.));
    dust=.47*exp(-length(d)*12.)*smoothstep(.57,1.,hash(cell))*belt;
  }
  vec3 coreLight=clamp(color+moving+shine+dust,0.,1.);
  return mix(coreLight,sky,smoothstep(1.92,2.65,r));
}
// Project a wide disk across the original shadow. Only the near half passes
// in front of the black hole. The back half disappears behind its silhouette.
vec3 disk(vec2 p,vec3 sky,float t) {
  vec2 q=spin(-.43)*p;
  if(abs(q.x)>3.42 || abs(q.y)>.86) return sky;
  float phase=6.28318530718*fract(t/8.);
  float y=q.y-.078+.025*sin(1.8*q.x);
  vec2 orbit=vec2(q.x,y/.205);
  float r=length(orbit);
  float nearSide=1.-smoothstep(-.05,.05,y);
  float visible=mix(.22*smoothstep(.98,1.52,length(p)),1.,nearSide);
  float a=atan(orbit.y,orbit.x+.00001);
  vec2 flow=spin(-phase+2.35*log(max(1.,r)))*orbit;
  float gas=mist(flow*2.45);
  float band=r+.22*(gas-.5)+.053*sin(4.*a-2.*phase+r*3.);
  float knots=mist(vec2(band*12.,sin(a-phase)*8.2+gas*3.));
  float stria=mist(vec2(band*47.,cos(a-phase)*3.+knots));
  float density=smoothstep(.92,1.27,band)*(1.-smoothstep(1.45,3.39,band));
  float inner=filament(band-1.19,.084);
  float outer=filament(band-2.16,.054)+.53*filament(band-2.62,.043);
  float lanes=.01+.81*knots+.43*stria+.13*sin(41.*band+knots*8.);
  float heat=(.57+.23*cos(a)+.35*gas)*visible;
  float glow=filament(y+.29,.19)*(1.-smoothstep(.63,2.9,abs(q.x)));
  float light=heat*(density*lanes+.52*inner+.27*outer+.63*glow);
  light*=1.-smoothstep(1.86,3.39,abs(q.x));
  vec3 silver=vec3(.98,.965,1.);
  return sky+(1.-sky)*silver*(1.-exp(-1.67*max(light,0.)));
}
void main(){
  float aspect=(size.x/size.y)/(899./1750.);
  vec2 uv=.5+(gl_FragCoord.xy/size-.5)*vec2(min(1.,aspect),-min(1.,1./aspect));
  vec2 scene=(uv*vec2(899.,1750.)-vec2(442.,820.))/vec2(116.,-116.);
  vec3 sky=clockTime<0. ? skyAt(scene) : night(scene,clockTime);
  frag=vec4(disk(scene,sky,max(clockTime,0.)),1.);
}`;

export function attachHorizon(host: HTMLElement, source?: string) {
  const canvas = document.createElement("canvas");
  canvas.className = "horizon";
  canvas.setAttribute("aria-hidden", "true");
  host.querySelector("#sky")?.after(canvas);
  const reduce = matchMedia("(prefers-reduced-motion: reduce)");
  const gl = canvas.getContext("webgl2", { alpha:true, antialias:false, depth:false, powerPreference:"low-power" });
  if (!gl) { canvas.remove(); return; }
  const program = gl.createProgram();
  if (!program) { canvas.remove(); return; }
  for (const [kind, source] of [[gl.VERTEX_SHADER,vertex],[gl.FRAGMENT_SHADER,fragment]] as const) {
    const shader=gl.createShader(kind);
    if (!shader) { canvas.remove(); return; }
    gl.shaderSource(shader,source);
    gl.compileShader(shader);
    if(!gl.getShaderParameter(shader,gl.COMPILE_STATUS)){console.warn(gl.getShaderInfoLog(shader));gl.deleteShader(shader);gl.deleteProgram(program);canvas.remove();return;}
    gl.attachShader(program,shader);
    gl.deleteShader(shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program,gl.LINK_STATUS)) {
    console.warn("Horizon unavailable",gl.getProgramInfoLog(program));
    gl.deleteProgram(program);
    canvas.remove();
    return;
  }
  let ready=false;
  const texture=gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D,texture);
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
  gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,1,1,0,gl.RGBA,gl.UNSIGNED_BYTE,new Uint8Array([0,0,0,255]));
  if (source) {
    const plate=new Image();
    plate.onload=()=>{
      const panoramic=plate.naturalWidth===899 && plate.naturalHeight===1750;
      if(!canvas.isConnected || !panoramic)return;
      gl.useProgram(program);
      gl.bindTexture(gl.TEXTURE_2D,texture);
      gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,plate);
      ready=true;

      host.classList.toggle("full-sky",panoramic);
      host.classList.add("reference-sky");
      elapsed=last=0;
      update();
    };
    plate.src=source;
  }
  const size=gl.getUniformLocation(program,"size");
  const time=gl.getUniformLocation(program,"clockTime");
  let timer=0, frame=0, elapsed=0, last=0;
  function update(){
    clearTimeout(timer);
    cancelAnimationFrame(frame);
    if (!ready || document.hidden || !canvas.clientWidth || !host.classList.contains("direct") || gl!.isContextLost()) {
      last=0;
      return;
    }
    const width=Math.min(640,Math.round(canvas.clientWidth*Math.min(devicePixelRatio,2)));
    const height=host.classList.contains("full-sky") ? Math.round(width*canvas.clientHeight/canvas.clientWidth) : Math.round(width*.68);
    if(canvas.width!==width || canvas.height!==height){
      canvas.width=width;
      canvas.height=height;
      gl!.viewport(0,0,width,height);
    }
    const now=performance.now();
    const moving=!reduce.matches && !document.body.classList.contains("paused");
    if(last && moving) elapsed+=Math.min(100,now-last)*.001;
    last=now;
    gl!.useProgram(program);
    gl!.uniform2f(size,width,height);
    gl!.uniform1f(time,moving ? elapsed%8 : -1);
    gl!.drawArrays(gl!.TRIANGLES,0,3);
    if(moving) timer=window.setTimeout(()=>{ frame=requestAnimationFrame(update); },38);
  }
  const watch=new MutationObserver(update);
  for(const el of [host,document.documentElement,document.body]) watch.observe(el,{attributes:true,attributeFilter:["class"]});
  new ResizeObserver(update).observe(host);
  document.addEventListener("visibilitychange",update);
  reduce.addEventListener("change",update);
  canvas.addEventListener("webglcontextlost",()=>{clearTimeout(timer);cancelAnimationFrame(frame);canvas.remove();host.classList.remove("reference-sky","full-sky")});
  update();
}
