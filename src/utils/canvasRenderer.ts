import {
  AtmosphereSettings,
  CaptionSettings,
  ColorGrade,
  SceneItem,
  StudioProject,
} from '../types/studio';
import {
  clamp,
  computeKenBurnsTransform,
  easeInOutCubic,
  easeOutQuart,
  resolveActiveScene,
} from './timelineMath';

/**
 * Bounded LRU image cache so projects with 500+ images stay light on RAM.
 */
export class SceneImageCache {
  private cache = new Map<string, HTMLImageElement>();
  private loading = new Map<string, Promise<HTMLImageElement | null>>();
  private maxEntries: number;
  private onLoaded?: () => void;

  constructor(maxEntries = 64, onLoaded?: () => void) {
    this.maxEntries = maxEntries;
    this.onLoaded = onLoaded;
  }

  getSync(url: string | null): HTMLImageElement | null {
    if (!url) return null;
    const hit = this.cache.get(url);
    if (hit) {
      // Refresh LRU position
      this.cache.delete(url);
      this.cache.set(url, hit);
      return hit;
    }
    this.preload(url);
    return null;
  }

  preload(url: string | null): Promise<HTMLImageElement | null> {
    if (!url) return Promise.resolve(null);
    const existing = this.cache.get(url);
    if (existing) return Promise.resolve(existing);

    const inflight = this.loading.get(url);
    if (inflight) return inflight;

    const promise = new Promise<HTMLImageElement | null>((resolve) => {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.decoding = 'async';
      img.onload = () => {
        this.loading.delete(url);
        this.cache.set(url, img);
        if (this.cache.size > this.maxEntries) {
          const oldestKey = this.cache.keys().next().value;
          if (oldestKey) this.cache.delete(oldestKey);
        }
        this.onLoaded?.();
        resolve(img);
      };
      img.onerror = () => {
        this.loading.delete(url);
        resolve(null);
      };
      img.src = url;
    });

    this.loading.set(url, promise);
    return promise;
  }

  preloadAround(scenes: SceneItem[], activeIndex: number, lookahead = 4) {
    const start = Math.max(0, activeIndex - 1);
    const end = Math.min(scenes.length - 1, activeIndex + lookahead);
    for (let i = start; i <= end; i++) {
      const url = scenes[i]?.imageUrl;
      if (url) this.preload(url);
    }
  }

  clear() {
    this.cache.clear();
    this.loading.clear();
  }
}

let cachedGrainCanvas: HTMLCanvasElement | null = null;

function getGrainPatternCanvas(): HTMLCanvasElement | null {
  if (typeof document === 'undefined') return null;
  if (cachedGrainCanvas) return cachedGrainCanvas;

  const size = 160;
  const off = document.createElement('canvas');
  off.width = size;
  off.height = size;
  const octx = off.getContext('2d');
  if (!octx) return null;

  const imgData = octx.createImageData(size, size);
  const data = imgData.data;
  let seed = 1337;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
  for (let i = 0; i < data.length; i += 4) {
    const v = Math.floor(rand() * 255);
    data[i] = v;
    data[i + 1] = v;
    data[i + 2] = v;
    data[i + 3] = 28;
  }
  octx.putImageData(imgData, 0, 0);
  cachedGrainCanvas = off;
  return off;
}

function getColorFilter(grade: ColorGrade): string {
  switch (grade) {
    case 'warm-historical':
      return 'contrast(1.06) saturate(1.08) sepia(0.14)';
    case 'moonlit-noir':
      return 'contrast(1.14) saturate(0.76) brightness(0.92) hue-rotate(-8deg)';
    case 'sepia-archive':
      return 'contrast(1.05) sepia(0.42) saturate(0.85)';
    case 'original':
    default:
      return 'none';
  }
}

function drawCoverImageWithMotion(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement | null,
  scene: SceneItem,
  progress: number,
  width: number,
  height: number,
  extraScale = 1,
  extraOffsetX = 0,
  colorGrade: ColorGrade = 'original'
) {
  if (!img || !img.naturalWidth || !img.naturalHeight) {
    // Clean dark placeholder for scenes awaiting image batch upload
    const bgGrad = ctx.createLinearGradient(0, 0, width, height);
    bgGrad.addColorStop(0, '#161A22');
    bgGrad.addColorStop(1, '#0E1016');
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, width, height);

    ctx.save();
    ctx.strokeStyle = 'rgba(245, 158, 11, 0.28)';
    ctx.lineWidth = Math.max(1.5, width * 0.0015);
    ctx.strokeRect(width * 0.08, height * 0.12, width * 0.84, height * 0.76);

    ctx.fillStyle = 'rgba(241, 243, 247, 0.78)';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `600 ${Math.round(height * 0.045)}px "JetBrains Mono", monospace`;
    ctx.fillText(`Scene #${String(scene.index).padStart(3, '0')}`, width / 2, height * 0.44);

    ctx.fillStyle = 'rgba(156, 163, 175, 0.8)';
    ctx.font = `400 ${Math.round(height * 0.025)}px "Plus Jakarta Sans", sans-serif`;
    ctx.fillText(
      'Upload matching numbered image in Batch Import',
      width / 2,
      height * 0.52
    );
    ctx.restore();
    return;
  }

  const kb = computeKenBurnsTransform(scene.motion, scene.motionIntensity, progress);
  const scale = kb.scale * extraScale;

  // Base cover scale
  const imgRatio = img.naturalWidth / img.naturalHeight;
  const canvasRatio = width / height;
  let baseW = width;
  let baseH = height;
  if (imgRatio > canvasRatio) {
    baseH = height;
    baseW = height * imgRatio;
  } else {
    baseW = width;
    baseH = width / imgRatio;
  }

  const drawW = baseW * scale;
  const drawH = baseH * scale;
  const dx = (width - drawW) / 2 + kb.offsetX * width + extraOffsetX;
  const dy = (height - drawH) / 2 + kb.offsetY * height;

  ctx.save();
  const filter = getColorFilter(colorGrade);
  if (filter !== 'none') {
    ctx.filter = filter;
  }
  ctx.drawImage(img, dx, dy, drawW, drawH);
  ctx.restore();
}

function drawAtmosphere(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  timeSec: number,
  atmosphere: AtmosphereSettings,
  isAccentScene: boolean
) {
  // 1. Warm lamp / firelight breathing glow
  if (atmosphere.lampGlow) {
    const flicker =
      0.78 +
      0.14 * Math.sin(timeSec * 5.2) +
      0.08 * Math.sin(timeSec * 11.7 + 1.3);
    const strength = (isAccentScene ? 0.2 : 0.09) * flicker;
    const cx = width * (0.5 + 0.06 * Math.sin(timeSec * 0.4));
    const cy = height * 0.56;
    const rad = Math.max(width, height) * 0.62;
    const glow = ctx.createRadialGradient(cx, cy, rad * 0.05, cx, cy, rad);
    glow.addColorStop(0, `rgba(255, 178, 72, ${strength.toFixed(3)})`);
    glow.addColorStop(0.55, `rgba(217, 119, 6, ${(strength * 0.35).toFixed(3)})`);
    glow.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.save();
    ctx.globalCompositeOperation = 'screen';
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, width, height);
    ctx.restore();
  }

  // 2. Floating golden dust motes (deterministic per timestamp)
  if (atmosphere.dustMotes) {
    ctx.save();
    const count = 24;
    for (let i = 0; i < count; i++) {
      const seed = (i + 1) * 73.137;
      const xNorm = ((Math.sin(seed) * 0.5 + 0.5) + timeSec * (0.012 + (i % 5) * 0.004)) % 1;
      const yBase = (Math.cos(seed * 1.7) * 0.5 + 0.5);
      const yNorm = (yBase + Math.sin(timeSec * 0.7 + seed) * 0.04 + 1) % 1;
      const r = (1.1 + (i % 4) * 0.7) * (width / 1280);
      const alpha = (0.14 + 0.16 * (0.5 + 0.5 * Math.sin(timeSec * 1.6 + seed)));
      ctx.fillStyle = `rgba(253, 230, 178, ${alpha.toFixed(3)})`;
      ctx.beginPath();
      ctx.arc(xNorm * width, yNorm * height, r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  // 3. Rising fire embers (stronger on torch/lamp scenes)
  if (atmosphere.embers) {
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const emberCount = isAccentScene ? 22 : 10;
    for (let i = 0; i < emberCount; i++) {
      const seed = (i + 7) * 41.91;
      const speed = 0.09 + (i % 6) * 0.025;
      const cycle = (timeSec * speed + (seed % 1)) % 1;
      const y = height * (1.04 - cycle * 0.78);
      const xBase = (Math.sin(seed * 3.1) * 0.5 + 0.5) * width;
      const sway = Math.sin(timeSec * 2.4 + seed) * (width * 0.025);
      const x = xBase + sway;
      const fade = Math.sin(cycle * Math.PI);
      const r = (1.3 + (i % 3) * 0.9) * (width / 1280);
      const alpha = fade * (isAccentScene ? 0.65 : 0.32);

      ctx.fillStyle = `rgba(255, 146, 48, ${alpha.toFixed(3)})`;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  // 4. Vignette
  if (atmosphere.vignette > 0.01) {
    const v = clamp(atmosphere.vignette, 0, 1);
    const vig = ctx.createRadialGradient(
      width / 2,
      height / 2,
      Math.min(width, height) * 0.28,
      width / 2,
      height / 2,
      Math.max(width, height) * 0.75
    );
    vig.addColorStop(0, 'rgba(0, 0, 0, 0)');
    vig.addColorStop(0.68, `rgba(6, 7, 10, ${(v * 0.28).toFixed(3)})`);
    vig.addColorStop(1, `rgba(4, 5, 8, ${(v * 0.84).toFixed(3)})`);
    ctx.fillStyle = vig;
    ctx.fillRect(0, 0, width, height);
  }

  // 5. Subtle tiled film grain
  if (atmosphere.filmGrain > 0.01) {
    const grain = getGrainPatternCanvas();
    if (grain) {
      ctx.save();
      ctx.globalAlpha = clamp(atmosphere.filmGrain, 0, 0.5);
      const pat = ctx.createPattern(grain, 'repeat');
      if (pat) {
        const jx = Math.floor(Math.sin(timeSec * 47.3) * 40);
        const jy = Math.floor(Math.cos(timeSec * 59.1) * 40);
        ctx.translate(jx, jy);
        ctx.fillStyle = pat;
        ctx.fillRect(-jx, -jy, width + 80, height + 80);
      }
      ctx.restore();
    }
  }

  // 6. Cinematic letterbox bars (only in landscape 16:9)
  if (atmosphere.letterbox && width > height) {
    const barH = Math.round(height * 0.055);
    ctx.fillStyle = '#07080B';
    ctx.fillRect(0, 0, width, barH);
    ctx.fillRect(0, height - barH, width, barH);
  }
}

function wrapLines(
  ctx: CanvasRenderingContext2D,
  words: string[],
  maxWidth: number
): string[][] {
  const lines: string[][] = [];
  let current: string[] = [];

  for (const word of words) {
    const testLine = [...current, word].join(' ');
    if (current.length > 0 && ctx.measureText(testLine).width > maxWidth) {
      lines.push(current);
      current = [word];
    } else {
      current.push(word);
    }
  }
  if (current.length > 0) lines.push(current);
  return lines;
}

function drawCaption(
  ctx: CanvasRenderingContext2D,
  scene: SceneItem,
  sceneProgress: number,
  width: number,
  height: number,
  captions: CaptionSettings,
  letterbox: boolean
) {
  if (!captions.enabled) return;
  const text = scene.text.trim();
  if (!text) return;

  const scaleFactor = Math.min(width, height) / 720;
  const verticalBoost = width < height ? 1.18 : 1.0;
  const fontSize = Math.round(captions.fontSize * 0.84 * scaleFactor * verticalBoost);
  const fontFamily =
    captions.fontFamily === 'serif'
      ? '"Noto Serif Bengali", "Hind Siliguri", Georgia, serif'
      : '"Hind Siliguri", "Plus Jakarta Sans", sans-serif';

  ctx.save();
  ctx.font = `600 ${fontSize}px ${fontFamily}`;
  ctx.textBaseline = 'middle';

  const words = text.split(/\s+/).filter(Boolean);
  const maxTextWidth = width * (width > height ? 0.78 : 0.88);
  const wrappedLines = wrapLines(ctx, words, maxTextWidth);
  const lineHeight = fontSize * 1.42;
  const totalTextHeight = wrappedLines.length * lineHeight;

  // Immediate legibility on static frame 0 + gentle rise during playback
  const enterAlpha =
    sceneProgress <= 0.001
      ? 1
      : easeOutQuart(clamp(0.35 + sceneProgress * 6.5, 0, 1));
  const exitAlpha = sceneProgress > 0.94 ? clamp((1 - sceneProgress) / 0.06, 0, 1) : 1;
  const opacity = Math.min(enterAlpha, exitAlpha);
  const risePx = (1 - enterAlpha) * (8 * scaleFactor);

  const safeBottom = letterbox && width > height ? height * 0.095 : height * 0.07;
  let anchorY: number;
  if (captions.position === 'top') {
    anchorY = height * 0.14 + totalTextHeight / 2;
  } else if (captions.position === 'center') {
    anchorY = height * 0.5;
  } else {
    anchorY = height - safeBottom - totalTextHeight / 2;
  }
  anchorY += risePx;

  ctx.globalAlpha = opacity;

  // Measured contrast scrim / box behind caption
  const padX = fontSize * 0.85;
  const padY = fontSize * 0.42;
  let maxLineW = 0;
  for (const lineWords of wrappedLines) {
    const w = ctx.measureText(lineWords.join(' ')).width;
    if (w > maxLineW) maxLineW = w;
  }

  if (captions.preset === 'cinematic') {
    if (captions.position === 'bottom') {
      const scrimTop = anchorY - totalTextHeight / 2 - fontSize * 1.6;
      const scrim = ctx.createLinearGradient(0, scrimTop, 0, height);
      scrim.addColorStop(0, 'rgba(6, 7, 10, 0)');
      scrim.addColorStop(0.55, 'rgba(6, 7, 10, 0.72)');
      scrim.addColorStop(1, 'rgba(6, 7, 10, 0.9)');
      ctx.fillStyle = scrim;
      ctx.fillRect(0, scrimTop, width, height - scrimTop);
    } else {
      ctx.fillStyle = 'rgba(8, 10, 14, 0.64)';
      const boxW = maxLineW + padX * 2;
      const boxH = totalTextHeight + padY * 1.7;
      ctx.beginPath();
      ctx.roundRect((width - boxW) / 2, anchorY - boxH / 2, boxW, boxH, 8 * scaleFactor);
      ctx.fill();
    }
  } else if (captions.preset === 'editorial-bar') {
    const boxH = totalTextHeight + padY * 1.8;
    ctx.fillStyle = 'rgba(10, 12, 16, 0.82)';
    ctx.fillRect(0, anchorY - boxH / 2, width, boxH);
    ctx.fillStyle = 'rgba(245, 158, 11, 0.55)';
    ctx.fillRect(width * 0.35, anchorY - boxH / 2, width * 0.3, Math.max(2, 2 * scaleFactor));
  } else if (captions.preset === 'bold-box') {
    const boxW = maxLineW + padX * 2;
    const boxH = totalTextHeight + padY * 1.8;
    ctx.fillStyle = 'rgba(13, 15, 19, 0.88)';
    ctx.strokeStyle = 'rgba(245, 158, 11, 0.45)';
    ctx.lineWidth = Math.max(1.5, 1.5 * scaleFactor);
    ctx.beginPath();
    ctx.roundRect((width - boxW) / 2, anchorY - boxH / 2, boxW, boxH, 10 * scaleFactor);
    ctx.fill();
    ctx.stroke();
  }

  // Compute active word index for word-by-word reading emphasis
  const activeWordIdx = Math.min(
    words.length - 1,
    Math.floor(sceneProgress * words.length * 1.04)
  );

  // Render lines centered with optional active-word highlight
  let globalWordCounter = 0;
  const firstLineY = anchorY - totalTextHeight / 2 + lineHeight / 2;

  for (let li = 0; li < wrappedLines.length; li++) {
    const lineWords = wrappedLines[li];
    const lineStr = lineWords.join(' ');
    const lineWidth = ctx.measureText(lineStr).width;
    let cursorX = (width - lineWidth) / 2;
    const lineY = firstLineY + li * lineHeight;

    ctx.textAlign = 'left';
    for (let wi = 0; wi < lineWords.length; wi++) {
      const word = lineWords[wi];
      const wordWithSpace = wi < lineWords.length - 1 ? `${word} ` : word;
      const isSpoken = captions.wordHighlight && globalWordCounter <= activeWordIdx;
      const isCurrent = captions.wordHighlight && globalWordCounter === activeWordIdx;

      ctx.shadowColor = 'rgba(0, 0, 0, 0.92)';
      ctx.shadowBlur = 10 * scaleFactor;
      ctx.shadowOffsetX = 0;
      ctx.shadowOffsetY = 2 * scaleFactor;

      if (isCurrent) {
        ctx.fillStyle = '#FCD34D'; // Warm golden highlight on current spoken word
      } else if (isSpoken || !captions.wordHighlight) {
        ctx.fillStyle = '#F8FAFC';
      } else {
        ctx.fillStyle = 'rgba(241, 243, 247, 0.72)';
      }

      ctx.fillText(word, cursorX, lineY);
      cursorX += ctx.measureText(wordWithSpace).width;
      globalWordCounter += 1;
    }
  }

  if (captions.showSceneNumber) {
    ctx.shadowBlur = 0;
    ctx.font = `500 ${Math.round(13 * scaleFactor)}px "JetBrains Mono", monospace`;
    ctx.fillStyle = 'rgba(245, 158, 11, 0.85)';
    ctx.textAlign = 'right';
    ctx.fillText(
      `#${String(scene.index).padStart(3, '0')}`,
      width - 24 * scaleFactor,
      (letterbox && width > height ? height * 0.095 : 28 * scaleFactor)
    );
  }

  ctx.restore();
}

/**
 * Renders a complete composite video frame at `timeSec` onto `ctx`.
 */
export function renderStudioFrame(
  ctx: CanvasRenderingContext2D,
  project: StudioProject,
  timeSec: number,
  cache: SceneImageCache
) {
  const { width, height } = ctx.canvas;
  ctx.fillStyle = '#07080B';
  ctx.fillRect(0, 0, width, height);

  const frame = resolveActiveScene(project.scenes, timeSec);
  if (!frame.current) {
    return;
  }

  // Trigger smart lookahead preloading for 500+ scene projects
  const activeIdx = project.scenes.findIndex((s) => s.id === frame.current?.id);
  if (activeIdx >= 0) {
    cache.preloadAround(project.scenes, activeIdx, 4);
  }

  const curImg = cache.getSync(frame.current.imageUrl);
  const prevImg = frame.previous ? cache.getSync(frame.previous.imageUrl) : null;
  const grade = project.atmosphere.colorGrade;

  if (!frame.inTransition) {
    drawCoverImageWithMotion(
      ctx,
      curImg,
      frame.current,
      frame.sceneProgress,
      width,
      height,
      1,
      0,
      grade
    );
  } else {
    const t = easeInOutCubic(frame.transitionProgress);
    const trans = frame.current.transition;

    if (trans === 'dip-black') {
      if (t < 0.5) {
        if (frame.previous) {
          ctx.save();
          ctx.globalAlpha = 1 - t * 2;
          drawCoverImageWithMotion(ctx, prevImg, frame.previous, 1, width, height, 1, 0, grade);
          ctx.restore();
        }
      } else {
        ctx.save();
        ctx.globalAlpha = (t - 0.5) * 2;
        drawCoverImageWithMotion(
          ctx,
          curImg,
          frame.current,
          frame.sceneProgress,
          width,
          height,
          1,
          0,
          grade
        );
        ctx.restore();
      }
    } else if (trans === 'slide-left') {
      if (frame.previous) {
        drawCoverImageWithMotion(
          ctx,
          prevImg,
          frame.previous,
          1,
          width,
          height,
          1,
          -t * width * 0.35,
          grade
        );
      }
      ctx.save();
      ctx.beginPath();
      const splitX = width * (1 - t);
      ctx.rect(splitX, 0, width - splitX, height);
      ctx.clip();
      drawCoverImageWithMotion(
        ctx,
        curImg,
        frame.current,
        frame.sceneProgress,
        width,
        height,
        1,
        (1 - t) * width * 0.25,
        grade
      );
      ctx.restore();
    } else if (trans === 'zoom-dissolve') {
      if (frame.previous) {
        drawCoverImageWithMotion(
          ctx,
          prevImg,
          frame.previous,
          1,
          width,
          height,
          1 + t * 0.09,
          0,
          grade
        );
      }
      ctx.save();
      ctx.globalAlpha = t;
      drawCoverImageWithMotion(
        ctx,
        curImg,
        frame.current,
        frame.sceneProgress,
        width,
        height,
        1.06 - t * 0.06,
        0,
        grade
      );
      ctx.restore();
    } else if (trans === 'wipe-soft') {
      if (frame.previous) {
        drawCoverImageWithMotion(ctx, prevImg, frame.previous, 1, width, height, 1, 0, grade);
      }
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, 0, width * t, height);
      ctx.clip();
      drawCoverImageWithMotion(
        ctx,
        curImg,
        frame.current,
        frame.sceneProgress,
        width,
        height,
        1,
        0,
        grade
      );
      ctx.restore();
    } else {
      // crossfade default
      if (frame.previous) {
        drawCoverImageWithMotion(ctx, prevImg, frame.previous, 1, width, height, 1, 0, grade);
      }
      ctx.save();
      ctx.globalAlpha = t;
      drawCoverImageWithMotion(
        ctx,
        curImg,
        frame.current,
        frame.sceneProgress,
        width,
        height,
        1,
        0,
        grade
      );
      ctx.restore();
    }
  }

  drawAtmosphere(
    ctx,
    width,
    height,
    timeSec,
    project.atmosphere,
    Boolean(frame.current.accentGlow)
  );

  drawCaption(
    ctx,
    frame.current,
    frame.sceneProgress,
    width,
    height,
    project.captions,
    project.atmosphere.letterbox
  );
}
