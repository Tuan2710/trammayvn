import type { SkyHorizonLayers } from '../types';
import { SKY_DEEP, SKY_TEX_MOON, SKY_TEX_MW } from './skyAssets';

export interface SkyRenderCamera {
  f: number[];
  r: number[];
  u: number[];
}

export interface SkyMoonRenderInfo {
  c: number[];
  r: number;
  north: number[];
  toSun: number[];
}

export interface SkyPlanetRenderItem {
  name: string;
  v: number[];
  mag: number;
  color: string;
}

export interface SkyRenderOptions {
  W: number;
  H: number;
  dpr: number;
  k: number;
  cam: SkyRenderCamera;
  M: number[][];
  sun: number[];
  moon: number[];
  moonInfo: SkyMoonRenderInfo | null;
  sunAlt: number;
  moonAlt: number;
  illum: number;
  lp: number;
  photo: boolean;
  lim: number;
  mw: number;
  cloud: [number, number, number];
  t: number;
  zoom: number;
  planets: SkyPlanetRenderItem[];
}

interface GLProgramWrap {
  p: WebGLProgram;
  u: (name: string) => WebGLUniformLocation | null;
  a: (name: string) => number;
}

export const SkyGL = (() => {
  const D = Math.PI / 180;
  let gl: WebGLRenderingContext | null = null;
  let cv: HTMLCanvasElement;
  let P: Record<string, GLProgramWrap> = {};
  let quad: WebGLBuffer | null = null;
  let starBuf: WebGLBuffer | null = null;
  let nStars = 0;
  let dynBuf: WebGLBuffer | null = null;
  let texMW: WebGLTexture | null = null;
  let texMoon: WebGLTexture | null = null;
  let texHz: WebGLTexture | null = null;
  let lut: Array<{ t: WebGLTexture | null; f: WebGLFramebuffer | null }> = [];
  let lutKey = '';
  let texReady = 0;
  let onReady: () => void = () => {};

  const QUAD_VS = `attribute vec2 a; void main(){ gl_Position=vec4(a,0.,1.); }`;

  // Tán xạ Rayleigh + Mie + hấp thụ ozone, tính vào bảng (phương vị so với nguồn sáng, độ cao)
  const LUT_FS = `precision highp float;
uniform vec2 uSize; uniform float uSunAlt, uExp;
const float Rg=6360., Ra=6460.;
const vec3 bR=vec3(5.802e-3,13.558e-3,33.1e-3), bO=vec3(0.65e-3,1.881e-3,0.085e-3);
float hitTop(vec3 o, vec3 d, float R){ float b=dot(o,d), c=dot(o,o)-R*R, h=b*b-c; return h<0.?-1.:-b+sqrt(h); }
vec3 dens(float h){ return vec3(exp(-h/8.), exp(-h/1.2), max(0.,1.-abs(h-25.)/15.)); }
vec3 ext(vec3 od){ return exp(-(bR*od.x + vec3(8.4e-3)*od.y + bO*od.z)); }
vec3 sunT(vec3 p, vec3 s){
  float b=dot(p,s); if(b<0. && b*b-(dot(p,p)-Rg*Rg)>0.) return vec3(0.);
  float ds=hitTop(p,s,Ra)/8.; vec3 od=vec3(0.);
  for(int i=0;i<8;i++){ od+=dens(length(p+s*(float(i)+.5)*ds)-Rg)*ds; }
  return ext(od);
}
void main(){
  vec2 uv=(gl_FragCoord.xy-.5)/(uSize-1.);
  float az=uv.x*3.14159265, alt=uv.y*uv.y*1.5707963;
  vec3 d=vec3(cos(alt)*cos(az), cos(alt)*sin(az), sin(alt));
  vec3 s=vec3(cos(uSunAlt), 0., sin(uSunAlt));
  vec3 o=vec3(0.,0.,Rg+1.2);
  float mu=dot(d,s), g=.76;
  float pR=.0596831*(1.+mu*mu), pM=.1193662*(1.-g*g)*(1.+mu*mu)/((2.+g*g)*pow(1.+g*g-2.*g*mu,1.5));
  float len=hitTop(o,d,Ra), t=0.; vec3 od=vec3(0.), L=vec3(0.);
  for(int i=0;i<28;i++){
    float f=(float(i)+1.)/28.; float tn=len*f*f, ds=tn-t; vec3 p=o+d*(t+ds*.5); t=tn;
    vec3 rho=dens(length(p)-Rg); od+=rho*ds*.5;
    vec3 T=ext(od)*sunT(p,s);
    L+=T*(bR*rho.x*pR + vec3(3.996e-3)*rho.y*pM)*ds;
    L+=T*(bR*rho.x + vec3(3.996e-3)*rho.y)*ds*.018;
    od+=rho*ds*.5;
  }
  gl_FragColor=vec4(1.-exp(-L*22.*uExp),1.);
}`;

  const COMMON = `precision highp float;
uniform vec2 uRes; uniform float uK, uDpr; uniform vec3 uF,uR,uU;
vec3 viewDir(){
  vec2 q=vec2(gl_FragCoord.x/uDpr-uRes.x*.5, gl_FragCoord.y/uDpr-uRes.y*.5)/(2.*uK);
  float r2=dot(q,q), z=(1.-r2)/(1.+r2);
  return normalize(uR*(2.*q.x/(1.+r2)) + uU*(2.*q.y/(1.+r2)) + uF*z);
}
float hash(vec3 p){ p=fract(p*.3183099+vec3(.1,.2,.3)); p*=17.; return fract(p.x*p.y*p.z*(p.x+p.y+p.z)); }
float noise(vec3 x){ vec3 i=floor(x), f=fract(x); f=f*f*(3.-2.*f);
  return mix(mix(mix(hash(i),hash(i+vec3(1,0,0)),f.x), mix(hash(i+vec3(0,1,0)),hash(i+vec3(1,1,0)),f.x),f.y),
             mix(mix(hash(i+vec3(0,0,1)),hash(i+vec3(1,0,1)),f.x), mix(hash(i+vec3(0,1,1)),hash(i+vec3(1,1,1)),f.x),f.y), f.z); }
float fbm(vec3 p){ float s=0., a=.5; for(int i=0;i<5;i++){ s+=a*noise(p); p=p*2.03+vec3(7.1,3.3,5.7); a*=.5; } return s; }
vec3 extinction(float h){ float X=1./(max(h,0.)+.025+.05*exp(-11.*max(h,0.))); return exp(-vec3(.10,.15,.25)*(X-1.)*.55); }
`;

  const ATMOS = `
uniform sampler2D uLutS,uLutM; uniform vec3 uSun,uMoon; uniform float uSunFade,uMoonAmp,uLP,uPhoto;
vec3 lutAt(sampler2D t, vec3 d, vec3 l){
  vec2 a=normalize(d.xy+vec2(1e-5,0.)), b=normalize(l.xy+vec2(1e-5,0.));
  float az=acos(clamp(dot(a,b),-1.,1.))/3.14159265, v=sqrt(clamp(asin(clamp(d.z,-1.,1.))/1.5707963,0.,1.));
  return texture2D(t, vec2(az*(127./128.)+.5/128., v*(63./64.)+.5/64.)).rgb;
}
vec3 skyColor(vec3 d){
  float h=max(d.z,0.);
  vec3 c=mix(vec3(.030,.043,.074), vec3(.006,.010,.024), pow(h,.45));
  c+=vec3(.006,.020,.010)*exp(-pow((h-.18)/.12,2.))*uPhoto;
  c+=vec3(.30,.17,.08)*uLP*exp(-h*5.5) + vec3(.035,.028,.022)*uLP;
  c+=lutAt(uLutM,d,uMoon)*uMoonAmp;
  c+=lutAt(uLutS,d,uSun)*uSunFade;
  return c;
}`;

  const BG_FS =
    COMMON +
    ATMOS +
    `
uniform mat3 uToEq; uniform sampler2D uMW; uniform float uMWGain;
void main(){
  vec3 d=viewDir(), col=skyColor(d);
  if(uMWGain>.001 && d.z>-.2){
    vec3 e=uToEq*d;
    vec3 g=vec3(dot(e,vec3(-.0548756,-.8734371,-.4838350)), dot(e,vec3(.4941094,-.4448296,.7469822)), dot(e,vec3(-.8676661,-.1980764,.4559838)));
    float l=atan(g.y,g.x), b=asin(clamp(g.z,-1.,1.));
    vec3 t=texture2D(uMW, vec2(fract(.5-l/6.2831853), .5+b/3.14159265)).rgb;
    vec3 m=pow(max(t-.004,0.)*3.6, vec3(.92));
    float lum=dot(m,vec3(.3,.55,.15));
    float fine=fbm(g*70.), dust=fbm(g*24.+11.);
    m*=1.+(fine-.5)*.9; m*=1.-smoothstep(.52,.72,dust)*.45*smoothstep(.04,.2,lum)*exp(-pow(b/.17,2.));
    float core=exp(-(pow(l/.55,2.)+pow(b/.2,2.)));
    m=mix(vec3(lum), m*mix(vec3(1.02,.99,1.0), vec3(1.28,1.04,.78), core), uPhoto>.5?.95:.3);
    col+=max(m,0.)*uMWGain*extinction(d.z);
  }
  gl_FragColor=vec4(col,1.);
}`;

  const STAR_VS = `precision highp float;
attribute vec3 aPos; attribute vec2 aMB;
uniform mat3 uM; uniform vec3 uF,uR,uU; uniform vec2 uRes; uniform float uK,uDpr,uLim,uT,uZoom,uPhoto;
varying vec3 vCol; varying float vI, vSpike;
vec3 bvColor(float b){
  if(b<0.) return mix(vec3(.62,.72,1.), vec3(.82,.87,1.), clamp((b+.4)/.4,0.,1.));
  if(b<.6) return mix(vec3(.82,.87,1.), vec3(1.,.97,.94), b/.6);
  if(b<1.2) return mix(vec3(1.,.97,.94), vec3(1.,.83,.62), (b-.6)/.6);
  return mix(vec3(1.,.83,.62), vec3(1.,.68,.45), clamp((b-1.2)/.7,0.,1.));
}
void main(){
  vec3 v=uM*aPos; float z=dot(v,uF);
  float mag=aMB.x, h=max(v.z,0.), X=1./(h+.025+.05*exp(-11.*h)), m=mag+.14*(X-1.);
  if(v.z<-.03 || z<-.3 || m>uLim){ gl_Position=vec4(2.,2.,2.,1.); gl_PointSize=0.; vCol=vec3(0.); vI=0.; vSpike=0.; return; }
  vec2 s=vec2(dot(v,uR),dot(v,uU))*2.*uK/(1.+z);
  gl_Position=vec4(s/(uRes*.5),0.,1.);
  float d=uLim-m;
  float tw=1.+(.06+.34*exp(-h*7.))*sin(uT*(7.+fract(mag*13.7)*9.)+aPos.x*913.+aPos.y*517.)*(1.-uPhoto*.75);
  float size=(1.6+max(d-1.5,0.)*.50)*uZoom;
  if(m<1.8) size+= (1.8-m)*4.2;
  vSpike=(uPhoto>.5 && m<1.1)?1.:0.; if(vSpike>.5) size*=1.9;
  gl_PointSize=min(size*uDpr*1.35, 56.*uDpr);
  vI=clamp(.12+d*.17, 0., 1.15)*tw*smoothstep(0.,.5,d);
  vec3 c=bvColor(aMB.y);
  c=mix(vec3(1.), c, uPhoto>.5?1.15:.55);
  vCol=c*exp(-vec3(0.,.035,.09)*(X-1.));
}`;

  const STAR_FS = `precision mediump float; varying vec3 vCol; varying float vI, vSpike;
void main(){
  vec2 p=gl_PointCoord*2.-1.; float r=length(p); if(r>1.) discard;
  float a=exp(-r*r*9.)+.22*exp(-r*3.8)*(1.-r);
  if(vSpike>.5){ a=exp(-r*r*34.)+.16*exp(-r*5.)*(1.-r)+.35*(exp(-abs(p.x)*38.)+exp(-abs(p.y)*38.))*pow(1.-r,2.); }
  gl_FragColor=vec4(vCol*a*vI,1.);
}`;

  const MOON_FS =
    COMMON +
    ATMOS +
    `
uniform sampler2D uTex; uniform vec2 uC; uniform float uRad,uCosI,uAlt; uniform vec2 uNorth,uToSun;
void main(){
  vec2 p=(vec2(gl_FragCoord.x/uDpr, uRes.y-gl_FragCoord.y/uDpr)-uC)/uRad; p.y=-p.y;
  vec2 nu=vec2(uNorth.x,-uNorth.y), su=vec2(uToSun.x,-uToSun.y), east=vec2(nu.y,-nu.x);
  float r=length(p), sinI=sqrt(max(0.,1.-uCosI*uCosI));
  float halo=exp(-max(r-1.,0.)*1.6)*.10*(uCosI*.5+.5);
  if(r>1.){ gl_FragColor=vec4(vec3(.75,.8,.95)*halo,0.); return; }
  vec3 n=vec3(p, sqrt(1.-r*r)), L=vec3(su*sinI, uCosI);
  float x=dot(p,east), y=dot(p,nu);
  float lon=atan(x,n.z), lat=asin(clamp(y,-1.,1.));
  vec3 alb=texture2D(uTex, vec2(.5+lon/6.2831853, .5-lat/3.14159265)).rgb;
  float lit=smoothstep(-.04,.08,dot(n,L)), earth=.11*(.5-uCosI*.5);
  vec3 c=pow(alb,vec3(1.15))*(lit*(1.15+.7*max(dot(n,L),0.))*1.5+earth)*extinction(uAlt);
  float a=smoothstep(1.,1.-1.5/uRad,r);
  gl_FragColor=vec4((skyColor(viewDir())+c)*a, a);
}`;

  const FG_FS =
    COMMON +
    ATMOS +
    `
uniform sampler2D uHz; uniform vec3 uCloud; uniform float uT, uNight;
void main(){
  vec3 d=viewDir(); float alt=asin(clamp(d.z,-1.,1.))/${D.toFixed(8)}, az=atan(d.x,d.y);
  vec3 acc=vec3(0.); float a=0.;
  vec3 hor=skyColor(normalize(vec3(d.xy,.02))), amb=skyColor(vec3(0.,0.,1.));
  if(d.z>0.){
    vec2 q=d.xy/(d.z+.12);
    float moonL=uMoonAmp*max(uMoon.z,0.);
    vec3 warm=lutAt(uLutS,normalize(vec3(d.xy,.04)),uSun)*uSunFade;
    for(int i=0;i<3;i++){
      float cov=i==0?uCloud.z:(i==1?uCloud.y:uCloud.x); if(cov<.02) continue;
      vec3 p=i==0?vec3(q*vec2(.55,2.6)+vec2(uT*.002,0.),1.):(i==1?vec3(q*2.2+vec2(uT*.004,3.),4.):vec3(q*1.1+vec2(uT*.007,9.),8.));
      float n=fbm(p+fbm(p*1.7)*.9);
      float th=mix(.78,.22,cov);
      float den=smoothstep(th-.07,th+.22,n)*(i==0?.55:(i==1?.82:.94));
      den=mix(den, den*.85+.15, smoothstep(.85,1.,cov));
      float shade=.7+.5*fbm(p*3.1);
      vec3 c=(hor*.75+amb*.35)*shade + warm*(i==0?1.1:.6) + vec3(.16,.18,.22)*moonL*2.*shade + vec3(.20,.12,.065)*uLP*(1.-d.z)*uNight;
      c*=mix(1., i==2?.62:.85, uNight*(1.-min(uLP*2.+moonL*3.,1.)));
      acc=acc*(1.-den)+c*den; a=a*(1.-den)+den;
    }
  }
  float u=fract(az/6.2831853), px=1.6/uK/${D.toFixed(8)}*.5;
  vec3 hz=texture2D(uHz,vec2(u,.5)).rgb*60.-15.;
  vec3 ring=vec3(sin(az),cos(az),0.);
  for(int i=0;i<3;i++){
    float base=i==0?hz.r:(i==1?hz.g:hz.b); if(base<-12.) continue;
    float rough=i==0?(fbm(ring*38.)-.5)*.55:(i==1?(fbm(ring*55.+9.)-.5)*1.1:(fbm(ring*26.+4.)-.5)*1.2);
    float top=base+rough;
    if(i==2){ float tree=abs(fract(az*190.+noise(ring*90.)*2.)-.5)*2.; top+=pow(1.-tree,2.)*(.25+1.1*noise(ring*140.))*smoothstep(.35,.6,noise(ring*17.)); }
    float m=smoothstep(top+px,top-px,alt);
    if(m>0.){
      float haze=i==0?.62:(i==1?.28:.06);
      vec3 ground=mix(vec3(.006,.009,.012), vec3(.045,.080,.052), 1.-uNight);
      ground*=.75+.6*fbm(vec3(ring.xy*30., alt*.35+float(i)*5.));
      ground+=vec3(.012,.016,.026)*uMoonAmp*6.*max(uMoon.z,0.);
      vec3 c=mix(ground, hor, haze*smoothstep(-14.,2.,alt-top+3.));
      acc=acc*(1.-m)+c*m; a=a*(1.-m)+m;
    }
  }
  acc+=(hash(vec3(gl_FragCoord.xy,uT))-.5)/200.*a;
  gl_FragColor=vec4(acc,a);
}`;

  function prog(vs: string, fs: string): GLProgramWrap {
    if (!gl) throw new Error('No GL context');
    const p = gl.createProgram()!;
    for (const [t, src] of [
      [gl.VERTEX_SHADER, vs],
      [gl.FRAGMENT_SHADER, fs]
    ] as const) {
      const s = gl.createShader(t)!;
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) || 'Shader error');
      gl.attachShader(p, s);
    }
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p) || 'Program link error');
    const loc: Record<string, WebGLUniformLocation | null> = {};
    const ctx = gl;
    return {
      p,
      u: n => (n in loc ? loc[n] : (loc[n] = ctx.getUniformLocation(p, n))),
      a: n => ctx.getAttribLocation(p, n)
    };
  }

  function texture(w: number, h: number, data: ArrayBufferView | null, wrap: number): WebGLTexture | null {
    if (!gl) return null;
    const t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, data);
    (
      [
        [gl.TEXTURE_MIN_FILTER, gl.LINEAR],
        [gl.TEXTURE_MAG_FILTER, gl.LINEAR],
        [gl.TEXTURE_WRAP_S, wrap],
        [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]
      ] as const
    ).forEach(([k, v]) => gl!.texParameteri(gl!.TEXTURE_2D, k, v));
    return t;
  }

  function loadTex(src: string, wrap: number): WebGLTexture | null {
    if (!gl) return null;
    const t = texture(1, 1, new Uint8Array([0, 0, 0, 255]), gl.CLAMP_TO_EDGE);
    const img = new Image();
    img.onload = () => {
      if (!gl) return;
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap);
      texReady++;
      onReady();
    };
    img.src = src;
    return t;
  }

  function init(canvas: HTMLCanvasElement, ready?: () => void): boolean {
    cv = canvas;
    onReady = ready || onReady;
    gl = cv.getContext('webgl', { antialias: false, alpha: false, powerPreference: 'high-performance' });
    if (!gl || !gl.getShaderPrecisionFormat(gl.FRAGMENT_SHADER, gl.HIGH_FLOAT)?.precision) return false;
    try {
      P = {
        lut: prog(QUAD_VS, LUT_FS),
        bg: prog(QUAD_VS, BG_FS),
        star: prog(STAR_VS, STAR_FS),
        moon: prog(QUAD_VS, MOON_FS),
        fg: prog(QUAD_VS, FG_FS)
      };
    } catch (e) {
      console.warn('SkyGL:', (e as Error).message);
      return false;
    }
    quad = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, quad);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);

    const bin = atob(SKY_DEEP);
    const bytes = Uint8Array.from(bin, c => c.charCodeAt(0));
    const dv = new DataView(bytes.buffer);
    nStars = bytes.length / 6;
    const arr = new Float32Array(nStars * 5);
    for (let i = 0; i < nStars; i++) {
      const o = i * 6;
      const ra = ((dv.getUint16(o, true) / 65535) * 360) * D;
      const dec = ((dv.getInt16(o + 2, true) / 32767) * 90) * D;
      arr.set(
        [
          Math.cos(dec) * Math.cos(ra),
          Math.cos(dec) * Math.sin(ra),
          Math.sin(dec),
          bytes[o + 4] / 25 - 1.5,
          bytes[o + 5] / 80 - 0.5
        ],
        i * 5
      );
    }
    starBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, starBuf);
    gl.bufferData(gl.ARRAY_BUFFER, arr, gl.STATIC_DRAW);
    dynBuf = gl.createBuffer();

    texMW = loadTex(SKY_TEX_MW, gl.REPEAT);
    texMoon = loadTex(SKY_TEX_MOON, gl.CLAMP_TO_EDGE);
    texHz = texture(1024, 1, new Uint8Array(4096), gl.REPEAT);
    setHorizon(null);
    lut = [0, 1].map(() => {
      const t = texture(128, 64, null, gl!.CLAMP_TO_EDGE);
      const f = gl!.createFramebuffer();
      gl!.bindFramebuffer(gl!.FRAMEBUFFER, f);
      gl!.framebufferTexture2D(gl!.FRAMEBUFFER, gl!.COLOR_ATTACHMENT0, gl!.TEXTURE_2D, t, 0);
      return { t, f };
    });
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return true;
  }

  function setHorizon(layers: SkyHorizonLayers | null): void {
    if (!gl) return;
    const data = new Uint8Array(4096);
    const enc = (v: number) => Math.max(0, Math.min(255, Math.round(((v + 15) / 60) * 255)));
    const at = (arr: number[], i: number) => {
      const x = (i / 1024) * 36;
      const k = Math.floor(x);
      const f = x - k;
      const p = (j: number) => arr[(j + 36) % 36];
      const a = p(k - 1);
      const b = p(k);
      const c = p(k + 1);
      const d = p(k + 2);
      return b + 0.5 * f * (c - a + f * (2 * a - 5 * b + 4 * c - d + f * (3 * (b - c) + d - a)));
    };
    for (let i = 0; i < 1024; i++) {
      data.set(
        layers ? [enc(at(layers.far, i)), enc(at(layers.mid, i)), enc(at(layers.near, i)), 255] : [enc(0), 0, 0, 255],
        i * 4
      );
    }
    gl.bindTexture(gl.TEXTURE_2D, texHz);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1024, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, data);
  }

  function fullscreen(pr: GLProgramWrap): void {
    if (!gl) return;
    gl.bindBuffer(gl.ARRAY_BUFFER, quad);
    const a = pr.a('a');
    gl.enableVertexAttribArray(a);
    gl.vertexAttribPointer(a, 2, gl.FLOAT, false, 0, 0);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.disableVertexAttribArray(a);
  }

  function bind(pr: GLProgramWrap, name: string, tex: WebGLTexture | null, unit: number): void {
    if (!gl) return;
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.uniform1i(pr.u(name), unit);
  }

  function computeLuts(sunAlt: number, moonAlt: number): void {
    if (!gl) return;
    const key = `${sunAlt.toFixed(1)}|${moonAlt.toFixed(0)}`;
    if (key === lutKey) return;
    lutKey = key;
    gl.useProgram(P.lut.p);
    gl.disable(gl.BLEND);
    gl.viewport(0, 0, 128, 64);
    gl.uniform2f(P.lut.u('uSize'), 128, 64);
    (
      [
        [sunAlt, Math.pow(10, Math.max(0, Math.min(1.8, (3 - sunAlt) / 5.5)))],
        [moonAlt, 1]
      ] as const
    ).forEach(([alt, exp], i) => {
      gl!.bindFramebuffer(gl!.FRAMEBUFFER, lut[i].f);
      gl!.uniform1f(P.lut.u('uSunAlt'), alt * D);
      gl!.uniform1f(P.lut.u('uExp'), exp);
      fullscreen(P.lut);
    });
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  function render(o: SkyRenderOptions): void {
    if (!gl) return;
    const dpr = o.dpr;
    const pw = Math.round(o.W * dpr);
    const ph = Math.round(o.H * dpr);
    if (cv.width !== pw || cv.height !== ph) {
      cv.width = pw;
      cv.height = ph;
    }
    computeLuts(o.sunAlt, o.moonAlt);
    gl.viewport(0, 0, pw, ph);
    gl.disable(gl.BLEND);
    const M = o.M;
    const colM = [M[0][0], M[1][0], M[2][0], M[0][1], M[1][1], M[2][1], M[0][2], M[1][2], M[2][2]];
    const rowM = [...M[0], ...M[1], ...M[2]];
    const sunFade = Math.max(0, Math.min(1, (o.sunAlt + 17) / 9));
    const moonAmp =
      o.moonAlt > -4
        ? (o.photo ? 0.34 : 0.14) *
          Math.pow(o.illum, 1.6) *
          Math.max(0, Math.min(1, (o.moonAlt + 4) / 8)) *
          (1 - sunFade * 0.8)
        : 0;
    const night = Math.max(0, Math.min(1, (-o.sunAlt - 3) / 11));
    const camera = (pr: GLProgramWrap) => {
      gl!.useProgram(pr.p);
      gl!.uniform2f(pr.u('uRes'), o.W, o.H);
      gl!.uniform1f(pr.u('uK'), o.k);
      gl!.uniform1f(pr.u('uDpr'), dpr);
      gl!.uniform3fv(pr.u('uF'), o.cam.f);
      gl!.uniform3fv(pr.u('uR'), o.cam.r);
      gl!.uniform3fv(pr.u('uU'), o.cam.u);
    };
    const atmos = (pr: GLProgramWrap) => {
      bind(pr, 'uLutS', lut[0].t, 0);
      bind(pr, 'uLutM', lut[1].t, 1);
      gl!.uniform3fv(pr.u('uSun'), o.sun);
      gl!.uniform3fv(pr.u('uMoon'), o.moon);
      gl!.uniform1f(pr.u('uSunFade'), sunFade);
      gl!.uniform1f(pr.u('uMoonAmp'), moonAmp);
      gl!.uniform1f(pr.u('uLP'), o.lp * night);
      gl!.uniform1f(pr.u('uPhoto'), o.photo ? 1 : 0);
    };

    camera(P.bg);
    atmos(P.bg);
    gl.uniformMatrix3fv(P.bg.u('uToEq'), false, rowM);
    bind(P.bg, 'uMW', texMW, 2);
    gl.uniform1f(P.bg.u('uMWGain'), o.mw);
    fullscreen(P.bg);

    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE);
    camera(P.star);
    gl.uniformMatrix3fv(P.star.u('uM'), false, colM);
    gl.uniform1f(P.star.u('uLim'), o.lim);
    gl.uniform1f(P.star.u('uT'), o.t);
    gl.uniform1f(P.star.u('uZoom'), o.zoom);
    gl.uniform1f(P.star.u('uPhoto'), o.photo ? 1 : 0);
    const ap = P.star.a('aPos');
    const am = P.star.a('aMB');
    gl.enableVertexAttribArray(ap);
    gl.enableVertexAttribArray(am);
    const draw = (buf: WebGLBuffer | null, n: number) => {
      gl!.bindBuffer(gl!.ARRAY_BUFFER, buf);
      gl!.vertexAttribPointer(ap, 3, gl!.FLOAT, false, 20, 0);
      gl!.vertexAttribPointer(am, 2, gl!.FLOAT, false, 20, 12);
      gl!.drawArrays(gl!.POINTS, 0, n);
    };
    draw(starBuf, nStars);
    if (o.planets.length) {
      gl.bindBuffer(gl.ARRAY_BUFFER, dynBuf);
      gl.bufferData(
        gl.ARRAY_BUFFER,
        new Float32Array(o.planets.flatMap(p => [...p.v, p.mag, p.name === 'Sao Hỏa' ? 1.4 : 0.7])),
        gl.DYNAMIC_DRAW
      );
      draw(dynBuf, o.planets.length);
    }
    gl.disableVertexAttribArray(ap);
    gl.disableVertexAttribArray(am);

    if (o.moonInfo) {
      const m = o.moonInfo;
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      camera(P.moon);
      atmos(P.moon);
      bind(P.moon, 'uTex', texMoon, 2);
      gl.uniform2fv(P.moon.u('uC'), m.c);
      gl.uniform1f(P.moon.u('uRad'), m.r);
      gl.uniform1f(P.moon.u('uCosI'), 2 * o.illum - 1);
      gl.uniform1f(P.moon.u('uAlt'), Math.sin(o.moonAlt * D));
      gl.uniform2fv(P.moon.u('uNorth'), m.north);
      gl.uniform2fv(P.moon.u('uToSun'), m.toSun);
      gl.enable(gl.SCISSOR_TEST);
      const R = m.r * 5;
      gl.scissor(
        Math.floor((m.c[0] - R) * dpr),
        Math.floor((o.H - m.c[1] - R) * dpr),
        Math.ceil(2 * R * dpr),
        Math.ceil(2 * R * dpr)
      );
      fullscreen(P.moon);
      gl.disable(gl.SCISSOR_TEST);
    }

    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    camera(P.fg);
    atmos(P.fg);
    bind(P.fg, 'uHz', texHz, 2);
    gl.uniform3fv(P.fg.u('uCloud'), o.cloud);
    gl.uniform1f(P.fg.u('uT'), o.t % 1000);
    gl.uniform1f(P.fg.u('uNight'), night);
    fullscreen(P.fg);
  }

  return {
    init,
    render,
    setHorizon,
    count: () => nStars,
    ready: () => texReady === 2
  };
})();
