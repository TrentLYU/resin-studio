/* Offline volumetric resin viewer. All views sample one deterministic 3D field. */
(function (global) {
  'use strict';
  const defaults = {
    cutEnabled: true, cut: 0.15, axis: 'z', azimuth: 35, elevation: 20,
    slab: false, thickness: 0.2, porosity: 0.40, roughness: 0.55,
    poreScale: 19, seed: 42, view: 'material', uptake: 0.5,
    diffusionFo: 0.02, autoRotate: false, zoom: 1, micro: false
  };
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, Number(v)));
  const vertexSource = `
    attribute vec2 aPosition;
    varying vec2 vUV;
    void main(){ vUV=aPosition*.5+.5; gl_Position=vec4(aPosition,0.,1.); }
  `;
  const fragmentSource = `
    precision highp float;
    varying vec2 vUV;
    uniform vec2 uResolution;
    uniform vec3 uCamera, uCutNormal;
    uniform float uCut, uCutEnabled, uSlab, uThickness, uPorosity;
    uniform float uRoughness, uScale, uSeed, uZoom, uFo, uUptake, uMicro;
    uniform int uView;
    const float PI=3.141592653589793;

    float hash(vec3 p){
      p=fract(p*.1031); p+=dot(p,p.yzx+33.33);
      return fract((p.x+p.y)*p.z);
    }
    float noise3(vec3 p){
      vec3 i=floor(p), f=fract(p); f=f*f*(3.-2.*f);
      return mix(mix(mix(hash(i),hash(i+vec3(1,0,0)),f.x),
                     mix(hash(i+vec3(0,1,0)),hash(i+vec3(1,1,0)),f.x),f.y),
                 mix(mix(hash(i+vec3(0,0,1)),hash(i+vec3(1,0,1)),f.x),
                     mix(hash(i+vec3(0,1,1)),hash(i+vec3(1,1,1)),f.x),f.y),f.z);
    }
    vec3 seedOffset(){return vec3(uSeed*.7123,uSeed*.4137,uSeed*.2911);}
    float poreField(vec3 p){
      vec3 q=p*uScale+seedOffset();
      // Domain warp and unequal octaves form nodular bridges and irregular voids.
      q+=.29*vec3(sin(q.y*.71+q.z*.43),sin(q.z*.63+q.x*.39),sin(q.x*.67+q.y*.51));
      return .76*noise3(q)+.24*noise3(q*2.13+vec3(5.7,1.8,7.3));
    }
    float threshold(){return .5+(.5-uPorosity)*.50;}
    bool materialAt(vec3 p){return length(p)>.978 || poreField(p)<threshold();}
    float fractureHeight(vec3 p){
      // A fracture is a displaced surface through the same seeded 3D field.
      // Only the SEM microscope uses this relief; the product slice stays planar.
      vec3 surfaceP=p+uCutNormal*(uCut-dot(p,uCutNormal));
      vec3 q=surfaceP*uScale+seedOffset();
      float amplitude=.095*uRoughness;
      if(uSlab>.5)amplitude=min(amplitude,uThickness*.65);
      float nodules=.54*noise3(q*1.45+vec3(3.1,6.2,1.8))
                    +.30*noise3(q*3.7+vec3(8.2,1.3,4.6));
      return amplitude*(.16+nodules);
    }
    vec3 fractureNormal(vec3 p){
      float e=.025/uScale;
      vec3 grad=vec3(fractureHeight(p+vec3(e,0,0))-fractureHeight(p-vec3(e,0,0)),
                     fractureHeight(p+vec3(0,e,0))-fractureHeight(p-vec3(0,e,0)),
                     fractureHeight(p+vec3(0,0,e))-fractureHeight(p-vec3(0,0,e)))/(2.*e);
      return normalize(uCutNormal+grad);
    }
    bool fracturedMaterialAt(vec3 p){
      if(length(p)>1.)return false;
      if(uSlab>.5 && dot(p,uCutNormal)<uCut-uThickness)return false;
      return dot(p,uCutNormal)<uCut-fractureHeight(p) && materialAt(p);
    }
    vec3 poreNormal(vec3 p){
      float e=.018/uScale;
      return normalize(vec3(poreField(p+vec3(e,0,0))-poreField(p-vec3(e,0,0)),
                            poreField(p+vec3(0,e,0))-poreField(p-vec3(0,e,0)),
                            poreField(p+vec3(0,0,e))-poreField(p-vec3(0,0,e)))+vec3(.00001));
    }
    vec3 grainNormal(vec3 p,vec3 n,float amount){
      vec3 q=p*uScale*(uMicro>.5?13.8:3.6)+seedOffset(); float e=.045;
      vec3 g=vec3(noise3(q+vec3(e,0,0))-noise3(q-vec3(e,0,0)),
                  noise3(q+vec3(0,e,0))-noise3(q-vec3(0,e,0)),
                  noise3(q+vec3(0,0,e))-noise3(q-vec3(0,0,e)))/e;
      return normalize(n+amount*(g-n*dot(n,g)));
    }
    float erfcApprox(float x){
      float t=1./(1.+.3275911*x);
      return (((((1.061405429*t-1.453152027)*t)+1.421413741)*t-.284496736)*t+.254829592)*t*exp(-x*x);
    }
    float concentration(float r){
      r=clamp(r,0.,1.);
      if(r>.9999) return 1.;
      if(uFo<=0.) return 0.;
      if(uFo<.003){
        if(r<.08) return 0.;
        return clamp(erfcApprox((1.-r)/(2.*sqrt(uFo)))/r,0.,1.);
      }
      float c=1.;
      for(int i=1;i<=24;i++){
        float n=float(i), s=mod(n,2.)<.5?1.:-1.;
        float term=exp(-n*n*PI*PI*uFo);
        c+=r<.002?2.*s*term:2.*s*sin(n*PI*r)*term/(n*PI*r);
      }
      return clamp(c,0.,1.);
    }
    vec3 diffusionColor(float c){
      vec3 a=vec3(.075,.22,.47), b=vec3(.12,.69,.73), d=vec3(.98,.79,.30), e=vec3(.96,.34,.15);
      return c<.45?mix(a,b,c/.45):(c<.8?mix(b,d,(c-.45)/.35):mix(d,e,(c-.8)/.2));
    }
    vec3 background(vec2 uv){
      float vignette=smoothstep(1.0,.16,length((uv-.5)*vec2(1.05,.95)));
      vec3 c=mix(vec3(.036,.060,.069),vec3(.080,.115,.125),vignette);
      // A restrained contact shadow anchors the particle without a fake ground plane.
      vec2 s=(uv-vec2(.5,.18))*vec2(1.1,3.4);
      return c*(1.-.24*exp(-dot(s,s)*30.));
    }
    bool clipHalfSpace(vec3 ro,vec3 rd,vec3 n,float d,inout float nearT,inout float farT,inout vec3 nearN){
      float a=dot(rd,n), b=dot(ro,n)-d;
      if(abs(a)<.000001) return b<=0.;
      float t=-b/a;
      if(a<0.){if(t>nearT){nearT=t;nearN=n;}}else{farT=min(farT,t);}
      return farT>=nearT;
    }
    void main(){
      vec2 screen=(vUV-.5)*2.;
      float aspect=uResolution.x/uResolution.y;
      screen.x*=aspect;
      vec3 ro=uCamera;
      vec3 forward=normalize(-ro), right=normalize(cross(forward,vec3(0,1,0)));
      vec3 up=cross(right,forward);
      vec3 rd=normalize(forward+screen.x*.45/uZoom*right+screen.y*.45/uZoom*up);
      if(uMicro>.5){
        vec3 ref=abs(uCutNormal.y)>.95?vec3(1,0,0):vec3(0,1,0);
        vec3 mx=normalize(cross(ref,uCutNormal)), my=cross(uCutNormal,mx);
        ro=uCutNormal*(uCut+.5)+(mx*screen.x+my*screen.y)*.31/uZoom;
        rd=-uCutNormal;
      }
      vec3 bg=uMicro>.5?vec3(.035):background(vUV);
      float b=dot(ro,rd), c=dot(ro,ro)-1., disc=b*b-c;
      if(disc<0.){gl_FragColor=vec4(bg,1);return;}
      float root=sqrt(disc), nearT=max(0.,-b-root), farT=-b+root;
      vec3 nearN=normalize(ro+nearT*rd);
      bool valid=farT>nearT;
      if(uCutEnabled>.5 || uMicro>.5){
        valid=valid&&clipHalfSpace(ro,rd,uCutNormal,uCut,nearT,farT,nearN);
        if(uSlab>.5) valid=valid&&clipHalfSpace(ro,rd,-uCutNormal,uThickness-uCut,nearT,farT,nearN);
      }
      if(!valid || farT<0.){gl_FragColor=vec4(bg,1);return;}
      float relief=0.;
      if(uMicro>.5){
        vec3 cutEntry=ro+rd*nearT;
        relief=fractureHeight(cutEntry);
        // Micro rays are parallel to -uCutNormal: project to the exact height field.
        nearT+=max(0.,dot(cutEntry,uCutNormal)-uCut+relief);
        nearN=fractureNormal(ro+rd*nearT);
        if(nearT>farT){gl_FragColor=vec4(bg,1);return;}
      }
      float entryT=nearT;
      vec3 entry=ro+rd*nearT;
      bool cap=length(entry)<.999;
      float t=nearT, prevT=t;
      bool hit=false;
      // Only exposed pores need volume traversal; the exterior shell exits on step one.
      float stepSize=.105/uScale;
      for(int i=0;i<92;i++){
        if(t>farT) break;
        if(materialAt(ro+rd*t)){hit=true;break;}
        prevT=t; t+=stepSize;
      }
      if(!hit){
        // Rays through a thin section retain the true void; deep cavities fade to black.
        gl_FragColor=vec4(uSlab>.5?bg:mix(bg,vec3(.012,.016,.018),.92),1);return;
      }
      if(t>entryT+.00001){
        for(int j=0;j<4;j++){
          float mid=(prevT+t)*.5;
          if(materialAt(ro+rd*mid))t=mid;else prevT=mid;
        }
      }
      vec3 p=ro+rd*t;
      bool exterior=length(p)>.977;
      bool planeHit=t-entryT<stepSize*.15;
      vec3 n=exterior?normalize(p):(planeHit?nearN:poreNormal(p));
      if(dot(n,rd)>0.)n=-n;
      n=grainNormal(p,n,uRoughness*(exterior?.075:(uMicro>.5?.25:(planeHit?.37:.28))));
      vec3 light=normalize(vec3(-.55,.8,1.1));
      if(uMicro>.5){
        vec3 ref=abs(uCutNormal.y)>.95?vec3(1,0,0):vec3(0,1,0);
        vec3 mx=normalize(cross(ref,uCutNormal)), my=cross(uCutNormal,mx);
        light=normalize(uCutNormal*.70-mx*.65+my*.85);
      }
      vec3 eye=-rd, halfV=normalize(light+eye);
      float diffuse=max(0.,dot(n,light));
      float rim=pow(1.-max(0.,dot(n,eye)),2.7);
      float depth=t-entryT;
      float occlusion=exp(-depth*uScale*1.85);
      float detail=noise3(p*uScale*5.3+seedOffset());
      float low=noise3(p*3.4+seedOffset());
      vec3 base=mix(vec3(.69,.59,.39),vec3(.94,.87,.68),.68+.20*low);
      if(exterior)base=mix(vec3(.77,.69,.50),vec3(.96,.91,.77),.65+.25*low);
      base*=.94+.09*detail;
      float illumination=exterior?(.40+.56*diffuse):(.29+.66*diffuse);
      vec3 color=base*illumination;
      color+=vec3(1.,.97,.88)*pow(max(0.,dot(n,halfV)),exterior?60.:28.)*(exterior?.13:.05);
      color+=base*rim*.12;
      color*=mix(.18,1.,occlusion);
      if(uView==1){
        // SEM-like secondary-electron edge contrast; not a synthetic measurement.
        float sem=(.24+.58*diffuse+.22*rim)*(.88+.19*detail)*mix(.11,1.,occlusion);
        if(uMicro>.5){
          float shadow=1.;
          for(int k=1;k<=4;k++){
            float distanceToSample=(.10+float(k)*.21)/uScale;
            vec3 sampleP=p+n*(.025/uScale)+light*distanceToSample;
            if(fracturedMaterialAt(sampleP))shadow*=.78;
          }
          float fine=.64*noise3(p*uScale*20.5+seedOffset())
                     +.36*noise3(p*uScale*42.3+seedOffset()+vec3(7.1));
          float edge=smoothstep(threshold()-.085,threshold()-.006,poreField(p));
          float grain=mix(.75,1.22,fine);
          float reliefShade=1.-.20*clamp(relief/max(.001,.095*uRoughness),0.,1.);
          sem=(.15+.47*diffuse*shadow+.23*rim+.19*edge)
             *grain*reliefShade*mix(.075,1.,occlusion);
        }
        color=vec3(sem);
      }else if(uView==2){
        float conc=concentration(length(p));
        color=diffusionColor(conc)*(.49+.51*diffuse)*mix(.24,1.,occlusion);
        color+=vec3(.04)*rim;
      }else if(uView==3){
        float cluster=noise3(p*uScale*4.2+seedOffset()+vec3(14.3));
        float sites=smoothstep(.61,.72,cluster);
        vec3 siteColor=mix(vec3(.24,.74,.72),vec3(.95,.51,.26),uUptake);
        color=mix(color*.62,siteColor*(.58+.52*diffuse),sites*.90)*mix(.5,1.,occlusion);
      }
      // Slight display gamma lift preserves depth without crushing the porous skeleton.
      color=pow(max(color,vec3(0.)),vec3(.88));
      float silhouette=smoothstep(0.,.007,sqrt(max(disc,0.)));
      gl_FragColor=vec4(mix(bg,color,silhouette),1);
    }
  `;

  class ResinRenderer {
    constructor(canvas) {
      if (!canvas || typeof canvas.getContext !== 'function') throw new TypeError('ResinRenderer 需要 canvas 元素。');
      this.canvas = canvas;
      this.state = { ...defaults };
      this.yaw = 0.80;
      this.pitch = 0.22;
      this._frame = 0;
      this._dirty = true;
      this._destroyed = false;
      this._lastTime = 0;
      this._listeners = [];
      this.onChange = null;
      this.gl = canvas.getContext('webgl', { alpha: false, antialias: false, preserveDrawingBuffer: true, powerPreference: 'high-performance' })
        || canvas.getContext('experimental-webgl', { alpha: false, preserveDrawingBuffer: true });
      if (!this.gl) { this._showError('当前设备无法启用 WebGL，请使用支持硬件加速的现代浏览器。'); return; }
      try { this._initGL(); } catch (error) { this._showError(error.message); return; }
      this._bindInteraction();
      if (typeof ResizeObserver !== 'undefined') {
        this._resizeObserver = new ResizeObserver(() => this.render());
        this._resizeObserver.observe(canvas);
      } else this._listen(global, 'resize', () => this.render());
      this._listen(canvas, 'webglcontextlost', (e) => { e.preventDefault(); this._lost = true; });
      this._listen(canvas, 'webglcontextrestored', () => {
        this._lost = false;
        try { this._initGL(); this.render(); } catch (e) { this._showError(e.message); }
      });
      this.render();
    }
    _showError(message) {
      this.error = message;
      this.canvas.setAttribute('aria-label', `三维渲染不可用：${message}`);
      const el = document.createElement('div');
      el.className = 'resin-renderer-error';
      el.textContent = `三维渲染不可用 · ${message}`;
      el.style.cssText = 'position:absolute;inset:20px;display:flex;align-items:center;justify-content:center;text-align:center;color:#dfc9a4;font:13px/1.7 sans-serif;padding:24px;pointer-events:none;';
      this.canvas.parentElement?.appendChild(el);
      this._errorElement = el;
      console.error('[ResinRenderer]', message);
    }
    _initGL() {
      const gl = this.gl;
      const compile = (type, source) => {
        const shader = gl.createShader(type);
        gl.shaderSource(shader, source); gl.compileShader(shader);
        if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
          const log = gl.getShaderInfoLog(shader); gl.deleteShader(shader);
          throw new Error(`着色器编译失败：${log}`);
        }
        return shader;
      };
      const vs = compile(gl.VERTEX_SHADER, vertexSource);
      const fs = compile(gl.FRAGMENT_SHADER, fragmentSource);
      this.program = gl.createProgram();
      gl.attachShader(this.program, vs); gl.attachShader(this.program, fs); gl.linkProgram(this.program);
      gl.deleteShader(vs); gl.deleteShader(fs);
      if (!gl.getProgramParameter(this.program, gl.LINK_STATUS)) throw new Error(`着色器链接失败：${gl.getProgramInfoLog(this.program)}`);
      this.buffer = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
      this.uniforms = {};
      ['Resolution','Camera','CutNormal','Cut','CutEnabled','Slab','Thickness','Porosity','Roughness','Scale','Seed','Zoom','Fo','Uptake','Micro','View'].forEach(name => {
        this.uniforms[name] = gl.getUniformLocation(this.program, `u${name}`);
      });
      this.attribute = gl.getAttribLocation(this.program, 'aPosition');
      gl.disable(gl.DEPTH_TEST); gl.disable(gl.BLEND);
      this._ready = true;
    }
    _listen(target, name, fn, options) {
      target.addEventListener(name, fn, options);
      this._listeners.push(() => target.removeEventListener(name, fn, options));
    }
    _bindInteraction() {
      const c = this.canvas;
      c.style.touchAction = 'none';
      let drag = null;
      this._listen(c, 'pointerdown', e => {
        if (e.button !== 0 || this.state.micro) return;
        drag = { x: e.clientX, y: e.clientY, id: e.pointerId };
        c.setPointerCapture?.(e.pointerId); c.style.cursor = 'grabbing';
      });
      this._listen(c, 'pointermove', e => {
        if (!drag || drag.id !== e.pointerId) return;
        this.yaw -= (e.clientX - drag.x) * .008;
        this.pitch = clamp(this.pitch + (e.clientY - drag.y) * .008, -1.35, 1.35);
        drag.x = e.clientX; drag.y = e.clientY;
        this.render(); this._changed();
      });
      const stop = () => { drag = null; c.style.cursor = this.state.micro ? 'default' : 'grab'; };
      this._listen(c, 'pointerup', stop); this._listen(c, 'pointercancel', stop);
      this._listen(c, 'wheel', e => {
        e.preventDefault();
        this.state.zoom = clamp(this.state.zoom * Math.exp(-clamp(e.deltaY, -150, 150) * .0015), .6, 2.6);
        this.render(); this._changed();
      }, { passive: false });
      this._listen(c, 'dblclick', () => this.resetView());
      c.style.cursor = 'grab';
    }
    _changed() { if (typeof this.onChange === 'function') this.onChange({ ...this.state, yaw: this.yaw, pitch: this.pitch }); }
    setState(next = {}) {
      Object.assign(this.state, next);
      const limits = { cut: [-.99,.99], thickness: [.015,1.98], porosity: [.1,.85], roughness: [0,1], poreScale: [5,65], zoom: [.6,2.6], uptake: [0,1], diffusionFo: [0,100] };
      for (const [key, range] of Object.entries(limits)) {
        this.state[key] = Number.isFinite(Number(this.state[key])) ? clamp(this.state[key], ...range) : defaults[key];
      }
      this.state.seed = Number.isFinite(Number(this.state.seed)) ? Number(this.state.seed) : 42;
      this.canvas.style.cursor = this.state.micro ? 'default' : 'grab';
      this.render();
      return this;
    }
    resetView() {
      this.yaw = .80; this.pitch = .22; this.state.zoom = 1;
      this.render(); this._changed();
      return this;
    }
    render() {
      this._dirty = true;
      if (!this._frame && !this._destroyed && this._ready) this._frame = requestAnimationFrame(time => this._tick(time));
      return this;
    }
    _tick(time) {
      this._frame = 0;
      if (this._destroyed || this._lost || !this._ready) return;
      if (this.state.autoRotate && !this.state.micro) {
        this.yaw += Math.min(40, this._lastTime ? time - this._lastTime : 16) * .00018;
        this._dirty = true;
      }
      this._lastTime = time;
      if (this._dirty) { this._draw(); this._dirty = false; }
      if (this.state.autoRotate && !this.state.micro) this._frame = requestAnimationFrame(t => this._tick(t));
    }
    _draw() {
      const gl = this.gl, s = this.state, u = this.uniforms;
      const bounds = this.canvas.getBoundingClientRect();
      // A bounded pixel budget keeps local pore ray marching responsive on laptops.
      const pixelRatio = Math.min(global.devicePixelRatio || 1, s.micro ? 1.25 : 1.35);
      let w = Math.max(1, Math.round((bounds.width || 640) * pixelRatio));
      let h = Math.max(1, Math.round((bounds.height || 480) * pixelRatio));
      const reduction = Math.min(1, Math.sqrt(1100000 / (w*h)));
      w = Math.round(w*reduction); h = Math.round(h*reduction);
      if (this.canvas.width !== w || this.canvas.height !== h) { this.canvas.width=w; this.canvas.height=h; }
      gl.viewport(0, 0, w, h); gl.useProgram(this.program);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer);
      gl.enableVertexAttribArray(this.attribute); gl.vertexAttribPointer(this.attribute, 2, gl.FLOAT, false, 0, 0);
      gl.uniform2f(u.Resolution, w, h);
      const radius = 3.0, cp = Math.cos(this.pitch);
      gl.uniform3f(u.Camera, Math.sin(this.yaw)*cp*radius, Math.sin(this.pitch)*radius, Math.cos(this.yaw)*cp*radius);
      let normal = [0,0,1];
      if(s.axis==='x') normal=[1,0,0];
      else if(s.axis==='y') normal=[0,1,0];
      else if(s.axis==='oblique') {
        const a=(Number(s.azimuth)||0)*Math.PI/180, e=(Number(s.elevation)||0)*Math.PI/180;
        normal=[Math.sin(a)*Math.cos(e),Math.sin(e),Math.cos(a)*Math.cos(e)];
      }
      gl.uniform3fv(u.CutNormal, normal);
      const values = { Cut:s.cut, CutEnabled:s.cutEnabled?1:0, Slab:s.slab?1:0, Thickness:s.thickness, Porosity:s.porosity,
        Roughness:s.roughness, Scale:s.poreScale, Seed:s.seed, Zoom:s.zoom, Fo:s.diffusionFo, Uptake:s.uptake, Micro:s.micro?1:0 };
      for (const [name, value] of Object.entries(values)) gl.uniform1f(u[name], value);
      gl.uniform1i(u.View, ({ material:0, sem:1, diffusion:2, sites:3 })[s.view] ?? 0);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
    exportPNG() {
      if (!this._ready || this._destroyed || this._lost) throw new Error(this.error || '三维画布当前不可用。');
      this._draw();
      return this.canvas.toDataURL('image/png');
    }
    destroy() {
      this._destroyed = true;
      if (this._frame) cancelAnimationFrame(this._frame);
      this._listeners.forEach(remove => remove());
      this._resizeObserver?.disconnect(); this._errorElement?.remove();
      if (this.gl) { this.gl.deleteBuffer(this.buffer); this.gl.deleteProgram(this.program); }
    }
  }
  global.ResinRenderer = ResinRenderer;
})(window);
