/**
 * The rabbit of the preview: the companion's own model
 * (`crates/cortx-cursor/src/bunny.hlsl`), in GLSL. Change both together.
 */

/** Fur, patches, scarf. The same list, in the same order, as the companion's `COATS`. */
export const COATS = [
  { id: 'caramel', colors: ['#f8ead6', '#c98a55', '#ffd02e'] },
  { id: 'snow', colors: ['#fbf8f4', '#e9dcd2', '#e8452c'] },
  { id: 'midnight', colors: ['#4b4a5e', '#2c2b3b', '#ffd02e'] },
  { id: 'strawberry', colors: ['#ffe0df', '#f08d98', '#fff4d6'] },
  { id: 'lilac', colors: ['#ece4ff', '#a793e0', '#ffd02e'] },
  { id: 'mint', colors: ['#e6f7ea', '#7cc7a4', '#ff8a5c'] },
] as const;

const FRAGMENT = `precision highp float;
varying vec2 uv;uniform float yaw,roll,blink,slp,happy,step_,hyaw,hpit,outl;uniform vec2 sq;uniform vec3 earL,earR,coat,patchc,scarf;uniform float px,view;
mat2 R(float a){float c=cos(a),s=sin(a);return mat2(c,-s,s,c);}
float el(vec3 p,vec3 r){float k=length(p/r);return k<.001?-min(r.x,min(r.y,r.z)):k*(k-1.)/length(p/(r*r));}
float cap(vec3 p,vec3 a,vec3 b,float r1,float r2){vec3 q=p-a,d=b-a;float h=clamp(dot(q,d)/dot(d,d),0.,1.);return length(q-d*h)-mix(r1,r2,h);}
float sm(float a,float b,float k){float h=max(k-abs(a-b),0.)/k;return min(a,b)-h*h*k*.25;}
vec3 HC(){return mix(vec3(0,.34,.12),vec3(0,-.42,.42),slp);}
vec3 toH(vec3 p){p-=HC();p.xz*=R(hyaw);p.yz*=R(hpit);return p;}
float ear(vec3 h,float s,vec3 o){float f=step(0.,s);vec3 a=vec3(.17*s,.36,-.04),b=vec3(.25*s,.80,-.08)+o*.4,c=mix(vec3(-.30,1.22,-.05),vec3(.60,.80,.20),f)+o;
 b=mix(b,vec3(.40*s,.36,-.34)+o*.4,slp);c=mix(c,vec3(.60*s,.02,-.62)+o,slp);
 h.z*=1.5;b.z*=1.5;c.z*=1.5;a.z*=1.5;return sm(cap(h,a,b,.12,.165),cap(h,b,c,.165,.115),.07)*.72;}
float inner(vec3 h,float s,vec3 o){float f=step(0.,s);vec3 a=vec3(.17*s,.40,.06),b=vec3(.25*s,.80,.04)+o*.4,c=mix(vec3(-.295,1.17,.06),vec3(.25,.80,.04),f)+o*(1.-f*.6);return cap(h,a,b,.045,.085)*(1.-0.)*1.;}
float bodyD(vec3 p){
 float d=el(p-mix(vec3(0,-.45,-.02),vec3(0,-.66,-.1),slp),mix(vec3(.55,.55,.52),vec3(.72,.40,.70),slp));
 float f=step_*.22;
 d=sm(d,el(p-vec3(.36,-.93+max(f,0.)*.5,.24+f),vec3(.19,.13,.29)),.12);
 d=sm(d,el(p-vec3(-.36,-.93+max(-f,0.)*.5,.24-f),vec3(.19,.13,.29)),.12);
 d=sm(d,el(p-vec3(.19,-.62-.2*slp,.44+.16*slp),vec3(.13,.2,.14)),.1);
 d=sm(d,el(p-vec3(-.19,-.62-.2*slp,.44+.16*slp),vec3(.13,.2,.14)),.1);
 return sm(d,length(p-vec3(0,-.62,-.6))-.2,.06);}
float headD(vec3 h){float d=el(h,vec3(.56,.47,.49));
 d=sm(d,el(h-vec3(.13,-.17,.38),vec3(.17,.13,.14)),.1);d=sm(d,el(h-vec3(-.13,-.17,.38),vec3(.17,.13,.14)),.1);return d;}
float eyeD(vec3 h){float o=max(1.-blink,.02);h.x=abs(h.x)-.26;return o<.15?9.:el(h-vec3(0,.02,.415),vec3(.082,.108*o,.06));}
float noseD(vec3 h){return el(h-vec3(0,-.075,.515),vec3(.062,.042,.045));}
float scD(vec3 p){vec3 q=p-mix(vec3(0,-.09,.02),vec3(0,-.62,.16),slp);q.yz*=R(-.12);float a=atan(q.x,q.z);
 float d=length(vec2(length(q.xz)-.37-.1*slp,q.y))-.115-.008*sin(a*22.);
 return sm(d,cap(q,vec3(.2,-.04,.36),vec3(.3,-.34,.5),.075,.105),.05);}
float map(vec3 p){vec3 h=toH(p);float d=sm(bodyD(p),headD(h),.06);
 d=min(d,sm(headD(h),min(ear(h,1.,earR),ear(h,-1.,earL)),.05));
 return min(min(d,scD(p)),min(eyeD(h),noseD(h)));}
vec3 nor(vec3 p){vec2 e=vec2(.004,-.004);return normalize(e.xyy*map(p+e.xyy)+e.yyx*map(p+e.yyx)+e.yxy*map(p+e.yxy)+e.xxx*map(p+e.xxx));}
void main(){vec2 u=uv*view;u*=R(roll);u.y=(u.y+1.)/sq.y-1.;u.x/=sq.x;
 vec3 ro=vec3(u,3.),rd=vec3(0,0,-1);ro.yz*=R(.30);rd.yz*=R(.30);ro.xz*=R(yaw);rd.xz*=R(yaw);
 ro.y+=.14;float t=1.,m=9.,d;bool hit=false;
 for(int i=0;i<64;i++){d=map(ro+rd*t);m=min(m,d);if(d<.002){hit=true;break;}t+=d*.9;if(t>5.)break;}
 if(!hit&&t<5.&&d<.02)hit=true;
 float e=px*1.6;
 if(!hit){float a=smoothstep(outl+e,outl-e,m);if(outl<.001)a=0.;gl_FragColor=vec4(vec3(1.)*a,a);return;}
 vec3 p=ro+rd*t,n=nor(p),h=toH(p);
 float D=map(p),de=eyeD(h),dn=noseD(h),ds=scD(p),dh=headD(h),dr=min(ear(h,1.,earR),ear(h,-1.,earL)),db=bodyD(p);
 vec3 c=coat;float gl=0.;
 c=mix(c,patchc,smoothstep(.02,-.02,dr-min(dh,db)));
 if(dr<min(dh,db)){float q=min(inner(h,1.,earR),inner(h,-1.,earL));c=mix(c,vec3(1.,.66,.62),smoothstep(.05,-.01,q)*step(0.,dot(n,normalize(vec3(0,.0,1.))))*(1.-slp));}else{
  if(dh<db){c=mix(c,patchc,smoothstep(.27,.23,length((h-vec3(.27,.1,.38))*vec3(1.,.82,.7))));
   c=mix(c,patchc,smoothstep(-.02,-.14,h.z)*smoothstep(-.3,.0,h.y));
   vec2 k=vec2(abs(h.x)-.37,h.y+.13);c=mix(c,vec3(1.,.50,.47),.6*smoothstep(.115,.03,length(k*vec2(1.,1.35)))*step(0.,h.z));
   c=mix(c,vec3(.25,.12,.10),smoothstep(.013,.004,abs(length(vec2(abs(h.x)-.055,h.y+.145))-.055))*step(h.y,-.15)*step(0.,h.z));
   if(blink>.84){vec2 q=vec2(abs(h.x)-.26,h.y-.0);float s=mix(1.,-1.,happy);float cv=s*(q.x*q.x*7.-.045);
    c=mix(c,vec3(.17,.09,.08),smoothstep(.026,.012,abs(q.y-cv))*smoothstep(.1,.085,abs(q.x))*step(0.,h.z));}
  }else{c=mix(c,patchc,smoothstep(.08,-.1,p.z+.28+.05*sin(p.x*9.))*smoothstep(-.95,-.7,p.y)*step(.24,length(p-vec3(0,-.62,-.6))));}}
 if(ds<=D+.004){c=scarf*(.93+.07*sin(atan(p.x,p.z)*22.));}
 if(dn<=D+.004){c=vec3(.93,.40,.42);gl=.5;}
 if(de<=D+.004){c=vec3(.075,.045,.05);gl=1.;}
 vec3 V=-rd,L=vec3(-.45,.75,.62);L.yz*=R(.30);L.xz*=R(yaw);L=normalize(L);
 float df=dot(n,L)*.5+.5;float ao=clamp(.45+map(p+n*.12)/.12*.55,0.,1.)*clamp(.6+map(p+n*.3)/.3*.4,0.,1.);
 vec3 lit=mix(vec3(.60,.47,.56),vec3(1.10,1.05,.98),smoothstep(.12,.92,df));
 vec3 o=c*c*lit*mix(.55,1.,ao)*1.08;
 float fr=pow(1.-max(dot(n,V),0.),3.);o+=c*fr*.22*(1.-gl);
 float sp=pow(max(dot(n,normalize(L+V)),0.),mix(18.,90.,gl));o+=sp*mix(.05,1.3,gl);
 if(de<=D+.004){vec3 q=h;q.x-=sign(q.x)*.26;o+=smoothstep(.036,.024,length(q.xy-vec2(-.028,.062)))+.45*smoothstep(.02,.012,length(q.xy-vec2(.03,-.02)));}
 gl_FragColor=vec4(sqrt(clamp(o,0.,1.)),1.);}`;
const VERTEX = 'attribute vec2 a;varying vec2 uv;void main(){uv=a;gl_Position=vec4(a,0.,1.);}';

export interface Pose {
  yaw?: number;
  headYaw?: number;
  headPitch?: number;
  blink?: number;
  happy?: number;
  squash?: number;
  ear?: number;
  coat: number;
}

const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);

/** Draws the rabbit on a canvas; null without WebGL. */
export function createRabbit(canvas: HTMLCanvasElement): ((pose: Pose) => void) | null {
  const gl = canvas.getContext('webgl', { alpha: true, premultipliedAlpha: true });
  if (!gl) return null;
  const program = gl.createProgram();
  for (const [kind, source] of [
    [gl.VERTEX_SHADER, VERTEX],
    [gl.FRAGMENT_SHADER, FRAGMENT],
  ] as const) {
    const shader = gl.createShader(kind);
    if (!shader) return null;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    console.warn('[cursors] rabbit preview:', gl.getProgramInfoLog(program));
    return null;
  }
  gl.useProgram(program);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  const corner = gl.getAttribLocation(program, 'a');
  gl.enableVertexAttribArray(corner);
  gl.vertexAttribPointer(corner, 2, gl.FLOAT, false, 0, 0);
  const at = (name: string) => gl.getUniformLocation(program, name);
  const view = 1.95;
  return (pose) => {
    const [coat, patch, scarf] = COATS[pose.coat].colors.map(rgb);
    const squash = pose.squash ?? 1;
    const ear = pose.ear ?? 0;
    gl.viewport(0, 0, canvas.width, canvas.height);
    const numbers = {
      yaw: pose.yaw ?? 0,
      roll: 0,
      blink: pose.blink ?? 0,
      slp: 0,
      happy: pose.happy ?? 0,
      step_: 0,
      hyaw: pose.headYaw ?? 0,
      hpit: pose.headPitch ?? 0,
      outl: 0.055,
      px: view / canvas.width,
      view,
    };
    for (const [name, value] of Object.entries(numbers)) gl.uniform1f(at(name), value);
    gl.uniform2f(at('sq'), 1 / Math.sqrt(squash), squash);
    gl.uniform3f(at('earL'), 0, ear, 0);
    gl.uniform3f(at('earR'), 0, ear * 1.3, 0);
    for (const [name, [r, g, b]] of [
      ['coat', coat],
      ['patchc', patch],
      ['scarf', scarf],
    ] as const)
      gl.uniform3f(at(name), r, g, b);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  };
}
