import { crossStarMeta, frostMeta } from "./effectCatalog";
import { hexToRgb, mixColor } from "./color";
import { hash01, mulberry32 } from "./rng";
import { num, str, type EffectPlugin } from "./types";

/**
 * クリスマス向けのエフェクト（クロスフィルター・冬の窓辺）。
 * ほかのエフェクトと同じく drawImage と合成モードだけで作る（ctx.filter / getImageData は使わない）。
 */

function snapshot(src: OffscreenCanvas, dst: OffscreenCanvas): OffscreenCanvasRenderingContext2D {
  const g = dst.getContext("2d")!;
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.globalCompositeOperation = "copy";
  g.globalAlpha = 1;
  g.drawImage(src, 0, 0, dst.width, dst.height);
  g.globalCompositeOperation = "source-over";
  return g;
}

/** from を (dx,dy) の方向へ 4 回ずらして足した光の筋を to に描く（重みは距離とともに減る） */
function streakPass(from: OffscreenCanvas, to: OffscreenCanvas, dx: number, dy: number, decay: number): void {
  const g = to.getContext("2d")!;
  g.setTransform(1, 0, 0, 1, 0, 0);
  const w = [1, decay, decay * decay, decay * decay * decay];
  // 1 回の合計を 1 にする（重ねても明るさが増えすぎない）
  const norm = 1 / (w[0] + w[1] + w[2] + w[3]);
  g.globalCompositeOperation = "copy";
  g.globalAlpha = Math.min(1, w[0] * norm);
  g.drawImage(from, 0, 0);
  g.globalCompositeOperation = "lighter";
  for (let j = 1; j < 4; j++) {
    g.globalAlpha = Math.min(1, w[j] * norm);
    g.drawImage(from, dx * j, dy * j);
  }
  g.globalCompositeOperation = "source-over";
  g.globalAlpha = 1;
}

// ------------------------------------------------------------------ クロスフィルター

export const crossStar: EffectPlugin = {
  ...crossStarMeta,
  create() {
    return {
      apply(ctx, fx, p) {
        const strength = num(p, "strength", 0.6);
        if (strength <= 0.01) return;
        const div = 4;
        // 明るい所だけを取り出す（自分自身と乗算するたびに 2 乗され、電球や光の芯のような白に近い所だけが残る）
        const src = fx.small(20, div);
        const g = snapshot(ctx.canvas, src);
        const th = Math.round(num(p, "threshold", 2));
        g.globalCompositeOperation = "multiply";
        for (let i = 0; i < th + 3; i++) g.drawImage(src, 0, 0);
        g.globalCompositeOperation = "source-over";

        const a = fx.small(21, div);
        const b = fx.small(22, div);
        const acc = fx.small(23, div);
        const ag = acc.getContext("2d")!;
        ag.setTransform(1, 0, 0, 1, 0, 0);
        ag.globalAlpha = 1;
        ag.globalCompositeOperation = "source-over";
        // 黒で埋めておく（加算では何も足されず、色付けの乗算も正しく効く）
        ag.fillStyle = "#000000";
        ag.fillRect(0, 0, acc.width, acc.height);

        const rays = Number(str(p, "points", "4")) || 4;
        const len = src.width * 0.22 * num(p, "length", 0.35) * (1 + num(p, "beat", 0.5) * fx.features.kick);
        // 3 段で 4 タップずつ（1・4・16 倍の間隔）→ 合計 64 段の連続した筋
        const base = len / 63;
        const decay = Math.exp(-3 / 63);
        const ang0 = (num(p, "angle", 20) * Math.PI) / 180;
        ag.globalCompositeOperation = "lighter";
        for (let r = 0; r < rays; r++) {
          const ang = ang0 + (r * Math.PI * 2) / rays;
          const ux = Math.cos(ang) * base;
          const uy = Math.sin(ang) * base;
          streakPass(src, a, ux, uy, decay);
          streakPass(a, b, ux * 4, uy * 4, Math.pow(decay, 4));
          streakPass(b, a, ux * 16, uy * 16, Math.pow(decay, 16));
          ag.globalAlpha = 1;
          ag.drawImage(a, 0, 0);
        }
        // 筋は 1 段あたりが暗いので、自分自身を足して持ち上げる（×2）
        ag.drawImage(acc, 0, 0);
        const color = str(p, "color", "#ffffff").toLowerCase();
        if (color !== "#ffffff") {
          ag.globalCompositeOperation = "multiply";
          ag.fillStyle = color;
          ag.fillRect(0, 0, acc.width, acc.height);
        }
        ag.globalCompositeOperation = "source-over";

        ctx.save();
        ctx.globalCompositeOperation = "lighter";
        ctx.imageSmoothingQuality = "high";
        let rest = strength;
        while (rest > 0.01) {
          ctx.globalAlpha = Math.min(1, rest);
          ctx.drawImage(acc, 0, 0, fx.width, fx.height);
          rest -= 1;
        }
        ctx.restore();
      },
    };
  },
};

// ------------------------------------------------------------------ 冬の窓辺

/** 霜の結晶の絵（画面サイズ・広がり・色が変わったときだけ作り直す） */
function makeFrost(W: number, H: number, spread: number, tint: string): OffscreenCanvas {
  const c = new OffscreenCanvas(W, H);
  const g = c.getContext("2d")!;
  const [r, gg, b] = hexToRgb(tint);
  const col = (a: number) => `rgba(${r},${gg},${b},${a})`;
  const m = Math.min(W, H);
  const band = m * spread;

  // 縁のくもり（四隅ほど濃い）
  const R = Math.hypot(W, H) / 2;
  const rg = g.createRadialGradient(W / 2, H / 2, R * Math.max(0.2, 1 - spread * 1.6), W / 2, H / 2, R);
  rg.addColorStop(0, col(0));
  rg.addColorStop(1, col(0.55));
  g.fillStyle = rg;
  g.fillRect(0, 0, W, H);
  const edge = (x0: number, y0: number, x1: number, y1: number) => {
    const lg = g.createLinearGradient(x0, y0, x1, y1);
    lg.addColorStop(0, col(0.35));
    lg.addColorStop(1, col(0));
    g.fillStyle = lg;
    g.fillRect(0, 0, W, H);
  };
  edge(0, 0, 0, band * 0.6);
  edge(0, H, 0, H - band * 0.6);
  edge(0, 0, band * 0.6, 0);
  edge(W, 0, W - band * 0.6, 0);

  // 結晶（縁から内側へ伸びるシダの葉のような枝）
  const rnd = mulberry32(2512);
  const s = H / 1080;
  g.lineCap = "round";
  const grow = (x: number, y: number, ang: number, len: number, width: number, depth: number) => {
    const ex = x + Math.cos(ang) * len;
    const ey = y + Math.sin(ang) * len;
    g.strokeStyle = col(0.22 + depth * 0.1);
    g.lineWidth = Math.max(0.6, width * s);
    g.beginPath();
    g.moveTo(x, y);
    g.lineTo(ex, ey);
    g.stroke();
    if (depth <= 0) return;
    const k = 3 + Math.floor(rnd() * 3);
    for (let i = 1; i <= k; i++) {
      const tt = i / (k + 1);
      const bx = x + Math.cos(ang) * len * tt;
      const by = y + Math.sin(ang) * len * tt;
      const sub = len * (0.3 + rnd() * 0.2) * (1 - tt * 0.5);
      grow(bx, by, ang + Math.PI / 3, sub, width * 0.6, depth - 1);
      grow(bx, by, ang - Math.PI / 3, sub, width * 0.6, depth - 1);
    }
  };
  const seeds = Math.round(70 * ((W + H) / 3000));
  let placed = 0;
  for (let tries = 0; placed < seeds && tries < seeds * 20; tries++) {
    // 周の上の点（四隅に近いほど選ばれやすい）
    const u = rnd() * 2 * (W + H);
    let x: number, y: number, nx: number, ny: number;
    if (u < W) [x, y, nx, ny] = [u, 0, 0, 1];
    else if (u < W + H) [x, y, nx, ny] = [W, u - W, -1, 0];
    else if (u < 2 * W + H) [x, y, nx, ny] = [2 * W + H - u, H, 0, -1];
    else [x, y, nx, ny] = [0, 2 * (W + H) - u, 1, 0];
    const dc = Math.min(Math.hypot(x, y), Math.hypot(W - x, y), Math.hypot(x, H - y), Math.hypot(W - x, H - y)) / (Math.max(W, H) / 2);
    if (rnd() > Math.pow(1 - Math.min(1, dc), 1.5) * 0.9 + 0.1) continue;
    placed++;
    const ang = Math.atan2(ny, nx) + (rnd() - 0.5) * 1.3;
    grow(x, y, ang, band * (0.35 + rnd() * 0.75) * (1.2 - dc * 0.6), 2.4, 2);
  }
  return c;
}

export const frost: EffectPlugin = {
  ...frostMeta,
  create() {
    let frostImg: OffscreenCanvas | null = null;
    let frostKey = "";
    return {
      dispose() {
        frostImg = null;
        frostKey = "";
      },
      apply(ctx, fx, p) {
        const { width: W, height: H, t, features: f, sprites } = fx;
        const s = H / 1080;
        const tint = str(p, "tint", "#dcefff");
        ctx.save();

        // 霜
        const amount = num(p, "frost", 0.6);
        if (amount > 0.01) {
          const spread = num(p, "spread", 0.22);
          const key = `${W}x${H}:${spread}:${tint}`;
          if (key !== frostKey || !frostImg) {
            frostKey = key;
            frostImg = makeFrost(W, H, spread, tint);
          }
          const breath = num(p, "breath", 0.3);
          ctx.globalCompositeOperation = "source-over";
          ctx.globalAlpha = Math.min(1, amount * (1 + breath * (f.bass * 0.35 + f.kick * 0.25)));
          ctx.drawImage(frostImg, 0, 0);
        }

        // 積もった雪
        const bankH = H * num(p, "bank", 0.07);
        if (bankH > 1) {
          const surface = (x: number) => {
            const u = x / W;
            return H - bankH * (0.72 + 0.28 * (Math.sin(u * Math.PI * 3 + 1.3) * 0.6 + Math.sin(u * Math.PI * 7.4 + 0.4) * 0.4));
          };
          ctx.globalAlpha = 1;
          ctx.globalCompositeOperation = "source-over";
          ctx.beginPath();
          ctx.moveTo(0, H);
          for (let k = 0; k <= 96; k++) {
            const x = (k / 96) * W;
            ctx.lineTo(x, surface(x));
          }
          ctx.lineTo(W, H);
          ctx.closePath();
          const gr = ctx.createLinearGradient(0, H - bankH * 1.3, 0, H);
          gr.addColorStop(0, "#ffffff");
          gr.addColorStop(0.5, mixColor("#ffffff", tint, 0.6));
          gr.addColorStop(1, mixColor(tint, "#6d8fb8", 0.35));
          ctx.fillStyle = gr;
          ctx.fill();

          // きらめき（ゆっくりまたたき、ビートで一部が光る）
          const glitter = num(p, "glitter", 0.6);
          if (glitter > 0) {
            ctx.globalCompositeOperation = "lighter";
            const n = Math.round(60 * (W / 1920) + 20);
            const beat = Math.max(0, f.beatIndex);
            for (let i = 0; i < n; i++) {
              const x = hash01(i * 3 + 1) * W;
              const y = surface(x) + bankH * 0.6 * hash01(i * 3 + 2) + 2 * s;
              const ph = hash01(i * 3 + 3);
              let tw = Math.pow(Math.max(0, Math.sin(t * (1.1 + ph * 2.4) + ph * 40)), 12);
              if (hash01(i * 17 + beat * 131) < 0.35) tw += f.kick;
              if (tw < 0.03) continue;
              ctx.globalAlpha = Math.min(1, glitter * tw);
              const gs = 9 * s * (0.6 + Math.min(1.5, tw));
              ctx.drawImage(sprites.glow, x - gs, y - gs, gs * 2, gs * 2);
              // 小さな十字の光
              ctx.drawImage(sprites.glow, x - gs * 2, y - gs * 0.12, gs * 4, gs * 0.24);
              ctx.drawImage(sprites.glow, x - gs * 0.12, y - gs * 2, gs * 0.24, gs * 4);
            }
          }
        }
        ctx.restore();
      },
    };
  },
};
