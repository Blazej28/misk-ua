/**
 * Animowana MiSKa: jeden rysunek (`miska-popiersie.webp`) ożywiany w przeglądarce (WebGL2), bez filmu i bez nowych plików.
 * Shader lekko wygina obrazek: oddech, ruch głowy, gest dłoni, mruganie i usta otwierane w rytm nagranego głosu.
 *
 * Współrzędne twarzy są w pikselach rysunku 640 × 760. Wersja świąteczna (w czapce) ma tę samą postać trochę mniejszą
 * i niżej – `PUPPET_FIT` przelicza jej piksele. Po podmianie rysunku MiSKi trzeba poprawić te liczby.
 */
export const PUPPET_W = 640
export const PUPPET_H = 760

/** [skala, przesunięcie x, przesunięcie y]: piksel obrazka = skala × piksel wersji zwykłej + przesunięcie. */
export const PUPPET_FIT = {
  zwykla: [1, 0, 0],
  swieta: [0.876, 38.7, 91.8],
} as const

export interface PuppetPose {
  /** Sekundy od startu. */
  time: number
  /** Usta: −1 zamknięte, 0 uśmiech z rysunku, 1 szeroko otwarte. */
  mouth: number
  /** Powieki: 0 otwarte, 1 zamknięte. */
  blink: number
  /** Ożywienie gestów: 0 stoi spokojnie, 1 mówi. */
  energy: number
}

const VERT = `#version 300 es
in vec2 a; out vec2 uv;
void main(){ uv = vec2(a.x*.5+.5, .5-a.y*.5); gl_Position = vec4(a,0.,1.); }`

const FRAG = `#version 300 es
precision highp float;
in vec2 uv; out vec4 o;
uniform sampler2D img; uniform vec3 fit; uniform float t, mouth, blink, energy, hat;
const vec2 SIZE = vec2(640.,760.);
vec2 rot(vec2 v, float a){ float c=cos(a), s=sin(a); return vec2(c*v.x-s*v.y, s*v.x+c*v.y); }
// pochodne z położenia na ekranie, nie z wygiętych współrzędnych – inaczej na krawędzi ust pojawiają się jasne kropki
vec4 tex(vec2 p){ return textureGrad(img, (p*fit.x+fit.yz)/SIZE, dFdx(uv), dFdy(uv)); }

// powieka: 1 = piksel zakryty; lash = linia rzęs
void eye(vec2 p, vec2 c, inout vec4 col){
  vec2 e = rot(p-c, .2);
  float in_ = 1.-smoothstep(.86,1.02,length(e/vec2(18.5,11.)));
  float lid = mix(-12., 6.5-.012*e.x*e.x, blink);
  float cover = in_*(1.-smoothstep(lid-.8,lid+.8,e.y))*step(.01,blink);
  vec3 skin = mix(vec3(.90,.62,.44), vec3(.96,.72,.54), smoothstep(-10.,6.,e.y));
  col.rgb = mix(col.rgb, skin, cover);
  float lash = in_*(1.-smoothstep(1.,2.4,abs(e.y-lid)))*smoothstep(.02,.3,blink);
  col.rgb = mix(col.rgb, vec3(.13,.07,.05), lash);
}

void main(){
  vec2 p = (uv*SIZE-fit.yz)/fit.x;
  // oddech: tułów delikatnie w górę i w dół
  float br = sin(t*1.7);
  p.y += br*1.6*smoothstep(760.,430.,p.y);
  // głowa: kołysanie wokół szyi, żywsze podczas mówienia
  float wh = 1.-smoothstep(235.,335.,p.y);
  float ang = (.012*sin(t*.9)+.010*sin(t*2.3+1.)*energy+.009*sin(t*3.7)*energy)*wh;
  vec2 neck = vec2(225.,300.);
  p = neck+rot(p-neck, ang);
  p.y += wh*energy*1.6*sin(t*2.9);
  // dłoń: gest wskazywania
  vec2 elbow = vec2(405.,545.);
  float wa = smoothstep(395.,445.,p.x)*smoothstep(15.,140.,dot(p-elbow, vec2(.55,-.83)));
  p = elbow+rot(p-elbow, (.018*sin(t*1.3)+energy*(.05*sin(t*2.1)+.03*sin(t*3.4+.7)))*wa);

  // usta: oś uśmiechu jest pochylona o ok. 10°
  vec2 mc = vec2(240.7,197.7);
  vec2 m = rot(p-mc, .175);
  float u = m.x/33.;
  float k = max(0., 1.-u*u);
  float open = (mouth > 0. ? mouth*13. : mouth*9.);
  float edge = 13.*k;                       // dolna krawędź zębów
  float w = k*open;                         // o ile opada dolna warga
  float gap = 0.;
  vec2 q = m;
  float side = 1.-smoothstep(1.,1.75,abs(u));
  if (abs(u) < 1.75) {
    if (m.y > edge+w) {
      // przy wardze ruch równy szczelinie, niżej łagodnie obejmuje całą brodę
      float jaw = open*mix(k, max(k, .25*side), smoothstep(10.,34.,m.y-edge-w));
      float far = 1.-smoothstep(20.,66.,m.y);
      q.y = m.y - jaw*far;
      if (abs(u) < 1.) q.y = max(q.y, edge+min(1.6, w));
    } else if (m.y > edge && abs(u) < 1.) gap = 1.;
  }
  vec4 col = tex(mc+rot(q, -.175));
  if (gap > 0.) {
    float d = (m.y-edge)/max(w,.001);
    vec3 inside = mix(vec3(.26,.05,.06), vec3(.72,.25,.24), smoothstep(.45,.95,d)*smoothstep(3.,8.,w));
    float a = smoothstep(0.,1.2,m.y-edge);
    col.rgb = mix(col.rgb, inside, a);
  }

  // mruganie (nie na czapce Mikołaja)
  vec2 ip = p*fit.x+fit.yz;
  float free = hat > .5 ? step(188.6+(ip.x-120.)*.157+1.5, ip.y) : 1.;
  if (free > .5) { eye(p, vec2(197.,150.), col); eye(p, vec2(261.5,137.), col); }
  vec2 b = ip/SIZE;
  if (b.x<0.||b.x>1.||b.y<0.||b.y>1.) col = vec4(0.);
  o = vec4(col.rgb*col.a, col.a);
}`

export interface Puppet {
  draw: (pose: PuppetPose) => void
  dispose: () => void
}

/** Null, gdy przeglądarka nie ma WebGL2 – wtedy zostaje zwykły obrazek. */
export function createPuppet(canvas: HTMLCanvasElement, image: TexImageSource, christmas: boolean): Puppet | null {
  const gl = canvas.getContext('webgl2', { alpha: true, premultipliedAlpha: true, antialias: false })
  if (!gl) return null
  const prog = gl.createProgram()
  for (const [type, src] of [
    [gl.VERTEX_SHADER, VERT],
    [gl.FRAGMENT_SHADER, FRAG],
  ] as const) {
    const sh = gl.createShader(type)
    if (!sh) return null
    gl.shaderSource(sh, src)
    gl.compileShader(sh)
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
      console.warn('[miska-puppet]', gl.getShaderInfoLog(sh))
      return null
    }
    gl.attachShader(prog, sh)
  }
  gl.linkProgram(prog)
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) return null
  gl.useProgram(prog)
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer())
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW)
  const a = gl.getAttribLocation(prog, 'a')
  gl.enableVertexAttribArray(a)
  gl.vertexAttribPointer(a, 2, gl.FLOAT, false, 0, 0)
  gl.bindTexture(gl.TEXTURE_2D, gl.createTexture())
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image)
  gl.generateMipmap(gl.TEXTURE_2D)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
  const loc = (n: string) => gl.getUniformLocation(prog, n)
  const [fs, fx, fy] = PUPPET_FIT[christmas ? 'swieta' : 'zwykla']
  gl.uniform3f(loc('fit'), fs, fx, fy)
  gl.uniform1f(loc('hat'), christmas ? 1 : 0)
  const u = { t: loc('t'), mouth: loc('mouth'), blink: loc('blink'), energy: loc('energy') }
  return {
    draw(pose) {
      if (gl.isContextLost()) return
      gl.viewport(0, 0, canvas.width, canvas.height)
      gl.uniform1f(u.t, pose.time)
      gl.uniform1f(u.mouth, pose.mouth)
      gl.uniform1f(u.blink, pose.blink)
      gl.uniform1f(u.energy, pose.energy)
      gl.clearColor(0, 0, 0, 0)
      gl.clear(gl.COLOR_BUFFER_BIT)
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
    },
    dispose() {
      gl.getExtension('WEBGL_lose_context')?.loseContext()
    },
  }
}
