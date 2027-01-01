// An analytic, inclined accretion disk with two lensed images above and below
// the shadow. Draw only the center of the screen. No device data or textures.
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
float bands(float R, float az) {
  float a=az+3.7*R-clockTime*1.08/pow(max(1.,R),1.5);
  vec2 ring=vec2(cos(a),sin(a));
  float v=noise2(ring*2.3+R*5.1);
  float w=noise2(ring*4.2+R*21.+v*.52);
  float f=noise2(ring*8.6+R*52.+w*.71);
  return .14+.92*pow(.52*v+.3*w+.18*f,2.)+.4*f;
}
void main(){
  vec2 p=(gl_FragCoord.xy-.5*size)*7.0/size.x;
  p=mat2(.985,-.173,.173,.985)*p;
  float x=p.x, y=p.y, r=length(p);
  float edge=max(.006,7./size.x);
  float u=atan(y,x+.00001);
  float side=x/max(r,.001);
  float phase=clockTime*.34;
  float inc=.154+.009*sin(phase);
  // Direct image, bent toward the observer on the near side.
  float z=(y+.23/(.7+x*x))/inc;
  float R=length(vec2(x,z));
  float lit=1.-.48*clamp(x/max(R,.01),-1.,1.);
  float h=R-1.22;
  float disk=smoothstep(-.09,.24,h)*exp(-max(0.,h)*.89)*bands(R,atan(z,x+.00001))*lit;
  disk*=smoothstep(.88,1.13,r)+.94*(1.-smoothstep(-.42,-.26,y))*(1.-smoothstep(.88,1.13,r));
  float spread=abs(y+.18/(.6+x*x));
  float glow=exp(-spread*3.6-abs(x)*.55)*(.16+.09*sin(phase));
  float up=smoothstep(-.07,.2,y);
  float arc=(r-1.018)/(mix(.43,1.,up)*(.30+.70*abs(sin(u))));
  float ra=1.26+2.9*max(0.,arc);
  float swirl=bands(ra,u+1.4);
  float bend=smoothstep(-.018,.045,arc)*exp(-max(0.,arc)*4.35)*swirl;
  bend*=mix(.43,1.,up)*(1.-side*.53);
  float ring=exp(-abs(r-1.)/(edge*1.1))*.48+exp(-abs(r-1.)*25.)*.16;
  float ember=(bend*1.85+ring)*(.9+.1*cos(u*3.+phase));
  float sky=(glow+.11*exp(-abs(r-1.08)*3.2))*smoothstep(.96,1.05,r);
  float intensity=1.-exp(-(disk*1.95+ember+sky));
  float vignette=(1.-smoothstep(2.4,3.45,abs(x)))*(1.-smoothstep(1.63,2.23,abs(y)));
  float shadow=1.-smoothstep(.98,1.1,r);
  float alpha=max(shadow,min(1.,intensity*3.1))*vignette;
  frag=vec4(vec3(intensity*vignette*.88),alpha);
}`;

export function attachHorizon(host: HTMLElement) {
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
  let timer=0, frame=0, elapsed=0, last=0;
  function update(){
    clearTimeout(timer);
    cancelAnimationFrame(frame);
    if (document.hidden || !canvas.clientWidth || !host.classList.contains("direct") || gl!.isContextLost()) {
      last=0;
      return;
    }
    const width=Math.min(720,Math.round(canvas.clientWidth*Math.min(devicePixelRatio,2)));
    const height=Math.round(width*.68);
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
    gl!.uniform1f(time,elapsed);
    gl!.drawArrays(gl!.TRIANGLES,0,3);
    if(moving) timer=window.setTimeout(()=>{ frame=requestAnimationFrame(update); },38);
  }
  const watch=new MutationObserver(update);
  for(const el of [host,document.documentElement,document.body]) watch.observe(el,{attributes:true,attributeFilter:["class"]});
  new ResizeObserver(update).observe(host);
  document.addEventListener("visibilitychange",update);
  reduce.addEventListener("change",update);
  canvas.addEventListener("webglcontextlost",()=>{clearTimeout(timer);cancelAnimationFrame(frame);canvas.remove()});
  update();
}
