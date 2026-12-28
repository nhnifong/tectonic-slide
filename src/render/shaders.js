export const HEAD = `#version 300 es
precision highp float; precision highp int; precision highp sampler2D; precision highp sampler2DArray; precision highp samplerCube;
#define PI 3.14159265359
#define R 6371.0
#define R_CMB 3480.0
#define R_ICB 1221.5
`;
export const FULL_VS = HEAD + `out vec2 uv; void main(){ vec2 p=vec2((gl_VertexID<<1)&2,gl_VertexID&2); uv=p*2.-1.; gl_Position=vec4(uv,0.,1.);} `;

// Atlas layout for the mantle density-anomaly volume: longitude x latitude tiles, one per radius slice.
const VOL = `
uniform vec2 uTile; // tile size without gutter
const float SLICES=64.;
float sliceOf(float r){ return (r-R_CMB)/(R-R_CMB)*(SLICES-1.); }
`;
// Every tracer (cold slab / hot plume rock) is added as a Gaussian blob of density anomaly.
export const SPLAT_VS = HEAD + VOL + `
layout(location=0) in vec4 a0; layout(location=1) in vec4 a1; uniform float uF; uniform int uK, uWrap;
flat out vec4 vBox; out vec2 vD; flat out float vA; const float SR=45.;
void main(){
  vec3 p=mix(a0.xyz,a1.xyz,uF); float m=mix(a0.w,a1.w,uF), S=m<0.?105.:50., // plumes are diffuse, slabs are sheets
    r=length(p), s=sliceOf(r), k=floor(s)-1.+float(uK);
  gl_Position=vec4(2.,2.,2.,1.); vBox=vec4(0); vD=vec2(0); vA=0.; if(k<0.||k>=SLICES) return;
  float lat=acos(clamp(p.z/r,-1.,1.))/PI, lon=atan(p.y,p.x)/(2.*PI)+.5, dr=(k-s)*(R-R_CMB)/(SLICES-1.);
  float dep=clamp((R-r)/(R-R_CMB),0.,1.), alpha=1.-.65*pow(dep,.7);
  vA=m*alpha/(15.75*S*S*SR*1e9)*exp(-.5*dr*dr/(SR*SR));
  vec2 c=vec2(float(gl_VertexID&1),float(gl_VertexID>>1))*2.-1.; vD=c*2.3;
  float sl=max(sin(lat*PI),.03); vec2 half_=2.3*S/r*vec2(min(uTile.x/(2.*PI*sl),uTile.x*.2),uTile.y/PI);
  vec2 q=vec2(lon*uTile.x,lat*uTile.y);
  if(uWrap==1){ if(q.x-half_.x<1.) q.x+=uTile.x; else if(q.x+half_.x>uTile.x-1.) q.x-=uTile.x; else return; }
  vec2 o=vec2(mod(k,8.)*(uTile.x+2.),floor(k/8.)*uTile.y); vBox=vec4(o,o+uTile+vec2(2.,0.));
  vec2 px=o+vec2(1.,0.)+q+c*half_; gl_Position=vec4(px/(vec2(uTile.x+2.,uTile.y)*8.)*2.-1.,0.,1.);
}`;
export const SPLAT_FS = HEAD + `flat in vec4 vBox; in vec2 vD; flat in float vA; out vec4 o; void main(){ if(any(lessThan(gl_FragCoord.xy,vBox.xy))||any(greaterThan(gl_FragCoord.xy,vBox.zw))) discard; o=vec4(vA*exp(-.5*dot(vD,vD)),0,0,1); }`;

export const NOISE = `
float h13(vec3 p){ p=fract(p*.1031); p+=dot(p,p.zyx+31.32); return fract((p.x+p.y)*p.z); }
float vn(vec3 x){ vec3 i=floor(x),f=fract(x); f=f*f*f*(f*(f*6.-15.)+10.); i+=200.;
 return mix(mix(mix(h13(i),h13(i+vec3(1,0,0)),f.x),mix(h13(i+vec3(0,1,0)),h13(i+vec3(1,1,0)),f.x),f.y),mix(mix(h13(i+vec3(0,0,1)),h13(i+vec3(1,0,1)),f.x),mix(h13(i+vec3(0,1,1)),h13(i+vec3(1,1,1)),f.x),f.y),f.z)*2.-1.; }
`;
// Lay the rigid plates, each in its own material frame, onto one world cube map. Motion stays sub-texel smooth.
export const COMP_FS = HEAD + NOISE + `
in vec2 uv; uniform int uFace; uniform sampler2DArray uPlates; uniform mat3 uInv[16]; uniform int uAlive[16]; uniform float uN;
layout(location=0) out vec4 o0; layout(location=1) out vec4 o1;
vec3 cubeUV(vec3 d){ vec3 a=abs(d); float f,u,v;
 if(a.x>=a.y&&a.x>=a.z){ if(d.x>0.){f=0.;u=d.y/d.x;v=d.z/d.x;}else{f=1.;u=d.y/d.x;v=-d.z/d.x;} }
 else if(a.y>=a.z){ if(d.y>0.){f=2.;u=-d.x/d.y;v=d.z/d.y;}else{f=3.;u=-d.x/d.y;v=-d.z/d.y;} }
 else if(d.z>0.){f=4.;u=d.y/d.z;v=-d.x/d.z;}else{f=5.;u=-d.y/d.z;v=-d.x/d.z;}
 vec2 g=atan(vec2(u,v))*4./PI*.5+.5; return vec3((g*uN+1.)/(uN+2.),f); }
void main(){
  float s=uv.x,t=-uv.y; vec3 d; if(uFace==0)d=vec3(1,t,-s); else if(uFace==1)d=vec3(-1,t,s); else if(uFace==2)d=vec3(s,1,-t); else if(uFace==3)d=vec3(s,-1,t); else if(uFace==4)d=vec3(s,t,1); else d=vec3(-s,t,-1);
  d=normalize(d); vec4 best=vec4(0,0,-2.6,7); float bk=-1e9, id=-1.; vec3 bm=d;
  for(int i=0;i<16;i++){ if(uAlive[i]==0) continue; vec3 m=uInv[i]*d, c=cubeUV(m); vec4 x=textureLod(uPlates,vec3(c.xy,float(i*6)+c.z),0.); if(x.a<=0.) continue;
    float k=x.r>=.5?(x.a>22.?1000.:0.)-x.g+1000.:x.r*100.; if(k>bk){bk=k;best=x;id=float(i);bm=m;} }
  float cont=smoothstep(16.,27.,best.a), a=1.,f=5.,n=0.,rg=0.; for(int k=0;k<8;k++){ float v=vn(bm*f+float(k)*7.); n+=a*v; rg+=a*(1.-2.*abs(v)); a*=.53; f*=2.07; }
  float mt=smoothstep(37.,58.,best.a), h=best.b; h+=cont*(n*.45+mt*rg*1.5)+(1.-cont)*n*(.12+.25*exp(-best.g/15.));
  o0=vec4(h,best.a,best.r<.5?0.:best.g,cont); o1=vec4(id,n,0,1);
}`;

export const MAIN_FS = HEAD + VOL + NOISE + `
uniform sampler2D uMesh; uniform int uCabin; uniform vec3 uFogK,uGrow; uniform vec4 uDoor[6];
float door(vec3 d,float soft){ float b=0.; for(int i=0;i<6;i++) if(uDoor[i].w>0.){ float a=length(d-uDoor[i].xyz); b=max(b,smoothstep(uDoor[i].w*(1.+soft),uDoor[i].w*(1.-soft),a)); } return b; }
vec3 incand(float T){ float t=clamp((T-700.)/3300.,0.,1.); return mix(mix(mix(vec3(.05,.006,.002),vec3(.62,.10,.015),smoothstep(0.,.18,t)),vec3(1.,.40,.07),smoothstep(.14,.42,t)),vec3(1.,.80,.42),smoothstep(.42,1.,t)); }

in vec2 uv; layout(location=0) out vec4 o;
uniform vec3 uCam,uRight,uUp,uFwd,uSun; uniform vec2 uTan; uniform mat4 uVP; uniform float uThr,uRelief,uHaze,uPix,uFrame; uniform int uDecomp,uMode,uEdges;
uniform sampler2D uVol,uProf; uniform samplerCube uS0,uS1; uniform vec3 uW[16]; uniform vec3 uPal[16];
const float CR=2.; // vertical exaggeration of crustal thickness
vec4 prof(float r){ return textureLod(uProf,vec2((r/R*2047.+.5)/2048.,.5),0.); } // in-situ, decompressed, T
float anomaly(vec3 p,float r){
  float s=clamp(sliceOf(r),0.,SLICES-1.001),k=floor(s); vec3 d=p/r; vec2 q=vec2((atan(d.y,d.x)/(2.*PI)+.5)*uTile.x+1.,clamp(acos(clamp(d.z,-1.,1.))/PI*uTile.y,.5,uTile.y-.5)), sz=vec2(uTile.x+2.,uTile.y);
  return mix(textureLod(uVol,(q+vec2(mod(k,8.),floor(k/8.))*sz)/(sz*8.),0.).r,textureLod(uVol,(q+vec2(mod(k+1.,8.),floor((k+1.)/8.))*sz)/(sz*8.),0.).r,s-k);
}
// Material at a point (km). kind: 0 air 1 water 2 crust 3 mantle 4 outer core 5 inner core
struct Mat{ float rho,d,top; int kind; vec4 s; };
Mat matAt(vec3 p){
  Mat m; float r=length(p); m.d=0.; m.s=vec4(-3,7,60,0); m.top=R;
  if(r<R_CMB){ m.kind=r<R_ICB?5:4; vec4 f=prof(r); m.rho=uDecomp==1?f.y:f.x; return m; }
  float litho=0.;
  if(r>R-420.){ m.s=textureLod(uS0,p,0.); m.top=R+uRelief*m.s.x;
    if(r>m.top){ m.kind=r<R?1:0; m.rho=r<R?1030.:1.2; return m; }
    float dep=m.top-r; if(dep<m.s.y*CR){ m.kind=2; m.rho=mix(2930.,2720.+80.*dep/(m.s.y*CR),m.s.w); return m; }
    dep=max(0.,R-r-10.); float L=2.*sqrt(31.56*max(m.s.z,.3)); L=min(L,115.); if(uDecomp==0) litho=128.*mix(1.,.45,m.s.w)*(1.-smoothstep(0.,1.6*L,dep));
  }
  m.kind=3; m.d=anomaly(p,r)+litho; m.d=clamp(m.d,-110.,140.); vec4 f=prof(clamp(r,R_CMB+4.,R-24.)); /* the table is a few km coarse: never read the core's density from above it */ m.rho=(uDecomp==1?f.y:f.x)+m.d; return m;
}
vec3 heat(float d){ // thermal tint of rock from its density anomaly: cold blue, ambient ember, hot yellow
  vec3 amb=vec3(.40,.115,.055), cold=vec3(.10,.30,.62), ice=vec3(.52,.78,.95), hot=vec3(1.,.48,.10), white=vec3(1.,.86,.45);
  return d>0.?mix(mix(amb,cold,smoothstep(3.,32.,d)),ice,smoothstep(38.,110.,d)):mix(mix(amb,hot,smoothstep(2.,24.,-d)),white,smoothstep(24.,70.,-d)); }
vec3 agePal(float a){ float t=clamp(a/180.,0.,1.); return mix(mix(vec3(.85,.16,.10),vec3(.95,.72,.22),smoothstep(0.,.25,t)),mix(vec3(.20,.62,.50),vec3(.13,.20,.52),smoothstep(.5,1.,t)),smoothstep(.2,.55,t)); }
vec4 edge(vec3 d,float w){ // plate boundary: rgb by relative motion, a = strength
  float id=floor(textureLod(uS1,d,0.).r+.5); vec3 a=normalize(abs(d.z)<.9?cross(d,vec3(0,0,1)):cross(d,vec3(1,0,0))),b=cross(d,a),n=vec3(0); float other=-1.;
  for(int k=0;k<8;k++){ float t=float(k)*PI/4.; vec3 q=cos(t)*a+sin(t)*b; float j=floor(textureLod(uS1,d+q*w,0.).r+.5); if(j!=id&&j>=0.){ other=j; n+=q; } }
  if(other<0.||id<0.) return vec4(0); n=normalize(n+1e-5*a); float v=dot(cross(uW[int(other)]-uW[int(id)],d),n)*R; // km/Myr, >0 opening
  vec3 c=v>4.?vec3(1.,.42,.16):v<-4.?vec3(.35,.80,1.):vec3(.80,.77,.58); return vec4(c,1.); }
vec3 surfN(vec3 d,vec4 s,float ex){ float e=.0016+uPix*1.2; vec3 a=normalize(abs(d.z)<.9?cross(d,vec3(0,0,1)):cross(d,vec3(1,0,0))),b=cross(d,a);
  float x=textureLod(uS0,d+a*e,0.).x-textureLod(uS0,d-a*e,0.).x,y=textureLod(uS0,d+b*e,0.).x-textureLod(uS0,d-b*e,0.).x; return normalize(d-(a*x+b*y)*ex/(2.*e*R)); }
vec3 surfColor(vec3 d,vec4 s,bool water,out float spec){
  spec=0.; float n=textureLod(uS1,d,0.).g, h=s.x; int id=int(floor(textureLod(uS1,d,0.).r+.5)); vec3 c;
  if(water&&h<0.){ c=mix(vec3(.10,.36,.42),vec3(.012,.055,.15),smoothstep(0.,3.2,-h)); spec=1.; }
  else if(h<0.||s.w<.5){ c=mix(vec3(.20,.185,.17),vec3(.10,.105,.12),smoothstep(0.,90.,s.z)); c=mix(c,vec3(.55,.17,.06),exp(-s.z/2.)*.8); c=mix(c,vec3(.36,.32,.25),s.w*.8); }
  else { float lat=abs(d.z)+n*.06, dry=smoothstep(.16,.36,lat)*(1.-smoothstep(.45,.62,lat)); vec3 veg=mix(vec3(.075,.17,.045),vec3(.15,.20,.075),smoothstep(-.3,.6,n));
    c=mix(veg,vec3(.50,.37,.20),clamp(dry*.95+n*.3,0.,1.)); c=mix(c,vec3(.26,.23,.17),smoothstep(.55,.8,lat)); c=mix(c,vec3(.27,.22,.18),smoothstep(1.4,3.2,h)); }
  float ice=smoothstep(.90,.95,abs(d.z)+n*.03+max(h,0.)*.02); float sn=smoothstep(3.6,4.8,h+abs(d.z)*3.-.6); if(h>0.||water) c=mix(c,vec3(.86,.90,.93),max(ice,h>0.?sn:0.)); spec*=1.-ice;
  if(uMode==1&&id>=0) c=mix(c,uPal[id],h>0.&&s.w>.5?.62:.5); if(uMode==2) c=s.w>.5?vec3(.42,.41,.38)*(1.+.25*n):agePal(s.z);
  return c; }
vec2 sph(vec3 ro,vec3 rd,float r){ float b=dot(ro,rd),c=dot(ro,ro)-r*r,h=b*b-c; if(h<0.) return vec2(1e9,-1e9); h=sqrt(h); return vec2(-b-h,-b+h); }
vec3 stars(vec3 d){ vec3 q=d*170.,i=floor(q); float h=h13(i+300.); vec3 f=fract(q)-.5; float s=smoothstep(.16,.0,length(f))*step(.9965,h); return vec3(.8,.88,1.)*s*(.25+.75*fract(h*913.)); }
void main(){
  vec3 rd=normalize(uFwd+uv.x*uTan.x*uRight+uv.y*uTan.y*uUp), ro=uCam*R; float RT=R+uRelief*8.5; vec4 mesh=texelFetch(uMesh,ivec2(gl_FragCoord.xy),0); float tm=mesh.a>0.?mesh.a:1e9; bool sheet=false; vec3 col=vec3(0); float T=1.; bool hit=false; vec3 hp=vec3(0); Mat hm;
  vec2 q=sph(ro,rd,RT); float t=max(q.x,0.);
  float jit=fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))));
  if(q.y>0.&&q.y>q.x){
    float tp=t; bool above=true, first=true; float step_=4.; Mat m;
    for(int i=0;i<340;i++){
      if(t>q.y||T<.015) break; if(t>=tm){ if(first||matAt(ro+rd*tm).rho<uThr){ t=tm; sheet=true; break; } } vec3 p=ro+rd*t; m=matAt(p); float r=length(p);
      if(m.rho>=uThr){ // became opaque: refine the crossing
        float a=tp,b=t; if(!first) for(int k=0;k<8;k++){ float c=.5*(a+b); if(matAt(ro+rd*c).rho>=uThr) b=c; else a=c; } t=b; hp=ro+rd*t; hm=matAt(hp); hit=true; break; }
      bool ab=m.kind<2; float ds;
      if(!first&&ab!=above){ // crossing a crust that has been made clear: keep a ghost of its plates and coasts
        vec3 d=p/r; vec4 s=textureLod(uS0,d,0.), e=uEdges==1?edge(d,.0008+uPix*1.1*tp/R):vec4(0); int id=int(floor(textureLod(uS1,d,0.).r+.5)); vec3 g=uMode==1&&id>=0?uPal[id]:s.w>.5?vec3(.62,.60,.48):vec3(.16,.30,.42);
        float back=uCabin==1?0.:dot(d,rd)>0.?.55:1., al=(s.w>.5?.13:.045)*back; float lit=.35+.65*max(0.,dot(d,uSun)); col+=T*al*g*lit; T*=1.-al; al=e.a*.6*back; col+=T*al*e.rgb*.8; T*=1.-al; }
      above=ab; first=false;
      if(m.kind==0) ds=max(5.,.45*(r-max(m.top,uThr<=1030.?R:0.)));
      else if(m.kind==1){ ds=max(5.,.45*(r-m.top)); float al=1.-exp(-ds*.00035); vec3 d=p/r; col+=T*al*vec3(.05,.20,.30)*(.2+max(0.,dot(d,uSun))); T*=1.-al; }
      else if(uCabin==1&&(m.kind==4||m.kind==5)){ ds=min(80.,8.+t*.14); vec3 k=m.kind==4?p*.009+uFogK*2.6:p*.02; float n=vn(k)*.6+vn(k*2.3-uFogK*(m.kind==4?4.:0.))*.4; if(m.kind==5){ vec3 g=abs(fract(k*1.7+n*.3)-.5); n=n*.6+1.1*smoothstep(.40,.49,max(g.x,max(g.y,g.z))); }
        float al=1.-exp(-ds*(m.kind==4?.0040+.004*max(0.,n):.0055)); col+=T*al*incand(m.kind==4?2850.+n*1300.:3500.+n*500.)*(m.kind==4?.95:.85+.5*n); T*=1.-al; }
      else if(m.kind==4){ ds=110.; float al=uHaze*ds*3.5e-5; col+=T*al*vec3(1.,.55,.16); T*=1.-al; }
      else if(m.kind==5) ds=70.;
      else { ds=r>R-230.?13.:min(52.,13.+(R-230.-r)*.3); if(uCabin==1){ ds=min(ds,5.+t*.10); vec3 w3=p*.013+uFogK*.6; float n=vn(w3)*.6+vn(w3*2.2-uFogK)*.4; float v=1.-abs(vn(w3*1.5+vec3(7.)+n*1.1)); v=v*v*v*v*v; // slow veins of hotter rock
          float Tk=r>R-140.?1550.:prof(r).z; Tk=clamp(min(Tk,2500.)-430.-max(0.,m.d)*9.-min(0.,m.d)*8.+n*900.+v*900.,780.,3100.); if(r<R_CMB+240.) Tk=min(3600.,Tk+1700.*door(p/r,.25)*smoothstep(R_CMB+240.,R_CMB+40.,r)); float al=1.-exp(-ds*(.0042+.0030*max(0.,n)+.0050*v)*(1.+smoothstep(4000.,3480.,r))); col+=T*al*incand(Tk)*(.10+.95*smoothstep(1000.,2700.,Tk)); T*=1.-al; }
        float w=max(0.,abs(m.d)-(r>R-150.?200.:3.)); float al=uCabin==1?0.:1.-exp(-uHaze*ds*(2.6e-5+min(w,70.)*4.4e-5)); col+=T*al*heat(m.d)*(m.d<0.?1.5:1.15); T*=1.-al;
        if(r-R_CMB<ds*1.1) ds=max(6.,(r-R_CMB)*.6+4.); }
      tp=t; t+=ds*(i<2?1.:.85+.3*fract(jit+float(i)*.618)); } }
  vec3 d; float dep=1.; if(sheet||(!hit&&tm<1e8&&t>=min(tm,q.y))){ hit=true; if(!sheet) t=tm; sheet=true; col+=T*mesh.rgb; T=0.; vec4 cp=uVP*vec4((ro+rd*t)/R,1.); dep=clamp(cp.z/cp.w*.5+.5,0.,1.); }
  if(hit&&!sheet){
    float r=length(hp); d=hp/r; vec3 N=d,c; float spec=0.,em=0.,amb=.05; vec3 V=-rd; bool inside=hm.kind>=2&&r<hm.top-12.;
    if(hm.kind<=2&&!inside){ bool wat=hm.kind==1||(hm.kind==0); vec4 s=hm.s; N=(wat&&s.x<0.)?d:surfN(d,s,max(uRelief,5.)*1.1); c=surfColor(d,s,wat||uThr<=1030.,spec); vec4 e=uEdges==1?edge(d,.0008+uPix*1.1*t/R):vec4(0);
      float nl=max(0.,dot(N,uSun)),tw=smoothstep(-.12,.2,dot(d,uSun)); vec3 L=mix(vec3(1.,.55,.32),vec3(1.,.97,.92),smoothstep(0.,.35,dot(d,uSun))); vec3 H=normalize(uSun+V); c=c*(L*nl*1.75*tw+amb+em)+spec*L*pow(max(0.,dot(N,H)),110.)*.13*tw; c=mix(c,e.rgb*(.25+.4*tw),e.a*.85);
      float f=pow(1.-max(0.,dot(d,V)),3.); c=mix(c,vec3(.30,.52,.86)*(.08+1.1*tw*max(.15,dot(d,uSun))),f*.75*step(uThr,20000.)); }
    else { // normal = -grad(density): the smooth radial trend plus the lateral anomaly, so density jumps do not facet it
      if(hm.kind==3){ float e=30.; vec2 k=vec2(1,-1); vec3 g=(k.xyy*anomaly(hp+k.xyy*e,length(hp+k.xyy*e))+k.yyx*anomaly(hp+k.yyx*e,length(hp+k.yyx*e))+k.yxy*anomaly(hp+k.yxy*e,length(hp+k.yxy*e))+k.xxx*anomaly(hp+k.xxx*e,length(hp+k.xxx*e)))/(4.*e);
        vec4 lo=prof(max(R_CMB+3.,r-40.)),up=prof(min(R-24.,r+40.)); float sl=uDecomp==1?0.:max(0.,(lo.x-up.x)/80.); N=normalize(-g+d*(sl+.004)); }
      else if(hm.kind==2) N=surfN(d,hm.s,5.);
      if(dot(N,V)<0.) N=normalize(N-1.02*dot(N,V)*V);
      float head=max(0.,dot(N,normalize(V+.35*uUp-.3*uRight))),sun=max(0.,dot(N,uSun));
      if(hm.kind==5||hm.kind==4){ float lim=max(0.,dot(d,V)); float n=vn(d*9.+vec3(0,0,uFrame*.0))*.5+vn(d*23.)*.3; c=hm.kind==5?mix(vec3(.95,.62,.32),vec3(1.,.93,.76),lim):mix(vec3(.75,.16,.03),vec3(1.,.58,.16),clamp(lim*.9+n*.22,0.,1.)); c*=.35+.95*lim;
        if(hm.kind==4){ float D=door(d,.12),rim=door(d,.5)-D,k=1.-abs(vn(d*70.+vec3(uFogK.x))); c=mix(c,c*.35,rim*.8); c=mix(c,mix(vec3(1.,.72,.28),vec3(1.,.97,.85),k*k*k)*1.5,D); }
        else { float g=smoothstep(.36,.50,dot(d,uGrow)),k=vn(d*38.),fc=smoothstep(.1,.5,abs(vn(d*90.)))*.35; c=mix(c*vec3(.42,.20,.13)*(1.+.5*k),c*(1.+fc)+vec3(.10,.10,.08)*step(.55,k),g); } }
      else { if(hm.kind==2) c=mix(vec3(.17,.16,.16),vec3(.46,.38,.30),hm.s.w); else c=heat(hm.d);
        c=c*(.10+.85*head+.30*sun)+pow(head,24.)*.10; if(hm.kind==3) c+=heat(hm.d)*(hm.d<0.?.35:.08);
        if(uEdges==1&&uCabin==0&&r>R-330.){ vec4 e2=edge(d,.0008+uPix*1.1*t/R); c=mix(c,e2.rgb,e2.a*.45); } } }
    col+=T*c; T=0.; vec4 cp=uVP*vec4(hp/R,1.); dep=clamp(cp.z/cp.w*.5+.5,0.,1.);
  }
  // thin real atmosphere, drawn about 6x thicker than life so it can be seen
  vec2 at=sph(ro,rd,R+260.),gr=sph(ro,rd,R); if(at.y>max(at.x,0.)){ float od=0.; vec3 sc=vec3(0); bool g_=gr.y>gr.x&&gr.y>0.;
    for(int k=0;k<2;k++){ float a=k==0?max(at.x,0.):gr.y,b=k==0?(g_?gr.x:at.y):at.y; if(k==1&&(!g_||hit)) break; if(hit) b=min(b,t); float ds=(b-a)/12.; if(ds<=0.) continue; // only the air outside the ground
      for(int i=0;i<12;i++){ vec3 p=ro+rd*(a+(float(i)+.5)*ds); float r=length(p),mu=dot(p/r,uSun),g=exp(-max(0.,r-R)/48.)*ds; od+=g; sc+=g*mix(vec3(.95,.42,.18),vec3(.20,.46,1.),smoothstep(-.08,.28,mu))*smoothstep(-.22,.15,mu); } }
    float th=1.-exp(-od*.00055); col=col*(1.-th*vec3(.10,.2,.35))+(od>0.?sc/od:vec3(0))*th*.62; }
  if(!hit) col+=T*stars(rd);
  col*=1.12; col=clamp((col*(2.51*col+.03))/(col*(2.43*col+.59)+.14),0.,1.); col=pow(col,vec3(1./2.2)); col+=(h13(vec3(gl_FragCoord.xy,1.))-.5)/255.;
  o=vec4(col,1.); gl_FragDepth=dep;
}`;

// Screen-space thick line segments: flow streaks and the craft's track.
export const LINE_VS = HEAD + `
layout(location=0) in vec3 a0; layout(location=1) in vec3 a1; uniform mat4 uVP; uniform vec2 uRes; uniform float uF,uLen,uW,uFog; uniform vec3 uCam; uniform int uKind; out vec4 c; out float s;
void main(){ vec3 A=a0,B=a1; if(uKind==0){ vec3 p=mix(a0,a1,uF),v=(a1-a0)*uLen; float m=length(v); v*=min(1.,420./max(m,1e-3)); A=p-v; B=p; float up=dot(normalize(a1-a0+1e-6),normalize(p)); float f=smoothstep(20.,200.,m);
   c=vec4(mix(vec3(.78,.80,.80),up>0.?vec3(1.,.63,.26):vec3(.42,.72,1.),smoothstep(.2,.75,abs(up))),.18+.6*f); } else { float r=length(a1); c=uKind==2?vec4(.55,.88,1.,(gl_InstanceID&3)<2?.95:.12):vec4(mix(vec3(1.,.45,.35),vec3(.72,1.,.55),smoothstep(5400.,6371.,r)),.95); }
  vec4 P=uVP*vec4(A/R,1.),Q=uVP*vec4(B/R,1.); float e=float(gl_VertexID&1),k=float(gl_VertexID>>1)*2.-1.; if(P.w<1e-4||Q.w<1e-4){ gl_Position=vec4(2,2,2,1); return; }
  vec2 d=(Q.xy/Q.w-P.xy/P.w)*uRes; float l=length(d); d=l>1e-4?d/l:vec2(1,0); vec4 z=mix(P,Q,e); float w=uW*(uKind==0?mix(.35,1.,e):1.); z.xy+=vec2(-d.y,d.x)*k*w/uRes*z.w; if(uKind==0) c.a*=mix(.0,1.,e); if(uFog>0.) c.a*=exp(-length(B/R-uCam)*R/uFog); gl_Position=z; s=k; }`;
export const LINE_FS = HEAD + `in vec4 c; in float s; uniform float uA; out vec4 o; void main(){ o=vec4(c.rgb,c.a*uA*(1.-s*s*.6)); }`;
export const CRAFT_VS = HEAD + `layout(location=0) in vec3 p; layout(location=1) in vec3 n; layout(location=2) in vec3 c; uniform mat4 uVP; uniform mat3 uB; uniform vec3 uP; uniform float uS; out vec3 vn_,vc,vp,lp; void main(){ vec3 w=uP+uB*p*uS; vn_=uB*n; vc=c; vp=w; lp=p; gl_Position=uVP*vec4(w,1.); }`;
// Vertex colour r >= 2 marks a diamond pane, >= 3 a lamp.
export const CRAFT_FS = HEAD + NOISE + `in vec3 vn_,vc,vp,lp; uniform vec3 uSun,uCam,uGlow,uVel; uniform float uA,uTime,uHeat,uGold; out vec4 o;
void main(){ vec3 n=normalize(vn_),v=normalize(uCam-vp); if(dot(n,v)<0.) n=-n; vec3 h=normalize(uSun+v); float d=max(0.,dot(n,uSun)),f=pow(1.-max(0.,dot(n,v)),3.); vec3 c;
  if(vc.r>=2.5){ c=vec3(1.,.55,.2)*(.8+.5*sin(uTime*3.)); }
  else if(vc.r>=1.5){ float fl=.5+.5*dot(reflect(-v,n),normalize(uSun+vec3(.3,.1,.5))); c=vec3(.40,.62,.74)*(.16+.30*d)+vec3(1.,.74,.40)*.34; c+=pow(max(0.,dot(n,h)),60.)*1.6+vec3(.5+.5*cos(fl*14.),.5+.5*cos(fl*14.+2.),.5+.5*cos(fl*14.+4.))*.18*pow(fl,2.)+f*.4*(uGlow+.2); }
  else { float g=vn(lp*46.)*.5+vn(lp*vec3(9.,9.,130.))*.5; vec3 b=mix(vc,vec3(1.,.70,.16),uGold*step(.7,vc.r)*step(vc.b,.2)); c=b*(.92+.16*g)*(.26+.95*d+.30*max(0.,dot(n,v)))+vec3(1.,.96,.9)*pow(max(0.,dot(n,h)),46.)*.55+f*(uGlow*.55+.08); c+=uGlow*.13*(.6-.5*n.z)*(.4+vc);
    float hot=uHeat*smoothstep(.15,.95,.55+.45*dot(n,uVel)+.18*g); c+=vec3(1.,.24,.03)*hot*hot*.42; }
  o=vec4(pow(clamp(c,0.,1.),vec3(.82)),uA); }`;
