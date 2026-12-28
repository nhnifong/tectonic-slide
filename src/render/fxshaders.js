// Sinking-crust sheet, volcanoes and quakes, drifting embers, the ship's cabin, and the final image pass.
import { HEAD, NOISE } from './shaders.js';
export const HOTCOL = `
vec3 incand(float T){ float t=clamp((T-700.)/3300.,0.,1.); return mix(mix(mix(vec3(.05,.006,.002),vec3(.62,.10,.015),smoothstep(0.,.18,t)),vec3(1.,.40,.07),smoothstep(.14,.42,t)),vec3(1.,.80,.42),smoothstep(.42,1.,t)); }
`;
export const CRUST_VS = HEAD + `layout(location=0) in vec3 a0; layout(location=1) in vec3 a1; layout(location=2) in vec3 an; layout(location=3) in vec3 am; layout(location=4) in vec4 ax; uniform mat4 uVP; uniform float uF,uRelief; out vec3 vp,vN,vm; out vec3 vx;
void main(){ vec3 p=mix(a0,a1,uF); float r=length(p); p*=1.+uRelief*ax.y*exp(-max(0.,R-3.-r)/45.)/r; vp=p; vN=an; vm=am; vx=vec3(ax.x,R-r,ax.z); gl_Position=uVP*vec4(p/R,1.); }`;
export const CRUST_FS = HEAD + NOISE + HOTCOL + `in vec3 vp,vN,vm,vx; uniform vec3 uCam,uSun,uAmb; uniform float uIn; out vec4 o;
float f3(vec3 p){ return vn(p)*.55+vn(p*2.1+9.)*.28+vn(p*4.3+4.)*.17; }
void main(){ float h=vx.x; vec3 q=vm*34.; float n=f3(q)*.5+.5; if(vx.z<.999&&n*.8+.1>vx.z*1.25) discard; // the outside plate fades in towards the trench
  float eat=smoothstep(.22,1.,h)*1.12-.12+max(0.,h-.8)*.6; if(n<eat) discard; float rim=1.-smoothstep(0.,.10+.12*h,n-eat); if(h<.22) rim=0.;
  vec3 N=normalize(vN),V=normalize(uCam*R-vp); float e=.012; vec3 g=vec3(f3(q*3.+vec3(e,0,0)*3.),f3(q*3.+vec3(0,e,0)*3.),f3(q*3.+vec3(0,0,e)*3.))-f3(q*3.); N=normalize(N-g/e*.045); if(dot(N,V)<0.) N=-N;
  float rough=f3(vm*150.); vec3 c=mix(vec3(.040,.048,.058),vec3(.105,.105,.098),smoothstep(-.35,.5,rough)); c=mix(c,vec3(.13,.040,.018),smoothstep(.1,.6,h)); // basalt, then baked
  float l=.20+.75*max(0.,dot(N,normalize(V+uSun*.8)))+.35*max(0.,dot(N,uSun)); c*=l; c+=pow(max(0.,dot(N,normalize(uSun+V))),24.)*.035;
  c=mix(c,c*(.35+7.*uAmb*(.45+.55*max(0.,dot(N,V)))),uIn);
  c+=incand(900.+1300.*smoothstep(.06,.8,h))*smoothstep(.05,.7,h)*(.12+.75*n*n)*.9+vec3(1.,.52,.13)*rim*(.45+.55*h); o=vec4(c,length(uCam*R-vp)); }`;

// kind: 0 arc volcano, 1 hotspot volcano, 2 shallow quake, 3 deep quake
export const FX_VS = HEAD + `layout(location=0) in vec4 a0; layout(location=1) in vec4 a1; uniform mat4 uVP; uniform vec3 uCam,uUp; uniform float uPix,uRelief; out vec2 q; flat out vec4 k;
void main(){ vec3 p=a0.xyz/R,u=normalize(p); float kind=a1.x; vec2 c=vec2(float(gl_VertexID&1),float(gl_VertexID>>1))*2.-1.; q=c; k=a1; vec3 V=uCam-p; float D=length(V); V/=D; vec3 X,Y; float s; gl_Position=vec4(2,2,2,1);
  if(kind<2.5){ float face=dot(u,V); if(face<.04) return; p=u*(1.+uRelief*(kind<1.5?2.2:.8)/R); }
  if(kind<1.5){ s=max(uPix*D*9.,.014)*(1.+.9*a1.y); Y=normalize(u*1.2+uUp*max(0.,dot(u,V))); X=normalize(cross(Y,V)); p+=(X*c.x*.8+Y*(c.y*.5+.38)*2.)*s; }
  else { s=a0.w/R; if(kind<2.5){ X=normalize(cross(u,abs(u.z)<.9?vec3(0,0,1):vec3(1,0,0))); Y=cross(u,X);} else { X=normalize(cross(uUp,V)); Y=cross(V,X);} p+=(X*c.x+Y*c.y)*s; }
  gl_Position=uVP*vec4(p,1.); if(kind<2.5) gl_Position.z=-gl_Position.w; }`;
export const FX_FS = HEAD + NOISE + `in vec2 q; flat in vec4 k; uniform float uTime; out vec4 o; // k: kind, activity 0..1, brightness, seed; additive with alpha as coverage
void main(){ if(k.x<1.5){ vec2 p=vec2(q.x,q.y+.72); float r=length(p*vec2(1.25,1.)),e=k.y; vec3 g=vec3(1.,.36,.08)*(exp(-r*r*26.)*(1.0+2.2*e)+exp(-r*r*5.)*(.16+.5*e)); // vent glow
    float hgt=clamp((q.y+.72)/1.7,0.,1.),w=.09+.50*hgt*e+.10*hgt,n=vn(vec3(q.x*3.4,q.y*2.6-uTime*1.3,k.w*40.+uTime*.25))*.6+vn(vec3(q.x*8.,q.y*6.-uTime*2.4,k.w*70.))*.4; float pl=smoothstep(w,w*.25,abs(q.x+n*.16*hgt))*smoothstep(0.,.10,hgt)*smoothstep(1.,.35,hgt/(max(e,.001)))*e; pl*=.55+.55*n;
    vec3 ash=mix(vec3(1.,.42,.12),vec3(.50,.47,.45),smoothstep(.04,.36,hgt)); pl=clamp(pl,0.,.8)*k.z; o=vec4(g*k.z*smoothstep(1.,.7,max(abs(q.x),abs(q.y)))+ash*pl,pl); }
  else { float r=length(q),t=k.y; if(r>1.) discard; float w=.05+.05*t,a=smoothstep(w,0.,abs(r-t*.92))+.45*smoothstep(w,0.,abs(r-t*.55))*step(.15,t); a+=exp(-r*r*90.)*(1.-t)*1.6; a*=(1.-t)*(1.-t)*k.z; vec3 c=k.x<2.5?vec3(1.,.93,.66):vec3(.80,.58,1.); o=vec4(c*a*.85,a*.25); } }`;

// Rock streaming past the ship. The drift uses the real difference between the ship's velocity and the mantle's.
export const MOTE_VS = HEAD + `uniform mat4 uVP; uniform vec3 uCam,uOff,uRel,uUp; uniform float uTime,uPix; uniform vec2 uRes; out vec2 q; flat out float a;
float h(float n){ return fract(sin(n*127.1)*43758.5453); }
void main(){ float i=float(gl_InstanceID); const float L=200.; vec3 s=vec3(h(i+.1),h(i+7.7),h(i+3.3)); vec3 wob=vec3(sin(uTime*.31+i),sin(uTime*.27+i*1.7),sin(uTime*.23+i*2.3))*7.; vec3 p=(fract(s+(uOff+wob)/L)-.5)*L; float d=length(p); a=smoothstep(100.,50.,d)*smoothstep(9.,22.,d)*(.25+.75*h(i+5.));
  vec4 A=uVP*vec4(uCam+p/R,1.),B=uVP*vec4(uCam+(p-uRel)/R,1.); q=vec2(float(gl_VertexID&1),float(gl_VertexID>>1))*2.-1.; if(A.w<2e-3||B.w<2e-3){ gl_Position=vec4(2,2,2,1); return; }
  vec2 v=(B.xy/B.w-A.xy/A.w)*uRes; float l=length(v); v=l>.01?v/l:vec2(1,0); float r=max(1.5,(.20+.42*h(i+9.))/(d*uPix)); vec4 z=q.x>0.?B:A; z.xy+=(v*q.x+vec2(-v.y,v.x)*q.y)*r/uRes*2.*z.w; gl_Position=z; }`;
export const MOTE_FS = HEAD + `in vec2 q; flat in float a; uniform vec3 uCol; out vec4 o; void main(){ float r=length(q); o=vec4(uCol*a*exp(-r*r*2.4)*.9,0.); }`;

// Flow chart: a curved disc round the ship at its own depth. It glows where rock is rising and is clear everywhere else.
export const CHART_VS = HEAD + `uniform mat4 uVP; uniform vec3 uE,uN,uU; uniform float uRad,uSpan; out vec2 q;
void main(){ int c=gl_VertexID/6,k=gl_VertexID%6; vec2 g=vec2(c%40,c/40)+vec2(k==1||k==2||k==4?1.:0.,k==2||k==4||k==5?1.:0.); q=g/20.-1.; float l=length(q),a=l*uSpan; vec2 d=l>1e-5?q/l:vec2(1.,0.); vec3 w=uU*cos(a)+(uE*d.x+uN*d.y)*sin(a); gl_Position=uVP*vec4(w*uRad,1.); }`;
export const CHART_FS = HEAD + `in vec2 q; uniform sampler2D uShell; uniform vec3 uE,uN,uU; uniform vec4 uDoor[6]; uniform float uRad,uSpan,uUp,uA; out vec4 o;
void main(){ float l=length(q),a=l*uSpan; if(l>1.) discard; vec2 h=l>1e-5?q/l:vec2(1.,0.); vec3 d=uU*cos(a)+(uE*h.x+uN*h.y)*sin(a);
  float k=textureLod(uShell,vec2(atan(d.y,d.x)/(2.*PI)+.5/128.,(acos(clamp(d.z,-1.,1.))/PI*48.5-.25)/48.),0.).w/uUp, g=smoothstep(.25,1.9,k)*(1.-smoothstep(.65,1.,l));
  if(uRad*R<3480.+400.) for(int i=0;i<6;i++) if(uDoor[i].w>0.) g*=smoothstep(uDoor[i].w*1.1,uDoor[i].w*1.6,length(d-uDoor[i].xyz)); // never paints over a door
  o=vec4(1.,.40,.05,g*uA); }`;
export const POST_FS = HEAD + NOISE + `
in vec2 uv; out vec4 o; uniform sampler2D uScene; uniform vec2 uRes; uniform float uTime,uHeat,uAir,uPress,uCabin,uShake,uFadeIn,uAsp,uTanC,uDepthF; uniform vec3 uFwd,uRight,uUp; uniform vec3 uSky,uSide,uDown,uSunL;
vec3 sceneAA(vec2 p){ // small edge smoother
  vec2 e=1./uRes; const vec3 L=vec3(.299,.587,.114); vec3 m=textureLod(uScene,p,0.).rgb; float a=dot(textureLod(uScene,p+vec2(-.5,-.5)*e,0.).rgb,L),b=dot(textureLod(uScene,p+vec2(.5,-.5)*e,0.).rgb,L),c=dot(textureLod(uScene,p+vec2(-.5,.5)*e,0.).rgb,L),d=dot(textureLod(uScene,p+vec2(.5,.5)*e,0.).rgb,L),M=dot(m,L);
  float lo=min(M,min(min(a,b),min(c,d))),hi=max(M,max(max(a,b),max(c,d))); if(hi-lo<max(.03,hi*.10)) return m; vec2 g=vec2((c+d)-(a+b),(a+c)-(b+d)); g/=max(min(abs(g.x),abs(g.y))+(a+b+c+d)*.03,1e-3); g=clamp(g,-6.,6.)*e;
  vec3 s=.5*(textureLod(uScene,p-g/6.,0.).rgb+textureLod(uScene,p+g/6.,0.).rgb),w=s*.5+.25*(textureLod(uScene,p-g*.5,0.).rgb+textureLod(uScene,p+g*.5,0.).rgb); float l=dot(w,L); return l<lo||l>hi?s:w; }
vec2 shimmer(vec2 p){ float t=uTime; vec2 a=p*vec2(uAsp,1.); return vec2(vn(vec3(a*9.-vec2(0.,t*1.7),t*.6))+.5*vn(vec3(a*21.-vec2(0.,t*3.1),t)),vn(vec3(a*8.+40.-vec2(0.,t*1.5),t*.5))*.6); }
// ---- cabin: a puck one unit in radius, seen from inside
const float A=.315,B=.285,HH=.47;
float sec(float a){ return mod(a+PI/8.,PI/4.)-PI/8.; }
float map(vec3 p){ float r=length(p.xy),a=atan(p.y,p.x),s=sec(a),w=.98-r,h=HH-abs(p.z); float d=min(min(w,h),(w+h)*.7071-.085); vec2 q=vec2(r*s,p.z-.02); float rb=(abs(q.x)/A+abs(q.y)/B-1.)*.168;
  d=max(d,min(-rb,1.13-r)); float fr=max(max(-rb,rb-.030),w-.030); d=min(d,fr); // window tunnel and its raised frame
  float s2=mod(a,PI/4.)-PI/8.; d=min(d,max(abs(r*s2)-.026,w-.065-.05*smoothstep(.1,.4,abs(p.z)))); // ribs
  d=min(d,max(w-.24,p.z+.315+w*.42)*.9); // console shelf
  vec2 t=vec2(r-.715,p.z+.345); d=min(d,length(t)-.011); d=min(d,max(abs(r*s2)-.008,max(abs(r-.725)-.02,abs(p.z+.385)-.05))); // rail and brackets
  d=max(d,min(.25-r,p.z+.57)); d=min(d,max(max(.25-r,r-.285),p.z+.445)); d=min(d,length(vec2(r-.56,p.z-.455))-.013); return d; }
vec3 nrm(vec3 p){ vec2 e=vec2(.0012,-.0012); return normalize(e.xyy*map(p+e.xyy)+e.yyx*map(p+e.yyx)+e.yxy*map(p+e.yxy)+e.xxx*map(p+e.xxx)); }
vec3 through(vec3 rd,vec2 bend){ vec2 p=vec2(dot(rd,uRight)/(uAsp*uTanC),dot(rd,uUp)/uTanC)/max(.05,dot(rd,uFwd)); p=p*.5+.5; vec2 sh=shimmer(p)*uAir*.0042; vec3 c; for(int i=0;i<3;i++) c[i]=textureLod(uScene,clamp(p+sh+bend*(1.+float(i-1)*.05),.002,.998),0.)[i]; return c; }
void cabin(vec2 v){ vec3 rd=normalize(uFwd+v.x*uAsp*uTanC*uRight+v.y*uTanC*uUp); // cabin frame: z is up
  vec2 f=normalize(uFwd.xy+1e-4); vec3 ro=vec3(-f*.34,.05); float t=0.,d; vec3 p; for(int i=0;i<90;i++){ p=ro+rd*t; d=map(p); if(d<.0007*(1.+t)||t>4.) break; t+=d*.9; }
  float r=length(p.xy),a=atan(p.y,p.x),s=sec(a); bool port=p.z<-.54&&r<.25,win=r>1.10; vec3 c;
  if(win||port){ vec2 q=win?vec2(r*s/A,(p.z-.02)/B)*1.05:p.xy/.25; float m=win?abs(q.x)+abs(q.y):length(q),tb=.50; float k=win?0.:PI/4.; vec2 fd; float ln; // brilliant-cut diamond panes
    if(win){ float side=abs(q.x)-abs(q.y); vec2 sg=sign(q); fd=m<tb?vec2(0):normalize(vec2(sg.x*(side>0.?1.5:.6),sg.y*(side>0.?.6:1.5))); ln=min(abs(m-tb),m>tb?min(abs(side)*.8,min(abs(q.x),abs(q.y))):1.); }
    else { float g=mod(atan(q.y,q.x),k)-k*.5,w=atan(q.y,q.x)-g; fd=m<tb?vec2(0):vec2(cos(w),sin(w)); ln=min(abs(m*cos(g)-tb),m>tb?abs(abs(g)-k*.5)*m:1.); }
    c=through(rd,fd*.030); float edge=smoothstep(.030,.0,ln); c=c*(1.12+.16*step(tb,m))+edge*.16*(uSide+.15)+vec3(.02,.03,.035);
    float st=min(uPress,.30)*(2.+5.*m*m)+.12*vn(vec3(q*2.,uTime*.12)); vec3 fr=.5+.5*cos(6.2832*(st+vec3(0.,.33,.67))); c*=mix(vec3(1),fr*1.6,.13*smoothstep(0.,.12,uPress)*smoothstep(.35,1.,m)); // squeezed diamond splits light into bands
    o=vec4(c,1.); }
  else { vec3 n=nrm(p),L=vec3(0),sp=vec3(0); for(int i=0;i<8;i++){ float w=float(i)*PI/4.; vec3 cw=vec3(cos(w),sin(w),.0)*1.04+vec3(0,0,.02),l=cw-p; float d2=dot(l,l); l/=sqrt(d2); float em=max(0.,dot(l,vec3(cos(w),sin(w),0.))); float fl=.90+.10*vn(vec3(uTime*.9,float(i)*7.,0.)); vec3 lc=pow(mix(uSide,uDown,.5-.5*l.z),vec3(1.9))*fl; float at=em*.36/(.035+d2); L+=lc*at*max(0.,dot(n,l)*.85+.15); sp+=lc*at*pow(max(0.,dot(reflect(rd,n),l)),22.); }
    vec3 l=vec3(0,0,-.53)-p; float d2=dot(l,l); l/=sqrt(d2); L+=pow(uDown,vec3(1.9))*max(0.,-l.z)*.16/(.03+d2)*max(0.,dot(n,l)*.85+.15);
    float ao=clamp(map(p+n*.03)/.03,0.,1.)*.5+clamp(map(p+n*.11)/.11,0.,1.)*.5; float lamp=mix(1.,.30,smoothstep(0.,.03,uDepthF)); L=L*(.25+.75*ao)+vec3(.030,.040,.048)*lamp*(.4+.6*ao)+vec3(.55,.70,.78)*.050*lamp*max(0.,n.z<.5?.5+.5*dot(n,normalize(vec3(0,0,.45)-p)):1.)*ao;
    float w=.98-r,rb=(abs(r*s)/A+abs(p.z-.02)/B-1.)*.168,s2=mod(a,PI/4.)-PI/8.; vec3 al=vec3(.17,.175,.18); float gl=.35; vec3 em=vec3(0);
    float gr=vn(p*vec3(60.,60.,60.))*.5+vn(p*170.)*.3; bool frame=rb<.033&&w<.05&&w>-.02;
    if(frame){ al=vec3(.62,.27,.09); gl=1.2; float bolt=length(vec2(fract(atan(r*s,p.z-.02)*4.)-.5,(rb-.017)*30.)); al*=.85+.3*smoothstep(.3,.2,bolt); }
    else if(r<.30&&p.z<-.43){ al=vec3(.62,.27,.09); gl=1.; }
    else if(length(vec2(r-.56,p.z-.455))<.017){ em=vec3(.75,.93,1.)*mix(.5,.13,smoothstep(.0,.03,uDepthF)); }
    else if(length(vec2(r-.715,p.z+.345))<.014){ al=vec3(.42,.42,.40); gl=1.6; }
    else if(p.z<-.46){ vec2 g=abs(fract(p.xy*11.)-.5); float slot=smoothstep(.40,.44,max(g.x,g.y)); al=mix(vec3(.12,.125,.13),vec3(.04),slot); gl=.7; }
    else if(w<.235&&p.z<-.30&&n.z>.3){ al=vec3(.075,.08,.085); vec2 u=vec2(s*r,.115-w); float sc=step(abs(u.x),.19)*step(abs(u.y),.070); if(sc>.5){ // instruments: heat, depth and pressure bars, and a scope
        float id=floor(mod(a+PI/8.,2.*PI)/(PI/4.)); vec2 k=vec2(u.x/.19,u.y/.070); em=vec3(.008,.022,.026); if(mod(id,2.)<.5){ float b=floor((k.x*.5+.5)*3.),lv=b<.5?uHeat:b<1.5?uDepthF:min(1.,uPress*1.0); float bx=abs(fract((k.x*.5+.5)*3.)-.5); vec3 bc=b<.5?vec3(1.,.42,.12):b<1.5?vec3(.35,.85,1.):vec3(.75,.6,1.); em+=bc*.75*step(bx,.24)*(k.y*.5+.5<lv?1.:.10)*step(.18,fract((k.y*.5+.5)*12.)); }
          else { float y=vn(vec3(k.x*3.+uTime*1.1,id,uTime*.2))*.45+vn(vec3(k.x*16.+uTime*3.,id,0.))*(.08+uShake*.6); em+=vec3(.35,1.,.72)*smoothstep(.10,.0,abs(k.y-y))*.8+vec3(.1,.3,.25)*step(.94,max(fract(k.x*4.),fract(k.y*2.)))*.3; } }
      else { vec2 g=fract(u*46.)-.5,ic=floor(u*46.); float on=step(.80,h13(vec3(ic,floor(a*4.)+3.))); em+=on*smoothstep(.26,.12,length(g))*mix(vec3(1.,.55,.15),vec3(.4,.9,1.),step(.5,h13(vec3(ic,9.))))*(.35+.25*step(.3,fract(uTime*.4+h13(vec3(ic,1.))))); } }
    else if(abs(r*s2)<.030&&w<.13){ al=vec3(.30,.31,.32); gl=.9; }
    else { float seam=smoothstep(.006,.0,abs(abs(r*s2)-.085))+smoothstep(.006,.0,abs(abs(p.z)-.36)); vec2 g=fract(vec2(r*s,p.z)*24.)-.5; al=vec3(.185,.20,.215)*(1.-.6*min(seam,1.))*(.92+.1*smoothstep(.45,.2,length(g))); }
    al*=1.+gr*.16; c=al*L*1.45+sp*gl*.60+em; c=c/(c*.55+.72); c=pow(max(c,0.),vec3(1./2.2)); o=vec4(c,1.); }
  float vg=dot(v,v); o.rgb*=1.-vg*(.13+.12*uPress); }
void main(){ vec2 p=uv*.5+.5; vec2 sk=vec2(vn(vec3(uTime*13.,0.,0.)),vn(vec3(0.,uTime*12.,5.)))*uShake; 
  if(uCabin>.5) cabin(uv+sk*.02);
  else { vec2 q=p+shimmer(p)*uAir*.0030; o=vec4(sceneAA(q),1.); }
  o.rgb*=uFadeIn; }`;
