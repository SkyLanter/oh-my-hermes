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
uniform sampler2D plate;
vec3 skyAt(vec2 uv){
  // Five-tap Catmull-Rom. Combine the two central weights in a hardware
  // linear sample. Drop and renormalize the tiny corner weights, then bound
  // overshoot around high-contrast stars and the edge of the shadow.
  vec2 p=vec2(442.,820.)+uv*vec2(116.,-116.)-.5;
  vec2 f=fract(p), i=floor(p)+.5;
  vec2 left=-.5*f*(1.-f)*(1.-f), right=-.5*(1.-f)*f*f;
  vec2 c=1.-left-right;
  vec2 inner=f*(.5+f*(2.-1.5*f));
  vec2 texel=1./vec2(899.,1750.);
  vec2 mid=(i+inner/c)*texel;
  vec2 lo=(i-1.)*texel, hi=(i+2.)*texel;
  vec3 base=texture(plate,mid).rgb;
  vec3 sides=texture(plate,vec2(lo.x,mid.y)).rgb*left.x*c.y
            +texture(plate,vec2(hi.x,mid.y)).rgb*right.x*c.y
            +texture(plate,vec2(mid.x,lo.y)).rgb*left.y*c.x
            +texture(plate,vec2(mid.x,hi.y)).rgb*right.y*c.x;
  vec3 sharp=(base*c.x*c.y+sides)/(1.-(1.-c.x)*(1.-c.y));
  return clamp(base+clamp(sharp-base,-.045,.045),0.,1.);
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
  float r=length(p);
  vec3 sky=vec3(0.);
  if(r>1.92){
    vec3 base=skyAt(p);
    float energy=dot(base,vec3(.2126,.7152,.0722));
    float glint=sin(phase*2.+19.*p.x+7.*p.y)*sin(phase*3.-5.*p.y);
    sky=mix(base,weather(p,base+base*(1.-base)*glint*.68*smoothstep(.045,.28,energy),phase),activity);
    if(r>=2.65) return sky;
  }
  float a=atan(p.y,p.x+.00001);
  float belt=smoothstep(.91,1.17,r)*(1.-smoothstep(1.92,2.38,r));
  // No mist or twist outside the ring. Keep the silhouette fixed.
  vec2 v=p;
  float highlights=0.;
  if(belt>0.){
    float omega=phase+.22*sin(phase+r*2.);
    vec2 flow=spin(log(r)*2.12-omega)*p;
    float gas=mist(flow*3.21);
    float thread=mist(flow*7.3+gas*1.47);
    float twist=.125*sin(phase-r+.87)+.11*sin(2.*a-2.*phase+r*3.8)+.057*(gas-.5);
    v=spin(twist*belt*activity)*p*(1.+activity*belt*(thread-.5)*.052);
    highlights=(gas-.5)*1.61+(thread-.5)*.77+.24*sin(4.*a-3.*phase);
    if(!simple) highlights+=.10*(noise2(flow*105.+thread*5.)-.5);
  }
  vec3 color=skyAt(v);
  float lum=dot(color,vec3(.2126,.7152,.0722));
  vec2 edge=spin(-.43)*p;
  vec2 orbit=vec2(edge.x,(edge.y+.33)/.52);
  float arc=filament(length(orbit)-1.08,.22)*(1.-smoothstep(-.15,.05,edge.y));
  float beam=sin(4.*atan(orbit.y,orbit.x+.00001)-3.*phase);
  float caustic=filament(r-2.22,.074)*(.5+.5*sin(3.*a-phase));
  float hot=exp(-length((p-vec2(.91,-.14))*vec2(3.,4.)));
  float small=exp(-length((p-vec2(-.41,-.4))*vec2(8.,10.)));
  float shine=.17*hot*sin(phase*2.)+.26*small*sin(3.*phase-.6);
  float moving=lum*(1.-lum)*(highlights*belt+.78*arc*beam+.69*caustic);
  // A sparse stream of point lights orbiting in the inclined disk.
  float dust=0.;
  if(r>.91 && r<2.18){
    vec2 st=spin(-phase)*p;
    vec2 cell=floor(st*9.);
    vec2 d=fract(st*9.)-.16-.68*vec2(hash(cell+17.),hash(cell-21.));
    dust=.47*exp(-length(d)*12.)*smoothstep(.57,1.,hash(cell))*belt;
  }
  vec3 coreLight=clamp(color+activity*(moving+shine+dust),0.,1.);
  return mix(coreLight,sky,smoothstep(1.92,2.65,r));
}
void main(){
  if(clockTime < -1.5){ frag=vec4(hash(floor(gl_FragCoord.xy)-512.)); return; }
  float aspect=(size.x/size.y)/(899./1750.);
  vec2 uv=.5+(gl_FragCoord.xy/size-.5)*vec2(min(1.,aspect),-min(1.,1./aspect));
  vec2 scene=(uv*vec2(899.,1750.)-vec2(442.,820.))/vec2(116.,-116.);
  // Match the fallback's transform origin on the shadow.
  scene/=1.72;
  frag=vec4(clockTime<0. || activity==0. ? skyAt(scene) : night(scene,clockTime),1.);
}`;

export function attachHorizon(host: HTMLElement, source?: string) {
  if (!source) return;
  const plate = new Image();
  plate.decoding = "async";
  plate.fetchPriority = "high";
  plate.onload = () => {
    if (plate.naturalWidth !== 899 || plate.naturalHeight !== 1750) return;
    // Give the chat and the CSS sky a paint before WebGL shader compilation.
    requestAnimationFrame(() => window.setTimeout(() => {
      if (host.isConnected) startHorizon(host, plate);
    }, 0));
  };
  plate.src = source;
}

function startHorizon(host: HTMLElement, plate: HTMLImageElement) {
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
  const texture=gl.createTexture();
  if(!texture){ canvas.remove(); return; }
  gl.bindTexture(gl.TEXTURE_2D,texture);
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
  gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,plate);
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
