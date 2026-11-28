import { POSTFX_REGISTRY, type BiomeId } from '../registries/PostFXRegistry';
import type { CameraController } from './CameraController';
import type { ActiveShockwave } from './ParticlePool';

const VERT_SRC = `#version 300 es
layout(location = 0) in vec2 aPos;
out vec2 vUv;
void main() {
  vUv = aPos * 0.5 + 0.5;
  gl_Position = vec4(aPos, 0.0, 1.0);
}`;

const BLOOM_THRESH_FRAG = `#version 300 es
precision highp float;
in vec2 vUv;
uniform sampler2D uScene;
uniform sampler2D uEmissive;
uniform float uThreshold;
out vec4 fragColor;
void main() {
  vec3 sc = texture(uScene, vUv).rgb;
  vec3 em = texture(uEmissive, vUv).rgb;
  vec3 hdr = sc + em * 1.4;
  float luma = dot(hdr, vec3(0.2126, 0.7152, 0.0722));
  float soft = clamp((luma - uThreshold) / 0.25, 0.0, 1.0);
  fragColor = vec4(hdr * soft, 1.0);
}`;

const KAWASE_DOWN_FRAG = `#version 300 es
precision highp float;
in vec2 vUv;
uniform sampler2D uTex;
uniform vec2 uHalfPixel;
out vec4 fragColor;
void main() {
  vec4 sum = texture(uTex, vUv) * 4.0;
  sum += texture(uTex, vUv - uHalfPixel.xy);
  sum += texture(uTex, vUv + uHalfPixel.xy);
  sum += texture(uTex, vUv + vec2(uHalfPixel.x, -uHalfPixel.y));
  sum += texture(uTex, vUv - vec2(uHalfPixel.x, -uHalfPixel.y));
  fragColor = sum / 8.0;
}`;

const KAWASE_UP_FRAG = `#version 300 es
precision highp float;
in vec2 vUv;
uniform sampler2D uTex;
uniform vec2 uHalfPixel;
out vec4 fragColor;
void main() {
  vec4 sum = texture(uTex, vUv + vec2(-uHalfPixel.x * 2.0, 0.0));
  sum += texture(uTex, vUv + vec2(-uHalfPixel.x, uHalfPixel.y)) * 2.0;
  sum += texture(uTex, vUv + vec2(0.0, uHalfPixel.y * 2.0));
  sum += texture(uTex, vUv + vec2(uHalfPixel.x, uHalfPixel.y)) * 2.0;
  sum += texture(uTex, vUv + vec2(uHalfPixel.x * 2.0, 0.0));
  sum += texture(uTex, vUv + vec2(uHalfPixel.x, -uHalfPixel.y)) * 2.0;
  sum += texture(uTex, vUv + vec2(0.0, -uHalfPixel.y * 2.0));
  sum += texture(uTex, vUv + vec2(-uHalfPixel.x, -uHalfPixel.y)) * 2.0;
  fragColor = sum / 12.0;
}`;

const COMPOSITE_FRAG = `#version 300 es
precision highp float;
in vec2 vUv;
uniform sampler2D uScene;
uniform sampler2D uEmissive;
uniform sampler2D uBloom;
uniform sampler2D uHud;
uniform float uBloomIntensity;
uniform float uTrauma;
uniform float uKillFlash;
uniform float uTime;
uniform vec3 uBiomeTint;
uniform float uSaturation;
uniform float uVignette;
uniform int uShockCount;
uniform vec4 uShockwaves[6]; // xy = screen UV, z = radiusUV, w = strength

out vec4 fragColor;

vec3 aces(vec3 x) {
  const float a = 2.51;
  const float b = 0.03;
  const float c = 2.43;
  const float d = 0.59;
  const float e = 0.14;
  return clamp((x * (a * x + b)) / (x * (c * x + d) + e), 0.0, 1.0);
}

void main() {
  vec2 uv = vUv;
  float aspect = 1280.0 / 720.0;

  // Pass 2: Aspect-Corrected Radial Shockwave UV Distortion
  for (int i = 0; i < 6; i++) {
    if (i >= uShockCount) break;
    vec4 sw = uShockwaves[i];
    vec2 diff = uv - sw.xy;
    diff.x *= aspect;
    float dist = length(diff);
    float ring = exp(-pow((dist - sw.z) * 14.0, 2.0));
    if (dist > 0.0001) {
      vec2 dir = diff / dist;
      dir.x /= aspect;
      uv -= dir * ring * sw.w;
    }
  }

  // Pass 3: Trauma Chromatic Aberration
  float ca = uTrauma * uTrauma * 0.008;
  vec2 caDir = (uv - 0.5) * ca;
  float r = texture(uScene, uv + caDir).r + texture(uEmissive, uv + caDir).r;
  float g = texture(uScene, uv).g + texture(uEmissive, uv).g;
  float b = texture(uScene, uv - caDir).b + texture(uEmissive, uv - caDir).b;
  vec3 col = vec3(r, g, b);

  // Add HDR Dual-Kawase Bloom
  col += texture(uBloom, uv).rgb * uBloomIntensity;

  // Lethal Impact Ink Flash
  if (uKillFlash > 0.001) {
    float luma = dot(col, vec3(0.299, 0.587, 0.114));
    vec3 ink = mix(vec3(0.05), vec3(1.0), step(0.42, luma));
    col = mix(col, ink, clamp(uKillFlash * 18.0, 0.0, 0.85));
  }

  // Pass 4: Biome Color Grade + Saturation + Vignette + Subtle Grain + ACES + Gamma 2.2
  col *= uBiomeTint;
  float lum = dot(col, vec3(0.2126, 0.7152, 0.0722));
  col = mix(vec3(lum), col, uSaturation);

  float vigDist = length((vUv - 0.5) * vec2(1.15, 1.0));
  col *= 1.0 - smoothstep(0.45, 0.92, vigDist) * uVignette;

  float grain = fract(sin(dot(vUv * 1280.0 + uTime * 37.0, vec2(12.9898, 78.233))) * 43758.5453) - 0.5;
  col += grain * 0.015;

  col = aces(col);
  col = pow(col, vec3(1.0 / 2.2));

  // Pass 5: HUD Bypass Overlay Composite (Premultiplied / Straight alpha from 2D canvas)
  vec4 hud = texture(uHud, vUv);
  col = mix(col, hud.rgb, hud.a);

  fragColor = vec4(col, 1.0);
}`;

interface FboTarget {
  fbo: WebGLFramebuffer;
  tex: WebGLTexture;
  w: number;
  h: number;
}

export class WebGLPostPipeline {
  private gl: WebGL2RenderingContext | null = null;
  private quadVao: WebGLVertexArrayObject | null = null;
  private texScene: WebGLTexture | null = null;
  private texEmissive: WebGLTexture | null = null;
  private texHud: WebGLTexture | null = null;

  private progThresh: WebGLProgram | null = null;
  private progDown: WebGLProgram | null = null;
  private progUp: WebGLProgram | null = null;
  private progComp: WebGLProgram | null = null;
  private bloomPyramid: FboTarget[] = [];

  public lowSpecBypass = false;
  public reduceFlashes = false;
  public bloomMultiplier = 1.0;

  constructor(private displayCanvas: HTMLCanvasElement) {
    this.initWebGL2();
  }

  private initWebGL2(): void {
    const gl = this.displayCanvas.getContext('webgl2', {
      alpha: false,
      antialias: false,
      premultipliedAlpha: false
    });
    if (!gl) return;
    const ext = gl.getExtension('EXT_color_buffer_float');
    if (!ext) {
      this.lowSpecBypass = true;
      return;
    }

    this.gl = gl;
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);

    this.progThresh = this.linkProgram(gl, VERT_SRC, BLOOM_THRESH_FRAG);
    this.progDown = this.linkProgram(gl, VERT_SRC, KAWASE_DOWN_FRAG);
    this.progUp = this.linkProgram(gl, VERT_SRC, KAWASE_UP_FRAG);
    this.progComp = this.linkProgram(gl, VERT_SRC, COMPOSITE_FRAG);

    if (!this.progThresh || !this.progDown || !this.progUp || !this.progComp) {
      this.gl = null;
      return;
    }

    // Fullscreen quad VAO
    const vao = gl.createVertexArray();
    const vbo = gl.createBuffer();
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.bindVertexArray(null);
    this.quadVao = vao;

    this.texScene = this.createStreamTex(gl);
    this.texEmissive = this.createStreamTex(gl);
    this.texHud = this.createStreamTex(gl);

    // 4-Level Dual-Kawase Bloom Pyramid (1/2, 1/4, 1/8, 1/16)
    const sizes: Array<[number, number]> = [
      [640, 360],
      [320, 180],
      [160, 90],
      [80, 45]
    ];
    for (const [w, h] of sizes) {
      const fbo = this.createHdrFbo(gl, w, h);
      if (fbo) this.bloomPyramid.push(fbo);
    }
  }

  private createStreamTex(gl: WebGL2RenderingContext): WebGLTexture | null {
    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return tex;
  }

  private createHdrFbo(gl: WebGL2RenderingContext, w: number, h: number): FboTarget | null {
    const fbo = gl.createFramebuffer();
    const tex = this.createStreamTex(gl);
    if (!fbo || !tex) return null;
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, w, h, 0, gl.RGBA, gl.FLOAT, null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return { fbo, tex, w, h };
  }

  private compileShader(gl: WebGL2RenderingContext, type: number, src: string): WebGLShader | null {
    const s = gl.createShader(type);
    if (!s) return null;
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
      return null;
    }
    return s;
  }

  private linkProgram(gl: WebGL2RenderingContext, vsSrc: string, fsSrc: string): WebGLProgram | null {
    const vs = this.compileShader(gl, gl.VERTEX_SHADER, vsSrc);
    const fs = this.compileShader(gl, gl.FRAGMENT_SHADER, fsSrc);
    if (!vs || !fs) return null;
    const p = gl.createProgram();
    if (!p) return null;
    gl.attachShader(p, vs);
    gl.attachShader(p, fs);
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) return null;
    return p;
  }

  public render(
    sceneCanvas: HTMLCanvasElement,
    emissiveCanvas: HTMLCanvasElement,
    hudCanvas: HTMLCanvasElement,
    biomeId: BiomeId,
    camera: CameraController,
    shockwaves: ActiveShockwave[],
    timeSec: number
  ): void {
    const gl = this.gl;
    if (!gl || this.lowSpecBypass || this.bloomPyramid.length < 4) {
      // Fallback 2D composite if WebGL2 unavailable or bypassed
      const ctx = this.displayCanvas.getContext('2d');
      if (ctx) {
        ctx.clearRect(0, 0, 1280, 720);
        ctx.drawImage(sceneCanvas, 0, 0);
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        ctx.drawImage(emissiveCanvas, 0, 0);
        ctx.restore();
        ctx.drawImage(hudCanvas, 0, 0);
      }
      return;
    }

    const preset = POSTFX_REGISTRY[biomeId] ?? POSTFX_REGISTRY.floating_skyline;

    // Upload canvas textures
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.texScene);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, sceneCanvas);

    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.texEmissive);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, emissiveCanvas);

    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, this.texHud);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, hudCanvas);

    gl.bindVertexArray(this.quadVao);

    // Pass 1a: Threshold into pyramid[0]
    const p0 = this.bloomPyramid[0];
    gl.bindFramebuffer(gl.FRAMEBUFFER, p0.fbo);
    gl.viewport(0, 0, p0.w, p0.h);
    gl.useProgram(this.progThresh);
    gl.uniform1i(gl.getUniformLocation(this.progThresh!, 'uScene'), 0);
    gl.uniform1i(gl.getUniformLocation(this.progThresh!, 'uEmissive'), 1);
    gl.uniform1f(gl.getUniformLocation(this.progThresh!, 'uThreshold'), preset.bloomThreshold);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

    // Pass 1b: Dual-Kawase Downsample (0 -> 1 -> 2 -> 3)
    gl.useProgram(this.progDown);
    for (let i = 0; i < this.bloomPyramid.length - 1; i++) {
      const src = this.bloomPyramid[i];
      const dst = this.bloomPyramid[i + 1];
      gl.bindFramebuffer(gl.FRAMEBUFFER, dst.fbo);
      gl.viewport(0, 0, dst.w, dst.h);
      gl.activeTexture(gl.TEXTURE3);
      gl.bindTexture(gl.TEXTURE_2D, src.tex);
      gl.uniform1i(gl.getUniformLocation(this.progDown!, 'uTex'), 3);
      gl.uniform2f(gl.getUniformLocation(this.progDown!, 'uHalfPixel'), 0.5 / src.w, 0.5 / src.h);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    }

    // Pass 1c: Dual-Kawase Upsample (3 -> 2 -> 1 -> 0)
    gl.useProgram(this.progUp);
    for (let i = this.bloomPyramid.length - 1; i > 0; i--) {
      const src = this.bloomPyramid[i];
      const dst = this.bloomPyramid[i - 1];
      gl.bindFramebuffer(gl.FRAMEBUFFER, dst.fbo);
      gl.viewport(0, 0, dst.w, dst.h);
      gl.activeTexture(gl.TEXTURE3);
      gl.bindTexture(gl.TEXTURE_2D, src.tex);
      gl.uniform1i(gl.getUniformLocation(this.progUp!, 'uTex'), 3);
      gl.uniform2f(gl.getUniformLocation(this.progUp!, 'uHalfPixel'), 0.5 / dst.w, 0.5 / dst.h);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    }

    // Pass 2-5: Final Screen Composite
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, 1280, 720);
    gl.useProgram(this.progComp);

    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.texScene);
    gl.uniform1i(gl.getUniformLocation(this.progComp!, 'uScene'), 0);

    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.texEmissive);
    gl.uniform1i(gl.getUniformLocation(this.progComp!, 'uEmissive'), 1);

    gl.activeTexture(gl.TEXTURE3);
    gl.bindTexture(gl.TEXTURE_2D, this.bloomPyramid[0].tex);
    gl.uniform1i(gl.getUniformLocation(this.progComp!, 'uBloom'), 3);

    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, this.texHud);
    gl.uniform1i(gl.getUniformLocation(this.progComp!, 'uHud'), 2);

    gl.uniform1f(
      gl.getUniformLocation(this.progComp!, 'uBloomIntensity'),
      preset.bloomIntensity * this.bloomMultiplier
    );
    gl.uniform1f(gl.getUniformLocation(this.progComp!, 'uTrauma'), this.reduceFlashes ? 0 : camera.trauma);
    gl.uniform1f(
      gl.getUniformLocation(this.progComp!, 'uKillFlash'),
      this.reduceFlashes ? 0 : camera.killFlashTimer
    );
    gl.uniform1f(gl.getUniformLocation(this.progComp!, 'uTime'), timeSec);
    gl.uniform3f(
      gl.getUniformLocation(this.progComp!, 'uBiomeTint'),
      preset.lutHighlights[0],
      preset.lutHighlights[1],
      preset.lutHighlights[2]
    );
    gl.uniform1f(gl.getUniformLocation(this.progComp!, 'uSaturation'), 1.0);
    gl.uniform1f(gl.getUniformLocation(this.progComp!, 'uVignette'), preset.vignetteStrength);

    const shockVecs = new Float32Array(24);
    const count = Math.min(6, shockwaves.length);
    for (let i = 0; i < count; i++) {
      const sw = shockwaves[i];
      const sc = camera.worldToScreen(sw.worldX, sw.worldY);
      const t = sw.age / sw.duration;
      shockVecs[i * 4 + 0] = sc.x / 1280;
      shockVecs[i * 4 + 1] = 1 - sc.y / 720;
      shockVecs[i * 4 + 2] = (sw.maxRadiusM * 40 * camera.zoom * t) / 720;
      shockVecs[i * 4 + 3] = sw.amplitude * (1 - t);
    }
    gl.uniform1i(gl.getUniformLocation(this.progComp!, 'uShockCount'), count);
    gl.uniform4fv(gl.getUniformLocation(this.progComp!, 'uShockwaves'), shockVecs);

    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.bindVertexArray(null);
  }
}
