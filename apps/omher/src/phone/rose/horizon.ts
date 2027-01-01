import { HorizonPacing, horizonSize } from "./horizonPacing";

const vertex = '#version 300 es\nvoid main(){vec2 p=vec2((gl_VertexID<<1)&2,gl_VertexID&2);gl_Position=vec4(p*2.-1.,0.,1.);}';
const fragment = `#version 300 es
precision highp float;
uniform vec2 size;
uniform float clockTime;
uniform bool simple;
uniform float activity;
out vec4 frag;
float hash(vec2 p) {
  vec3 q=fract(vec3(p.xyx)*vec3(.1031,.1030,.0973));
  q+=dot(q,q.yzx+33.33);
  return fract((q.x+q.y)*q.z);
}
// Cache the same hash lattice once. Hardware bilinear interpolation replaces
// four hash evaluations per octave in every moving cloud and filament.
uniform highp sampler2D lattice;
float noise2(vec2 p) {
  vec2 i=floor(p), f=fract(p);
  f=f*f*(3.-2.*f);
  return textureLod(lattice,(i+f+512.5)/1024.,0.).r;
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
    if(simple && i==3){ v+=gain; break; }
    v+=gain*noise2(q);
    q=rot*q+vec2(1.33,5.79);
    gain*=.51;
  }
  return v;
}
float filament(float x,float width){
  return exp(-abs(x)/width);
}
// Independently composited atmosphere. A fully transparent pixel always
// exposes the native CSS artwork below, even at a reduced effects resolution.
void main(){
  if(clockTime < -1.5){ frag=vec4(hash(floor(gl_FragCoord.xy)-512.)); return; }
  if(clockTime < 0. || activity<=0.){ frag=vec4(0.); return; }
  float ratio=(size.x/size.y)/(853./1844.);
  vec2 uv=.5+(gl_FragCoord.xy/size-.5)*vec2(min(1.,ratio),-min(1.,1./ratio));
  vec2 p=(uv*vec2(853.,1844.)-vec2(418.,864.))/vec2(211.,-211.);
  float r=length(p);
  float phase=6.28318530718*fract(clockTime/8.);
  float a=atan(p.y,p.x+.00001);
  float belt=smoothstep(.90,1.07,r)*(1.-smoothstep(1.29,1.94,r));
  float signal=0.;
  // A sparse layer of sub-pixel glints follows the same eight-second orbit.
  // Scale the footprint to a single physical pixel at the current resolution.
  if(!simple && r>1.08){
    vec2 st=p*21.;
    float seed=hash(floor(st));
    vec2 d=fract(st)-.14-.72*vec2(hash(floor(st)+1.),hash(floor(st)-2.));
    float pixels=length(d)*max(size.y/1844.,size.x/853.)*211./21.;
    float wink=.55+.45*sin(phase*2.+seed*31.);
    signal+=.27*exp(-pixels*pixels*1.4)*smoothstep(.965,1.,seed)*wink;
  }
  if(belt>.001){
    vec2 flow=spin(2.12*log(r)-phase-.22*sin(phase+2.*r))*p;
    float gas=mist(flow*3.21);
    float thread=mist(flow*7.3+gas*1.47);
    float wisp=filament(thread+.16*gas-.60,.018);
    signal+=belt*(.13*(gas-.53)+.11*(thread-.5)+.08*wisp+.02*sin(4.*a-3.*phase));
  }
  float arc=filament(r-2.22,.042);
  signal+=arc*(.012+.04*sin(3.*a-phase));
  vec2 flow=spin(-phase)*p;
  vec2 cell=floor(flow*16.);
  vec2 d=fract(flow*16.)-.19-.62*vec2(hash(cell+3.),hash(cell+14.));
  float sparkle=.55*exp(-length(d)*16.)*smoothstep(.75,.98,hash(cell));
  signal+=sparkle*belt;
  signal+=.16*exp(-length((p-vec2(.93,-.15))*vec2(3.,4.)))*sin(phase*2.);
  signal+=.18*exp(-length((p-vec2(-.38,-.38))*vec2(8.,10.)))*sin(phase*3.-.6);
  if(r>1.5){
    vec2 dust=p*vec2(1.3,2.4)+vec2(sin(phase),cos(phase))*.7;
    signal+=.078*(mist(dust)-.39)*smoothstep(1.5,2.7,r);
  }
  signal*=activity;
  float alpha=clamp(abs(signal)*(signal<0.?1.3:1.),0.,.7);
  frag=vec4(vec3(signal>0.?alpha:0.),alpha);
}`;

export function attachHorizon(host: HTMLElement, source?: string) {
  if (!source) return;
  const plate = new Image();
  plate.decoding = "async";
  plate.fetchPriority = "high";
  const fallback = () => host.classList.add("sky-fallback");
  plate.onerror = fallback;
  plate.onload = () => {
    if (plate.naturalWidth !== 853 || plate.naturalHeight !== 1844) return fallback();
    // Give the chat and the CSS sky a paint before WebGL shader compilation.
    requestAnimationFrame(() => window.setTimeout(() => {
      if (host.isConnected) startHorizon(host);
    }, 0));
  };
  plate.src = source;
}

function startHorizon(host: HTMLElement) {
  const canvas = document.createElement("canvas");
  canvas.className = "horizon";
  canvas.style.visibility="hidden";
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
  const size=gl.getUniformLocation(program,"size");
  const time=gl.getUniformLocation(program,"clockTime");
  const simple=gl.getUniformLocation(program,"simple");
  const activity=gl.getUniformLocation(program,"activity");
  // The plate stays on the CSS layer. Never upload a second copy to WebGL.
  // A single-channel periodic texture (1 MiB). If the device cannot allocate
  // it, retain the already visible CSS sky just as for unavailable WebGL.
  const lattice=gl.createTexture();
  const target=gl.createFramebuffer();
  if(!lattice || !target){ canvas.remove(); return; }
  gl.useProgram(program);
  gl.activeTexture(gl.TEXTURE1);
  gl.bindTexture(gl.TEXTURE_2D,lattice);
  gl.texStorage2D(gl.TEXTURE_2D,1,gl.R8,1024,1024);
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);
  gl.bindFramebuffer(gl.FRAMEBUFFER,target);
  gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.TEXTURE_2D,lattice,0);
  if(gl.checkFramebufferStatus(gl.FRAMEBUFFER)!==gl.FRAMEBUFFER_COMPLETE){
    gl.deleteFramebuffer(target);
    gl.deleteTexture(lattice);
    gl.deleteProgram(program);
    canvas.remove();
    return;
  }
  gl.viewport(0,0,1024,1024);
  gl.uniform1f(time,-2);
  gl.drawArrays(gl.TRIANGLES,0,3);
  gl.bindFramebuffer(gl.FRAMEBUFFER,null);
  gl.deleteFramebuffer(target);
  gl.uniform1i(gl.getUniformLocation(program,"lattice"),1);
  gl.activeTexture(gl.TEXTURE0);
  host.classList.add("full-sky");
  let ready=true;
  const pacing=new HorizonPacing();
  let frame=0, drawing=false, still=false, away=false;
  const dialog=host.querySelector("dialog");
  // An open sheet or keyboard covers most of the sky. Leave its last frame
  // composited, with no GPU work until the conversation is visible again.
  function covered(){
    return dialog?.open || document.activeElement?.id==="input";
  }
  function stop(){
    cancelAnimationFrame(frame);
    frame=0;
    pacing.pause();
  }
  function update(){
    if(!ready || away || document.hidden || !host.classList.contains("direct") || gl!.isContextLost()){
      stop();
      return;
    }
    if(!frame) frame=requestAnimationFrame(draw);
  }
  function draw(now:number){
    frame=0;
    const w=canvas.clientWidth, h=canvas.clientHeight;
    if(!w || !h || away || document.hidden || !host.classList.contains("direct") || gl!.isContextLost()){
      stop();
      return;
    }
    const moving=!reduce.matches && !document.body.classList.contains("paused");
    const hold=covered();
    if(!moving || hold) pacing.pause();
    else frame=requestAnimationFrame(draw);
    const elapsed=moving ? pacing.tick(now) : -1;
    if(hold) pacing.pause();
    if(elapsed===null) return;
    const [width,height]=horizonSize(w,h,devicePixelRatio,moving ? pacing.edge : 1284);
    const resize=canvas.width!==width || canvas.height!==height;
    // A keyboard clips the canvas. A rotation actually resizes it, so even
    // a paused frame needs one redraw to keep the original aspect ratio.
    if(drawing && !resize && ((still && !moving) || (hold && moving && !still))) return;
    if(resize){
      canvas.width=width;
      canvas.height=height;
      gl!.viewport(0,0,width,height);
    }
    drawing=true;
    still=!moving;
    gl!.useProgram(program);
    gl!.uniform2f(size,width,height);
    gl!.uniform1i(simple,pacing.simple ? 1 : 0);
    gl!.uniform1f(activity,pacing.activity);
    gl!.uniform1f(time,elapsed);
    gl!.drawArrays(gl!.TRIANGLES,0,3);
    if(canvas.style.visibility && !gl!.isContextLost()) canvas.style.visibility="";
  }
  const watch=new MutationObserver(update);
  for(const el of [host,document.documentElement,document.body]) watch.observe(el,{attributes:true,attributeFilter:["class"]});
  if(dialog) watch.observe(dialog,{attributes:true,attributeFilter:["open"]});
  new ResizeObserver(update).observe(canvas);
  host.addEventListener("focusin",update);
  host.addEventListener("focusout",update);
  window.addEventListener("pageshow",()=>{away=false;update()});
  window.addEventListener("pagehide",()=>{away=true;stop()});
  document.addEventListener("visibilitychange",update);
  reduce.addEventListener("change",update);
  canvas.addEventListener("webglcontextlost",()=>{ready=false;stop();canvas.remove();host.classList.remove("full-sky")});
  update();
}
