// Vault Skyline: your Obsidian vault as a 3D city you can spin.
// City mode: each top-level folder is a skyscraper, each note a glowing window that is brighter the more recently it was edited.
// Hologram signs: up to four floating stat signs (vault stats, today, tasks, or any note's properties).
// Money mode (optional): each holding in a portfolio file is a skyscraper, height = value, green = profit, red = loss.
const { Plugin, ItemView, TFile, MarkdownRenderer, Component, PluginSettingTab, Setting, requestUrl, Notice } = require('obsidian');

const VIEW = 'vault-skyline';
// ---- License (Gumroad). Fill these two in after the Gumroad product exists. ----
const GUMROAD_PRODUCT_ID = 'BCu6CpnrF2IKAFvCsc9Q8Q==';   // Gumroad → product → Content → License key module → product_id
const BUY_URL = 'https://galaxystudent0.gumroad.com/l/vault-skyline';            // the Gumroad product page
const MAX_DEVICES = 10;          // one key works on this many activations
const RECHECK_DAYS = 14;         // quietly re-check the key this often (never blocks you when offline)
const SKIES = ['dusk', 'night', 'galaxy', 'day', 'live'];
const SIGN_TYPES = { off: 'Off', vault: 'Vault stats', today: 'Today', tasks: 'Tasks', note: 'Note properties' };
const SIGN_COLORS = { auto: 'Automatic', green: 'Green', red: 'Red', gold: 'Gold', purple: 'Purple', cyan: 'Cyan' };
const DEFAULTS = {
  exclude: 'Templates, Attachments',
  homeNote: '',
  stripNumbers: true,
  maxTowers: 20,
  sky: 'dusk',
  rememberSky: true,
  autoSpin: true,
  spinSpeed: 1,
  intro: true,
  density: 'medium',
  labels: true,
  labelCounts: true,
  clickOpens: 'panel',
  panelWidth: 440,
  signs: [
    { type: 'vault', color: 'auto', title: '', path: '', fields: '' },
    { type: 'today', color: 'auto', title: '', path: '', fields: '' },
    { type: 'tasks', color: 'auto', title: '', path: '', fields: '' },
    { type: 'off', color: 'auto', title: '', path: '', fields: '' },
  ],
  moneyMode: false,
  holdingsPath: 'Skyline/holdings.json',
  livePrices: false,
  licenseKey: '',
  licenseOk: false,
  licenseChecked: 0,
  licenseEmail: '',
};
const DAY = 864e5;
const FONT = 'Inter, "Segoe UI", system-ui, sans-serif';
const CELL = 16, STREET = 5.2; // block spacing and street width
const WIN_U = 0.62, WIN_V = 0.9; // window grid (must match the shader)

// ---------- helpers ----------
const hash = (s) => { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0) / 4294967296; };
const rng = (seed) => { let x = Math.floor(seed * 2 ** 31) || 1; return () => ((x = Math.imul(x ^ (x >>> 15), 2246822519) ^ Math.imul(x ^ (x >>> 13), 3266489917)) >>> 0) / 4294967296; };
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;
const lerp3 = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
const money = (v) => (v < 0 ? '−$' : '$') + Math.abs(v).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
let STRIP = true;
const label = (folder) => (STRIP ? folder.replace(/^\d+[\s._-]*/, '') || folder : folder).toUpperCase();
let COUNTS = true;
const tagSub = (wins) => { if (!COUNTS) return ''; const n = wins.length, today = wins.filter((w) => w.glow === 1).length; return today ? `${n} · ${today} NEW` : `${n}`; };
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const scale = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };

// ---------- sky palettes: [top, middle, horizon, fog, night (0 day to 1 night)] ----------
const PAL = {
  day: { top: [0.17, 0.39, 0.78], mid: [0.42, 0.62, 0.9], hor: [0.82, 0.86, 0.93], fog: [0.62, 0.68, 0.8], night: 0.0, fogD: 0.0012 },
  dusk: { top: [0.09, 0.08, 0.36], mid: [0.36, 0.22, 0.64], hor: [0.98, 0.34, 0.52], fog: [0.2, 0.11, 0.3], night: 0.9, fogD: 0.0019 },
  galaxy: { top: [0.012, 0.004, 0.04], mid: [0.06, 0.018, 0.15], hor: [0.36, 0.09, 0.52], fog: [0.1, 0.035, 0.2], night: 1.0, fogD: 0.0015 },
  night: { top: [0.006, 0.009, 0.03], mid: [0.025, 0.03, 0.085], hor: [0.17, 0.1, 0.22], fog: [0.045, 0.04, 0.09], night: 1.0, fogD: 0.0017 },
};
function palette(mode) {
  if (mode !== 'live') return PAL[mode];
  const d = new Date(), h = d.getHours() + d.getMinutes() / 60;
  const mixP = (a, b, t) => ({ top: lerp3(a.top, b.top, t), mid: lerp3(a.mid, b.mid, t), hor: lerp3(a.hor, b.hor, t), fog: lerp3(a.fog, b.fog, t), night: lerp(a.night, b.night, t), fogD: lerp(a.fogD, b.fogD, t) });
  const seg = [[0, 'night'], [5.5, 'night'], [6.6, 'dusk'], [8, 'day'], [16, 'day'], [17.2, 'dusk'], [18.6, 'night'], [24, 'night']];
  for (let i = 0; i < seg.length - 1; i++) if (h >= seg[i][0] && h <= seg[i + 1][0]) return mixP(PAL[seg[i][1]], PAL[seg[i + 1][1]], (h - seg[i][0]) / (seg[i + 1][0] - seg[i][0] || 1));
  return PAL.night;
}

// ---------- shaders ----------
const VS_SKY = `attribute vec2 aXY; varying vec2 vXY; void main(){ vXY=aXY; gl_Position=vec4(aXY,0.999,1.0); }`;
const FS_SKY = `precision highp float; varying vec2 vXY;
uniform vec3 uRt,uUp,uFw,uTop,uMid,uHor,uSun; uniform float uTan,uAsp,uNight,uTime,uGalaxy;
float h1(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
float h3(vec3 p){return fract(sin(dot(p,vec3(127.1,311.7,74.7)))*43758.5453);}
float n3(vec3 p){ vec3 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f);
  return mix(mix(mix(h3(i),h3(i+vec3(1,0,0)),f.x),mix(h3(i+vec3(0,1,0)),h3(i+vec3(1,1,0)),f.x),f.y),
             mix(mix(h3(i+vec3(0,0,1)),h3(i+vec3(1,0,1)),f.x),mix(h3(i+vec3(0,1,1)),h3(i+vec3(1,1,1)),f.x),f.y),f.z); }
float fbm(vec3 p){ float v=0.0,a=0.5; for(int i=0;i<5;i++){ v+=a*n3(p); p=p*2.03+vec3(1.7,9.2,3.1); a*=0.5; } return v; }
float stars(vec3 d,float dens,float sc){ vec2 sp=vec2(atan(d.z,d.x),asin(clamp(d.y,-1.0,1.0)))*sc; vec2 id=floor(sp), f=fract(sp)-0.5; float h=h1(id);
  return step(1.0-dens,h)*smoothstep(0.14,0.0,length(f-vec2(h-0.5,fract(h*7.0)-0.5)*0.5))*(0.55+0.45*sin(uTime*(1.5+h*3.0)+h*60.0)); }
void main(){
  vec3 d=normalize(uFw+uRt*vXY.x*uTan*uAsp+uUp*vXY.y*uTan); float e=d.y;
  vec3 col = e<0.0 ? uHor : (e<0.32 ? mix(uHor,uMid,smoothstep(-0.02,0.32,e)) : mix(uMid,uTop,smoothstep(0.32,0.95,e)));
  vec2 sd=normalize(uSun.xz+1e-4), dd=normalize(d.xz+1e-4);
  col += uHor*0.35*pow(max(dot(sd,dd),0.0),6.0)*exp(-max(e,0.0)*7.0)*(1.0-abs(uNight-0.5)*1.2)*(1.0-uGalaxy);
  if(uNight>0.6 && e>0.0 && uGalaxy<0.5){ col+=vec3(stars(d,0.014,140.0))*(uNight-0.6)*2.2*smoothstep(0.02,0.25,e); }
  if(uGalaxy>0.5){
    // nebula clouds, a glowing galactic band, dense stars and a ringed planet
    vec3 bn=normalize(vec3(0.68,0.5,-0.53)); float band=exp(-pow(dot(d,bn)/0.2,2.0));
    float neb=fbm(d*2.6+vec3(0.0,0.0,uTime*0.004)), neb2=fbm(d*5.5+vec3(4.0,1.0,2.0));
    vec3 c1=vec3(0.55,0.12,0.85), c2=vec3(0.95,0.25,0.65), c3=vec3(0.15,0.55,1.0);
    vec3 nc=mix(c1,c2,smoothstep(0.35,0.75,neb2)); nc=mix(nc,c3,smoothstep(0.62,0.85,neb)*0.6);
    float dust=smoothstep(0.45,0.8,neb);
    col+=nc*(0.16+1.1*band)*pow(dust,1.4)*smoothstep(-0.05,0.2,e);
    col+=vec3(1.0,0.85,1.0)*0.22*band*pow(fbm(d*14.0),3.0)*smoothstep(0.0,0.3,e);
    col*=1.0-0.55*band*smoothstep(0.55,0.75,fbm(d*9.0+3.0)); // dark dust lanes
    float st=stars(d,0.02,150.0)+stars(d,0.01,70.0)*1.6+stars(d,0.05,260.0)*0.5;
    col+=vec3(0.9,0.85,1.0)*st*(0.6+band)*smoothstep(0.0,0.2,e);
    vec3 pd=normalize(vec3(-0.5,0.15,-0.85)), pr=normalize(cross(pd,vec3(0,1,0))), pu=cross(pr,pd);
    float k=dot(d,pd);
    if(k>0.0){
      vec2 q=vec2(dot(d,pr),dot(d,pu))/k; float R=0.16;
      float ca=0.94, sa=0.34; vec2 rq=vec2(q.x*ca-q.y*sa, q.x*sa+q.y*ca);
      float re=length(vec2(rq.x,rq.y/0.24)); float rings=smoothstep(R*1.32,R*1.36,re)*smoothstep(R*2.3,R*2.2,re);
      rings*=0.55+0.45*sin(re*190.0)*sin(re*61.0); vec3 ringC=vec3(0.95,0.7,1.0)*rings*0.7;
      float pl=length(q);
      if(rq.y>0.0 && pl>R) col+=ringC;               // ring behind the planet
      if(pl<R){ vec3 n=normalize(vec3(q/R,sqrt(max(0.0,1.0-dot(q,q)/(R*R)))));
        float lit=clamp(dot(n,normalize(vec3(0.6,0.5,0.6))),0.0,1.0);
        float bands=fbm(vec3(q.y/R*6.0,q.x/R*1.5,1.0));
        vec3 pc=mix(vec3(0.25,0.08,0.45),vec3(0.95,0.55,0.85),bands)*(0.08+lit*1.1);
        col=mix(col,pc,smoothstep(R,R*0.985,pl)); col+=vec3(0.8,0.4,1.0)*pow(1.0-n.z,3.0)*0.6; }
      col+=vec3(0.6,0.25,0.9)*0.2*exp(-max(pl-R,0.0)*25.0)*step(R,pl);
      if(rq.y<=0.0) col+=ringC;                     // ring in front
    }
    col+=uHor*0.12*exp(-max(e,0.0)*12.0);
  } else {
    float s=dot(d,normalize(uSun));
    if(uNight>0.5){ col+=vec3(0.9,0.92,1.0)*smoothstep(0.9993,0.9996,s); col+=vec3(0.5,0.5,0.7)*0.15*pow(max(s,0.0),60.0); }
    else col+=vec3(1.0,0.85,0.6)*(smoothstep(0.9990,0.9994,s)+0.25*pow(max(s,0.0),40.0));
  }
  gl_FragColor=vec4(col,1.0);
}`;
const VS_GEO = `attribute vec3 aPos; attribute vec3 aN; attribute vec2 aUv; attribute vec4 aP; attribute vec3 aC; attribute float aD;
uniform mat4 uVP; uniform float uT; varying vec3 vPos; varying vec3 vN; varying vec2 vUv; varying vec4 vP; varying vec3 vC; varying float vTopNow; varying float vG;
void main(){
  // startup animation: each building rises floor by floor after its delay
  float dur=0.55+aP.w/75.0; float g=clamp((uT-aD)/dur,0.0,1.0); g=1.0-(1.0-g)*(1.0-g);
  vec3 p=aPos; float topNow=floor(g*aP.w/${WIN_V.toFixed(2)}+0.999)*${WIN_V.toFixed(2)};
  if(g<1.0){ p.y=min(p.y,topNow); if(g<=0.0) p.y=-2.0; }
  vPos=p; vN=aN; vUv=vec2(aUv.x, aN.y>0.5?aUv.y:p.y); vP=aP; vC=aC; vTopNow=topNow; vG=g;
  gl_Position=uVP*vec4(p,1.0);
}`;
const FS_GEO = (deriv) => `${deriv ? '#extension GL_OES_standard_derivatives : enable\n' : ''}precision highp float;
varying vec3 vPos; varying vec3 vN; varying vec2 vUv; varying vec4 vP; varying vec3 vC; varying float vTopNow; varying float vG;
uniform vec3 uCam,uFog,uHor; uniform float uNight,uFogD,uTime,uGalaxy;
float h1(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
void main(){
  vec3 wall=mix(vec3(0.30,0.32,0.38),vec3(0.018,0.016,0.036),pow(uNight,0.6));
  vec3 col; float kind=vP.z;
  if(kind>1.5 && kind<2.5){ col=vC*vP.y; }
  else if(kind>0.5 && kind<1.5){ col=vec3(1.0,0.74,0.3)*(0.55+0.9*uNight)*(0.8+0.2*vN.y); }
  else if(kind>2.5){ col=wall*0.9; }
  else if(vN.y>0.5){ col=wall*1.2+uHor*0.04; }
  else {
    vec2 g=vUv/vec2(${WIN_U.toFixed(2)},${WIN_V.toFixed(2)}); vec2 id=floor(g); vec2 f=fract(g);
    float inWin=step(0.15,f.x)*step(f.x,0.85)*step(0.2,f.y)*step(f.y,0.82);
    float seed=vP.x; float band=h1(vec2(id.y*0.37,seed*13.1)); float r=h1(id*vec2(1.0,1.31)+seed*17.0);
    float p=clamp(vP.y*(0.3+1.4*band*band),0.0,1.0);
    float lit=step(r,p)*step(0.5,id.y);
    vec3 warm=mix(vec3(1.0,0.72,0.36),vec3(1.0,0.9,0.66),h1(id+seed*3.3));
    warm=mix(warm,vec3(0.7,0.83,1.0),step(0.95,h1(id*2.3+seed)));
    warm=mix(warm,mix(vec3(0.9,0.55,1.0),vec3(0.45,0.8,1.0),step(0.7,h1(id*3.7+seed))),uGalaxy*0.55);
    if(vC.r+vC.g+vC.b>0.01) warm=vC;
    float bright=0.7+0.6*h1(id*5.1+seed);
    vec3 glass=wall*1.25+uHor*0.035;
    vec3 litc=warm*bright*mix(0.28,1.3,uNight);
    col=mix(wall,mix(glass,litc,lit),inWin);
    ${deriv ? `vec2 fw=fwidth(g); float aa=clamp(max(fw.x,fw.y)*1.6-0.35,0.0,1.0);
    vec3 avg=mix(wall,mix(glass,warm*mix(0.28,1.3,uNight),p*0.9),0.42); col=mix(col,avg,aa);` : ''}
    col+=vec3(1.0,0.68,0.38)*0.3*uNight*exp(-vPos.y*1.2);
    col+=uHor*0.045*smoothstep(0.4,1.0,vPos.y/max(vP.w,1.0));
    col*=0.78+0.22*abs(dot(vN,normalize(vec3(0.6,0.0,0.8))));
  }
  if(vG<0.995){ // the floor being built glows
    float edge=smoothstep(${(WIN_V*1.6).toFixed(2)},0.0,vTopNow-vPos.y);
    col=mix(col,col*0.35,0.5)+vec3(0.45,0.85,1.0)*(edge*1.6+(vN.y>0.5?0.9:0.0));
  }
  float d=length(vPos-uCam); float fog=1.0-exp(-d*uFogD); fog*=mix(1.0,0.7,smoothstep(0.0,80.0,vPos.y));
  gl_FragColor=vec4(mix(col,uFog,fog),1.0);
}`;
const VS_GROUND = `attribute vec2 aXZ; uniform mat4 uVP; varying vec3 vPos; void main(){ vPos=vec3(aXZ.x,0.0,aXZ.y); gl_Position=uVP*vec4(vPos,1.0); }`;
const FS_GROUND = `precision highp float; varying vec3 vPos;
uniform vec3 uCam,uFog,uHor,uMid,uTop; uniform float uNight,uFogD,uTime,uCell,uRoad,uLand,uShore,uReveal,uGalaxy;
float h1(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
void main(){
  vec2 p=vPos.xz; float r=length(p); vec3 col;
  {
    vec2 q=mod(p+uCell*0.5,uCell); vec2 dq=min(q,uCell-q); float m=min(dq.x,dq.y);
    float road=1.0-smoothstep(uRoad-0.15,uRoad+0.15,m);
    vec3 block=mix(vec3(0.27,0.28,0.31),vec3(0.012,0.011,0.022),uNight);
    vec3 roadc=mix(vec3(0.2,0.21,0.24),vec3(0.045,0.04,0.055),uNight);
    col=mix(block,roadc,road*(0.35+0.65*(1.0-smoothstep(uLand,uShore,r)))*smoothstep(uReveal+20.0,uReveal-20.0,r));
    col+=vec3(0.45,0.85,1.0)*0.5*exp(-pow((r-uReveal)/3.0,2.0))*road*step(uReveal,uLand+60.0);
    float lampLine=exp(-pow(m-uRoad*0.85,2.0)*6.0);
    float along=dq.x<dq.y? p.y : p.x; float lamps=pow(max(0.0,cos(along*6.2831/4.5)),24.0);
    float fade=(1.0-smoothstep(uLand,uShore,r))*smoothstep(uReveal,uReveal-25.0,r);
    col+=mix(vec3(1.0,0.66,0.32),vec3(0.85,0.4,1.0),uGalaxy)*uNight*(0.22*exp(-m*m*0.35)*road+0.9*lampLine*lamps)*(0.25+0.75*fade);
    float curb=smoothstep(uRoad+0.15,uRoad+0.35,m)*(1.0-smoothstep(uRoad+0.9,uRoad+1.1,m));
    col+=mix(vec3(0.05),vec3(0.025,0.022,0.035),uNight)*curb;
  }
  float d=length(vPos-uCam); float fog=1.0-exp(-d*uFogD);
  gl_FragColor=vec4(mix(col,uFog,fog),1.0);
}`;
const VS_PT = `attribute vec3 aPos; attribute vec4 aCol; uniform mat4 uVP; uniform float uPx; varying vec4 vCol;
void main(){ vec4 c=uVP*vec4(aPos,1.0); gl_Position=c; gl_PointSize=clamp(aCol.a*uPx/c.w,1.0,14.0); vCol=vec4(aCol.rgb,1.0); }`;
const FS_PT = `precision mediump float; varying vec4 vCol; void main(){ vec2 d=gl_PointCoord-0.5; float a=smoothstep(0.5,0.0,length(d)); gl_FragColor=vec4(vCol.rgb*a,a); }`;
const VS_Q = `attribute vec2 aXY; varying vec2 vUv; void main(){ vUv=aXY*0.5+0.5; gl_Position=vec4(aXY,0.0,1.0); }`;
const FS_BRIGHT = `precision mediump float; varying vec2 vUv; uniform sampler2D uT; void main(){ vec3 c=texture2D(uT,vUv).rgb; float l=max(c.r,max(c.g,c.b)); gl_FragColor=vec4(c*smoothstep(0.55,1.0,l),1.0); }`;
const FS_BLUR = `precision mediump float; varying vec2 vUv; uniform sampler2D uT; uniform vec2 uDir;
void main(){ vec3 s=texture2D(uT,vUv).rgb*0.227;
  s+=(texture2D(uT,vUv+uDir*1.385).rgb+texture2D(uT,vUv-uDir*1.385).rgb)*0.316;
  s+=(texture2D(uT,vUv+uDir*3.231).rgb+texture2D(uT,vUv-uDir*3.231).rgb)*0.07; gl_FragColor=vec4(s,1.0); }`;
const FS_COMP = `precision mediump float; varying vec2 vUv; uniform sampler2D uS; uniform sampler2D uB; uniform float uBloom;
void main(){ vec3 c=texture2D(uS,vUv).rgb+texture2D(uB,vUv).rgb*uBloom; vec2 v=vUv-0.5; c*=1.0-dot(v,v)*0.55; gl_FragColor=vec4(c,1.0); }`;

const VS_HOLO = `attribute vec3 aPos; attribute vec2 aUv; uniform mat4 uVP; varying vec2 vUv; varying vec3 vPos;
void main(){ vUv=aUv; vPos=aPos; gl_Position=uVP*vec4(aPos,1.0); }`;
const FS_HOLO = `precision highp float; varying vec2 vUv; varying vec3 vPos;
uniform sampler2D uTex; uniform vec3 uTint,uN,uCam; uniform float uTime,uBeam,uFogD,uAlpha;
void main(){
  float fog=exp(-length(vPos-uCam)*uFogD*0.55);
  if(uBeam>0.5){ float a=vUv.y; gl_FragColor=vec4(uTint*0.075*a*a*uAlpha*fog*(0.85+0.15*sin(uTime*9.0)),1.0); return; }
  vec2 uv=vUv; if(dot(uCam-vPos,uN)<0.0) uv.x=1.0-uv.x;
  float g=step(0.965,fract(sin(floor(uTime*7.0)*12.9898)*43758.5453));
  uv.x+=g*0.012*sin(uv.y*70.0+uTime*40.0);
  vec3 c=texture2D(uTex,uv).rgb;
  float scan=0.82+0.18*sin(uv.y*460.0-uTime*5.0);
  float flick=0.94+0.06*sin(uTime*23.0+uv.y*9.0)*sin(uTime*7.3);
  float sweep=smoothstep(0.06,0.0,abs(fract(uTime*0.18)-uv.y))*0.25;
  vec3 col=(c*0.8*scan*flick+uTint*(0.03+sweep*0.35))*uAlpha;
  float l=max(col.r,max(col.g,col.b));
  // dark glass behind the text so it reads against a bright sky; text and lines add light on top
  float a=clamp(0.7+l,0.0,1.0)*fog;
  gl_FragColor=vec4(col*fog,a);
}`;

// ---------- hologram signs ----------
const INTRO_END = 5.2; // seconds the startup animation takes
const SIGN_W = 22, SIGN_H = 27.5, TEX_W = 512, TEX_H = 640;
const TONE = { green: [110, 255, 160], red: [255, 105, 105], gold: [255, 200, 105], purple: [205, 150, 255], cyan: [110, 220, 255] };
const MONO = '"JetBrains Mono", "Cascadia Mono", Consolas, "SF Mono", monospace';
const fmtN = (n) => Number(n).toLocaleString('en-US');
const ago = (t) => { const m = (Date.now() - t) / 6e4; return m < 1 ? 'just now' : m < 60 ? `${Math.floor(m)} min ago` : m < 1440 ? `${Math.floor(m / 60)} h ago` : `${Math.floor(m / 1440)} d ago`; };
const startOfDay = (d = new Date()) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
// Each sign type returns what to draw: title, big number, a line under it, rows, footer, colour, and the note a click opens.
function signData(app, spec, home, excluded) {
  const files = app.vault.getMarkdownFiles().filter((f) => !excluded(f.path));
  const tone = (auto) => (spec.color && spec.color !== 'auto' ? spec.color : auto);
  const title = (def) => (spec.title || def).toUpperCase();
  const today0 = startOfDay(), week0 = today0 - 6 * DAY;
  if (spec.type === 'vault') {
    const folders = new Set(files.map((f) => (f.path.includes('/') ? f.path.slice(0, f.path.indexOf('/')) : ''))).size;
    const rl = app.metadataCache.resolvedLinks || {}; let links = 0; for (const k in rl) for (const j in rl[k]) links += rl[k][j];
    const tags = new Set(); for (const f of files) { const c = app.metadataCache.getFileCache(f); for (const t of (c && c.tags) || []) tags.add(t.tag.toLowerCase()); const ft = c && c.frontmatter && c.frontmatter.tags; for (const t of [].concat(ft || [])) tags.add(('#' + String(t).replace(/^#/, '')).toLowerCase()); }
    const newWeek = files.filter((f) => f.stat.ctime >= week0).length, editedWeek = files.filter((f) => f.stat.mtime >= week0).length;
    return { title: title('Vault'), state: 'LIVE', big: fmtN(files.length) + ' notes', sub: `▲ ${newWeek} new this week`, subTone: newWeek ? 'pos' : '', tone: tone('cyan'), path: home,
      rows: [{ k: 'Folders', v: fmtN(folders) }, { k: 'Links', v: fmtN(links) }, { k: 'Tags', v: fmtN(tags.size) }, { k: 'Edited · 7 days', v: fmtN(editedWeek) }], foot: 'updates live' };
  }
  if (spec.type === 'today') {
    const edited = files.filter((f) => f.stat.mtime >= today0).sort((a, b) => b.stat.mtime - a.stat.mtime), made = files.filter((f) => f.stat.ctime >= today0).length;
    const days = new Set(files.map((f) => startOfDay(new Date(f.stat.mtime)))); let streak = 0; for (let d = today0; days.has(d); d = startOfDay(new Date(d - 12 * 36e5))) streak++;
    const byFolder = {}; for (const f of edited) { const k = f.parent && f.parent.path !== '/' ? f.parent.path.split('/')[0] : 'Home'; byFolder[k] = (byFolder[k] || 0) + 1; }
    const top = Object.entries(byFolder).sort((a, b) => b[1] - a[1])[0];
    const last = edited[0];
    return { title: title('Today'), state: 'LIVE', big: `${edited.length} edited`, sub: `${made} new note${made === 1 ? '' : 's'} today`, subTone: made ? 'pos' : '', tone: tone('gold'), path: last ? last.path : home,
      rows: [{ k: 'Last edit', v: last ? `${last.basename.slice(0, 16)} · ${ago(last.stat.mtime)}` : '—' }, { k: 'Busiest folder', v: top ? `${label(top[0]).slice(0, 14)} · ${top[1]}` : '—' }, { k: 'Edit streak', v: `${streak} day${streak === 1 ? '' : 's'}`, tone: streak > 1 ? 'pos' : '' }],
      foot: new Date().toLocaleDateString('en-US', { weekday: 'long', month: 'short', day: 'numeric' }) };
  }
  if (spec.type === 'tasks') {
    let open = 0, done = 0; const per = [];
    for (const f of files) {
      const items = ((app.metadataCache.getFileCache(f) || {}).listItems || []).filter((li) => li.task !== undefined); if (!items.length) continue;
      const o = items.filter((li) => li.task === ' ').length; open += o; done += items.length - o; if (o) per.push([f, o]);
    }
    per.sort((a, b) => b[1] - a[1]); const pct = open + done ? Math.round((done / (open + done)) * 100) : 0;
    return { title: title('Tasks'), state: '', big: `${fmtN(open)} open`, sub: `${pct}% done · ${fmtN(done)} of ${fmtN(open + done)}`, subTone: pct >= 50 ? 'pos' : '', tone: tone(open ? 'purple' : 'green'), path: per[0] ? per[0][0].path : home,
      rows: per.slice(0, 4).map(([f, o]) => ({ k: f.basename.slice(0, 18), v: `${o} open` })).concat(per.length ? [] : [{ k: 'No open tasks', v: '✓', tone: 'pos' }]), foot: 'counts - [ ] checkboxes in your notes' };
  }
  if (spec.type === 'note') {
    const f = spec.path && (app.vault.getAbstractFileByPath(spec.path) || app.metadataCache.getFirstLinkpathDest(spec.path.replace(/\.md$/, ''), ''));
    if (!(f instanceof TFile)) return { title: title('Note'), state: '', big: 'Pick a note', sub: 'Settings → Vault Skyline → Signs', subTone: '', tone: tone('gold'), path: home, rows: [], foot: spec.path ? `not found: ${spec.path}` : '' };
    const fm = Object.assign({}, (app.metadataCache.getFileCache(f) || {}).frontmatter || {}); delete fm.position;
    const keys = spec.fields ? spec.fields.split(',').map((x) => x.trim()).filter(Boolean) : Object.keys(fm).filter((k) => !/^(tags|aliases|cssclasses?)$/i.test(k));
    const show = (v) => (v == null ? '—' : Array.isArray(v) ? v.join(', ') : typeof v === 'number' ? fmtN(v) : String(v));
    const num = (v) => (typeof v === 'number' ? v : parseFloat(String(v).replace(/[^0-9.\-]/g, '')));
    const firstNum = num(fm[keys[1]]);
    return { title: title(f.basename), state: '', big: show(fm[keys[0]]), sub: keys[1] ? `${keys[1]}: ${show(fm[keys[1]])}` : '', subTone: isFinite(firstNum) ? (firstNum < 0 ? 'neg' : 'pos') : '',
      tone: tone('green'), path: f.path, rows: keys.slice(2, 7).map((k) => ({ k, v: show(fm[k]) })), foot: keys[0] ? keys[0].toUpperCase() : 'add properties to this note' };
  }
  return null;
}
function drawSign(cv, d) {
  const c = cv.getContext('2d'), [R, G, B] = TONE[d.tone], rgba = (a) => `rgba(${R},${G},${B},${a})`;
  const W = TEX_W, H = TEX_H, pad = 34;
  c.clearRect(0, 0, W, H); c.fillStyle = '#000'; c.fillRect(0, 0, W, H);
  const bg = c.createLinearGradient(0, 0, 0, H); bg.addColorStop(0, rgba(0.2)); bg.addColorStop(0.5, rgba(0.07)); bg.addColorStop(1, rgba(0.14));
  c.fillStyle = bg; c.fillRect(8, 8, W - 16, H - 16);
  c.strokeStyle = rgba(0.75); c.lineWidth = 2; c.strokeRect(9, 9, W - 18, H - 18);
  c.strokeStyle = rgba(1); c.lineWidth = 6; const k = 34;
  for (const [x, y, sx, sy] of [[9, 9, 1, 1], [W - 9, 9, -1, 1], [9, H - 9, 1, -1], [W - 9, H - 9, -1, -1]]) { c.beginPath(); c.moveTo(x, y + sy * k); c.lineTo(x, y); c.lineTo(x + sx * k, y); c.stroke(); }
  const pos = '#7dffae', neg = '#ff7b7b', white = '#f4fff8', dim = rgba(0.78);
  const toneCol = (t) => (t === 'pos' ? pos : t === 'neg' ? neg : white);
  const fit = (text, font, size, maxW, min = 14) => { let sz = size; c.font = `${font} ${sz}px ${MONO}`; while (c.measureText(text).width > maxW && sz > min) { sz -= 1; c.font = `${font} ${sz}px ${MONO}`; } return sz; };
  if ('letterSpacing' in c) c.letterSpacing = '4px';
  c.textBaseline = 'alphabetic'; c.textAlign = 'left'; c.fillStyle = rgba(1);
  fit(d.title, '700', 26, W - pad * 2 - 110); c.fillText(d.title, pad, 70);
  if (d.state) { c.textAlign = 'right'; c.font = `700 20px ${MONO}`; c.fillStyle = d.state === 'LIVE' ? pos : '#c9c2b0'; c.fillText(d.state, W - pad, 68);
    c.beginPath(); c.arc(W - pad - c.measureText(d.state).width - 16, 61, 6, 0, Math.PI * 2); c.fill(); c.textAlign = 'left'; }
  if ('letterSpacing' in c) c.letterSpacing = '0px';
  c.shadowColor = rgba(0.9); c.shadowBlur = 18; c.fillStyle = white;
  fit(d.big, '700', 76, W - pad * 2, 30); c.fillText(d.big, pad, 162); c.shadowBlur = 0;
  // the change line, wrapped onto two lines if it is long
  c.fillStyle = d.tone === 'gold' ? rgba(1) : toneCol(d.subTone); c.font = `700 25px ${MONO}`;
  const words = d.sub.split(' '), lines = ['']; for (const w of words) { const t = lines[lines.length - 1] ? lines[lines.length - 1] + ' ' + w : w; if (c.measureText(t).width > W - pad * 2 && lines[lines.length - 1]) lines.push(w); else lines[lines.length - 1] = t; }
  let y = 204; for (const l of lines.slice(0, 2)) { c.fillText(l, pad, y); y += 32; }
  y += 6; c.fillStyle = rgba(0.45); c.fillRect(pad, y, W - pad * 2, 2); y += 12;
  const rows = d.rows.slice(0, 5), rowH = Math.min(62, (H - 70 - y) / Math.max(1, rows.length));
  for (const r of rows) {
    const mid = y + rowH / 2 + 8;
    if ('letterSpacing' in c) c.letterSpacing = '2px';
    c.textAlign = 'left'; c.fillStyle = dim; fit(r.k.toUpperCase(), '500', 20, 190); c.fillText(r.k.toUpperCase(), pad, mid);
    if ('letterSpacing' in c) c.letterSpacing = '0px';
    c.textAlign = 'right'; c.fillStyle = toneCol(r.tone); fit(r.v, '700', 25, W - pad * 2 - 200); c.fillText(r.v, W - pad, mid);
    y += rowH; c.fillStyle = rgba(0.16); c.fillRect(pad, y - 1, W - pad * 2, 1);
  }
  c.textAlign = 'left'; c.fillStyle = rgba(0.6); if ('letterSpacing' in c) c.letterSpacing = '2px';
  fit(d.foot, '500', 15, W - pad * 2, 10); c.fillText(d.foot, pad, H - 34);
  if ('letterSpacing' in c) c.letterSpacing = '0px';
}

// ---------- GL helpers ----------
function prog(gl, vs, fs) {
  const mk = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s)); return s; };
  const p = gl.createProgram(); gl.attachShader(p, mk(gl.VERTEX_SHADER, vs)); gl.attachShader(p, mk(gl.FRAGMENT_SHADER, fs)); gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
  const u = {}, a = {};
  for (let i = 0; i < gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); i++) { const n = gl.getActiveUniform(p, i).name; u[n] = gl.getUniformLocation(p, n); }
  for (let i = 0; i < gl.getProgramParameter(p, gl.ACTIVE_ATTRIBUTES); i++) { const n = gl.getActiveAttrib(p, i).name; a[n] = gl.getAttribLocation(p, n); }
  return { p, u, a };
}
function perspective(fovy, asp, n, f) { const t = 1 / Math.tan(fovy / 2); return [t / asp, 0, 0, 0, 0, t, 0, 0, 0, 0, (f + n) / (n - f), -1, 0, 0, (2 * f * n) / (n - f), 0]; }
function lookAt(e, fw, rt, up) { return [rt[0], up[0], -fw[0], 0, rt[1], up[1], -fw[1], 0, rt[2], up[2], -fw[2], 0, -dot(rt, e), -dot(up, e), dot(fw, e), 1]; }
function mul(a, b) { const o = new Array(16); for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) { let s = 0; for (let k = 0; k < 4; k++) s += a[k * 4 + r] * b[c * 4 + k]; o[c * 4 + r] = s; } return o; }

// geometry writer: pos3 n3 uv2 p4 c3 = 15 floats per vertex
const STRIDE = 16;
let DELAY = 0; // when the building being written starts rising in the startup animation (seconds)
function pushQuad(out, a, b, c, d, n, uva, uvb, uvc, uvd, P, C) {
  for (const [v, uv] of [[a, uva], [b, uvb], [c, uvc], [a, uva], [c, uvc], [d, uvd]]) out.push(v[0], v[1], v[2], n[0], n[1], n[2], uv[0], uv[1], P[0], P[1], P[2], P[3], C[0], C[1], C[2], DELAY);
}
function pushTri(out, a, b, c, n, P, C) { for (const v of [a, b, c]) out.push(v[0], v[1], v[2], n[0], n[1], n[2], 0, 0, P[0], P[1], P[2], P[3], C[0], C[1], C[2], DELAY); }
// a box from y0 to y1; side uv = (distance along the face, height) so windows line up floor to floor
function pushBox(out, x, z, w, d, y0, y1, P, C, kind = 0) {
  const x0 = x - w / 2, x1 = x + w / 2, z0 = z - d / 2, z1 = z + d / 2, Pk = [P[0], P[1], kind, P[3]];
  const sides = [[[x0, z1], [x1, z1], [0, 0, 1]], [[x1, z1], [x1, z0], [1, 0, 0]], [[x1, z0], [x0, z0], [0, 0, -1]], [[x0, z0], [x0, z1], [-1, 0, 0]]];
  for (const [[ax, az], [bx, bz], n] of sides) {
    const L = Math.hypot(bx - ax, bz - az);
    pushQuad(out, [ax, y0, az], [bx, y0, bz], [bx, y1, bz], [ax, y1, az], n, [0, y0], [L, y0], [L, y1], [0, y1], Pk, C);
  }
  pushQuad(out, [x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0], [0, 1, 0], [0, 0], [0, 0], [0, 0], [0, 0], Pk, C);
}

class SkylineView extends ItemView {
  constructor(leaf, plugin) {
    super(leaf); this.plugin = plugin; this.S = plugin.settings; this.mode = 'city'; this.sky = this.S.sky || 'dusk'; this.flashes = new Map(); this.hover = null;
    this.yaw = 0.75; this.pitch = 0.2; this.dist = 200; this.target = [0, 20, 0]; this.lastInput = 0; this.dragging = false; this.spin = this.S.autoSpin;
  }
  getViewType() { return VIEW; }
  getDisplayText() { return 'Vault Skyline'; }
  getIcon() { return 'building-2'; }

  async onOpen() {
    const root = (this.root = this.contentEl); root.empty(); root.addClass('vs-root');
    this.canvas = root.createEl('canvas', { cls: 'vs-canvas' });
    this.overlay = root.createEl('canvas', { cls: 'vs-overlay' });
    const bar = root.createDiv({ cls: 'vs-bar' });
    bar.createSpan({ cls: 'vs-title', text: 'VAULT SKYLINE' });
    this.btnCity = bar.createEl('button', { cls: 'vs-btn on', text: 'City' });
    this.btnMoney = bar.createEl('button', { cls: 'vs-btn', text: 'Money' });
    this.btnSky = bar.createEl('button', { cls: 'vs-btn', text: 'Sky: Dusk' });
    this.btnSpin = bar.createEl('button', { cls: 'vs-btn' + (this.spin ? ' on' : ''), text: 'Spin' });
    this.btnBuild = bar.createEl('button', { cls: 'vs-btn', text: 'Build' }); this.btnBuild.title = 'Replay the startup animation';
    this.btnBuild.onclick = () => this.replay();
    this.btnHelp = bar.createEl('button', { cls: 'vs-btn', text: '?' }); this.btnHelp.title = 'How to use Vault Skyline';
    this.btnHelp.onclick = () => this.showHelp();
    this.stat = bar.createSpan({ cls: 'vs-stat' });
    this.btnMoney.toggle(!!this.S.moneyMode);
    this.btnCity.onclick = () => this.setMode('city');
    this.btnMoney.onclick = () => this.setMode('money');
    const skyLabel = () => this.btnSky.setText('Sky: ' + this.sky[0].toUpperCase() + this.sky.slice(1));
    if (!SKIES.includes(this.sky)) this.sky = 'dusk';
    skyLabel(); this.skyLabel = skyLabel;
    this.btnSky.onclick = () => {
      this.sky = SKIES[(SKIES.indexOf(this.sky) + 1) % SKIES.length]; skyLabel();
      if (this.S.rememberSky) { this.S.sky = this.sky; this.plugin.saveSettings(false); }
    };
    this.btnSpin.onclick = () => { this.spin = !this.spin; this.btnSpin.toggleClass('on', this.spin); };
    this.tip = root.createDiv({ cls: 'vs-tip' });
    // reader panel: clicked notes open here, on top of the city, like Rho Network
    this.box = root.createDiv({ cls: 'vs-box' });
    const grip = this.box.createDiv({ cls: 'vs-box-grip' }); grip.title = 'Drag to resize';
    const head = this.box.createDiv({ cls: 'vs-box-bar' });
    const names = head.createDiv({ cls: 'vs-box-names' });
    this.boxTitle = names.createDiv({ cls: 'vs-box-title' }); this.boxPath = names.createDiv({ cls: 'vs-box-path' });
    const open = head.createEl('button', { cls: 'vs-btn', text: 'Open ↗' }); open.title = 'Open in a tab';
    open.onclick = () => { const f = this.shown && this.shown !== '__help__' && this.app.vault.getAbstractFileByPath(this.shown); if (f instanceof TFile) this.app.workspace.getLeaf('tab').openFile(f); };
    const close = head.createEl('button', { cls: 'vs-btn', text: '✕' }); close.title = 'Close (Esc)'; close.onclick = () => this.closeNote();
    this.boxBody = this.box.createDiv({ cls: 'vs-box-body markdown-rendered' });
    this.boxBody.addEventListener('click', (e) => this.boxClick(e));
    if (this.S.panelWidth > 260) this.box.style.width = this.S.panelWidth + 'px';
    grip.addEventListener('pointerdown', (e) => {
      e.preventDefault(); const x0 = e.clientX, w0 = this.box.offsetWidth; grip.setPointerCapture(e.pointerId);
      const move = (ev) => { this.box.style.width = clamp(w0 + x0 - ev.clientX, 280, this.W - 80) + 'px'; };
      const up = () => { grip.removeEventListener('pointermove', move); grip.removeEventListener('pointerup', up); this.S.panelWidth = this.box.offsetWidth; this.plugin.saveSettings(false); };
      grip.addEventListener('pointermove', move); grip.addEventListener('pointerup', up);
    });
    this.registerDomEvent(this.vwin(), 'keydown', (e) => { if (e.key === 'Escape' && this.shown && this.app.workspace.getActiveViewOfType(SkylineView) === this) this.closeNote(); });
    this.key = root.createDiv({ cls: 'vs-key' });
    this.lock = root.createDiv({ cls: 'vs-lock' }); this.buildLock();
    this.o2 = this.overlay.getContext('2d');
    try { this.initGL(); } catch (e) {
      console.error('Vault Skyline: WebGL failed', e);
      root.createDiv({ cls: 'vs-err', text: "Vault Skyline needs WebGL, which isn't available here." }); return;
    }
    // Use the view's own window: in a popped-out window, main-window observers and frames never fire.
    const win = this.vwin(); this.rafWin = win;
    this.ro = new win.ResizeObserver(() => this.resize()); this.ro.observe(root);
    this.wire();
    await this.rebuild(true);
    this.resize();
    const loop = (t) => { if (this.closed) return; try { this.frame(t); } catch (e) { console.error('Vault Skyline', e); } this.raf = win.requestAnimationFrame(loop); };
    this.raf = win.requestAnimationFrame(loop);
    this.refreshSigns(); this.registerInterval(window.setInterval(() => this.refreshSigns(), 2000));
    this.registerInterval(window.setInterval(() => { if (this.mode === 'money') this.rebuild(); }, 30000));
    this.registerInterval(window.setInterval(() => { if (this.mode === 'city') this.rebuild(); }, 60000));
  }
  async onClose() { this.closed = true; if (this.boxComp) this.removeChild(this.boxComp); (this.rafWin || window).cancelAnimationFrame(this.raf); if (this.ro) this.ro.disconnect(); }
  vwin() { return (this.contentEl && this.contentEl.win) || window; }

  initGL() {
    const gl = this.canvas.getContext('webgl', { antialias: true, alpha: false, premultipliedAlpha: false });
    if (!gl) throw new Error('no webgl');
    this.gl = gl;
    const deriv = !!gl.getExtension('OES_standard_derivatives');
    this.P = {
      sky: prog(gl, VS_SKY, FS_SKY), geo: prog(gl, VS_GEO, FS_GEO(deriv)), ground: prog(gl, VS_GROUND, FS_GROUND), pt: prog(gl, VS_PT, FS_PT),
      holo: prog(gl, VS_HOLO, FS_HOLO), bright: prog(gl, VS_Q, FS_BRIGHT), blur: prog(gl, VS_Q, FS_BLUR), comp: prog(gl, VS_Q, FS_COMP),
    };
    this.quad = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, this.quad); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]), gl.STATIC_DRAW);
    this.groundBuf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, this.groundBuf); const G = 3000;
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-G, -G, G, -G, -G, G, -G, G, G, -G, G, G]), gl.STATIC_DRAW);
    this.cityBuf = gl.createBuffer(); this.noteBuf = gl.createBuffer(); this.ptBuf = gl.createBuffer(); this.holoBuf = gl.createBuffer();
    this.signs = [0, 1, 2, 3].map(() => {
      const cv = document.createElement('canvas'); cv.width = TEX_W; cv.height = TEX_H;
      const tex = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, tex);
      for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
      return { cv, tex, key: '', data: null, path: '' };
    });
    this.ringA = 0;
  }
  makeTarget(w, h, depth) {
    const gl = this.gl, tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
    const fb = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, fb); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    if (depth) { const rb = gl.createRenderbuffer(); gl.bindRenderbuffer(gl.RENDERBUFFER, rb); gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT16, w, h); gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, rb); }
    const ok = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return ok ? { fb, tex, w, h } : null;
  }

  wire() {
    const cv = this.overlay;
    let px = 0, py = 0, moved = 0;
    cv.addEventListener('pointerdown', (e) => { if (this.intro < 1) this.touchedIntro = true; this.dragging = true; px = e.clientX; py = e.clientY; moved = 0; cv.setPointerCapture(e.pointerId); this.lastInput = performance.now(); });
    cv.addEventListener('pointermove', (e) => {
      if (this.dragging) {
        const dx = e.clientX - px, dy = e.clientY - py; px = e.clientX; py = e.clientY; moved += Math.abs(dx) + Math.abs(dy);
        this.yaw -= dx * 0.005; this.pitch = clamp(this.pitch + dy * 0.004, 0.04, 1.3); this.lastInput = performance.now(); this.tip.style.display = 'none';
      } else this.onMove(e);
    });
    cv.addEventListener('pointerup', (e) => { this.dragging = false; if (moved < 5) this.onClick(e); });
    cv.addEventListener('pointerleave', () => { this.hover = null; this.tip.style.display = 'none'; this.noteDirty = true; });
    cv.addEventListener('wheel', (e) => { e.preventDefault(); this.dist = clamp(this.dist * Math.exp(e.deltaY * 0.0011), 18, this.maxDist || 900); this.lastInput = performance.now(); }, { passive: false });
    cv.addEventListener('dblclick', () => { this.yaw = 0.75; this.pitch = 0.2; this.dist = this.homeDist; this.target = [0, this.camY, 0]; });
  }
  replay() { this.touchedIntro = false; this.yaw = 0.75; this.pitch = 0.2; this.dist = this.homeDist; this.target = [0, this.camY, 0]; this.introAt = performance.now(); }
  // locked preview: the city keeps spinning behind a card that asks for a license key
  buildLock() {
    const L = this.lock; L.empty();
    const card = L.createDiv({ cls: 'vs-lock-card' });
    card.createDiv({ cls: 'vs-lock-title', text: 'VAULT SKYLINE' });
    card.createDiv({ cls: 'vs-lock-sub', text: 'Paste the license key from your Gumroad receipt to unlock your city.' });
    const input = card.createEl('input', { cls: 'vs-lock-input', type: 'text', placeholder: 'XXXXXXXX-XXXXXXXX-XXXXXXXX-XXXXXXXX' });
    input.value = this.plugin.settings.licenseKey || '';
    const row = card.createDiv({ cls: 'vs-lock-row' });
    const go = row.createEl('button', { cls: 'mod-cta', text: 'Unlock' });
    const buy = row.createEl('button', { text: 'Buy a license' });
    const msg = card.createDiv({ cls: 'vs-lock-msg' });
    const run = async () => {
      go.disabled = true; msg.setText('Checking…');
      const r = await this.plugin.activate(input.value); go.disabled = false; msg.setText(r.message); this.updateLock();
    };
    go.onclick = run; input.addEventListener('keydown', (e) => { if (e.key === 'Enter') run(); });
    buy.onclick = () => { if (BUY_URL) window.open(BUY_URL); else new Notice('The store link is not set up yet.'); };
    card.createDiv({ cls: 'vs-lock-foot', text: 'One key works on up to ' + MAX_DEVICES + ' devices. Checking a key sends only the key to Gumroad.' });
    this.updateLock();
  }
  updateLock() { this.lock.toggleClass('open', !this.plugin.settings.licenseOk); this.root && this.root.toggleClass('vs-locked', !this.plugin.settings.licenseOk); }
  // the "?" button: a short guide in the reader panel
  async showHelp() {
    this.shown = '__help__'; this.box.addClass('open'); this.boxTitle.setText('How to use Vault Skyline'); this.boxPath.setText('guide');
    if (this.boxComp) this.removeChild(this.boxComp);
    const comp = (this.boxComp = new Component()); this.addChild(comp); this.boxBody.empty();
    await MarkdownRenderer.render(this.app, HELP, this.boxBody, '', comp);
  }
  applySettings() {
    this.S = this.plugin.settings; this.updateLock(); this.btnMoney.toggle(!!this.S.moneyMode);
    if (!this.S.moneyMode && this.mode === 'money') this.mode = 'city';
    this.btnCity.toggleClass('on', this.mode === 'city'); this.btnMoney.toggleClass('on', this.mode === 'money');
    if (this.S.panelWidth > 260) this.box.style.width = this.S.panelWidth + 'px';
    for (const sg of this.signs || []) sg.key = '';
    this.noIntro = true; this.rebuild(true).then(() => { this.noIntro = false; this.refreshSigns(); });
  }
  setMode(m) { this.mode = m; this.btnCity.toggleClass('on', m === 'city'); this.btnMoney.toggleClass('on', m === 'money'); this.rebuild(true); }
  resize() {
    const r = this.contentEl.getBoundingClientRect(), d = Math.min(2, this.vwin().devicePixelRatio || 1);
    this.W = Math.max(200, r.width); this.H = Math.max(200, r.height); this.dpr = d;
    for (const cv of [this.canvas, this.overlay]) { cv.width = Math.round(this.W * d); cv.height = Math.round(this.H * d); cv.style.width = this.W + 'px'; cv.style.height = this.H + 'px'; }
    this.o2.setTransform(d, 0, 0, d, 0, 0);
    if (this.gl) {
      const w = this.canvas.width, h = this.canvas.height;
      this.rtScene = this.makeTarget(w, h, true);
      this.rtA = this.makeTarget(Math.max(1, w >> 1), Math.max(1, h >> 1)); this.rtB = this.makeTarget(Math.max(1, w >> 1), Math.max(1, h >> 1));
    }
  }

  // ---------- city model ----------
  async rebuild(resetCam = false) {
    const mains = this.mode === 'money' ? await this.moneyTowers() : this.vaultTowers();
    const R = Math.max(7, Math.ceil(Math.max(1, ...mains.map((t) => Math.max(Math.abs(t.x), Math.abs(t.z)))) / CELL) + 5);
    this.R = R;
    const geo = [], boxes = [], beacons = [];
    const put = (b, P, C, owner, kind = 0) => { pushBox(geo, b.x, b.z, b.w, b.d, b.y0, b.y1, P, C, kind); boxes.push({ min: [b.x - b.w / 2, b.y0, b.z - b.d / 2], max: [b.x + b.w / 2, b.y1, b.z + b.d / 2], owner }); };
    // main towers (folder towers go up after the city, Home last)
    let order = 0;
    for (const t of mains) {
      const P = [t.seed, t.lit, 0, t.h], C = t.color || [0, 0, 0];
      DELAY = t.delay = t.isHome ? 2.3 : 1.25 + order++ * (1.1 / Math.max(1, mains.length));
      const tiers = t.h > 40 && !t.money ? [[1, 0.62], [0.84, 0.86], [0.7, 1]] : [[1, 1]];
      let y0 = 0; t.boxes = [];
      for (const [s, frac] of tiers) { const b = { x: t.x, z: t.z, w: t.w * s, d: t.d * s, y0, y1: t.h * frac }; put(b, P, C, t); t.boxes.push(b); y0 = b.y1; }
      const topB = t.boxes[t.boxes.length - 1];
      if (t.crown) {
        const { x, z } = t, hw = topB.w / 2, hd = topB.d / 2, y = topB.y1, apex = [x, y + t.crown, z];
        const cs = [[x - hw, y, z + hd], [x + hw, y, z + hd], [x + hw, y, z - hd], [x - hw, y, z - hd]];
        for (let i = 0; i < 4; i++) { const a = cs[i], b = cs[(i + 1) % 4], n = norm(cross(sub(b, a), sub(apex, a))); pushTri(geo, a, b, apex, n, [t.seed, 1, 1, t.h], [0, 0, 0]); }
        put({ x, z, w: 0.35, d: 0.35, y0: y + t.crown - 0.5, y1: y + t.crown + 16 }, [t.seed, 0, 0, t.h], [0, 0, 0], t, 3);
        beacons.push([x, y + t.crown + 16.4, z]); t.top = y + t.crown + 17;
      } else if (t.antenna) {
        put({ x: t.x, z: t.z, w: 0.3, d: 0.3, y0: topB.y1, y1: topB.y1 + t.antenna }, [t.seed, 0, 0, t.h], [0, 0, 0], t, 3);
        beacons.push([t.x, topB.y1 + t.antenna + 0.3, t.z]); t.top = topB.y1 + t.antenna + 1;
      } else t.top = topB.y1 + 1;
    }
    // sign plazas: one on each side of downtown (north, east, south, west), just past your towers
    const ext = Math.max(0, ...mains.map((t) => Math.max(Math.abs(t.x), Math.abs(t.z)) + Math.max(t.w, t.d) / 2));
    const D = Math.max(Math.ceil((ext + CELL * 1.9) / CELL), R - 1) * CELL;
    const nS = this.activeSigns().length;
    this.spots = Array.from({ length: nS }, (_, k) => { const a = (k / nS) * Math.PI * 2; return { x: Math.round(Math.sin(a) * D), z: Math.round(Math.cos(a) * D), y: 32 + SIGN_H / 2 + 1.5 }; });
    DELAY = 2.2;
    for (const sp of this.spots) {
      put({ x: sp.x, z: sp.z, w: 4.2, d: 4.2, y0: 0, y1: 4 }, [0.3, 0, 0, 30], [0, 0, 0], null, 3); // footing
      put({ x: sp.x, z: sp.z, w: 1.6, d: 1.6, y0: 4, y1: 30 }, [0.3, 0, 0, 30], [0, 0, 0], null, 3); // slim mast
      put({ x: sp.x, z: sp.z, w: 4.2, d: 4.2, y0: 30, y1: 30.6 }, [0.3, 1, 1, 30], [0, 0, 0], null, 1); // glowing projector rim
    }
    // filler city: blocks split into lots, taller toward the middle
    const taken = mains.map((t) => [t.x, t.z, Math.max(t.w, t.d) / 2 + 3]).concat(this.spots.map((sp) => [sp.x, sp.z, 6.5]));
    const r = rng(0.4271), lot = (CELL - STREET) / 2, rd = rng(0.7771);
    for (let i = -R; i <= R; i++) for (let j = -R; j <= R; j++) {
      const bc = [i * CELL, j * CELL], dist = Math.hypot(bc[0], bc[1]) / (R * CELL);
      if (dist > 0.98) continue;
      // each block gets one wide building or two side by side, with open space around them
      const inner = CELL - STREET - 1.6, two = r() < 0.4, spots = [];
      if (r() < ({ low: 0.45, medium: 0.12, high: -0.1 }[this.S.density] ?? 0.12) + dist * 0.2) continue;
      if (two) { const alongX = r() < 0.5, off = inner / 4 + 0.4; for (const sgn of [-1, 1]) spots.push([bc[0] + (alongX ? sgn * off : 0), bc[1] + (alongX ? 0 : sgn * off), alongX ? inner / 2 - 1.4 - r() * 0.8 : inner * (0.55 + r() * 0.25), alongX ? inner * (0.55 + r() * 0.25) : inner / 2 - 1.4 - r() * 0.8]); }
      else spots.push([bc[0] + (r() - 0.5) * 1.2, bc[1] + (r() - 0.5) * 1.2, inner * (0.5 + r() * 0.3), inner * (0.5 + r() * 0.3)]);
      for (const [cx, cz, w, d] of spots) {
        if (taken.some(([tx, tz, tr]) => Math.abs(tx - cx) < tr + w / 2 && Math.abs(tz - cz) < tr + d / 2)) continue;
        const core = Math.exp(-Math.pow(dist / 0.62, 2)), spike = r() < 0.06 ? 20 + r() * 35 : 0;
        let h = 5 + r() * 9 + Math.pow(r(), 2.4) * 80 * core + core * 8 + spike * (0.4 + core);
        const nearSign = Math.min(1e9, ...this.spots.map((sp) => Math.hypot(sp.x - cx, sp.z - cz)));
        if (nearSign < CELL * 2.2) h = Math.min(h, 5 + r() * 5 + Math.max(0, nearSign - CELL) * 0.35); // keep the buildings around each sign low
        const P = [r(), 0.18 + r() * 0.5, 0, h], seed = P[0];
        DELAY = 0.15 + dist * 1.3 + rd() * 0.45;
        const tiers = h > 35 && r() < 0.6 ? [[1, 0.6], [0.78, 0.85], [0.58, 1]] : h > 22 && r() < 0.5 ? [[1, 0.75], [0.75, 1]] : [[1, 1]];
        let y0 = 0, topW = w, topD = d;
        for (const [s, frac] of tiers) { put({ x: cx, z: cz, w: w * s, d: d * s, y0, y1: h * frac }, P, [0, 0, 0], null); y0 = h * frac; topW = w * s; topD = d * s; }
        if (h > 45 && r() < 0.45) { const ah = 6 + r() * 12; put({ x: cx, z: cz, w: 0.25, d: 0.25, y0: h, y1: h + ah }, [seed, 0, 0, h], [0, 0, 0], null, 3); beacons.push([cx, h + ah + 0.3, cz]); }
        else if (h > 15 && r() < 0.3) put({ x: cx - topW * 0.2, z: cz - topD * 0.2, w: 1.4, d: 1.4, y0: h, y1: h + 1.3 }, [seed, 0, 0, h], [0, 0, 0], null, 3);
      }
    }
    DELAY = 0;
    if (resetCam) { this.introAt = this.S.intro && !this.noIntro ? performance.now() : 0; this.touchedIntro = false; }
    const gl = this.gl;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.cityBuf); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(geo), gl.STATIC_DRAW);
    this.cityCount = geo.length / STRIDE; this.boxes = boxes; this.mains = mains; this.beacons = beacons;
    this.buildNotes(); this.noteDirty = true;
    const tall = Math.max(30, ...mains.map((t) => t.top || 0));
    this.homeDist = Math.max(170, R * CELL * 1.25 + tall * 0.5, tall * 1.85); this.maxDist = this.homeDist * 3; this.camY = tall * 0.4;
    this.land = (R + 0.4) * CELL; this.shore = this.land + 160;
    if (resetCam) { this.dist = this.homeDist; this.target = [0, this.camY, 0]; }
    if (!this.cars) {
      const rc = rng(0.913);
      this.cars = Array.from({ length: 160 }, () => ({ axis: rc() < 0.5 ? 0 : 1, lane: Math.floor((rc() - 0.5) * 2 * R), p: rc() * 2 - 1, v: (0.0005 + rc() * 0.0012) * (rc() < 0.5 ? -1 : 1), side: rc() < 0.5 ? -0.8 : 0.8 }));
    }
  }
  // note windows: real windows on the main towers, aligned to the window grid
  buildNotes() {
    this.noteWins = [];
    for (const t of this.mains) {
      if (!t.wins || !t.wins.length) continue;
      const r = rng(hash(t.id + 'n')), slots = [], b0 = t.boxes[0];
      const faces = [[[b0.x - b0.w / 2, b0.z + b0.d / 2], [1, 0], [0, 0, 1], b0.w], [[b0.x + b0.w / 2, b0.z + b0.d / 2], [0, -1], [1, 0, 0], b0.d], [[b0.x + b0.w / 2, b0.z - b0.d / 2], [-1, 0], [0, 0, -1], b0.w], [[b0.x - b0.w / 2, b0.z - b0.d / 2], [0, 1], [-1, 0, 0], b0.d]];
      const maxRow = Math.floor(b0.y1 / WIN_V) - 1;
      faces.forEach(([o, u, n, len], fi) => { const cols = Math.floor(len / WIN_U); for (let row = 2; row < maxRow; row++) for (let c = 1; c < cols - 1; c++) slots.push({ fi, o, u, n, row, c, k: r() + (1 - row / maxRow) * 0.35 }); });
      slots.sort((a, b) => b.k - a.k);
      t.wins.forEach((w, i) => {
        const s = slots[i]; if (!s) return;
        const along = (s.c + 0.15) * WIN_U, wl = WIN_U * 0.7, y0 = (s.row + 0.2) * WIN_V, y1 = (s.row + 0.82) * WIN_V, off = 0.03;
        const p0 = [s.o[0] + s.u[0] * along + s.n[0] * off, y0, s.o[1] + s.u[1] * along + s.n[2] * off];
        const ud = [s.u[0], 0, s.u[1]];
        this.noteWins.push({ t, w, n: s.n, ud, p0, wl, y0, y1, center: add(p0, [ud[0] * wl / 2, (y1 - y0) / 2, ud[2] * wl / 2]) });
      });
    }
  }
  uploadNotes() {
    const out = [], now = performance.now();
    for (const nw of this.noteWins) {
      DELAY = nw.t.delay || 0;
      let col = nw.w.rgb, k = nw.w.glow * 1.6;
      const fl = nw.w.path && this.flashes.get(nw.w.path);
      if (fl) { const q = Math.max(0, 1 - (now - fl) / 2500); if (q > 0) { col = [1, 1, 1]; k = Math.max(k, 1 + q * 2); } else this.flashes.delete(nw.w.path); }
      if (this.hover && this.hover.nw === nw) { col = [1, 1, 1]; k = 2.6; }
      const a = nw.p0, b = add(a, scale(nw.ud, nw.wl)), c = [b[0], nw.y1, b[2]], d = [a[0], nw.y1, a[2]];
      pushQuad(out, [a[0], nw.y0, a[2]], [b[0], nw.y0, b[2]], c, d, nw.n, [0, 0], [0, 0], [0, 0], [0, 0], [0, k, 2, nw.t.h], col);
    }
    DELAY = 0;
    const gl = this.gl; gl.bindBuffer(gl.ARRAY_BUFFER, this.noteBuf); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(out), gl.DYNAMIC_DRAW);
    this.noteCount = out.length / STRIDE; this.noteDirty = this.flashes.size > 0;
  }
  excluded(path) {
    const list = String(this.S.exclude || '').split(',').map((x) => x.trim().replace(/^\/+|\/+$/g, '')).filter(Boolean);
    return path.startsWith('.') || list.some((x) => path === x || path.startsWith(x + '/'));
  }
  vaultTowers() {
    STRIP = !!this.S.stripNumbers; COUNTS = !!this.S.labelCounts;
    const now = Date.now(), groups = new Map();
    for (const f of this.app.vault.getMarkdownFiles()) {
      const top = f.path.includes('/') ? f.path.slice(0, f.path.indexOf('/')) : '';
      if (this.excluded(f.path)) continue;
      if (!groups.has(top)) groups.set(top, []);
      groups.get(top).push(f);
    }
    let lit = 0, total = 0;
    const list = [...groups].map(([folder, files]) => {
      files.sort((a, b) => b.stat.mtime - a.stat.mtime);
      const wins = files.map((f) => {
        const age = (now - f.stat.mtime) / DAY; total++; if (age < 1) lit++;
        return { path: f.path, name: f.basename, glow: age < 1 ? 1 : age < 7 ? 0.62 : age < 30 ? 0.32 : 0.14,
          rgb: age < 1 ? [1, 0.93, 0.62] : age < 7 ? [1, 0.8, 0.45] : [0.85, 0.62, 0.38], sub: age < 1 ? 'edited today' : age < 2 ? 'edited yesterday' : `edited ${Math.floor(age)} days ago` };
      });
      const home = files.find((f) => /^(home|index|readme|_index|start here)$/i.test(f.basename) || (folder && f.basename.toLowerCase() === folder.toLowerCase().split('/').pop()))
        || files.find((f) => /home|index/i.test(f.basename) && f.path.split('/').length <= 2) || files[0];
      return { folder, files, wins, home: home && home.path };
    });
    let homeG = list.find((g) => !g.folder), rest = list.filter((g) => g.folder).sort((a, b) => b.files.length - a.files.length);
    // too many folders: the smallest ones share one "MORE" tower
    const maxT = clamp(+this.S.maxTowers || 20, 1, 20);
    if (rest.length > maxT) {
      const extra = rest.splice(maxT - 1);
      const files = extra.flatMap((g) => g.files).sort((a, b) => b.stat.mtime - a.stat.mtime);
      rest.push({ folder: `+${extra.length} more`, files, wins: extra.flatMap((g) => g.wins), home: files[0] && files[0].path, merged: extra.map((g) => g.folder) });
    }
    // the Home tower: root notes, opening the chosen Home note
    const chosen = this.S.homeNote && (this.app.vault.getAbstractFileByPath(this.S.homeNote) || this.app.metadataCache.getFirstLinkpathDest(this.S.homeNote.replace(/\.md$/, ''), ''));
    if (!homeG) homeG = { folder: '', files: [], wins: [], home: null };
    if (chosen instanceof TFile) homeG.home = chosen.path;
    this.homePath = homeG.home || (rest[0] && rest[0].home) || null;
    const ring = [[1, 0], [0, 1], [-1, 0], [0, -1], [1, 1], [-1, 1], [-1, -1], [1, -1], [2, 0], [0, 2], [-2, 0], [0, -2], [2, 1], [1, 2], [-1, 2], [-2, 1], [-2, -1], [-1, -2], [1, -2], [2, -1]];
    const towers = []; let tallest = 40;
    rest.forEach((g, i) => {
      const [cx, cz] = ring[i % ring.length], r = rng(hash(g.folder)), n = g.files.length;
      const nm = g.merged ? g.folder.toUpperCase() : label(g.folder);
      const h = clamp(42 + n * 4 + r() * 10, 45, 105); tallest = Math.max(tallest, h);
      towers.push({ id: g.folder, name: nm, x: cx * CELL, z: cz * CELL, w: 6.6 + r() * 1.2, d: 6.6 + r() * 1.2, h, seed: r(), lit: 0.3, wins: g.wins, home: g.home,
        antenna: r() < 0.55 ? 8 + r() * 10 : 0, sub: `${n} note${n === 1 ? '' : 's'}`, labelSub: tagSub(g.wins) });
    });
    towers.push({ id: 'Home', name: 'HOME', x: 0, z: 0, w: 8.4, d: 8.4, h: tallest + 22, seed: 0.5, lit: 0.34, wins: homeG.wins, home: homeG.home, crown: 13, sub: `${homeG.files.length} notes`, labelSub: tagSub(homeG.wins), isHome: true });
    this.stat.setText(`${total} notes · ${lit} edited in 24h`);
    this.key.setText('drag to spin · scroll to zoom · double-click to reset · bright windows are your notes · hover to see one, click to read it · ? for help');
    this.districts = null;
    return towers;
  }
  async moneyTowers() {
    const f = this.app.vault.getAbstractFileByPath(this.S.holdingsPath);
    let cfg = null, bad = false;
    try { cfg = f instanceof TFile ? JSON.parse(await this.app.vault.read(f)) : null; } catch (e) { bad = true; }
    this.districts = [];
    if (!cfg) { this.stat.setText(bad ? 'Portfolio file has a mistake: see ? for the format' : `No portfolio file at ${this.S.holdingsPath}: see ?`); return []; }
    if (this.S.livePrices) this.plugin.refreshPrices(cfg);
    const prices = this.plugin.prices;
    const towers = []; let value = 0, cost = 0;
    const accts = cfg.accounts || [];
    accts.forEach((acct, ai) => {
      const rows = (acct.holdings || []).filter((h) => h && h.symbol).map((h) => ({ h: Object.assign({ cost: 0, shares: 0 }, h), v: (+h.shares || 0) * (prices[h.symbol] != null ? prices[h.symbol] : +h.price || +h.lastPrice || 0) })).sort((a, b) => b.v - a.v);
      const total = rows.reduce((a, x) => a + x.v, 0), keep = [], small = [];
      for (const x of rows) { value += x.v; cost += x.h.cost; (rows.length > 6 && x.v < Math.max(10, total * 0.04) ? small : keep).push(x); }
      const items = keep.map((x) => ({ id: (acct.name || '') + x.h.symbol, name: x.h.symbol, v: x.v, c: x.h.cost, list: '' }));
      if (small.length) items.push({ id: acct.name + 'small', name: `+${small.length}`, v: small.reduce((a, x) => a + x.v, 0), c: small.reduce((a, x) => a + x.h.cost, 0), list: small.map((x) => x.h.symbol).join(', ') + '\n' });
      // holdings sit on building lots along one street per account
      const zRow = Math.round(ai - (accts.length - 1) / 2) * CELL * 2, half = (CELL - STREET) / 4, lots = [];
      for (let k = -12; k <= 12; k++) lots.push(k * CELL - half, k * CELL + half);
      lots.sort((a, b) => Math.abs(a) - Math.abs(b) || a - b);
      const xs = lots.slice(0, items.length).sort((a, b) => a - b), x0 = xs[0] || 0;
      items.forEach((it, i) => {
        const pl = it.v - it.c, pct = it.c ? (pl / it.c) * 100 : 0, up = pl >= 0, r = rng(hash(it.id));
        towers.push({ id: it.id, name: it.name, x: xs[i], z: zRow, w: 5.2, d: 5.2, h: clamp(10 + Math.sqrt(it.v) * 4.2, 12, 110), seed: r(), money: true, up,
          lit: 0.25 + Math.min(0.6, Math.abs(pct) / 25), color: up ? [0.35, 1.0, 0.55] : [1.0, 0.36, 0.36], antenna: it.v > 250 ? 10 : 0, home: this.S.holdingsPath,
          sub: `${it.list}${money(it.v)} · ${up ? '+' : ''}${money(pl)} (${pct >= 0 ? '+' : '−'}${Math.abs(pct).toFixed(2)}%)`,
          pctText: `${pct >= 0 ? '▲' : '▼'} ${Math.abs(pct).toFixed(1)}%` });
      });
      this.districts.push({ name: String(acct.name || 'Account').toUpperCase(), p: [x0 - 4, 0.2, zRow + 5.5] });
    });
    const pl = value - cost;
    this.stat.setText(`${money(value)} · ${pl >= 0 ? '+' : ''}${money(pl)} (${pl >= 0 ? '+' : '−'}${cost ? Math.abs((pl / cost) * 100).toFixed(2) : 0}%)`);
    this.key.setText(`building = a holding · height = value · green = profit · red = loss · hover for numbers${this.S.livePrices ? ' · live prices' : ''}`);
    return towers;
  }

  activeSigns() { return this.S.signs.filter((sp) => sp && sp.type && sp.type !== 'off').slice(0, 4); }
  refreshSigns() {
    if (!this.gl || !this.signs) return;
    const specs = this.activeSigns(), excluded = (p) => this.excluded(p);
    this.signs.forEach((sg, i) => {
      const spec = specs[i]; let d = null;
      try { d = spec ? signData(this.app, spec, this.homePath, excluded) : null; } catch (e) { console.error('Vault Skyline sign', e); }
      sg.data = d; sg.path = d ? d.path : ''; if (!d) return;
      const key = JSON.stringify(d); if (key === sg.key) return; sg.key = key;
      drawSign(sg.cv, d);
      const gl = this.gl; gl.bindTexture(gl.TEXTURE_2D, sg.tex); gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, sg.cv); gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    });
    if (specs.length !== (this.spots || []).length) this.rebuild();
  }
  // where each sign is right now: standing on its own plaza, slowly spinning so it reads from every side
  signPose(i, t) {
    const sp = this.spots && this.spots[i]; if (!sp) return null;
    const a = this.ringA + i * 1.9, n = [Math.sin(a), 0, Math.cos(a)], rt = [Math.cos(a), 0, -Math.sin(a)];
    return { c: [sp.x, sp.y + Math.sin(t * 0.8 + i * 1.7) * 0.4, sp.z], n, rt, src: [sp.x, 30.7, sp.z] };
  }

  // ---------- camera ----------
  camera() {
    const cp = Math.cos(this.pitch);
    const pos = [this.target[0] + this.dist * cp * Math.sin(this.yaw), Math.max(2, this.target[1] + this.dist * Math.sin(this.pitch)), this.target[2] + this.dist * cp * Math.cos(this.yaw)];
    const fw = norm(sub(this.target, pos)), rt = norm(cross(fw, [0, 1, 0])), up = cross(rt, fw);
    const fov = 0.78, asp = this.W / this.H;
    const VP = mul(perspective(fov, asp, 0.8, 6000), lookAt(pos, fw, rt, up));
    return { pos, fw, rt, up, VP, tan: Math.tan(fov / 2), asp };
  }
  project(C, p) {
    const m = C.VP, x = m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12], y = m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13], w = m[3] * p[0] + m[7] * p[1] + m[11] * p[2] + m[15];
    if (w <= 0.1) return null;
    return [(x / w * 0.5 + 0.5) * this.W, (1 - (y / w * 0.5 + 0.5)) * this.H, w];
  }

  // ---------- drawing ----------
  frame(ms) {
    if (!this.gl || !this.cityCount || this.canvas.offsetParent === null || !this.rtScene) return;
    const now = performance.now(), t = ms / 1000;
    if (this.spin && !this.dragging && !this.shown && now - this.lastInput > 3500) this.yaw += 0.0009 * (+this.S.spinSpeed || 1);
    // startup animation clock (seconds); after it ends everything is simply fully built
    const IT = this.introAt ? (now - this.introAt) / 1000 : 99, done = IT > INTRO_END;
    const ease = (x) => 1 - Math.pow(1 - clamp(x, 0, 1), 3), sweep = done ? 1 : ease(IT / INTRO_END);
    this.intro = done ? 1 : clamp((IT - 3.6) / 1.3, 0, 1); // fade-in for signs, lights and labels
    const keep = { yaw: this.yaw, dist: this.dist, pitch: this.pitch };
    if (!done && !this.touchedIntro) { this.yaw = keep.yaw - (1 - sweep) * 0.9; this.dist = keep.dist * (1 + (1 - sweep) * 0.45); this.pitch = keep.pitch + (1 - sweep) * 0.25; }
    const gl = this.gl, C = this.camera(), pal = palette(this.sky); this.C = C;
    Object.assign(this, keep);
    const hr = new Date().getHours() + new Date().getMinutes() / 60;
    const sunAng = this.sky === 'live' ? ((hr - 6) / 24) * Math.PI * 2 : this.sky === 'day' ? 1.0 : this.sky === 'dusk' ? 0.02 : 2.2;
    const sun = norm([Math.cos(sunAng) * 0.8, this.sky === 'night' || this.sky === 'galaxy' ? 0.35 : Math.sin(sunAng) * 0.8 + (this.sky === 'dusk' ? -0.03 : 0.05), -0.6]);
    if (this.noteDirty) this.uploadNotes();
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.rtScene.fb); gl.viewport(0, 0, this.rtScene.w, this.rtScene.h);
    gl.clearColor(0, 0, 0, 1); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    // sky
    gl.disable(gl.DEPTH_TEST); this.use(this.P.sky);
    this.u3('uRt', C.rt); this.u3('uUp', C.up); this.u3('uFw', C.fw); this.u3('uTop', pal.top); this.u3('uMid', pal.mid); this.u3('uHor', pal.hor); this.u3('uSun', sun);
    this.u1('uTan', C.tan); this.u1('uAsp', C.asp); this.u1('uNight', pal.night); this.u1('uTime', t); this.u1('uGalaxy', this.sky === 'galaxy' ? 1 : 0);
    this.drawQuad(this.P.sky);
    // ground and water
    gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL); this.use(this.P.ground);
    this.um('uVP', C.VP); this.u3('uCam', C.pos); this.u3('uFog', pal.fog); this.u3('uHor', pal.hor); this.u3('uMid', pal.mid); this.u3('uTop', pal.top);
    this.u1('uNight', pal.night); this.u1('uFogD', pal.fogD); this.u1('uTime', t); this.u1('uCell', CELL); this.u1('uRoad', STREET / 2); this.u1('uLand', this.land); this.u1('uShore', this.shore); this.u1('uReveal', done ? 1e4 : IT * 75); this.u1('uGalaxy', this.sky === 'galaxy' ? 1 : 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.groundBuf); this.attr(this.P.ground, 'aXZ', 2, 2, 0); gl.drawArrays(gl.TRIANGLES, 0, 6);
    // buildings and note windows
    this.use(this.P.geo);
    this.um('uVP', C.VP); this.u3('uCam', C.pos); this.u3('uFog', pal.fog); this.u3('uHor', pal.hor); this.u1('uNight', pal.night); this.u1('uFogD', pal.fogD); this.u1('uTime', t);
    this.u1('uT', done ? 1e4 : IT); this.u1('uGalaxy', this.sky === 'galaxy' ? 1 : 0);
    for (const [buf, count] of [[this.cityBuf, this.cityCount], [this.noteBuf, this.noteCount]]) {
      if (!count) continue;
      gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      this.attr(this.P.geo, 'aPos', 3, STRIDE, 0); this.attr(this.P.geo, 'aN', 3, STRIDE, 3); this.attr(this.P.geo, 'aUv', 2, STRIDE, 6); this.attr(this.P.geo, 'aP', 4, STRIDE, 8); this.attr(this.P.geo, 'aC', 3, STRIDE, 12); this.attr(this.P.geo, 'aD', 1, STRIDE, 15);
      gl.drawArrays(gl.TRIANGLES, 0, count);
    }
    // lights: cars and red beacons
    const pts = [], span = (this.R + 0.5) * CELL;
    for (const car of this.cars) {
      car.p += car.v; if (car.p > 1) car.p = -1; if (car.p < -1) car.p = 1;
      const line = (car.lane + 0.5) * CELL + car.side, along = car.p * span;
      if (Math.hypot(line, along) > this.land - 4) continue;
      const pos = car.axis ? [line, 0.35, along] : [along, 0.35, line], head = (car.v > 0) === (car.side > 0);
      const fi = this.intro; pts.push(pos[0], pos[1], pos[2], fi, (head ? 0.92 : 0.18) * fi, (head ? 0.75 : 0.12) * fi, 1.3);
    }
    const blink = 0.5 + 0.5 * Math.sin(t * 2.6);
    for (const b of this.beacons) pts.push(b[0], b[1], b[2], this.intro, 0.15 * this.intro, 0.12 * this.intro, 1.2 + blink * 1.6);
    if (pts.length) {
      this.use(this.P.pt); this.um('uVP', C.VP); this.u1('uPx', this.H * this.dpr * 0.9);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.ptBuf); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(pts), gl.DYNAMIC_DRAW);
      this.attr(this.P.pt, 'aPos', 3, 7, 0); this.attr(this.P.pt, 'aCol', 4, 7, 3);
      gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE); gl.depthMask(false);
      gl.drawArrays(gl.POINTS, 0, pts.length / 7);
      gl.depthMask(true); gl.disable(gl.BLEND);
    }
    // hologram signs (added light, so they glow and you can see through them)
    this.ringA += 0.0022;
    if (this.signs && this.signs.some((s) => s.data) && this.intro > 0) {
      this.use(this.P.holo); this.um('uVP', C.VP); this.u3('uCam', C.pos); this.u1('uTime', t); this.u1('uFogD', pal.fogD);
      gl.enable(gl.DEPTH_TEST); gl.enable(gl.BLEND); gl.depthMask(false);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.holoBuf);
      const order = this.signs.map((sg, i) => ({ sg, P: sg.data && this.signPose(i, t) })).filter((o) => o.P);
      order.sort((a, b) => Math.hypot(...sub(b.P.c, C.pos)) - Math.hypot(...sub(a.P.c, C.pos))); // far ones first
      order.forEach(({ sg, P }) => {
        const tint = TONE[sg.data.tone].map((v) => v / 255), hov = this.hover && this.hover.sign === sg;
        const hw = SIGN_W / 2, hh = SIGN_H / 2, at = (u, v) => [P.c[0] + P.rt[0] * u, P.c[1] + v, P.c[2] + P.rt[2] * u];
        const BL = at(-hw, -hh), BR = at(hw, -hh), TR = at(hw, hh), TL = at(-hw, hh), V = [];
        this.tex('uTex', sg.tex, 0);
        const vtx = (p, u, v) => V.push(p[0], p[1], p[2], u, v);
        { // projector beam from the glowing base up to the sign
          const src = P.src;
          for (const [a, b] of [[BL, BR], [TL, TR], [BL, TL], [BR, TR]]) { vtx(src, 0, 0); vtx(a, 0, 1); vtx(b, 0, 1); }
          gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(V), gl.DYNAMIC_DRAW);
          this.attr(this.P.holo, 'aPos', 3, 5, 0); this.attr(this.P.holo, 'aUv', 2, 5, 3);
          gl.blendFunc(gl.ONE, gl.ONE); this.u1('uBeam', 1); this.u3('uTint', tint); this.u1('uAlpha', this.intro); gl.drawArrays(gl.TRIANGLES, 0, 12); V.length = 0;
        }
        vtx(BL, 0, 0); vtx(BR, 1, 0); vtx(TR, 1, 1); vtx(BL, 0, 0); vtx(TR, 1, 1); vtx(TL, 0, 1);
        gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(V), gl.DYNAMIC_DRAW);
        this.attr(this.P.holo, 'aPos', 3, 5, 0); this.attr(this.P.holo, 'aUv', 2, 5, 3);
        gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); this.u1('uBeam', 0); this.u3('uTint', tint); this.u3('uN', P.n); this.u1('uAlpha', (hov ? 1.35 : 0.95) * this.intro); this.tex('uTex', sg.tex, 0);
        gl.drawArrays(gl.TRIANGLES, 0, 6);
      });
      gl.depthMask(true); gl.disable(gl.BLEND);
    }
    // glow: bright pass, blur, combine
    gl.disable(gl.DEPTH_TEST);
    const pass = (P, src, dst, setup) => { gl.bindFramebuffer(gl.FRAMEBUFFER, dst ? dst.fb : null); gl.viewport(0, 0, dst ? dst.w : this.canvas.width, dst ? dst.h : this.canvas.height); this.use(P); setup(); this.drawQuad(P); };
    if (this.rtA && this.rtB) {
      pass(this.P.bright, null, this.rtA, () => this.tex('uT', this.rtScene.tex, 0));
      for (let k = 0; k < 2; k++) {
        pass(this.P.blur, null, this.rtB, () => { this.tex('uT', this.rtA.tex, 0); this.u2('uDir', [(1.6 + k) / this.rtA.w, 0]); });
        pass(this.P.blur, null, this.rtA, () => { this.tex('uT', this.rtB.tex, 0); this.u2('uDir', [0, (1.6 + k) / this.rtA.h]); });
      }
    }
    pass(this.P.comp, null, null, () => { this.tex('uS', this.rtScene.tex, 0); this.tex('uB', this.rtA ? this.rtA.tex : this.rtScene.tex, 1); this.u1('uBloom', this.rtA ? 0.9 + pal.night * 0.6 : 0); });
    this.drawOverlay(C);
  }
  drawOverlay(C) {
    const c = this.o2, fade = this.intro == null ? 1 : this.intro, gal = this.sky === 'galaxy';
    c.clearRect(0, 0, this.W, this.H); if (fade <= 0) return;
    const accent = gal ? [214, 170, 255] : [255, 208, 130];
    const rgba = (col, a) => `rgba(${col[0]},${col[1]},${col[2]},${a})`;
    const rr = (x, y, w, h, r) => { c.beginPath(); c.moveTo(x + r, y); c.arcTo(x + w, y, x + w, y + h, r); c.arcTo(x + w, y + h, x, y + h, r); c.arcTo(x, y + h, x, y, r); c.arcTo(x, y, x + w, y, r); c.closePath(); };
    const spaced = (px) => { if ('letterSpacing' in c) c.letterSpacing = px; };
    // nearest labels get placed first; farther ones step up their leader line to avoid overlapping
    const items = [];
    for (const t of this.mains) { const p = this.project(C, [t.x, t.isHome ? t.h + (t.crown || 0) : t.h, t.z]); if (p && p[0] > -80 && p[0] < this.W + 80) items.push({ t, p }); }
    items.sort((a, b) => a.p[2] - b.p[2]);
    const placed = [], far = (this.homeDist || 200) * 2.4;
    if (!this.S.labels) items.length = 0;
    for (const { t, p } of items) {
      const hov = this.hover && this.hover.t === t, col = t.money ? (t.up ? [134, 239, 172] : [252, 165, 165]) : accent;
      const near = clamp(1 - p[2] / far, 0, 1), a = (hov ? 1 : 0.55 + 0.45 * near) * fade;
      const big = clamp(9.5 + near * 3.5, 10, 13);
      const sub = t.money ? t.pctText || '' : t.labelSub || '';
      spaced('1.8px'); c.font = `650 ${big}px ${FONT}`; const nw = c.measureText(t.name).width;
      spaced('0.8px'); c.font = `600 ${big - 2}px ${FONT}`; const sw = sub ? c.measureText(sub).width + 10 : 0;
      const w = nw + sw + 20, h = big + 11;
      const lift0 = 10 + near * 8; let box = null, lift = lift0;
      const tries = [];
      for (let k = 0; k < 5; k++) for (const dx of [0, -0.62, 0.62]) tries.push([dx * w, lift0 + k * (h + 5)]);
      for (const [dx, L] of tries) {
        const bx = { x: p[0] - w / 2 + dx, y: p[1] - L - h, w, h };
        if (!placed.some((q) => bx.x < q.x + q.w + 4 && q.x < bx.x + bx.w + 4 && bx.y < q.y + q.h + 3 && q.y < bx.y + bx.h + 3)) { box = bx; lift = L; break; }
      }
      if (!box) continue; // no room: skip this tag rather than pile it up (hover still shows the name)
      placed.push(box);
      c.globalAlpha = a;
      // anchor dot on the roof and an elbowed leader line up to the tag
      const bx = box.x + w / 2, by = box.y + h;
      c.strokeStyle = rgba(col, 0.55); c.lineWidth = 1; c.beginPath(); c.moveTo(p[0] + 0.5, p[1]); c.lineTo(p[0] + 0.5, by + 4); c.lineTo(bx + 0.5, by); c.stroke();
      c.fillStyle = rgba(col, 1); c.shadowColor = rgba(col, 0.9); c.shadowBlur = 8; c.beginPath(); c.arc(p[0], p[1], 2.2, 0, Math.PI * 2); c.fill(); c.shadowBlur = 0;
      // the tag: dark glass, thin tinted border, bright accent bar on the left
      rr(box.x, box.y, w, h, 3); c.fillStyle = hov ? 'rgba(30,18,44,0.92)' : 'rgba(10,7,22,0.74)'; c.fill();
      c.strokeStyle = rgba(col, hov ? 0.9 : 0.4); c.lineWidth = 1; c.stroke();
      c.fillStyle = rgba(col, 1); c.fillRect(box.x + 1, box.y + 4, 2, h - 8);
      c.textAlign = 'left'; c.textBaseline = 'middle';
      spaced('1.8px'); c.font = `650 ${big}px ${FONT}`; c.fillStyle = hov ? '#ffffff' : rgba(col.map((v) => Math.min(255, v + 40)), 1);
      c.shadowColor = rgba(col, 0.55); c.shadowBlur = 6; c.fillText(t.name, box.x + 10, box.y + h / 2 + 0.5); c.shadowBlur = 0;
      if (sub) {
        const sx = box.x + 10 + nw + 6; c.fillStyle = rgba(col, 0.28); c.fillRect(sx, box.y + 5, 1, h - 10);
        spaced('0.8px'); c.font = `600 ${big - 2}px ${FONT}`; c.fillStyle = 'rgba(235,228,248,0.66)'; c.fillText(sub, sx + 7, box.y + h / 2 + 0.5);
      }
      c.textBaseline = 'alphabetic'; spaced('0px');
    }
    if (this.districts) {
      c.globalAlpha = 0.85 * fade; c.textAlign = 'left'; spaced('2.5px'); c.font = `700 11px ${FONT}`;
      for (const d of this.districts) {
        const p = this.project(C, d.p); if (!p) continue;
        const w = c.measureText(d.name).width;
        c.fillStyle = rgba(accent, 1); c.shadowColor = rgba(accent, 0.6); c.shadowBlur = 6; c.fillText(d.name, p[0], p[1]); c.shadowBlur = 0;
        c.fillStyle = rgba(accent, 0.45); c.fillRect(p[0], p[1] + 5, w, 1);
      }
      spaced('0px');
    }
    c.globalAlpha = 1;
  }

  use(P) {
    const gl = this.gl; for (const loc of this.on || []) gl.disableVertexAttribArray(loc); this.on = [];
    gl.useProgram(P.p); this.cur = P;
  }
  u1(n, v) { if (this.cur.u[n]) this.gl.uniform1f(this.cur.u[n], v); }
  u2(n, v) { if (this.cur.u[n]) this.gl.uniform2fv(this.cur.u[n], v); }
  u3(n, v) { if (this.cur.u[n]) this.gl.uniform3fv(this.cur.u[n], v); }
  um(n, m) { if (this.cur.u[n]) this.gl.uniformMatrix4fv(this.cur.u[n], false, new Float32Array(m)); }
  tex(n, t, unit) { const gl = this.gl; gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, t); if (this.cur.u[n]) gl.uniform1i(this.cur.u[n], unit); }
  attr(P, name, size, stride, off) {
    const gl = this.gl, loc = P.a[name]; if (loc == null || loc < 0) return;
    gl.enableVertexAttribArray(loc); (this.on || (this.on = [])).push(loc); gl.vertexAttribPointer(loc, size, gl.FLOAT, false, stride * 4, off * 4);
  }
  drawQuad(P) { const gl = this.gl; gl.bindBuffer(gl.ARRAY_BUFFER, this.quad); this.attr(P, 'aXY', 2, 2, 0); gl.drawArrays(gl.TRIANGLES, 0, 6); }

  // ---------- picking ----------
  ray(e) {
    const r = this.overlay.getBoundingClientRect(), C = this.C; if (!C) return null;
    const nx = ((e.clientX - r.left) / this.W) * 2 - 1, ny = 1 - ((e.clientY - r.top) / this.H) * 2;
    return { o: C.pos, d: norm(add(C.fw, add(scale(C.rt, nx * C.tan * C.asp), scale(C.up, ny * C.tan)))) };
  }
  hit(e) {
    const R = this.ray(e); if (!R || !this.boxes) return null;
    let best = null, bt = Infinity;
    for (const b of this.boxes) {
      let t0 = -Infinity, t1 = Infinity;
      for (let i = 0; i < 3; i++) {
        const inv = 1 / (R.d[i] || 1e-9), a = (b.min[i] - R.o[i]) * inv, c = (b.max[i] - R.o[i]) * inv;
        t0 = Math.max(t0, Math.min(a, c)); t1 = Math.min(t1, Math.max(a, c));
      }
      if (t1 >= Math.max(t0, 0) && t0 < bt && t0 > 0) { bt = t0; best = b; }
    }
    // signs in front of the nearest building win
    const tt = performance.now() / 1000; let sBest = null, sT = bt;
    (this.signs || []).forEach((sg, i) => {
      const P = sg.data && this.signPose(i, tt); if (!P) return;
      const den = dot(R.d, P.n); if (Math.abs(den) < 1e-4) return;
      const tq = dot(sub(P.c, R.o), P.n) / den; if (tq <= 0 || tq >= sT) return;
      const q = sub(add(R.o, scale(R.d, tq)), P.c);
      if (Math.abs(dot(q, P.rt)) <= SIGN_W / 2 && Math.abs(q[1]) <= SIGN_H / 2) { sT = tq; sBest = sg; }
    });
    if (sBest) return { sign: sBest };
    if (!best || !best.owner) return null;
    const p = add(R.o, scale(R.d, bt)), t = best.owner;
    for (const nw of this.noteWins) {
      if (nw.t !== t) continue;
      const v = sub(p, nw.p0), a = dot(v, nw.ud);
      if (Math.abs(dot(v, nw.n)) < 0.3 && a > -0.12 && a < nw.wl + 0.12 && p[1] > nw.y0 - 0.15 && p[1] < nw.y1 + 0.15) return { t, nw };
    }
    return { t, nw: null };
  }
  onMove(e) {
    const h = this.hit(e), prev = this.hover && this.hover.nw;
    this.hover = h; if ((h && h.nw) !== prev) this.noteDirty = true;
    if (!h) { this.tip.style.display = 'none'; this.overlay.style.cursor = 'grab'; return; }
    this.overlay.style.cursor = 'pointer';
    this.tip.setText(h.sign ? `${h.sign.data.title}\n${h.sign.data.big}${h.sign.path ? ' · click to open' : ''}` : h.nw ? `${h.nw.w.name}\n${h.nw.w.sub}` : `${h.t.name}\n${h.t.sub}`); this.tip.style.display = 'block';
    const r = this.contentEl.getBoundingClientRect();
    this.tip.style.left = Math.min(r.width - 230, e.clientX - r.left + 14) + 'px'; this.tip.style.top = e.clientY - r.top + 14 + 'px';
  }
  onClick(e) {
    const h = this.hit(e); if (!h) return;
    const path = h.sign ? h.sign.path : h.nw ? h.nw.w.path : h.t.home, f = path && this.app.vault.getAbstractFileByPath(path);
    if (!(f instanceof TFile)) return;
    if (e.ctrlKey || e.metaKey || this.S.clickOpens === 'tab') this.app.workspace.getLeaf('tab').openFile(f);
    else this.showNote(f.path);
  }
  async showNote(path) {
    const f = this.app.vault.getAbstractFileByPath(path); if (!(f instanceof TFile)) return;
    this.shown = path; this.box.addClass('open');
    this.boxTitle.setText(f.basename); this.boxPath.setText(f.parent && f.parent.path !== '/' ? f.parent.path : 'vault');
    const tok = (this.boxTok = (this.boxTok || 0) + 1);
    let text = '';
    try { text = await this.app.vault.cachedRead(f); } catch (e) {}
    if (tok !== this.boxTok) return;
    text = String(text || '').replace(/\r/g, '');
    if (text.startsWith('---')) { const end = text.indexOf('\n---', 3); if (end > 0) text = text.slice(text.indexOf('\n', end + 1) + 1 || text.length); }
    if (this.boxComp) this.removeChild(this.boxComp);
    const comp = (this.boxComp = new Component()); this.addChild(comp);
    this.boxBody.empty(); this.boxBody.scrollTop = 0;
    try {
      if (MarkdownRenderer.render) await MarkdownRenderer.render(this.app, text, this.boxBody, f.path, comp);
      else await MarkdownRenderer.renderMarkdown(text, this.boxBody, f.path, comp);
    } catch (e) { this.boxBody.setText(text); }
  }
  closeNote() {
    this.shown = null; this.boxTok = (this.boxTok || 0) + 1; this.box.removeClass('open');
    if (this.boxComp) { this.removeChild(this.boxComp); this.boxComp = null; }
    this.boxBody.empty();
  }
  // links inside the panel open in the panel too (Ctrl/Cmd-click for a tab)
  boxClick(e) {
    const a = e.target && e.target.closest && e.target.closest('a'); if (!a) return;
    if (!a.classList.contains('internal-link')) return;
    e.preventDefault(); e.stopPropagation();
    const href = a.getAttribute('data-href') || a.getAttribute('href') || '';
    const dest = this.app.metadataCache.getFirstLinkpathDest(href.split('#')[0].split('|')[0], this.shown || '');
    if (!dest) return;
    if (e.ctrlKey || e.metaKey) this.app.workspace.getLeaf('tab').openFile(dest); else this.showNote(dest.path);
  }
  flash(path) { this.flashes.set(path, performance.now()); this.noteDirty = true; }
}

const HELP = `
**Getting around**
- **Drag** to spin the city · **scroll** to zoom · **double-click** to reset the camera.
- **Hover** a tower or a bright window to see what it is. **Click** to read the note right here; **Ctrl/Cmd-click** opens it in a new tab.
- In the reader: links open in the reader too · **Open ↗** opens a tab · **✕** or **Esc** closes · drag the left edge to resize.

**What you're looking at**
- Each **top-level folder** is a skyscraper. Bigger folders are taller. Notes in the vault root live in the **Home** tower in the middle (gold crown).
- Each **note** is a window. Edited today = brightest, this week = warm, older = dim. Edit a note and its window flashes.
- Tags above towers show the folder name, note count and how many were edited today.

**Buttons**
- **City / Money** switch views (Money only shows if you turn it on in settings).
- **Sky** cycles Dusk → Night → Galaxy → Day → Live (Live follows your clock).
- **Spin** turns slow auto-rotation on or off. **Build** replays the startup animation.

**Hologram signs**
Up to four signs stand around the city. Pick what each shows in **Settings → Vault Skyline → Signs**:
- **Vault stats**: notes, folders, links, tags, new this week.
- **Today**: notes edited and created today, your last edit, busiest folder, edit streak.
- **Tasks**: open \`- [ ]\` checkboxes across the vault and which notes have the most.
- **Note properties**: any note's properties (frontmatter). The first property is the big number, the second goes under it, the rest become rows. Great for a budget, a habit tracker or a goal.

**Money mode** (optional)
Turn it on in settings, then make a file at the portfolio path (default \`Skyline/holdings.json\`):
\`\`\`json
{ "accounts": [
  { "name": "Brokerage", "holdings": [
    { "symbol": "VOO", "shares": 2, "cost": 900, "price": 520 },
    { "symbol": "BTC", "type": "crypto", "shares": 0.01, "cost": 600, "price": 90000 }
  ] }
] }
\`\`\`
\`cost\` is what you paid in total, \`price\` is the latest price per share. Turn on **Live prices** to fetch prices from Yahoo Finance every minute instead.

**Commands** (Ctrl/Cmd+P): *Vault Skyline: Open* · *Replay startup animation*.
`;

module.exports = class VaultSkyline extends Plugin {
  async onload() {
    await this.loadSettings();
    this.prices = {}; this.priceAt = 0;
    this.addSettingTab(new SkylineSettings(this.app, this));
    this.app.workspace.onLayoutReady(() => this.recheck());
    this.registerView(VIEW, (leaf) => new SkylineView(leaf, this));
    this.addRibbonIcon('building-2', 'Open Vault Skyline', () => this.open());
    this.addCommand({ id: 'open', name: 'Open', callback: () => this.open() });
    this.addCommand({ id: 'replay', name: 'Replay startup animation', callback: () => this.views().forEach((v) => v.replay()) });
    const soon = (path) => {
      clearTimeout(this.t);
      this.t = setTimeout(() => this.views().forEach(async (v) => {
        if (path && v.shown === path) v.showNote(path);
        if (v.mode === 'city' && v.gl) { await v.rebuild(); if (path) v.flash(path); }
      }), 400);
    };
    this.registerEvent(this.app.vault.on('modify', (f) => soon(f.path)));
    this.registerEvent(this.app.vault.on('create', (f) => soon(f.path)));
    this.registerEvent(this.app.vault.on('delete', (f) => { this.views().forEach((v) => { if (v.shown === f.path) v.closeNote(); }); soon(); }));
    this.registerEvent(this.app.vault.on('rename', (f) => soon(f.path)));
  }
  // Gumroad license check. Activation counts as one device; re-checks don't.
  async verify(key, count) {
    const body = new URLSearchParams({ product_id: GUMROAD_PRODUCT_ID, license_key: key, increment_uses_count: count ? 'true' : 'false' }).toString();
    const r = await requestUrl({ url: 'https://api.gumroad.com/v2/licenses/verify', method: 'POST', contentType: 'application/x-www-form-urlencoded', body, throw: false });
    let j = null; try { j = r.json; } catch (e) {}
    return { status: r.status, j: j || {} };
  }
  async activate(raw) {
    const key = String(raw || '').trim();
    if (!key) return { ok: false, message: 'Paste your license key first.' };
    if (!GUMROAD_PRODUCT_ID) return { ok: false, message: 'This copy is not connected to a store yet.' };
    let res;
    try { res = await this.verify(key, true); } catch (e) { return { ok: false, message: "Couldn't reach Gumroad. Check your internet and try again." }; }
    const { j } = res, pu = j.purchase || {};
    let message = '';
    if (!j.success) message = "That key wasn't found. Copy it exactly from your Gumroad receipt.";
    else if (pu.refunded || pu.chargebacked || pu.disputed) message = 'This purchase was refunded, so the key no longer works.';
    else if ((j.uses || 0) > MAX_DEVICES) message = `This key has already been used on ${MAX_DEVICES} devices.`;
    const ok = !message;
    Object.assign(this.settings, { licenseKey: key, licenseOk: ok, licenseChecked: Date.now(), licenseEmail: ok ? pu.email || '' : '' });
    await this.saveData(this.settings); this.views().forEach((v) => v.updateLock && v.updateLock());
    if (ok) new Notice('Vault Skyline unlocked. Enjoy your city!');
    return { ok, message: ok ? 'Unlocked!' : message };
  }
  async recheck() {
    const S = this.settings;
    if (!S.licenseOk || !S.licenseKey || !GUMROAD_PRODUCT_ID || Date.now() - S.licenseChecked < RECHECK_DAYS * DAY) return;
    try {
      const { status, j } = await this.verify(S.licenseKey, false), pu = j.purchase || {};
      if (status >= 500) return; // Gumroad having a bad day: keep working
      S.licenseChecked = Date.now();
      if (!j.success || pu.refunded || pu.chargebacked || pu.disputed) { S.licenseOk = false; new Notice('Vault Skyline: your license is no longer valid.'); }
      await this.saveData(S); this.views().forEach((v) => v.updateLock && v.updateLock());
    } catch (e) { /* offline: keep working */ }
  }
  async loadSettings() {
    const saved = (await this.loadData()) || {};
    this.settings = Object.assign({}, DEFAULTS, saved);
    const sg = Array.isArray(saved.signs) ? saved.signs : DEFAULTS.signs;
    this.settings.signs = [0, 1, 2, 3].map((i) => Object.assign({}, DEFAULTS.signs[i], sg[i] || {}));
  }
  async saveSettings(apply = true) { await this.saveData(this.settings); if (apply) this.views().forEach((v) => v.gl && v.applySettings()); }
  // live prices (only when turned on): Yahoo Finance, Coinbase as a backup for crypto
  async refreshPrices(cfg) {
    if (this.pricing || Date.now() - this.priceAt < 60000) return;
    this.pricing = true;
    const quote = async (url, pick) => { try { const r = await requestUrl({ url, throw: false }); const v = r.status === 200 ? pick(r.json) : null; return isFinite(v) && v > 0 ? v : null; } catch (e) { return null; } };
    const yahoo = (sym) => quote(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(sym)}?range=1d&interval=5m`, (j) => j.chart.result[0].meta.regularMarketPrice);
    try {
      const want = new Map(); for (const a of cfg.accounts || []) for (const h of a.holdings || []) if (h && h.symbol) want.set(h.symbol, h.type);
      let ok = 0;
      await Promise.all([...want].map(async ([sym, type]) => {
        const p = type === 'crypto' ? (await yahoo(`${sym}-USD`)) || (await quote(`https://api.coinbase.com/v2/prices/${sym}-USD/spot`, (j) => +j.data.amount)) : await yahoo(sym);
        if (p) { this.prices[sym] = p; ok++; }
      }));
      this.priceAt = Date.now();
      if (!ok && want.size) new Notice('Vault Skyline: could not load live prices. Using the prices in your portfolio file.');
      else this.views().forEach((v) => { if (v.mode === 'money') v.rebuild(); });
    } finally { this.pricing = false; }
  }
  views() { return this.app.workspace.getLeavesOfType(VIEW).map((l) => l.view).filter((v) => v instanceof SkylineView); }
  async open() {
    const have = this.app.workspace.getLeavesOfType(VIEW)[0];
    if (have) { this.app.workspace.revealLeaf(have); return; }
    const leaf = this.app.workspace.getLeaf('tab');
    await leaf.setViewState({ type: VIEW, active: true });
    this.app.workspace.revealLeaf(leaf);
  }
  onunload() {}
};


class SkylineSettings extends PluginSettingTab {
  constructor(app, plugin) { super(app, plugin); this.plugin = plugin; }
  display() {
    const el = this.containerEl, S = this.plugin.settings, save = (apply = true) => this.plugin.saveSettings(apply);
    el.empty();
    new Setting(el).setName('License').setHeading();
    const lic = new Setting(el).setName(S.licenseOk ? 'Unlocked ✓' : 'License key')
      .setDesc(S.licenseOk ? `Thanks for buying Vault Skyline${S.licenseEmail ? ' (' + S.licenseEmail + ')' : ''}.` : 'Paste the key from your Gumroad receipt email, then click Unlock.');
    let typed = S.licenseKey;
    lic.addText((t) => t.setPlaceholder('XXXXXXXX-XXXXXXXX-XXXXXXXX-XXXXXXXX').setValue(S.licenseKey).onChange((v) => { typed = v; }));
    lic.addButton((b) => b.setButtonText(S.licenseOk ? 'Re-check' : 'Unlock').setCta().onClick(async () => { const r = await this.plugin.activate(typed); new Notice(r.message); this.display(); }));
    if (!S.licenseOk) lic.addButton((b) => b.setButtonText('Buy a license').onClick(() => { if (BUY_URL) window.open(BUY_URL); }));
    el.createEl('p', { text: 'Your vault as a 3D city. Open it from the building icon in the left ribbon, or with the command "Vault Skyline: Open". Changes here update open Skyline tabs right away.', cls: 'setting-item-description' });

    new Setting(el).setName('City').setHeading();
    new Setting(el).setName('Hide these folders').setDesc('Comma-separated folders to leave out of the city, like Templates, Attachments, Archive. Hidden folders (starting with a dot) are always left out.')
      .addTextArea((t) => t.setValue(S.exclude).onChange((v) => { S.exclude = v; save(); }));
    new Setting(el).setName('Home note').setDesc('The note the Home tower opens. Leave empty to pick one automatically (a root note called Home, Index or README).')
      .addText((t) => t.setPlaceholder('Home.md').setValue(S.homeNote).onChange((v) => { S.homeNote = v.trim(); save(); }));
    new Setting(el).setName('Remove number prefixes').setDesc('Show "01 Projects" as PROJECTS on the tower tags.')
      .addToggle((t) => t.setValue(S.stripNumbers).onChange((v) => { S.stripNumbers = v; save(); }));
    new Setting(el).setName('Most folder towers').setDesc('If you have more folders than this, the smallest ones share one "+N more" tower (1 to 20).')
      .addSlider((sl) => sl.setLimits(1, 20, 1).setValue(S.maxTowers).setDynamicTooltip().onChange((v) => { S.maxTowers = v; save(); }));
    new Setting(el).setName('City density').setDesc('How many background buildings fill the blocks around your towers.')
      .addDropdown((d) => d.addOptions({ low: 'Low', medium: 'Medium', high: 'High' }).setValue(S.density).onChange((v) => { S.density = v; save(); }));

    new Setting(el).setName('Look and motion').setHeading();
    new Setting(el).setName('Sky').setDesc('The sky Skyline opens with. Live follows your clock, from day to dusk to night.')
      .addDropdown((d) => d.addOptions({ dusk: 'Dusk', night: 'Night', galaxy: 'Galaxy', day: 'Day', live: 'Live' }).setValue(S.sky).onChange((v) => { S.sky = v; save(false); this.plugin.views().forEach((vw) => { vw.sky = v; vw.skyLabel && vw.skyLabel(); }); }));
    new Setting(el).setName('Remember the last sky').setDesc('When you change the sky with the Sky button, keep it for next time.')
      .addToggle((t) => t.setValue(S.rememberSky).onChange((v) => { S.rememberSky = v; save(false); }));
    new Setting(el).setName('Auto spin').setDesc('Slowly rotate the city when you stop touching it.')
      .addToggle((t) => t.setValue(S.autoSpin).onChange((v) => { S.autoSpin = v; save(false); this.plugin.views().forEach((vw) => { vw.spin = v; vw.btnSpin.toggleClass('on', v); }); }));
    new Setting(el).setName('Spin speed')
      .addSlider((sl) => sl.setLimits(0.25, 3, 0.25).setValue(S.spinSpeed).setDynamicTooltip().onChange((v) => { S.spinSpeed = v; save(false); }));
    new Setting(el).setName('Startup animation').setDesc('Build the city floor by floor each time Skyline opens. The Build button replays it.')
      .addToggle((t) => t.setValue(S.intro).onChange((v) => { S.intro = v; save(false); }));
    new Setting(el).setName('Tower tags').setDesc('Show the floating name tags above folder towers.')
      .addToggle((t) => t.setValue(S.labels).onChange((v) => { S.labels = v; save(false); }));
    new Setting(el).setName('Note counts on tags').setDesc('Add the note count and how many were edited today to each tag.')
      .addToggle((t) => t.setValue(S.labelCounts).onChange((v) => { S.labelCounts = v; save(); }));
    new Setting(el).setName('Clicking opens notes in').setDesc('The reader panel keeps you in the city. Ctrl/Cmd-click always opens a new tab.')
      .addDropdown((d) => d.addOptions({ panel: 'Reader panel', tab: 'New tab' }).setValue(S.clickOpens).onChange((v) => { S.clickOpens = v; save(false); }));

    new Setting(el).setName('Hologram signs').setHeading();
    el.createEl('p', { cls: 'setting-item-description', text: 'Up to four spinning signs stand around the edge of the city. Set a sign to Off to remove it. "Note properties" shows any note\'s properties: the first property is the big number, the second goes under it, the rest become rows.' });
    S.signs.forEach((sp, i) => {
      const row = new Setting(el).setName(`Sign ${i + 1}`)
        .addDropdown((d) => d.addOptions(SIGN_TYPES).setValue(sp.type).onChange((v) => { sp.type = v; save(); this.display(); }))
        .addDropdown((d) => d.addOptions(SIGN_COLORS).setValue(sp.color).onChange((v) => { sp.color = v; save(); }));
      if (sp.type === 'off') return;
      row.addText((t) => t.setPlaceholder('Title (optional)').setValue(sp.title).onChange((v) => { sp.title = v; save(); }));
      if (sp.type === 'note') {
        new Setting(el).setClass('vs-sub-setting').setName(`Sign ${i + 1} note`).setDesc('Path or name of the note, like Finance/Budget.md')
          .addText((t) => t.setPlaceholder('Finance/Budget.md').setValue(sp.path).onChange((v) => { sp.path = v.trim(); save(); }));
        new Setting(el).setClass('vs-sub-setting').setName(`Sign ${i + 1} properties`).setDesc('Comma-separated property names in the order to show. Leave empty to show them all.')
          .addText((t) => t.setPlaceholder('spent, budget, left').setValue(sp.fields).onChange((v) => { sp.fields = v; save(); }));
      }
    });

    new Setting(el).setName('Money mode').setHeading();
    new Setting(el).setName('Turn on Money mode').setDesc('Adds a Money button that shows your portfolio as a city: one tower per holding, height = value, green = profit, red = loss.')
      .addToggle((t) => t.setValue(S.moneyMode).onChange((v) => { S.moneyMode = v; save(); this.display(); }));
    if (S.moneyMode) {
      new Setting(el).setName('Portfolio file').setDesc('A JSON file in your vault with your holdings. Click "Create example" for a starter file; the ? button inside Skyline explains the format.')
        .addText((t) => t.setValue(S.holdingsPath).onChange((v) => { S.holdingsPath = v.trim(); save(); }))
        .addButton((b) => b.setButtonText('Create example').onClick(async () => {
          const path = S.holdingsPath || DEFAULTS.holdingsPath;
          if (this.app.vault.getAbstractFileByPath(path)) { new Notice('That file already exists, so nothing was changed.'); return; }
          const dir = path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : '';
          if (dir && !this.app.vault.getAbstractFileByPath(dir)) await this.app.vault.createFolder(dir);
          await this.app.vault.create(path, JSON.stringify(EXAMPLE_HOLDINGS, null, 2));
          new Notice(`Created ${path}. Edit it with your own holdings.`); save();
        }));
      new Setting(el).setName('Live prices').setDesc('Fetch current prices from Yahoo Finance (and Coinbase for crypto) once a minute while Money mode is open. This sends your ticker symbols, and nothing else, over the internet. Off = use the prices in your file.')
        .addToggle((t) => t.setValue(S.livePrices).onChange((v) => { S.livePrices = v; this.plugin.priceAt = 0; save(); }));
    }
  }
}
const EXAMPLE_HOLDINGS = {
  accounts: [
    { name: 'Brokerage', holdings: [
      { symbol: 'VOO', shares: 2, cost: 900, price: 520 },
      { symbol: 'AAPL', shares: 3, cost: 480, price: 230 },
      { symbol: 'MSFT', shares: 1, cost: 350, price: 430 },
    ] },
    { name: 'Crypto', holdings: [
      { symbol: 'BTC', type: 'crypto', shares: 0.01, cost: 600, price: 90000 },
      { symbol: 'ETH', type: 'crypto', shares: 0.2, cost: 700, price: 3200 },
    ] },
  ],
};
