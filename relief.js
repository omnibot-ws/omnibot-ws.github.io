// Turns marks and words into reliefs in the same gel as the first screen:
// a height map lit by three coloured side lights and one white light that follows the pointer.
(() => {
  const nodes = [...document.querySelectorAll('[data-relief]')];
  const glc = document.createElement('canvas');
  const gl = glc.getContext('webgl2', { antialias: false, alpha: false, preserveDrawingBuffer: true });
  if (!gl || !(gl.getExtension('EXT_color_buffer_float') || gl.getExtension('EXT_color_buffer_half_float'))) return;

  // Marks on a 100 by 100 field, white is raised.
  const line = (x, w, d) => { x.lineWidth = w; x.stroke(new Path2D(d)); };
  const disc = (x, cx, cy, r) => { x.beginPath(); x.arc(cx, cy, r, 0, 7); x.fill(); };
  const marks = {
    see(x) { line(x, 6.5, 'M9 50C25 25 75 25 91 50C75 75 25 75 9 50Z'); disc(x, 50, 50, 13.5); x.fillStyle = '#000'; disc(x, 50, 50, 5); },
    hear(x) { [14, 34, 62, 26, 72, 44, 18].forEach((h, i) => line(x, 7, `M${14 + i * 12} ${50 - h / 2 + 3.5}v${h - 7}`)); },
    // Vanillin
    smell(x) {
      line(x, 5, 'M50 25L70 36.5V59.5L50 71L30 59.5V36.5Z');
      line(x, 4, 'M50 34L62 41M62 56L50 63M38 56V41');
      line(x, 5, 'M50 25V12M50 12L60 6M70 59.5L82 66.5M50 71V84'); line(x, 5, 'M82 66.5L92 60.5');
      disc(x, 61.5, 6.5, 5); disc(x, 82, 66.5, 5); disc(x, 50, 86, 5.5);
    },
    feel(x) {
      x.save(); x.beginPath(); x.ellipse(50, 50, 29, 40, .16, 0, 7); x.clip();
      x.lineWidth = 3.5;
      for (let i = 0; i < 8; i++) {
        const gap = i % 3 === 1 ? .35 : i % 3 === 2 ? .2 : 0, turn = 1.9 + i * 1.3;
        x.beginPath(); x.ellipse(50 + i * .25, 47 + i * 1.5, 2.6 + i * 6, 3.6 + i * 7.6, .16, turn + gap, turn + 6.283 - gap); x.stroke();
      }
      x.restore();
    },
    act(x) {
      line(x, 8, 'M50 6V20'); x.beginPath(); x.roundRect(24, 18, 52, 15, 4); x.fill();
      line(x, 8, 'M26 34L20 52L30 78M74 34L80 52L70 78'); disc(x, 50, 66, 14);
    },
  };

  const VS = `#version 300 es
  in vec2 p; out vec2 uv; void main(){ uv=p*.5+.5; gl_Position=vec4(p,0.,1.); }`;
  const BLUR = `#version 300 es
  precision highp float; in vec2 uv; out vec4 o; uniform sampler2D src; uniform vec2 dir;
  void main(){ float s=0.,w=0.; for(int i=-30;i<=30;i++){ float x=float(i)/30.*2.6,g=exp(-.5*x*x); s+=g*texture(src,uv+dir*x).r; w+=g; } o=vec4(s/w,0.,0.,1.); }`;
  const DRAW = `#version 300 es
  precision highp float; in vec2 uv; out vec4 o;
  uniform sampler2D a, b, c; uniform vec2 size, aim; uniform float S; uniform vec3 base, face;
  float H(vec2 x){ vec2 u=x/size; return S*(.030*texture(a,u).r+.050*texture(b,u).r+.075*texture(c,u).r); }
  float shade(vec2 x,float h,vec2 d,float slope){
    float s=1.;
    for(int i=1;i<=20;i++){ float t=S*.42*pow(float(i)/20.,1.7); s=min(s,1.-(H(x+d*t)-h-t*slope)/(t*.34+S*.004)); }
    return clamp(s,0.,1.);
  }
  void main(){
    vec2 x=uv*size; float e=max(S*.0028,.75), h=H(x);
    vec2 g=vec2(H(x+vec2(e,0.))-H(x-vec2(e,0.)),H(x+vec2(0.,e))-H(x-vec2(0.,e)))/(2.*e);
    vec3 N=normalize(vec3(-g*1.25,1.));
    vec3 K=normalize(vec3(-.46+aim.x,.70+aim.y,.80));
    mat3 col=mat3(.80,.12,.12, .10,.72,.16, .10,.16,.72);
    vec2 d[3]=vec2[3](vec2(-.88,.48),vec2(.88,.48),vec2(0.,-1.));
    float amb=.42, kd=.62, ld=mix(.34,.22,step(.05,face.g-base.g));
    float ao=1.-1.1*max(texture(c,uv).r-texture(b,uv).r,0.);
    float ks=shade(x,h,normalize(K.xy),K.z/length(K.xy));
    vec3 lit=vec3(amb*ao+kd*max(dot(N,K),0.)*mix(.25,1.,ks)), spec=vec3(0.);
    for(int i=0;i<3;i++){
      vec3 L=normalize(vec3(d[i],.62)); float s=shade(x,h,d[i],.62);
      lit+=ld*col[i]*max(dot(N,L),0.)/L.z*s;
      vec3 Q=normalize(L+vec3(0.,0.,1.)); spec+=col[i]*s*max(pow(max(dot(N,Q),0.),34.)-pow(Q.z,34.),0.);
    }
    vec3 Q=normalize(K+vec3(0.,0.,1.)); spec+=ks*max(pow(max(dot(N,Q),0.),48.)-pow(Q.z,48.),0.);
    vec3 r=lit/(amb+kd*K.z+ld);
    vec3 m=mix(base,face,smoothstep(.25,.6,texture(a,uv).r));
    vec3 up=m+(1.-m)*(1.-exp(-(r-1.)*mix(.22,1.5,smoothstep(.1,.6,m.g))));
    vec3 k=mix(m*r,up,step(1.,r))+spec*.16*smoothstep(.02,.5,m.g);
    o=vec4(k,1.);
  }`;
  const make = fs => {
    const p = gl.createProgram();
    for (const [t, src] of [[gl.VERTEX_SHADER, VS], [gl.FRAGMENT_SHADER, fs]]) {
      const s = gl.createShader(t); gl.shaderSource(s, src); gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
      gl.attachShader(p, s);
    }
    gl.bindAttribLocation(p, 0, 'p'); gl.linkProgram(p);
    const at = {};
    return { p, u: n => at[n] ??= gl.getUniformLocation(p, n) };
  };
  const blur = make(BLUR), draw = make(DRAW);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

  const texture = () => {
    const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t);
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
    return t;
  };
  const target = (w, h) => {
    const t = texture(), f = gl.createFramebuffer();
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, w, h, 0, gl.RGBA, gl.HALF_FLOAT, null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, f); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0);
    return { t, f };
  };
  const use = (n, t, loc) => { gl.activeTexture(gl.TEXTURE0 + n); gl.bindTexture(gl.TEXTURE_2D, t); gl.uniform1i(loc, n); };
  const tri = () => gl.drawArrays(gl.TRIANGLES, 0, 3);

  const items = nodes.map(el => ({ el, kind: el.dataset.relief, word: el.textContent, out: document.createElement('canvas'), maps: null, aim: [0, 0] }));

  function mould(it) {
    const { el, kind, word } = it, css = getComputedStyle(el), px = parseFloat(css.fontSize);
    const pad = el.matches('time') ? px * .3 : 0;
    const w = el.clientWidth + pad * 2, h = el.clientHeight + pad * 2;
    if (w < 8 || h < 8) return;
    const q = Math.min(Math.max(devicePixelRatio || 1, 1.5), 2);
    const W = it.W = Math.round(w * q), H = it.H = Math.round(h * q);
    it.out.width = W; it.out.height = H;
    Object.assign(it.out.style, { left: -pad + 'px', top: -pad + 'px', width: w + 'px', height: h + 'px' });
    const c = document.createElement('canvas'); c.width = W; c.height = H;
    const x = c.getContext('2d');
    x.fillRect(0, 0, W, H); x.fillStyle = x.strokeStyle = '#fff'; x.lineCap = x.lineJoin = 'round';
    if (kind === 'text') {
      it.S = px * q;
      x.font = `800 semi-expanded ${it.S}px Archivo, "Helvetica Neue", Arial, sans-serif`;
      const gap = parseFloat(css.letterSpacing) || 0;
      if ('letterSpacing' in x) x.letterSpacing = gap * q + 'px';
      const m = x.measureText(word);
      x.fillText(word, (W - m.width + ('letterSpacing' in x ? gap * q : 0)) / 2, H / 2 + it.S * .345);
    } else {
      const s = Math.min(W, H) * .80; it.S = s * .62;
      x.translate((W - s) / 2, (H - s) / 2); x.scale(s / 100, s / 100); marks[kind](x);
    }
    const rgb = hex => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255);
    it.base = rgb(css.getPropertyValue('--base').trim());
    it.face = rgb(css.getPropertyValue('--face').trim() || css.getPropertyValue('--base').trim());

    if (it.maps) it.maps.forEach(m => { gl.deleteTexture(m.t); gl.deleteFramebuffer(m.f); });
    const src = texture();
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, c);
    gl.useProgram(blur.p); gl.viewport(0, 0, W, H);
    it.maps = [.0075, .022, .062].map(k => {
      const a = target(W, H), b = target(W, H), s = Math.max(it.S * k, .8);
      gl.bindFramebuffer(gl.FRAMEBUFFER, a.f); use(0, src, blur.u('src')); gl.uniform2f(blur.u('dir'), s / W, 0); tri();
      gl.bindFramebuffer(gl.FRAMEBUFFER, b.f); use(0, a.t, blur.u('src')); gl.uniform2f(blur.u('dir'), 0, s / H); tri();
      gl.deleteTexture(a.t); gl.deleteFramebuffer(a.f); return b;
    });
    gl.deleteTexture(src);
    light(it);
    if (!it.out.parentNode) { el.append(it.out); el.classList.add('on'); }
  }

  function light(it) {
    const { W, H, maps, aim, base, face, S } = it;
    if (glc.width < W || glc.height < H) { glc.width = Math.max(glc.width, W); glc.height = Math.max(glc.height, H); }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, W, H); gl.useProgram(draw.p);
    ['a', 'b', 'c'].forEach((n, i) => use(i, maps[i].t, draw.u(n)));
    gl.uniform2f(draw.u('size'), W, H); gl.uniform2f(draw.u('aim'), ...aim); gl.uniform1f(draw.u('S'), S); gl.uniform3f(draw.u('base'), ...base); gl.uniform3f(draw.u('face'), ...face);
    tri();
    it.out.getContext('2d').drawImage(glc, 0, glc.height - H, W, H, 0, 0, W, H);
  }

  // The white light leans toward the pointer.
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  function follow(it) {
    let goal = [0, 0], busy = false;
    const step = () => {
      const dx = goal[0] - it.aim[0], dy = goal[1] - it.aim[1];
      busy = Math.abs(dx) + Math.abs(dy) > .004;
      it.aim = busy ? [it.aim[0] + dx * .16, it.aim[1] + dy * .16] : goal;
      light(it);
      if (busy) requestAnimationFrame(step);
    };
    const go = g => { goal = g; if (!busy) { busy = true; requestAnimationFrame(step); } };
    const zone = it.el.closest('li, article');
    zone.addEventListener('pointermove', e => {
      const r = it.el.getBoundingClientRect();
      go([Math.max(-1, Math.min(1, (e.clientX - r.left) / r.width * 2 - 1)) * 1.1 + .46, Math.max(-1, Math.min(1, 1 - (e.clientY - r.top) / r.height * 2)) * 1.1 - .70]);
    });
    zone.addEventListener('pointerleave', () => go([0, 0]));
  }

  const ready = document.fonts ? document.fonts.load('800 semi-expanded 100px Archivo', 'OmniBot 2027') : Promise.resolve();
  Promise.race([ready, new Promise(r => setTimeout(r, 2500))]).catch(() => {}).then(() => {
    items.forEach(mould);
    if (!still) items.forEach(follow);
    let w = innerWidth, wait = 0;
    addEventListener('resize', () => { if (innerWidth === w) return; w = innerWidth; clearTimeout(wait); wait = setTimeout(() => items.forEach(mould), 150); });
  });
})();
