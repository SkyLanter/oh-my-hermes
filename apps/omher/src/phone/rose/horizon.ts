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
float flecks(vec2 p,float scale,float seed){
  vec2 q=p*scale+vec2(seed);
  vec2 tile=floor(q);
  float n=hash(tile);
  vec2 ofs=.16+.68*vec2(hash(tile+11.),hash(tile-43.));
  vec2 v=(fract(q)-ofs)/scale;
  float a=length(v);
  float flux=smoothstep(.85,.998,n)*(.72+.28*sin(1.7*clockTime+n*500.+tile.y));
  return flux*(exp(-a*185.)+.18*exp(-a*53.));
}
uniform sampler2D plate;
uniform bool usePlate;
uniform bool fullSky;

// Coordinates of the original 591 x 1280 frame. Only the sky band is visible.
vec3 skyAt(vec2 uv){
  if(fullSky) return texture(plate,(vec2(442.,820.)+uv*vec2(116.,-116.))/vec2(899.,1750.)).rgb;
  vec2 pixel=vec2(295.5,582.5)+uv*vec2(74.,-74.);
  if(pixel.x<0. || pixel.x>590. || pixel.y<416. || pixel.y>748.) return vec3(0.);
  // Outside the lens, continue the starfield before the right-hand overlay.
  if(pixel.y>592. && pixel.x>515.)pixel.x=591.-pixel.x;
  return texture(plate,pixel/vec2(591.,1280.)).rgb;
}
vec3 photograph(vec2 p,float t){
  float r=length(p);
  if(r>2.68) return skyAt(p);
  vec2 unit=p/max(.001,r);
  float angle=atan(p.y,p.x+.00001);
  // Gas circulates at different speeds. The silhouette and diagonal remain anchored.
  float orbit=t*.48;
  float velocity=orbit/pow(max(1.,r),1.5);
  vec2 gas=spin(-velocity+log(max(.7,r))*1.17)*p;
  float phase=sin(orbit*.9);
  float turbulence=mist(gas*4.8+vec2(t*.055,1.7));
  float mass=mist(gas*2.57+vec2(2.1,-t*.1));
  float pulse=mist(spin(-t*.23)*p*12.1+mass*2.2);
  float belt=smoothstep(.95,1.13,r)*(1.-smoothstep(1.82,2.28,r));
  float curl=(.119*phase+.036*sin(t*.84+3.*r))*belt;
  vec2 coords=spin(curl)*p+unit*(turbulence-.51)*.074*belt;
  float onset=smoothstep(0.,.83,t);
  vec3 image=skyAt(mix(p,coords,onset));
  // Integrate light around the tilted orbit. A front arc eclipses the far side.
  vec2 q=spin(-.42)*p;
  float depth=(q.y+.32)/.57;
  float radius=length(vec2(q.x,depth));
  float theta=atan(depth,q.x+.00001);
  float stream=filament(radius-1.06,.14)*(1.-smoothstep(-.09,.1,q.y));
  float wave=mist(spin(-t*.65)*vec2(cos(theta),sin(theta))*4.+radius*5.);
  float brightness=dot(image,vec3(.2126,.7152,.0722));
  float bright=brightness*(1.-brightness);
  float drift=1.22*(turbulence-.50)+.72*(pulse-.5)+.81*(mass-.51);
  float motion=belt*drift+.95*(wave-.5)*stream;
  float inside=1.-smoothstep(.90,1.04,r);
  float mirror=filament(r-2.19,.05)*sin(4.*angle-1.31*t);
  float sparks=flecks(gas,6.2,11.)*belt+flecks(spin(t*.076)*p,8.6,7.)*inside;
  float hot=exp(-length((p-vec2(.94,-.11))*vec2(3.,4.)));
  float glow=.06*hot*sin(t*2.18)+.025*mirror;
  return clamp(image+onset*(bright*motion+.31*sparks+glow),0.,1.);
}
void main(){
  vec2 p=(gl_FragCoord.xy-.5*size)*7.8/size.x;
  if(fullSky){
    float aspect=(size.x/size.y)/(899./1750.);
    vec2 uv=.5+(gl_FragCoord.xy/size-.5)*vec2(min(1.,aspect),-min(1.,1./aspect));
    vec2 scene=(uv*vec2(899.,1750.)-vec2(442.,820.))/vec2(116.,-116.);
    frag=vec4(photograph(scene,clockTime),1.);
    return;
  }
  if(usePlate){frag=vec4(photograph(p*(591.0/(7.8*74.0)),clockTime),1.);return;}
  float r=length(p);
  float t=clockTime;
  float fade=(1.-smoothstep(2.35,3.84,abs(p.x)))*(1.-smoothstep(1.78,2.62,abs(p.y)));
  if(fade<.001){frag=vec4(0.);return;}
  vec2 q=spin(-.39)*p;
  float x=q.x,y=q.y;
  vec2 dir=q/max(r,.0001);
  // Differential angular speed shears the inner clouds past the slower outer filaments.
  float shear=.82*sin(.24*t)*pow(1.33/max(r,.89),1.35);
  vec2 flow=spin(.96*log(max(.74,r))-.26*t-shear)*q;
  vec2 slow=spin(-.085*t)*q;
  float a=mist(flow*2.21+vec2(t*.047,4.7));
  float b=mist(slow*3.27+vec2(10.,t*.085)+1.56*a);
  vec2 ripple=flow*vec2(6.,7.)+vec2(3.8*a,-3.6*b);
  float detail=mist(ripple);
  float grain=mist(ripple*3.9+2.3*b);
  float ridges=abs((a-.50)*.82+(b-.50)*.91+(detail-.5)*.55+.16*(grain-.5));
  float w=r-1.+.28*(a-.47)+.18*(b-.51)+.12*(detail-.5);
  float mask=smoothstep(.97,1.014,r);
  float body=filament(w-.35,.37);
  float billows=pow(clamp(.15+.61*b+.63*detail-.24*a,0.,1.),3.);
  float threads=filament(ridges,.036)*(.35+grain);
  float cloud=body*(.096+.9*billows+.32*threads)*(.69+.36*dir.y);
  float rim=filament(w-.095,.077)*(.13+.62*detail+.16*grain);
  float wisps=filament(w-.56,.14)*(.08+.4*threads)*(.2+.82*b);
  float halo=filament(r-1.011,.022)*(.11+.34*grain);
  float caustic=filament(r-2.31+.12*(detail-.5),.041)*smoothstep(.49,.78,b);
  caustic+=filament(r-2.42+.18*(a-.5),.016)*smoothstep(.47,.72,detail)*.33;
  float lensed=filament(w-1.03,.145)*(.09+.37*threads)*(.45+dir.x*.22);
  float light=mask*(cloud+rim+wisps+halo+lensed+.47*caustic);
  // The bright near-side ribbon crosses the lower edge of the shadow.
  float center=y+.846-.083*x*x;
  vec2 current=vec2(x*.92-t*.41,center*6.);
  float vapor=mist(current+1.4*a);
  float d=center+.15*(vapor-.53)+.10*(detail-.45);
  float strands=mist(vec2(1.72*x-.84*t,36.*d)+vapor);
  float crest=filament(d,.092)*(.42+1.1*strands);
  float diffuse=filament(center,.31)*(.11+.7*vapor*vapor);
  float offset=(x-.92-.12*sin(t*.85))/.53;
  float hot=exp(-offset*offset);
  float stream=(crest+diffuse)*(.34+.42*a+1.88*hot);
  stream*=1.-smoothstep(1.11,2.53,abs(x));
  light+=stream;
  vec2 knot=vec2(x-.79-.10*sin(t*.85),y+.69+.038*sin(t*.93));
  light+=.9*exp(-length(knot*vec2(2.,4.)));
  vec2 pearl=vec2(x+.50+.13*cos(.47*t),y+.27+.075*sin(.47*t));
  light+=.7*exp(-length(pearl*vec2(4.,7.)))+.79*exp(-length(pearl)*21.);
  light+=.14*filament(pearl.y,.025)*exp(-abs(pearl.x)*4.);
  vec2 sky=spin(.031*t+.33/(r+.23))*p;
  float stars=flecks(sky,6.1,8.)+.74*flecks(sky,12.,52.)+.35*flecks(sky,21.,-12.);
  light+=stars*(.31+1.16*mask)*(.38+body);
  light+=.16*billows*filament(r-1.81,.69);
  float value=1.-exp(-light*1.22);
  float alpha=fade*max(1.-smoothstep(1.24,2.17,r),min(1.,light*2.4));
  frag=vec4(vec3(value*.96*fade),alpha);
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
      if(!canvas.isConnected || (!panoramic && (plate.naturalWidth!==591 || plate.naturalHeight!==1280)))return;
      gl.useProgram(program);
      gl.bindTexture(gl.TEXTURE_2D,texture);
      gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,plate);
      gl.uniform1i(gl.getUniformLocation(program,"usePlate"),1);
      gl.uniform1i(gl.getUniformLocation(program,"fullSky"),panoramic ? 1 : 0);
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
    if (document.hidden || !canvas.clientWidth || !host.classList.contains("direct") || gl!.isContextLost()) {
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
    gl!.uniform1f(time,elapsed);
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
