// Full-screen orbital flow in the phone client. The source is a bundled sky texture.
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
// Look down a widening funnel. Log radius is depth along the funnel wall.
// Its distant wall, inner streams and near wisps travel at different speeds.
vec3 weather(vec2 p,vec3 sky,float phase){
  float r=length(p);
  float z=log(max(1.,r));
  float lens=smoothstep(1.42,3.1,r);
  vec2 offset=.15*vec2(cos(phase+z),sin(phase+z*2.))*lens;
  vec2 ray=normalize(p+offset);
  vec2 moving=spin(z*2.04-phase)*ray;
  vec2 slow=spin(z*1.26-phase)*ray;
  float a=atan(ray.y,ray.x);
  vec2 drift=vec2(cos(phase),sin(phase));
  float contour=mist(1.81*slow+vec2(.94,-.42)*z+.14*drift);
  float farLayer=mist(3.52*moving+2.7*contour+z*.87);
  float logArm=2.*a+4.85*z-phase+1.94*(contour-.5)+1.62*(farLayer-.5);
  float funnel=.5+.5*cos(logArm);
  // Eroded banks, back-lit on the inside, opaque in the foreground.
  vec2 wall=spin(.6*(farLayer-.5))*moving;
  float erosion=mist(wall*6.6+vec2(2.7*contour,2.1*z));
  float swirl=.56*funnel+.2*contour+.24*erosion;
  float dark=smoothstep(.36,.8,swirl);
  float lip=filament(swirl-.695,.063)*(.5+erosion);
  float back=.24*dark*(.4+farLayer)+.18*lip;
  vec2 nearRay=spin(2.97*z-2.*phase+.19*(erosion-.5))*ray;
  float vapor=mist(5.2*nearRay+vec2(2.2*z,-1.46*z)+1.24*farLayer);
  float fine=mist(13.7*nearRay+3.*vapor+2.2*z);
  float vein=.53*vapor+.21*fine+.26*swirl;
  float clouds=smoothstep(.49,.72,vein);
  float silver=filament(vein-.604,.022)*(.14+.78*erosion);
  float depth=mix(.84,.36,clouds);
  float light=back*depth+.15*clouds*(.3+fine)+.18*silver;
  // Keep some distant stars anchored. Small orbiting flecks pass in front.
  vec2 adv=spin(phase-z*.68)*p;
  vec2 cell=floor(adv*3.);
  float seed=hash(cell);
  vec2 d=fract(adv*3.)-.16-.68*vec2(hash(cell+15.),hash(cell-3.));
  float dust=exp(-length(d)*19.)*smoothstep(.65,1.,seed);
  float flutter=.54+.46*cos(phase*2.+seed*24.);
  float veil=smoothstep(1.48,2.76,r);
  return sky*(1.-.38*clouds*veil)+veil*(light+dust*flutter*.83)*vec3(.97,.95,1.);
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
  if(r>1.48) sky=weather(p,sky,phase);
  if(r>2.66) return sky;
  float a=atan(p.y,p.x+.00001);
  float belt=smoothstep(.91,1.17,r)*(1.-smoothstep(1.92,2.38,r));
  float omega=2.*phase+.27*sin(phase+r*2.);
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
  return mix(coreLight,sky,smoothstep(1.66,2.61,r));
}
void main(){
  float aspect=(size.x/size.y)/(899./1750.);
  vec2 uv=.5+(gl_FragCoord.xy/size-.5)*vec2(min(1.,aspect),-min(1.,1./aspect));
  vec2 scene=(uv*vec2(899.,1750.)-vec2(442.,820.))/vec2(116.,-116.);
  frag=vec4(clockTime<0. ? skyAt(scene) : night(scene,clockTime),1.);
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
