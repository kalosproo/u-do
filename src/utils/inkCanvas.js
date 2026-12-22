import { WAVES, spread } from "./ink";

const DROPS = 12;

const VERTEX = "attribute vec2 p; void main() { gl_Position = vec4(p, 0., 1.); }";

/* The front of the ink: feathered into the page ahead, solid where the new page
   is cut, then drying from behind until that page shows through. */
const FRAGMENT = `
precision highp float;
uniform vec2 size, origin;
uniform float scale, reach, run, dry, seed;
uniform float phases[${WAVES.length}];
uniform vec3 ink, drops[${DROPS}];

float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3. - 2. * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
}
float fbm(vec2 p) {
  float v = 0., a = .5;
  for (int i = 0; i < 5; i++) { v += a * noise(p); p = mat2(1.6, 1.2, -1.2, 1.6) * p; a *= .5; }
  return v;
}

void main() {
  vec2 p = vec2(gl_FragCoord.x, size.y - gl_FragCoord.y) / scale;
  vec2 away = p - origin;
  float angle = atan(away.y, away.x), lag = 1.;
  ${WAVES.map(([count, strength], i) => `lag += ${strength.toFixed(3)} * sin(${count.toFixed(1)} * angle + phases[${i}]);`).join("\n  ")}

  // Paper soaks unevenly: broad pools, warped into fibres.
  vec2 q = p / 120. + seed;
  float pool = fbm(q + 1.7 * vec2(fbm(q + 3.1), fbm(q + 8.4)));
  float fibre = fbm(p / 17. + 6. * pool);
  float inside = reach * pow(max(run, 1e-4), lag) - length(away);

  float grown = min(1., reach * run / 260.);
  float soak = inside + (pool - .5) * 150. * grown + (fibre - .5) * 46. * grown;
  float wet = smoothstep(-34., 4., soak) * .82 + smoothstep(-6., 26., soak) * .18;
  // Fine hairs ahead of it.
  wet = max(wet, smoothstep(-95., -10., soak) * smoothstep(.55, .78, fibre) * .55);
  wet = max(wet, smoothstep(30., 46., inside));

  float left = 1. - smoothstep(120., 420., inside + (pool - .5) * 340. + (fibre - .5) * 90.);
  float amount = wet * mix(left, 1., 1. - smoothstep(100., 170., inside));

  for (int i = 0; i < ${DROPS}; i++) {
    float r = drops[i].z;
    if (r > 0.) amount = max(amount, (1. - smoothstep(r - 2., r + 3., length(p - drops[i].xy) + (fibre - .5) * r * .9)) * step(inside, 60.));
  }

  amount *= 1. - dry;
  gl_FragColor = vec4(ink * amount, amount);
}`;

const compile = (gl) => {
  const program = gl.createProgram();
  for (const [type, source] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, FRAGMENT]]) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
  }
  gl.linkProgram(program);
  return gl.getProgramParameter(program, gl.LINK_STATUS) ? program : null;
};

/** "#fff", "rgb(0, 0, 0)" or any other colour, as three numbers from 0 to 1. */
const channels = (color) => {
  const pen = document.createElement("canvas").getContext("2d");
  pen.fillStyle = color;
  pen.fillRect(0, 0, 1, 1);
  return [...pen.getImageData(0, 0, 1, 1).data.slice(0, 3)].map((v) => v / 255);
};

/**
 * A canvas over the page and a draw(t) for it, or null where there is no WebGL:
 * the page is still cut to the drop's shape, only with a clean edge.
 */
export const inkCanvas = (drop, color) => {
  const canvas = document.createElement("canvas");
  const gl = canvas.getContext("webgl", { premultipliedAlpha: true, antialias: false });
  const program = gl && compile(gl);
  if (!program) return null;

  const { innerWidth: width, innerHeight: height } = window;
  // Ink is soft, so a big or dense screen gains nothing from every pixel.
  const scale = Math.min(1, 1440 / Math.max(width, height));
  canvas.width = Math.ceil(width * scale);
  canvas.height = Math.ceil(height * scale);
  canvas.className = "ink";
  canvas.setAttribute("aria-hidden", "true");

  gl.viewport(0, 0, canvas.width, canvas.height);
  gl.useProgram(program);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.bindAttribLocation(program, 0, "p");
  gl.vertexAttribPointer(gl.getAttribLocation(program, "p"), 2, gl.FLOAT, false, 0, 0);

  const at = (name) => gl.getUniformLocation(program, name);
  gl.uniform2f(at("size"), canvas.width, canvas.height);
  gl.uniform2f(at("origin"), drop.x, drop.y);
  gl.uniform1f(at("scale"), scale);
  gl.uniform1f(at("reach"), drop.reach);
  gl.uniform1f(at("seed"), drop.phases[0] * 9);
  gl.uniform1fv(at("phases"), drop.phases);
  gl.uniform3fv(at("ink"), channels(color));
  const [run, dry, drops] = [at("run"), at("dry"), at("drops")];

  const draw = (t) => {
    gl.uniform1f(run, spread(t));
    gl.uniform1f(dry, Math.min(1, Math.max(0, (t - 0.78) / 0.2)));
    gl.uniform3fv(drops, drop.drops.flatMap(({ x, y, born, size }) => [x, y, size * (1 - (1 - Math.min(1, Math.max(0, (t - born) / 0.12))) ** 3)]));
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  };
  draw(0);
  return { canvas, draw };
};
