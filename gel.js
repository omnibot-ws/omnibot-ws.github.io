// The first screen is a camera-based touch sensor: a soft gel lit from the side by
// red, green and blue LEDs, with printed markers that move when the gel is pushed.
(() => {
  const box = document.getElementById('gel');
  const canvas = box.querySelector('canvas');
  const gl = canvas.getContext('webgl2', { antialias: false, alpha: false, preserveDrawingBuffer: true });
  if (!gl || !(gl.getExtension('EXT_color_buffer_float') || gl.getExtension('EXT_color_buffer_half_float'))) return;

  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;

  const VS = `#version 300 es
  in vec2 p; out vec2 uv;
  void main(){ uv = p*.5+.5; gl_Position = vec4(p,0.,1.); }`;

  const BLUR = `#version 300 es
  precision highp float; in vec2 uv; out vec4 o;
  uniform sampler2D src; uniform vec2 dir; uniform float sigma;
  void main(){
    float s=0., w=0.;
    for(int i=-30;i<=30;i++){ float x=float(i)/30.*2.6; float g=exp(-.5*x*x); s+=g*texture(src,uv+dir*x*sigma).r; w+=g; }
    o=vec4(s/w,0.,0.,1.);
  }`;

  const PUSH = `#version 300 es
  precision highp float; in vec2 uv; out vec4 o;
  uniform sampler2D prev; uniform vec2 size, a, b; uniform float force, radius, keep;
  void main(){
    vec4 q=texture(prev,uv); vec2 x=uv*size, ab=b-a;
    float t=clamp(dot(x-a,ab)/max(dot(ab,ab),1e-4),0.,1.);
    vec2 d=(x-a-ab*t)/radius;
    float g=exp(-.5*dot(d,d))*force;
    o=vec4(max(q.r*keep,g*.9), q.gb*keep*.985+ab*g*.22, 1.);
  }`;

  const DRAW = `#version 300 es
  precision highp float; in vec2 uv; out vec4 o;
  uniform sampler2D fine, wide, touch;
  uniform vec2 size, tip; uniform float unit, press, force, em, finger;
  float hash(vec2 p){ p=fract(p*vec2(123.34,456.21)); p+=dot(p,p+45.32); return fract(p.x*p.y); }
  float noise(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f);
    return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x),f.y); }
  // Ridges of the fingertip, a warped whorl.
  float print(vec2 x){
    vec2 q=(x-tip)/finger; q=mat2(.94,-.34,.34,.94)*q; q.y*=.78;
    float r=length(q); if(r>1.3) return 0.;
    float pad=smoothstep(1.02,.62,r);
    vec2 c=q-vec2(.05,-.1); c.y*=c.y<0.?.62:1.;
    float ph=length(c)*46.+atan(c.y,c.x)+3.2*noise(q*2.6+7.);
    return pad*(.5+.5*sin(ph))*(.75+.25*noise(q*18.));
  }
  float height(vec2 x){
    vec2 u=x/size;
    return press*(texture(fine,u).r*em*.034+texture(wide,u).r*em*.05)
      + texture(touch,u).r*finger*.42 + force*print(x)*finger*.05;
  }
  vec2 drift(vec2 x, float s){
    vec2 u=x/size, d=3./vec2(textureSize(wide,0));
    vec2 w=vec2(texture(wide,u-vec2(d.x,0.)).r-texture(wide,u+vec2(d.x,0.)).r,texture(wide,u-vec2(0.,d.y)).r-texture(wide,u+vec2(0.,d.y)).r);
    return texture(touch,u).gb*1.4+w*press*s*.8;
  }
  void main(){
    vec2 x=uv*size; float e=unit*.75;
    vec2 g=vec2(height(x+vec2(e,0.))-height(x-vec2(e,0.)),height(x+vec2(0.,e))-height(x-vec2(0.,e)))/(2.*e);
    g+=(vec2(noise(x/unit*.9),noise(x/unit*.9+31.))-.5)*.018;
    vec3 N=normalize(vec3(-g,1.));
    vec3 l=vec3(dot(N.xy,vec2(-.88,.48)),dot(N.xy,vec2(.88,.48)),dot(N.xy,vec2(0.,-1.)));
    vec3 base=vec3(.776,.788,.796);
    // Room light carries the form, the three LEDs only stain its edges.
    float key=dot(N,normalize(vec3(-.46,.74,.62)))-.62/length(vec3(-.46,.74,.62));
    vec3 c=base*(1.+(key>0.?.26*tanh(key*2.2):.74*tanh(key*1.25)));
    c+=(l-(l.r+l.g+l.b)/3.)*vec3(.21,.125,.22);
    c+=.16*pow(max(dot(N,normalize(vec3(-.30,.46,1.))),0.),42.)-.16*pow(normalize(vec3(-.30,.46,1.)).z,42.);
    float pad=texture(fine,uv).r*press, halo=texture(wide,uv).r*press;
    c*=1.-.16*halo*(1.-pad)-.05*pad;
    // Printed markers, carried along by the surface.
    float s=unit*clamp(size.x/unit/46.,19.,30.);
    vec2 home=(floor((x-drift(x,s))/s)+.5)*s;
    float dot_=smoothstep(unit*2.05,unit*1.05,length(x-home-drift(home,s)));
    c=mix(c,vec3(.07,.075,.085),dot_*.82);
    o=vec4(c,1.);
  }`;

  const program = fs => {
    const p = gl.createProgram();
    for (const [type, src] of [[gl.VERTEX_SHADER, VS], [gl.FRAGMENT_SHADER, fs]]) {
      const s = gl.createShader(type);
      gl.shaderSource(s, src); gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
      gl.attachShader(p, s);
    }
    gl.bindAttribLocation(p, 0, 'p');
    gl.linkProgram(p);
    const at = {};
    return { p, u: n => at[n] ??= gl.getUniformLocation(p, n) };
  };
  const blur = program(BLUR), push = program(PUSH), draw = program(DRAW);

  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

  const target = (w, h) => {
    const t = gl.createTexture(), f = gl.createFramebuffer();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, w, h, 0, gl.RGBA, gl.HALF_FLOAT, null);
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
    gl.bindFramebuffer(gl.FRAMEBUFFER, f);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0);
    gl.clearColor(0, 0, 0, 1); gl.clear(gl.COLOR_BUFFER_BIT);
    return { t, f, w, h };
  };
  const drop = o => { if (o) { gl.deleteTexture(o.t); if (o.f) gl.deleteFramebuffer(o.f); } };
  const use = (unit, tex, loc) => { gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, tex); gl.uniform1i(loc, unit); };
  const to = o => { gl.bindFramebuffer(gl.FRAMEBUFFER, o ? o.f : null); gl.viewport(0, 0, o ? o.w : W, o ? o.h : H); };
  const tri = () => gl.drawArrays(gl.TRIANGLES, 0, 3);

  let W = 0, H = 0, unit = 1, em = 100, finger = 60;
  let fine, wide, touchA, touchB;

  // The word, drawn once and softened into a height map.
  function stamp() {
    const r = box.getBoundingClientRect();
    unit = Math.min(devicePixelRatio || 1, 2, Math.sqrt(3.4e6 / (r.width * r.height)));
    W = canvas.width = Math.round(r.width * unit);
    H = canvas.height = Math.round(r.height * unit);
    const c = document.createElement('canvas'); c.width = W; c.height = H;
    const x = c.getContext('2d');
    x.fillStyle = '#000'; x.fillRect(0, 0, W, H); x.fillStyle = '#fff';
    const lines = W / H < 1.05 ? ['Omni', 'Bot'] : ['OmniBot'];
    const font = s => `800 expanded ${s}px Archivo, "Helvetica Neue", Arial, sans-serif`;
    x.font = font(100);
    if ('letterSpacing' in x) x.letterSpacing = '-2px';
    const widest = Math.max(...lines.map(l => x.measureText(l).width));
    em = Math.min(100 * W * .9 / widest, H * .84 / (lines.length * .86));
    x.font = font(em);
    if ('letterSpacing' in x) x.letterSpacing = `${-em * .02}px`;
    const cap = .7 * em, step = .9 * em, tall = cap + step * (lines.length - 1);
    lines.forEach((l, i) => {
      const w = x.measureText(l).width;
      x.fillText(l, lines.length > 1 ? W * .05 : (W - w) / 2, (H - tall) / 2 + cap + i * step);
    });
    finger = Math.min(W, H) * .17;

    [fine, wide, touchA, touchB].forEach(drop);
    const word = { t: gl.createTexture() };
    gl.bindTexture(gl.TEXTURE_2D, word.t);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, c);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    const soften = (div, sigma) => {
      const w = Math.ceil(W / div), h = Math.ceil(H / div), a = target(w, h), b = target(w, h);
      gl.useProgram(blur.p); gl.uniform1f(blur.u('sigma'), sigma);
      to(a); use(0, word.t, blur.u('src')); gl.uniform2f(blur.u('dir'), 1 / W, 0); tri();
      to(b); use(0, a.t, blur.u('src')); gl.uniform2f(blur.u('dir'), 0, 1 / H); tri();
      drop(a); return b;
    };
    fine = soften(1, Math.max(em * .009, 1.5));
    wide = soften(3, em * .05);
    drop(word);
    touchA = target(Math.ceil(W / 4), Math.ceil(H / 4));
    touchB = target(Math.ceil(W / 4), Math.ceil(H / 4));
  }

  const tip = { x: 0, y: 0, px: 0, py: 0, force: 0 };
  let hand = null, born = 0, last = 0, seen = true, frame = 0;

  // Until someone touches it, a fingertip wanders along the lower edge of the word.
  const wander = t => ({ x: W * (.5 + .37 * Math.sin(t * .21 + .72)), y: H * (.44 + .12 * Math.sin(t * .34 - .5)) });

  function paint(now) {
    const t = (now - born) / 1000;
    const f = Math.min(Math.max((now - last) * .06, .2), 3); last = now; // 1 at 60 Hz
    const goal = hand || wander(t), ease = 1 - (hand ? .62 : .955) ** f;
    tip.px = tip.x; tip.py = tip.y;
    tip.x += (goal.x - tip.x) * ease; tip.y += (goal.y - tip.y) * ease;
    tip.force += ((still || t > .9 ? 1 : 0) - tip.force) * (still ? 1 : 1 - .93 ** f);

    gl.useProgram(push.p); to(touchB);
    use(0, touchA.t, push.u('prev'));
    gl.uniform2f(push.u('size'), W, H);
    gl.uniform2f(push.u('a'), tip.px, tip.py); gl.uniform2f(push.u('b'), tip.x, tip.y);
    gl.uniform1f(push.u('force'), tip.force); gl.uniform1f(push.u('radius'), finger * .55); gl.uniform1f(push.u('keep'), .93 ** f);
    tri(); [touchA, touchB] = [touchB, touchA];

    const k = still ? 1 : Math.min(t / 1.3, 1);
    gl.useProgram(draw.p); to(null);
    use(0, fine.t, draw.u('fine')); use(1, wide.t, draw.u('wide')); use(2, touchA.t, draw.u('touch'));
    gl.uniform2f(draw.u('size'), W, H); gl.uniform2f(draw.u('tip'), tip.x, tip.y);
    gl.uniform1f(draw.u('unit'), unit); gl.uniform1f(draw.u('em'), em); gl.uniform1f(draw.u('finger'), finger);
    gl.uniform1f(draw.u('press'), .12 + .88 * (1 - (1 - k) ** 4)); gl.uniform1f(draw.u('force'), tip.force);
    tri();
  }

  const loop = now => { frame = 0; paint(now); if (seen && !document.hidden) frame = requestAnimationFrame(loop); };
  const wake = () => { if (!still && !frame && seen && !document.hidden) frame = requestAnimationFrame(loop); };
  const place = () => { const p = wander(0); tip.x = tip.px = p.x; tip.y = tip.py = p.y; };
  const at = e => { const r = canvas.getBoundingClientRect(); return { x: (e.clientX - r.left) * unit, y: H - (e.clientY - r.top) * unit }; };

  function start() {
    box.classList.add('on');
    stamp(); place(); born = performance.now();
    if (still) paint(born); else wake();
    canvas.addEventListener('pointermove', e => { hand = at(e); });
    canvas.addEventListener('pointerdown', e => { hand = at(e); });
    for (const n of ['pointerleave', 'pointercancel']) canvas.addEventListener(n, () => { hand = null; });
    canvas.addEventListener('pointerup', e => { if (e.pointerType !== 'mouse') hand = null; });
    new IntersectionObserver(([e]) => { seen = e.isIntersecting; wake(); }).observe(canvas);
    document.addEventListener('visibilitychange', wake);
    let w = box.clientWidth, h = box.clientHeight, wait = 0;
    new ResizeObserver(() => {
      if (box.clientWidth === w && Math.abs(box.clientHeight - h) < 2) return;
      w = box.clientWidth; h = box.clientHeight;
      clearTimeout(wait); wait = setTimeout(() => { stamp(); place(); if (still) paint(performance.now()); }, 120);
    }).observe(box);
    canvas.addEventListener('webglcontextlost', () => { seen = false; box.classList.remove('on'); });
  }

  const ready = document.fonts ? document.fonts.load('800 expanded 100px Archivo', 'OmniBot') : Promise.resolve();
  Promise.race([ready, new Promise(r => setTimeout(r, 2500))]).then(start, start);
})();
