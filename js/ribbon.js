'use strict';
/* Daily Music website: the blue ribbon of light behind the page.
   Each ribbon is a bright crest with a long soft veil on one side, folding as it travels.
   It bends gently towards the pointer and swells on the beat of the demo song. */
(function (g) {
  var VS = 'attribute vec2 p;void main(){gl_Position=vec4(p,0.,1.);}';
  var FS = [
    'precision highp float;uniform vec2 r,m;uniform float t,k,b,g;',
    'float n(float x){return sin(x)*.55+sin(x*1.9+1.7)*.28+sin(x*3.1+4.2)*.12;}',
    'float band(vec2 p,float s,float a,float y0,float amp,float f,float w,float side){',
    '  float c=cos(a),z=sin(a);p=mat2(c,-z,z,c)*p;',
    '  float x=p.x,y=y0+amp*n(x*f+s+t*.16)+.07*sin(x*2.4-t*.22+s*2.);',
    '  float d=(p.y-y)*side,fold=.5+.5*sin(x*1.35+s*3.1+t*.13);',   /* fold: where the band turns edge on */
    '  float thick=.024+.088*fold*w;',
    '  float core=1./(1.+pow(abs(d)/thick,2.2));',                   /* the fat bright crest */
    '  float veil=smoothstep(-.05,.10,d)*exp(-max(d,0.)/(w*(.22+.55*fold)));',
    '  float halo=exp(-abs(d)*5.5);',
    '  float run=.62+.38*sin(x*1.6-t*.35+s);',                       /* light travelling along it */
    '  return (core*(.95-.35*fold)+veil*.34+halo*.16)*run;}',
    'void main(){vec2 u=(gl_FragCoord.xy-.5*r)/r.y;vec2 q=u-m;float reach=exp(-dot(q,q)*3.2);',
    '  float tw=reach*k*.55;u=m+mat2(cos(tw),-sin(tw),sin(tw),cos(tw))*q;u-=q*reach*k*.16;',
    '  float asp=r.x/r.y,tall=smoothstep(1.,.55,asp);',
    '  float l=band(u,0.0, .56+.42*tall, .02,.17,1.20,.62, 1.)*(1.+.18*b);',
    '  l+=band(u,2.4,-.40-.30*tall,-.24,.20,1.00,.55,-1.)*(.62+.10*b);',
    '  l+=band(u,5.1, .95, .34,.14,1.50,.34, 1.)*.22;',
    '  vec2 e=u/vec2(max(asp,.8),1.);l*=clamp(1.18-1.15*dot(e,e),.25,1.1);',
    '  l=(1.-exp(-l*1.6))*g;',                                          /* one light, coloured by how strong it is */
    '  vec3 c=vec3(.010,.018,.050);',
    '  c=mix(c,vec3(.030,.110,.420),smoothstep(0.,.30,l));',
    '  c=mix(c,vec3(.130,.400,.970),smoothstep(.20,.55,l));',
    '  c=mix(c,vec3(.480,.740,1.),smoothstep(.46,.76,l));',
    '  c=mix(c,vec3(.930,.975,1.),smoothstep(.68,.98,l));',
    '  float h=fract(sin(dot(gl_FragCoord.xy,vec2(12.9898,78.233)))*43758.5453);c+=(h-.5)/160.;',
    '  gl_FragColor=vec4(c,1.);}'].join('\n');

  g.DMRibbon = function (cv, opts) {
    opts = opts || {};
    var gl = cv.getContext('webgl', { antialias: false, alpha: false, preserveDrawingBuffer: !!opts.keep });
    if (!gl) return null;
    var P = gl.createProgram();
    [[gl.VERTEX_SHADER, VS], [gl.FRAGMENT_SHADER, FS]].forEach(function (s) { var o = gl.createShader(s[0]); gl.shaderSource(o, s[1]); gl.compileShader(o); if (!gl.getShaderParameter(o, gl.COMPILE_STATUS)) console.error(gl.getShaderInfoLog(o)); gl.attachShader(P, o); });
    gl.linkProgram(P); gl.useProgram(P);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    var a = gl.getAttribLocation(P, 'p'); gl.enableVertexAttribArray(a); gl.vertexAttribPointer(a, 2, gl.FLOAT, false, 0, 0);
    var U = {}; ['r', 'm', 't', 'k', 'b', 'g'].forEach(function (n) { U[n] = gl.getUniformLocation(P, n); });
    var clock = opts.at || 6, last = 0, run = false, pos = [0, 0], aim = [0, 0], pull = 0, want = 0, lit = 1, glow = 1;
    function size() { var s = Math.min(1, 760 / Math.max(cv.clientWidth, cv.clientHeight, 1)); cv.width = Math.max(2, Math.round(cv.clientWidth * s)); cv.height = Math.max(2, Math.round(cv.clientHeight * s)); draw(); }
    function draw() {
      var beat = Math.pow(.5 + .5 * Math.cos(clock * Math.PI * 2 * 104 / 60 / 2), 5);
      gl.viewport(0, 0, cv.width, cv.height); gl.uniform2f(U.r, cv.width, cv.height); gl.uniform2f(U.m, pos[0], pos[1]);
      gl.uniform1f(U.t, clock * 1.6); gl.uniform1f(U.k, pull); gl.uniform1f(U.b, beat); gl.uniform1f(U.g, lit); gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
    function loop(now) {
      if (!run) return; requestAnimationFrame(loop);
      if (now - last < 30) return; var dt = Math.min(.06, (now - last) / 1000); last = now; clock += dt;
      pos[0] += (aim[0] - pos[0]) * Math.min(1, dt * 3); pos[1] += (aim[1] - pos[1]) * Math.min(1, dt * 3); pull += (want - pull) * Math.min(1, dt * 2); lit += (glow - lit) * Math.min(1, dt * 3.5);
      draw();
    }
    new ResizeObserver(size).observe(cv); size();
    if (!opts.still) {
      addEventListener('pointermove', function (e) { if (e.pointerType === 'touch') return; aim = [(e.clientX - innerWidth / 2) / innerHeight, (innerHeight / 2 - e.clientY) / innerHeight]; want = 1; }, { passive: true });
      document.documentElement.addEventListener('pointerleave', function () { want = 0; });
      document.addEventListener('visibilitychange', function () { api.play(!document.hidden); });
    }
    var api = { dim: function (v) { glow = v; if (opts.still) { lit = v; draw(); } }, play: function (v) { if (opts.still) return; if (v && !run) { run = true; last = performance.now(); requestAnimationFrame(loop); } else if (!v) run = false; }, seek: function (t) { clock = t; draw(); } };
    api.play(true); return api;
  };
})(window);
