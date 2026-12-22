/**
 * Minimal WebGL2 renderer: one shader for everything textured, one streaming batch,
 * static meshes for terrain and a full-screen sky shader. Premultiplied alpha everywhere,
 * so additive glow is just "alpha 0" and never breaks a batch.
 */
import type { Atlas } from './atlas.ts';

const VS = `#version 300 es
layout(location=0) in vec2 p; layout(location=1) in vec2 uv; layout(location=2) in vec4 c;
uniform mat3 view; uniform vec4 model; out vec2 v; out vec4 col;
void main(){ vec2 w=vec2(p.x*model.z-p.y*model.w,p.x*model.w+p.y*model.z)+model.xy;
gl_Position=vec4((view*vec3(w,1.)).xy,0.,1.); v=uv; col=c; }`;
const FS = `#version 300 es
precision mediump float; in vec2 v; in vec4 col; uniform sampler2D tex; uniform vec4 tint; out vec4 o;
void main(){ o=texture(tex,v)*col*tint; }`;
const SKY_VS = `#version 300 es
layout(location=0) in vec2 p; out vec2 v; void main(){ v=p; gl_Position=vec4(p,0.,1.); }`;
const SKY_FS = `#version 300 es
precision highp float; in vec2 v; out vec4 o;
uniform vec3 top,bot,glow; uniform vec4 cam; uniform float time,aspect;
float h(vec2 p){ p=fract(p*vec2(.1031,.1030)); p+=dot(p,p.yx+33.33); return fract((p.x+p.y)*p.x); }
float n(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f);
return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y); }
void main(){
  vec2 p=v*vec2(aspect,1.);
  vec2 q=p*1.1+cam.xy*.00022;
  float a=n(q*1.3+vec2(time*.02,0.))*.65+n(q*2.7-vec2(0.,time*.03))*.35;
  float band=smoothstep(.42,.62,a);
  vec3 c=mix(bot,top,smoothstep(-1.1,1.1,v.y+(a-.5)*.5));
  c+=glow*band*.10;
  c+=glow*.10*exp(-dot(p-vec2(.25,.55),p-vec2(.25,.55))*1.6);
  float vig=dot(v,v); c*=1.-.20*vig;
  c+=(h(gl_FragCoord.xy)-.5)/200.;
  o=vec4(c,1.);
}`;

export type Color = number;
/** Packs 0xRRGGBB + alpha into a premultiplied ABGR vertex colour. */
export function rgba(hex: number, a = 1, additive = false): Color {
  const r = ((hex >> 16) & 255) * a, g = ((hex >> 8) & 255) * a, b = (hex & 255) * a;
  return (((additive ? 0 : a * 255) << 24) | (b << 16) | (g << 8) | r) >>> 0;
}
export function mixHex(a: number, b: number, t: number) {
  const f = (s: number) => Math.round(((a >> s) & 255) + (((b >> s) & 255) - ((a >> s) & 255)) * t);
  return (f(16) << 16) | (f(8) << 8) | f(0);
}
export const shade = (hex: number, k: number) => (k < 1 ? mixHex(0, hex, k) : mixHex(hex, 0xffffff, k - 1));

const STRIDE = 20, MAX_VERTS = 24576;
export interface Mesh { vao: WebGLVertexArrayObject; vbo: WebGLBuffer; ranges: [start: number, count: number][] }

/** Collects triangles on the CPU before upload. */
export class MeshData {
  f: number[] = [];
  c: number[] = [];
  get count() { return this.c.length; }
  v(x: number, y: number, u: number, w: number, c: Color) { this.f.push(x, y, u, w); this.c.push(c); }
}

export class GL {
  gl: WebGL2RenderingContext;
  atlas!: Atlas;
  w = 1; h = 1;
  drawCalls = 0;
  private prog: WebGLProgram;
  private sky: WebGLProgram;
  private uView: WebGLUniformLocation; private uModel: WebGLUniformLocation; private uTint: WebGLUniformLocation;
  private skyU: Record<string, WebGLUniformLocation> = {};
  private buf = new ArrayBuffer(MAX_VERTS * STRIDE);
  private f32 = new Float32Array(this.buf);
  private u32 = new Uint32Array(this.buf);
  private n = 0;
  /** Ring of streaming buffers: never write into one the GPU may still be reading. */
  private ring: { vao: WebGLVertexArrayObject; vbo: WebGLBuffer }[] = [];
  private ringAt = 0;
  private skyVao: WebGLVertexArrayObject;
  private tex: WebGLTexture | null = null;
  private bound: WebGLTexture | null = null;
  private view = new Float32Array(9);
  canvas: HTMLCanvasElement;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    const gl = canvas.getContext('webgl2', { alpha: false, antialias: true, stencil: true, powerPreference: 'high-performance', desynchronized: false });
    if (!gl) throw new Error('WebGL2 is not available');
    this.gl = gl;
    this.prog = this.program(VS, FS);
    this.sky = this.program(SKY_VS, SKY_FS);
    this.uView = gl.getUniformLocation(this.prog, 'view')!;
    this.uModel = gl.getUniformLocation(this.prog, 'model')!;
    this.uTint = gl.getUniformLocation(this.prog, 'tint')!;
    for (const u of ['top', 'bot', 'glow', 'cam', 'time', 'aspect']) this.skyU[u] = gl.getUniformLocation(this.sky, u)!;
    for (let i = 0; i < 18; i++) {
      const b = { vao: gl.createVertexArray()!, vbo: gl.createBuffer()! };
      this.layout(b.vao, b.vbo);
      gl.bufferData(gl.ARRAY_BUFFER, this.buf.byteLength, gl.DYNAMIC_DRAW);
      this.ring.push(b);
    }
    this.skyVao = gl.createVertexArray()!;
    gl.bindVertexArray(this.skyVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  }

  private program(vs: string, fs: string) {
    const gl = this.gl, p = gl.createProgram()!;
    for (const [type, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]] as const) {
      const s = gl.createShader(type)!;
      gl.shaderSource(s, src); gl.compileShader(s); gl.attachShader(p, s);
    }
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error('Shader link failed: ' + gl.getProgramInfoLog(p));
    return p;
  }

  private layout(vao: WebGLVertexArrayObject, vbo: WebGLBuffer) {
    const gl = this.gl;
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
    for (let i = 0; i < 3; i++) gl.enableVertexAttribArray(i);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, STRIDE, 0);
    gl.vertexAttribPointer(1, 2, gl.FLOAT, false, STRIDE, 8);
    gl.vertexAttribPointer(2, 4, gl.UNSIGNED_BYTE, true, STRIDE, 16);
  }

  texture(src: TexImageSource, repeat = false): WebGLTexture {
    const gl = this.gl, t = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, src);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    const wrap = repeat ? gl.REPEAT : gl.CLAMP_TO_EDGE;
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrap);
    this.bound = null;
    return t;
  }
  freeTexture(t: WebGLTexture) { this.gl.deleteTexture(t); this.bound = null; }

  resize(w: number, h: number) {
    if (this.canvas.width !== w || this.canvas.height !== h) { this.canvas.width = w; this.canvas.height = h; }
    this.w = w; this.h = h;
  }

  begin() {
    const gl = this.gl;
    this.drawCalls = 0;
    this.bound = null;
    gl.viewport(0, 0, this.w, this.h);
    gl.clearStencil(0);
    gl.clear(gl.STENCIL_BUFFER_BIT);
    gl.disable(gl.STENCIL_TEST);
  }

  drawSky(top: number, bot: number, glow: number, cx: number, cy: number, time: number) {
    const gl = this.gl, u = this.skyU, c3 = (l: WebGLUniformLocation, h: number) => gl.uniform3f(l, ((h >> 16) & 255) / 255, ((h >> 8) & 255) / 255, (h & 255) / 255);
    gl.disable(gl.BLEND);
    gl.useProgram(this.sky);
    c3(u.top, top); c3(u.bot, bot); c3(u.glow, glow);
    gl.uniform4f(u.cam, cx, -cy, 0, 0);
    gl.uniform1f(u.time, time % 1000);
    gl.uniform1f(u.aspect, this.w / this.h);
    gl.bindVertexArray(this.skyVao);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.enable(gl.BLEND);
    gl.useProgram(this.prog);
    gl.uniform4f(this.uTint, 1, 1, 1, 1);
  }

  /** World → screen: centre (cx, cy), scale in device px per unit, roll in radians. */
  setView(cx: number, cy: number, scale: number, roll: number) {
    this.flush();
    const c = Math.cos(roll) * scale, s = Math.sin(roll) * scale, sx = 2 / this.w, sy = -2 / this.h, v = this.view;
    v[0] = c * sx; v[1] = s * sy; v[2] = 0;
    v[3] = -s * sx; v[4] = c * sy; v[5] = 0;
    v[6] = (-cx * c + cy * s) * sx; v[7] = (-cx * s - cy * c) * sy; v[8] = 1;
    this.gl.useProgram(this.prog);
    this.gl.uniformMatrix3fv(this.uView, false, v);
  }

  private bind(t: WebGLTexture) { if (this.bound !== t) { this.gl.bindTexture(this.gl.TEXTURE_2D, t); this.bound = t; } }

  flush() {
    if (!this.n) return;
    const gl = this.gl;
    this.bind(this.tex!);
    gl.uniform4f(this.uModel, 0, 0, 1, 0);
    const b = this.ring[this.ringAt = (this.ringAt + 1) % this.ring.length];
    gl.bindVertexArray(b.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, b.vbo);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.f32, 0, this.n * 5);
    gl.drawArrays(gl.TRIANGLES, 0, this.n);
    this.drawCalls++;
    this.n = 0;
  }

  private use(t: WebGLTexture, verts: number) {
    if (this.tex !== t || this.n + verts > MAX_VERTS) { this.flush(); this.tex = t; }
  }
  private put(x: number, y: number, u: number, v: number, c: Color) {
    const i = this.n++ * 5, f = this.f32;
    f[i] = x; f[i + 1] = y; f[i + 2] = u; f[i + 3] = v; this.u32[i + 4] = c;
  }

  /** Flat (optionally gradient) triangle. */
  tri(x0: number, y0: number, x1: number, y1: number, x2: number, y2: number, c0: Color, c1 = c0, c2 = c0) {
    this.use(this.atlas.tex, 3);
    const { wu, wv } = this.atlas;
    this.put(x0, y0, wu, wv, c0); this.put(x1, y1, wu, wv, c1); this.put(x2, y2, wu, wv, c2);
  }
  quad(x0: number, y0: number, x1: number, y1: number, x2: number, y2: number, x3: number, y3: number, c0: Color, c1 = c0, c2 = c0, c3 = c0) {
    this.tri(x0, y0, x1, y1, x2, y2, c0, c1, c2);
    this.tri(x0, y0, x2, y2, x3, y3, c0, c2, c3);
  }
  line(x0: number, y0: number, x1: number, y1: number, w: number, c: Color, c1 = c) {
    const dx = x1 - x0, dy = y1 - y0, l = Math.hypot(dx, dy) || 1, nx = (-dy / l) * w * 0.5, ny = (dx / l) * w * 0.5;
    this.quad(x0 + nx, y0 + ny, x1 + nx, y1 + ny, x1 - nx, y1 - ny, x0 - nx, y0 - ny, c, c1, c1, c);
  }

  /** Atlas sprite centred on (x, y). */
  sprite(name: string, x: number, y: number, w: number, h: number, rot = 0, c: Color = 0xffffffff) {
    const r = this.atlas.map[name];
    this.image(this.atlas.tex, x, y, w, h, rot, c, r[0], r[1], r[2], r[3]);
  }
  image(t: WebGLTexture, x: number, y: number, w: number, h: number, rot = 0, c: Color = 0xffffffff, u0 = 0, v0 = 0, u1 = 1, v1 = 1) {
    this.use(t, 6);
    const cs = Math.cos(rot), sn = Math.sin(rot), a = w / 2, b = h / 2;
    const x0 = x - a * cs + b * sn, y0 = y - a * sn - b * cs, x1 = x + a * cs + b * sn, y1 = y + a * sn - b * cs;
    const x2 = x + a * cs - b * sn, y2 = y + a * sn + b * cs, x3 = x - a * cs - b * sn, y3 = y - a * sn + b * cs;
    this.put(x0, y0, u0, v0, c); this.put(x1, y1, u1, v0, c); this.put(x2, y2, u1, v1, c);
    this.put(x0, y0, u0, v0, c); this.put(x2, y2, u1, v1, c); this.put(x3, y3, u0, v1, c);
  }

  mesh(parts: MeshData[]): Mesh {
    const gl = this.gl, total = parts.reduce((s, p) => s + p.count, 0);
    const buf = new ArrayBuffer(total * STRIDE), f = new Float32Array(buf), u = new Uint32Array(buf);
    const ranges: [number, number][] = [];
    let o = 0;
    for (const p of parts) {
      ranges.push([o, p.count]);
      for (let i = 0; i < p.count; i++, o++) {
        f[o * 5] = p.f[i * 4]; f[o * 5 + 1] = p.f[i * 4 + 1]; f[o * 5 + 2] = p.f[i * 4 + 2]; f[o * 5 + 3] = p.f[i * 4 + 3];
        u[o * 5 + 4] = p.c[i];
      }
    }
    const vao = gl.createVertexArray()!, vbo = gl.createBuffer()!;
    this.layout(vao, vbo);
    gl.bufferData(gl.ARRAY_BUFFER, buf, gl.STATIC_DRAW);
    return { vao, vbo, ranges };
  }
  freeMesh(m: Mesh) { this.gl.deleteVertexArray(m.vao); this.gl.deleteBuffer(m.vbo); }

  drawMesh(m: Mesh, range: number, tex: WebGLTexture, x: number, y: number, c: number, s: number, alpha = 1, light = 1) {
    const [start, count] = m.ranges[range];
    if (!count) return;
    const gl = this.gl;
    this.flush();
    this.bind(tex);
    gl.uniform4f(this.uModel, x, y, c, s);
    if (alpha !== 1 || light !== 1) gl.uniform4f(this.uTint, alpha * light, alpha * light, alpha * light, alpha);
    gl.bindVertexArray(m.vao);
    gl.drawArrays(gl.TRIANGLES, start, count);
    if (alpha !== 1 || light !== 1) gl.uniform4f(this.uTint, 1, 1, 1, 1);
    this.drawCalls++;
  }

  /** 'write': following draws mark the stencil. 'test': draw only on marked pixels. */
  stencil(mode: 'write' | 'test' | 'off') {
    const gl = this.gl;
    this.flush();
    if (mode === 'off') { gl.disable(gl.STENCIL_TEST); return; }
    gl.enable(gl.STENCIL_TEST);
    gl.stencilFunc(mode === 'write' ? gl.ALWAYS : gl.EQUAL, 1, 255);
    gl.stencilOp(gl.KEEP, gl.KEEP, mode === 'write' ? gl.REPLACE : gl.KEEP);
  }
}
