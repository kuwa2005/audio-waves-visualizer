import { stringLightsLayout, stringLightsMeta, xmasTreeLayout, xmasTreeMeta } from "./catalog";
import { hexToRgb, mixColor } from "./color";
import { hash01 } from "./rng";
import { starPath } from "./shapes";
import { num, str, type VisualizerPlugin } from "./types";

/**
 * クリスマス向けのスペアナ（クリスマスツリー・イルミネーション）。
 * 光り方は「スペクトル・拍・時刻 t」だけで決まり、またたきの乱数も番号から作る（決定的）。
 */

/** スペクトルを対数スケールで n 個の帯に分け、各帯の最大値を 0..1 で返す（高域は持ち上げる） */
function logBands(spec: Float32Array, n: number, out: Float32Array): void {
  const maxBin = Math.max(8, Math.floor(spec.length * 0.72));
  for (let b = 0; b < n; b++) {
    const from = Math.max(1, Math.floor(Math.pow(maxBin, b / n)));
    const to = Math.max(from + 1, Math.floor(Math.pow(maxBin, (b + 1) / n)));
    let peak = 0;
    for (let k = from; k < to; k++) if (spec[k] > peak) peak = spec[k];
    const tilt = 1 + (b / n) * 1.8;
    out[b] = Math.min(1, Math.pow(peak * tilt * 3, 0.6));
  }
}

/** 立ち上がりは速く、下がるときはなめらかに */
function smoothInto(levels: Float32Array, target: Float32Array, dt: number, speed = 8): void {
  const fall = Math.exp(-dt * speed);
  for (let i = 0; i < levels.length; i++) {
    const v = target[i];
    levels[i] = v > levels[i] ? v : levels[i] * fall + v * (1 - fall);
  }
}

const rgba = (hex: string, a: number) => {
  const [r, g, b] = hexToRgb(hex);
  return `rgba(${r},${g},${b},${a})`;
};

// ------------------------------------------------------------------ クリスマスツリー

export const xmasTree: VisualizerPlugin = {
  ...xmasTreeMeta,
  create() {
    let levels = new Float32Array(0);
    let target = new Float32Array(0);
    return {
      reset() {
        levels.fill(0);
      },
      render(ctx, frame, p) {
        const { width: W, height: H, t, dt, features: f, sprites } = frame;
        const l = xmasTreeLayout(p, W, H);
        const rows = Math.round(num(p, "rows", 14));
        const density = num(p, "density", 1);
        const body = num(p, "body", 0.85);
        const glow = num(p, "glow", 0.7);
        const twinkle = num(p, "twinkle", 0.35);
        const treeColor = str(p, "tree", "#0f5c2e");
        const colors = [str(p, "colorA", "#ff3b4a"), str(p, "colorB", "#2dff9a"), str(p, "colorC", "#ffd23f")];
        const starColor = str(p, "star", "#ffe27a");
        const { cx, top, bottom, treeH, treeW, starR, trunkH } = l;

        if (levels.length !== rows) {
          levels = new Float32Array(rows);
          target = new Float32Array(rows);
        }
        logBands(f.spectrum, rows, target);
        smoothInto(levels, target, dt);

        ctx.save();

        // 幹と木（下の段から描き、上の段を重ねる）
        if (body > 0) {
          ctx.globalAlpha = body;
          ctx.fillStyle = "#4a2f1b";
          const tw = treeW * 0.12;
          ctx.fillRect(cx - tw / 2, bottom - trunkH * 0.5, tw, trunkH * 1.5);
          const tiers = 4;
          const shade = mixColor(treeColor, "#000000", 0.55);
          const light = mixColor(treeColor, "#ffffff", 0.12);
          for (let k = tiers - 1; k >= 0; k--) {
            const apexY = top + treeH * (k / tiers) * 0.55;
            const baseY = top + treeH * ((k + 1) / tiers);
            const bw = (treeW / 2) * ((baseY - top) / treeH) * 1.04;
            const gr = ctx.createLinearGradient(cx - bw, 0, cx + bw, 0);
            gr.addColorStop(0, shade);
            gr.addColorStop(0.45, light);
            gr.addColorStop(1, shade);
            // 段の形（裾は枝先のように波打たせる）。上の段の下には影を落とす
            const tierPath = (dy: number) => {
              ctx.beginPath();
              ctx.moveTo(cx, apexY + dy);
              ctx.lineTo(cx + bw, baseY + dy);
              const waves = 3 + k;
              for (let w = 1; w <= waves; w++) {
                const x1 = cx + bw - (2 * bw * (w - 0.5)) / waves;
                const x2 = cx + bw - (2 * bw * w) / waves;
                ctx.quadraticCurveTo(x1, baseY + dy + treeH * 0.03, x2, baseY + dy);
              }
              ctx.closePath();
            };
            if (k < tiers - 1) {
              ctx.globalAlpha = body * 0.45;
              ctx.fillStyle = "#000000";
              tierPath(treeH * 0.025);
              ctx.fill();
              ctx.globalAlpha = body;
            }
            ctx.fillStyle = gr;
            tierPath(0);
            ctx.fill();
          }
        }

        // 電飾（段 r は下から。下ほど低音）
        const spacing = (treeH * 0.05) / density;
        const rb = Math.max(1.5, treeH * 0.0085);
        const halfAt = (y: number) => (treeW / 2) * ((y - top) / treeH) * 0.9;
        const curveY = (r: number, u: number, hw: number) => {
          // 木に巻きつけたように、中央が垂れて少し斜め（段ごとに向きが交互）
          const rowY = bottom - treeH * (0.06 + (0.8 * r) / Math.max(1, rows - 1));
          return rowY + treeH * 0.022 * (1 - u * u) + u * treeH * 0.012 * (r % 2 === 0 ? 1 : -1) * (hw / (treeW / 2));
        };
        const garland = p.garland !== false;
        for (let r = 0; r < rows; r++) {
          const rowY = bottom - treeH * (0.06 + (0.8 * r) / Math.max(1, rows - 1));
          const hw = halfAt(rowY);
          if (hw < spacing * 0.3) continue;
          if (garland) {
            ctx.globalCompositeOperation = "source-over";
            ctx.globalAlpha = 0.75;
            ctx.strokeStyle = "#e3b04b";
            ctx.lineWidth = Math.max(1, treeH * 0.004);
            ctx.beginPath();
            for (let s = 0; s <= 24; s++) {
              const u = (s / 24) * 2 - 1;
              const x = cx + u * hw;
              const y = curveY(r, u, hw) + rb * 1.4;
              if (s === 0) ctx.moveTo(x, y);
              else ctx.lineTo(x, y);
            }
            ctx.stroke();
          }
          const n = Math.max(1, Math.round((hw * 2) / spacing));
          const level = levels[r];
          for (let i = 0; i < n; i++) {
            const u = n === 1 ? 0 : (i / (n - 1)) * 2 - 1;
            const x = cx + u * hw;
            const y = curveY(r, u, hw);
            const h = hash01(r * 131 + i * 7 + 3);
            const tw = 0.5 + 0.5 * Math.sin(t * (1.5 + h * 3.5) + h * 40);
            const b = Math.min(1, 0.12 + level * 0.88 * (1 - twinkle * 0.5) + twinkle * 0.5 * tw * (0.3 + level));
            const color = colors[(i + r * 2) % 3];
            // 消えている電球（暗い色）→ 点いている明るさ
            ctx.globalCompositeOperation = "source-over";
            ctx.globalAlpha = 0.45;
            ctx.fillStyle = color;
            ctx.beginPath();
            ctx.arc(x, y, rb, 0, Math.PI * 2);
            ctx.fill();
            ctx.globalAlpha = b;
            ctx.fill();
            if (glow > 0 && b > 0.08) {
              ctx.globalCompositeOperation = "lighter";
              ctx.globalAlpha = Math.min(1, glow * b);
              const gs = rb * (5 + b * 5);
              ctx.drawImage(sprites.tintedGlow(color), x - gs, y - gs, gs * 2, gs * 2);
            }
          }
        }

        // てっぺんの星（ビートで輝き、光の筋がゆっくり回る）
        const kick = f.kick;
        const sy = top - starR * 0.35;
        const sr = starR * (1 + kick * 0.18);
        if (glow > 0) {
          ctx.globalCompositeOperation = "lighter";
          const halo = sprites.tintedGlow(starColor);
          ctx.globalAlpha = Math.min(1, glow * (0.45 + kick * 0.55));
          const hs = sr * (3 + kick * 3);
          ctx.drawImage(halo, cx - hs, sy - hs, hs * 2, hs * 2);
          ctx.save();
          ctx.translate(cx, sy);
          ctx.rotate(t * 0.25);
          const len = sr * (3.5 + kick * 4);
          for (let k = 0; k < 4; k++) {
            ctx.rotate(Math.PI / 4);
            ctx.globalAlpha = Math.min(1, glow * (0.25 + kick * 0.6) * (k % 2 === 0 ? 1 : 0.55));
            ctx.drawImage(halo, -len, -sr * 0.18, len * 2, sr * 0.36);
          }
          ctx.restore();
        }
        ctx.globalCompositeOperation = "source-over";
        ctx.globalAlpha = 1;
        ctx.save();
        ctx.translate(cx, sy);
        ctx.scale(sr, sr);
        ctx.beginPath();
        starPath(ctx, 5, 0.45);
        const sg = ctx.createLinearGradient(0, -1, 0, 1);
        sg.addColorStop(0, mixColor(starColor, "#ffffff", 0.55));
        sg.addColorStop(1, starColor);
        ctx.fillStyle = sg;
        ctx.fill();
        ctx.lineWidth = 0.06;
        ctx.strokeStyle = mixColor(starColor, "#7a4b00", 0.5);
        ctx.stroke();
        ctx.restore();

        ctx.restore();
      },
    };
  },
};

// ------------------------------------------------------------------ イルミネーション

export const stringLights: VisualizerPlugin = {
  ...stringLightsMeta,
  create() {
    let levels = new Float32Array(0);
    let target = new Float32Array(0);
    return {
      reset() {
        levels.fill(0);
      },
      render(ctx, frame, p) {
        const { width: W, height: H, t, dt, features: f, sprites } = frame;
        const l = stringLightsLayout(p, W, H);
        const mode = str(p, "mode", "spectrum");
        const n = Math.round(num(p, "bulbs", 28));
        const swags = Math.round(num(p, "swags", 2));
        const glow = num(p, "glow", 0.75);
        const colors = [str(p, "colorA", "#ff3b4a"), str(p, "colorB", "#2dff9a"), str(p, "colorC", "#ffd23f"), str(p, "colorD", "#3b8bff")];
        const dims = colors.map((c) => rgba(c, 0.32));
        const s = H / 1080;
        const bl = l.bulbLen;

        if (levels.length !== n) {
          levels = new Float32Array(n);
          target = new Float32Array(n);
        }
        logBands(f.spectrum, n, target);
        smoothInto(levels, target, dt, 10);

        const wireY = (x: number, strand: number) => {
          const u = (((x / W) * swags + strand * 0.5) % 1 + 1) % 1;
          return l.top + strand * l.gap + l.sag * Math.sin(Math.PI * u);
        };
        const step = Math.max(0, f.beatIndex);

        ctx.save();
        for (let st = 0; st < l.strands; st++) {
          // 電線
          ctx.globalCompositeOperation = "source-over";
          ctx.globalAlpha = 0.9;
          ctx.strokeStyle = "#151a14";
          ctx.lineWidth = Math.max(1, 2.2 * s);
          ctx.beginPath();
          for (let k = 0; k <= 160; k++) {
            const x = (k / 160) * W;
            if (k === 0) ctx.moveTo(x, wireY(x, st));
            else ctx.lineTo(x, wireY(x, st));
          }
          ctx.stroke();

          for (let i = 0; i < n; i++) {
            const x = ((i + 0.5) / n) * W;
            const y = wireY(x, st);
            const h = hash01(st * 977 + i * 13 + 5);
            let b: number;
            if (mode === "chase") {
              // 3 つおきの電球が、拍ごとに 1 つずつ進む
              const lit = ((i + st - step) % 3 + 3) % 3 === 0;
              b = lit ? Math.min(1, 0.55 + f.rms * 0.35 + f.kick * 0.3) : 0.08;
            } else if (mode === "twinkle") {
              const tw = 0.5 + 0.5 * Math.sin(t * (1.2 + h * 3) + h * 50);
              const pop = hash01(i * 31 + st * 7 + step * 101) < 0.3 ? f.kick : 0;
              b = Math.min(1, 0.1 + Math.min(1, f.rms * 1.3) * tw * 0.8 + pop * 0.7);
            } else {
              // 奇数本目は左右反転（低音が右）にして、画面全体に散らす
              const band = st % 2 === 0 ? i : n - 1 - i;
              b = Math.min(1, 0.08 + levels[band] * 0.92);
            }
            const ci = (i + st) % 4;
            const color = colors[ci];
            const tilt = (h - 0.5) * 0.5;
            ctx.save();
            ctx.translate(x, y);
            ctx.rotate(tilt);
            // 口金
            ctx.globalCompositeOperation = "source-over";
            ctx.globalAlpha = 1;
            ctx.fillStyle = "#2b322a";
            ctx.fillRect(-bl * 0.15, 0, bl * 0.3, bl * 0.36);
            // 電球（消えていても色ガラスがうっすら見える）
            const by = bl * 0.36 + bl * 0.42;
            ctx.beginPath();
            ctx.ellipse(0, by, bl * 0.23, bl * 0.44, 0, 0, Math.PI * 2);
            ctx.fillStyle = dims[ci];
            ctx.fill();
            ctx.globalAlpha = b;
            ctx.fillStyle = color;
            ctx.fill();
            // ガラスの映り込み
            ctx.globalAlpha = 0.25 + b * 0.5;
            ctx.fillStyle = "#ffffff";
            ctx.beginPath();
            ctx.ellipse(-bl * 0.08, by - bl * 0.12, bl * 0.05, bl * 0.14, 0, 0, Math.PI * 2);
            ctx.fill();
            ctx.restore();
            if (glow > 0 && b > 0.1) {
              ctx.globalCompositeOperation = "lighter";
              ctx.globalAlpha = Math.min(1, glow * b);
              const gx = x - Math.sin(tilt) * by;
              const gy = y + Math.cos(tilt) * by;
              const gs = bl * (1.2 + b * 1.6);
              ctx.drawImage(sprites.tintedGlow(color), gx - gs, gy - gs, gs * 2, gs * 2);
            }
          }
        }
        ctx.restore();
      },
    };
  },
};
