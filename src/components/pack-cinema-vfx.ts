import {
  cinemaPalettes,
  cinemaProfiles,
  cinemaV2Timing,
  type CinemaPhase,
  type CinemaTier,
} from "./pack-cinema-v2-model";

type Scene = { phase: CinemaPhase; tier: CinemaTier; reduced: boolean };
type Surface = {
  host: HTMLElement;
  back: HTMLCanvasElement;
  front: HTMLCanvasElement;
  card: HTMLElement;
};
const TAU = Math.PI * 2;
const clamp = (n: number) => Math.min(1, Math.max(0, n));
const ease = (n: number) => 1 - (1 - clamp(n)) ** 3;

function sprite(colour: string, hot: boolean) {
  const image = document.createElement("canvas");
  image.width = image.height = 128;
  const c = image.getContext("2d")!;
  const g = c.createRadialGradient(64, 64, 0, 64, 64, 64);
  g.addColorStop(0, hot ? "#ffffff" : colour + "c0");
  g.addColorStop(0.08, colour + "ef");
  g.addColorStop(0.22, colour + "65");
  g.addColorStop(0.5, colour + "22");
  g.addColorStop(1, colour + "00");
  c.fillStyle = g;
  c.fillRect(0, 0, 128, 128);
  return image;
}

function beamSprite(colour: string) {
  const image = document.createElement("canvas");
  image.width = 96;
  image.height = 256;
  const c = image.getContext("2d")!;
  // Cache feathered edges and distance falloff instead of using hard polygons
  // or an expensive blur filter in the mobile animation loop.
  const width = c.createLinearGradient(0, 0, 96, 0);
  width.addColorStop(0, colour + "00");
  width.addColorStop(0.4, colour + "27");
  width.addColorStop(0.5, colour + "c0");
  width.addColorStop(0.6, colour + "27");
  width.addColorStop(1, colour + "00");
  c.fillStyle = width;
  c.fillRect(0, 0, 96, 256);
  c.globalCompositeOperation = "destination-in";
  const distance = c.createLinearGradient(0, 0, 0, 256);
  distance.addColorStop(0, "#ffffff00");
  distance.addColorStop(0.12, "#ffffffff");
  distance.addColorStop(0.55, "#ffffff7a");
  distance.addColorStop(1, "#ffffff00");
  c.fillStyle = distance;
  c.fillRect(0, 0, 96, 256);
  return image;
}

/** Two additive canvas planes surround the real DOM card. No issuance, network,
 * WebGL dependency, random award selection or React updates in the frame loop. */
export function createCinemaVfx(surface: Surface, initial: Scene) {
  const back = surface.back.getContext("2d", { alpha: true });
  const front = surface.front.getContext("2d", { alpha: true });
  if (!back || !front) return { update: () => {}, destroy: () => {} };
  let scene = initial;
  let phaseAt = performance.now();
  const createdAt = phaseAt;
  let width = 0,
    height = 0,
    cardWidth = 0,
    cardHeight = 0,
    dpr = 1;
  let centre = 0;
  let frame = 0,
    stopped = false,
    last = 0,
    frames = 0,
    slow = 0;
  let balanced = (navigator.hardwareConcurrency ?? 8) <= 4;
  let economy = (navigator.hardwareConcurrency ?? 8) <= 2;
  let lastDraw = 0;
  let renderTotal = 0;
  let overBudget = 0;
  let palette = cinemaPalettes[scene.tier];
  let glow = sprite(palette.main, false),
    star = sprite(palette.hot, true);
  const blue = sprite("#6dafff", false);
  let rayTexture = beamSprite(palette.main);
  const blueRay = beamSprite("#8ccfff");
  const fog = sprite(palette.haze, false);
  let seed = 572199;
  const random = () => {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  // Seeded decoration, wholly independent of the receipt or pack randomness.
  const particles = Array.from({ length: 210 }, (_, i) => ({
    angle: random() * TAU,
    distance: random(),
    size: 0.6 + random() * 2.4,
    speed: 0.18 + random() * 0.38,
    phase: random(),
    depth: random(),
    index: i,
  }));
  const beams = Array.from({ length: 36 }, () => ({
    angle: random() * TAU,
    width: 0.007 + random() * 0.045,
    length: 0.4 + random() * 0.6,
  }));

  function resize() {
    width = surface.host.clientWidth;
    height = surface.host.clientHeight;
    cardWidth = surface.card.offsetWidth;
    cardHeight = surface.card.offsetHeight;
    centre = (surface.card.parentElement?.offsetTop ?? 0) + cardHeight / 2;
    // Canvas effects need less resolution than the crisp DOM/SVG card face.
    dpr = Math.min(devicePixelRatio || 1, economy ? 0.75 : balanced ? 1 : 1.5);
    // The initial ResizeObserver notification often repeats the mount
    // dimensions. Writing even the same size resets the backing store.
    const pixelsWide = Math.max(1, Math.round(width * dpr));
    const pixelsHigh = Math.max(1, Math.round(height * dpr));
    for (const canvas of [surface.back, surface.front]) {
      if (canvas.width !== pixelsWide) canvas.width = pixelsWide;
      if (canvas.height !== pixelsHigh) canvas.height = pixelsHigh;
    }
    surface.host.dataset.vfxQuality = economy
      ? "economy"
      : balanced
        ? "balanced"
        : "high";
    if (!frame) restart();
  }
  function light(
    c: CanvasRenderingContext2D,
    texture: HTMLCanvasElement,
    x: number,
    y: number,
    w: number,
    h: number,
    alpha: number,
  ) {
    if (alpha <= 0.001) return;
    c.globalAlpha = clamp(alpha);
    c.drawImage(texture, x - w / 2, y - h / 2, w, h);
  }
  function stroke(
    c: CanvasRenderingContext2D,
    path: Path2D,
    alpha: number,
    line = 1,
  ) {
    c.lineCap = "round";
    for (const [size, opacity, colour] of [
      [15, 0.06, palette.main],
      [7, 0.18, palette.main],
      [2.5, 0.9, palette.main],
      [0.8, 1, palette.hot],
    ] as const) {
      // Keep the hot core and coloured halo; omit only the widest faint pass on
      // severely constrained devices. The crisp SVG frame is never degraded.
      if (economy && size === 15) continue;
      c.globalAlpha = clamp(alpha * opacity);
      c.strokeStyle = colour;
      c.lineWidth = size * line;
      c.stroke(path);
    }
  }
  function draw(now: number) {
    if (!width || !height || stopped || !back || !front) return;
    const start = performance.now();
    const t = scene.reduced ? 0 : (now - createdAt) / 1000;
    const elapsed = scene.reduced ? 0 : (now - phaseAt) / 1000;
    const mystery = scene.phase === "mystery";
    const flipping = scene.phase === "flipping";
    const revealed = scene.phase === "revealed";
    const icon = scene.tier === "ICON" && !mystery;
    const profile = cinemaProfiles[scene.tier];
    const intensity = mystery ? 1 : profile.light;
    const settled = revealed && elapsed > 3;
    const charge =
      intensity *
      (mystery
        ? 0.1
        : revealed
          ? 0.48 + 0.52 * Math.exp(-elapsed * 1.7)
          : ease(
              elapsed /
                Math.min(0.65, cinemaV2Timing(scene.tier).rarity / 1200),
            ));
    const turn = clamp((elapsed * 1000) / cinemaV2Timing(scene.tier).flip);
    // One eased reveal pulse, never a repeating strobe.
    const flash =
      intensity *
      (scene.reduced
        ? 0
        : flipping
          ? Math.exp(-(((turn - 0.53) / 0.14) ** 2))
          : revealed
            ? 0.65 * Math.exp(-elapsed * 3)
            : 0);
    const impact = revealed && !scene.reduced ? ease(elapsed / 1.25) : 0;
    const cx = width / 2;
    const cy = centre;
    const floor = Math.min(height - 8, cy + cardHeight / 2 + 8);
    for (const c of [back, front]) {
      c.setTransform(dpr, 0, 0, dpr, 0, 0);
      c.globalAlpha = 1;
      c.globalCompositeOperation = "source-over";
      c.clearRect(0, 0, width, height);
      c.globalCompositeOperation = "lighter";
    }
    const colourGlow = mystery ? blue : glow;
    light(back, colourGlow, cx, cy, width * 1.65, height * 1.32, 0.6 * charge);
    light(
      back,
      colourGlow,
      cx,
      floor,
      width * 1.5,
      height * 0.48,
      0.65 * charge,
    );
    // Stadium floodlights: long, softly feathered cones in the dark environment.
    for (let i = 0; i < (economy ? 2 : 4); i++) {
      const x = width * (0.06 + i * 0.29);
      const sway = Math.sin(t * 0.24 + i) * width * 0.1;
      back.save();
      back.translate(x, -30);
      back.rotate(-Math.atan2(cx + sway - x, height * 0.75));
      back.globalAlpha = icon ? clamp((elapsed - i * 0.12 - 0.9) / 0.65 + (flipping || revealed ? 1.65 : 0)) * 0.54 : 0.15 * intensity + charge * 0.25;
      back.drawImage(
        mystery ? blueRay : rayTexture,
        -width * 0.2,
        0,
        width * 0.4,
        height * 1.1,
      );
      back.restore();
      light(back, mystery ? blue : star, x, 13, 90, 14, 0.24 * charge);
    }
    // Atmospheric haze uses cached low-frequency sprites, with no per-frame blur.
    for (let i = 0; i < (economy ? 1 : balanced ? 3 : 5); i++) {
      light(
        back,
        mystery ? blue : fog,
        cx + Math.sin(t * 0.15 + i * 2.1) * width * 0.42,
        cy + Math.cos(t * 0.11 + i) * height * 0.3,
        width * 0.95,
        height * 0.37,
        charge * 0.35,
      );
    }
    // Elliptical illuminated platform and reflected frame streaks.
    const platform = new Path2D();
    platform.ellipse(
      cx,
      floor,
      Math.min(width * 0.42, cardWidth * 0.71),
      Math.max(5, cardHeight * 0.018),
      0,
      0,
      TAU,
    );
    if (!mystery) stroke(back, platform, charge * 0.8, 0.7);
    light(
      back,
      colourGlow,
      cx,
      floor + 10,
      cardWidth * 1.25,
      95,
      charge * 0.65,
    );
    for (const side of [-1, 1])
      light(
        back,
        colourGlow,
        cx + side * cardWidth * 0.38,
        floor + 7,
        27,
        90,
        0.4 * charge,
      );
    // Rays radiate from behind the card, lengthening at the turn midpoint.
    if (!mystery && !settled) {
      const rayCount = Math.min(
        profile.rays,
        economy ? 8 : balanced ? 16 : profile.rays,
      );
      for (let i = 0; i < rayCount; i++) {
        const ray = beams[i];
        const a = ray.angle + t * (icon ? -0.025 : 0.035);
        const length =
          Math.max(width, height) * (0.5 + flash * 0.4) * ray.length;
        back.save();
        back.translate(cx, cy);
        back.rotate(a - Math.PI / 2);
        back.globalAlpha =
          (charge * 0.24 + flash * 0.6) *
          (revealed ? Math.max(0.15, 1 - elapsed / 2) : 1);
        back.drawImage(
          rayTexture,
          -length * ray.width * 3,
          20,
          length * ray.width * 6,
          length,
        );
        back.restore();
      }
    }
    // Only the two confirmed headline tiers use the stadium. All distances
    // are relative to the actual DOM card, including in short landscape views.
    const legend = scene.tier === "LEGENDARY" && !mystery;
    const hero = legend || icon;
    const age = elapsed + (mystery || scene.phase === "rarity" ? 0 :
      (profile.timing.rarity + (revealed ? profile.timing.flip : 0)) / 1000);
    const budget = economy ? 0.36 : balanced ? 0.62 : 1;
    const fade = 1 - clamp((age - (icon ? 7.1 : 5.6)) / 1.4);
    const spark = (x: number, y: number, size: number, alpha: number) => {
      light(front, star, x, y, size * 3, size * 0.24, alpha);
      light(front, star, x, y, size * 0.24, size * 1.7, alpha);
    };
    if (hero && !scene.reduced && fade > 0) {
      // Pairs of orbiting comets converge at the crown. Split both tails at
      // the depth plane so the descending half never obscures the shirt.
      if (legend && age > 0.38 && age < 2.68) {
        const head = (age - 0.38) / 1.82;
        const steps = Math.round(52 * budget);
        for (let j = 0; j < 2; j++) {
          let x = cx, y = cy;
          for (let i = 0; i <= steps; i++) {
            const u = head - (i / steps) * 0.25;
            if (u <= 0 || u > 1) continue;
            const a = Math.PI * (j + 0.1 - 2.43 * u);
            const radius = Math.min(cardWidth * 0.77, width * 0.43) *
              (0.88 + 0.12 * Math.sin(u * Math.PI)) * (1 - clamp((u - 0.7) / 0.3) ** 2);
            const z = Math.sin(a);
            const ox = x, oy = y;
            x = cx + Math.cos(a) * radius / (1 - 0.14 * z);
            y = floor * (1 - u) + 28 * u + radius * z * 0.12;
            const c = z > 0 ? front : back;
            const power = 1 - i / steps;
            if (i && oy !== cy) {
              c.lineWidth = 0.6 + 1.4 * power;
              c.strokeStyle = palette.hot;
              c.globalAlpha = power;
              c.beginPath(); c.moveTo(ox, oy); c.lineTo(x, y); c.stroke();
            }
            light(c, glow, x, y, 20, 20, power * 0.62);
            if (i === 0) light(c, star, x, y, 40, 40, 1);
            const p = particles[i];
            c.fillStyle = palette.hot;
            c.globalAlpha = power;
            c.fillRect(x + (p.depth - 0.5) * 23, y + p.distance * 21, p.size, p.size);
          }
        }
      }
      if (legend && age >= 1.72 && age <= 2.55) {
        const k = clamp((age - 1.72) / 0.48);
        for (let i = 0; i < 40 * budget; i++) {
          const p = particles[i];
          const x = cx + (p.depth - 0.5) * (1 - k * 0.7) * cardWidth;
          light(back, star, x, 5 + (1 - k) * (42 + p.distance * 60), 8, 8, 1-k);
        }
        spark(cx, 6, 45, Math.max(0, 1 - Math.abs(age - 2.2) * 6));
      }
      if (icon) {
        // Ballistic fountains and delayed shells only belong to the ICON scene.
        for (const side of [-1, 1]) {
          const offset = side > 0 ? 0.15 : 0;
          const dt = age - 2.82 - offset;
          if (dt > 0 && dt < 4.7) {
            const foot = cx + side * Math.min(width * 0.438, cardWidth * 0.71);
            const energy = clamp(dt * 3) * clamp(4.7 - dt);
            light(back, star, foot, floor - 14, 60, 135, energy);
            for (let j = 0; j < 54 * budget; j++) {
              const p = particles[j];
              const u = (p.phase + dt * (1.1 + p.speed)) % 1;
              const y = floor - (2 * u - u * u) * height * (0.15 + p.distance * 0.42);
              const x = foot + (p.depth - 0.5) * width * u * 0.21;
              back.strokeStyle = j % 4 ? "#ffd095" : "#f3ffff";
              back.globalAlpha = (1 - u) * energy;
              back.lineWidth = 0.5 + p.depth;
              back.beginPath(); back.moveTo(x, y); back.lineTo(x - (x - foot) * 0.05, y + (1 - u) * 12); back.stroke();
            }
          }
          for (let n = 0; n < 3; n++) {
            const time = age - (2.91 + offset + n * 1.45);
            if (time < -0.5 || time > 2.15) continue;
            const x = cx + side * width * (n === 1 ? 0.29 : 0.4);
            const y = height * (n === 1 ? 0.23 : 0.106);
            if (time < 0) {
              light(back, star, x + side * time * 42, y - time * height * 0.88, 10, 24, 0.96);
              continue;
            }
            const reach = Math.min(width * 0.29, height * 0.23);
            const r = reach * (1 - Math.exp(-time * 2.65));
            const power = clamp(1 - time / 2.15) * fade;
            light(back, star, x, y, 96, 96, power ** 8);
            for (let i = 0; i < 58 * budget; i++) {
              const p = particles[46 * n + i];
              const dx = Math.cos(p.angle) * (0.44 + p.distance * 0.56);
              const dy = Math.sin(p.angle) * (0.54 + p.depth * 0.46);
              const px = x + dx * r;
              const py = y + dy * r + reach * 0.31 * time * time;
              const start = Math.max(0, time - 0.44);
              const rr = reach * (1 - Math.exp(-start * 2.65));
              back.globalAlpha = Math.min(1,power * (0.86 + 0.78 * p.depth));
              back.strokeStyle = i % 3 ? "#ffce93" : "#dff8ff";
              back.lineWidth = p.size * 0.75;
              back.beginPath();
              back.moveTo(x + dx * rr, y + dy * rr + reach * 0.31 * start * start);
              back.quadraticCurveTo(px, y + dy * r + reach * 0.31 * start * start, px, py);
              back.stroke();
              light(back, star, px, py, 7, 7, power);
            }
          }
        }
      }
      if (revealed) {
        for (let i = 0; i < (icon ? 40 : 74) * budget; i++) {
          const p = particles[i];
          const progress = (p.phase * 0.8 + elapsed * p.speed * 0.57) % 1;
          const x = width * p.depth + Math.sin(p.angle + t * 2) * 16;
          const y = height * progress;
          const c = Math.abs(x - cx) > cardWidth * 0.52 ? front : back;
          c.globalCompositeOperation = "source-over";
          c.globalAlpha = fade * Math.sin(progress * Math.PI);
          c.fillStyle = i % 3 ? palette.hot : palette.main;
          c.save(); c.translate(x, y); c.rotate(p.angle + t * 2.1);
          c.fillRect(0, 0, p.size * Math.cos(t * 4 + p.phase), icon ? 3 : 6);
          c.restore();
          c.globalCompositeOperation = "lighter";
        }
      }
    }
    if (!scene.reduced && !mystery && !hero && !settled) {
      if (scene.tier === "ELITE" && !revealed) {
        for (const side of [-1,1]) {
          const arc = new Path2D();
          const steps = economy ? 12 : 24;
          for(let j = 0; j <= steps; j++) {
            const u = j / steps;
            const amp = Math.sin(u * Math.PI);
            const x = cx + side * (cardWidth * 0.49 + amp * (14 + Math.sin(j*17 + t*19)*8 + Math.cos(j*3 + t*25)*6));
            const y = cy + (u - 0.5) * cardHeight * Math.min(1, age * 2);
            if(!j) arc.moveTo(x,y); else arc.lineTo(x,y);
          }
          stroke(back,arc,0.74 + 0.24 * Math.sin(t*6),0.7);
        }
      }
      if (scene.tier === "RARE" && !revealed) {
        for(const side of [-1,1]){
          const a = age * TAU * 0.82;
          const x = Math.cos(a), y = Math.sin(a);
          const ratio = 0.5 / Math.max(Math.abs(x), Math.abs(y));
          spark(cx + side * cardWidth * x * ratio, cy + side * cardHeight * y * ratio, 24, 0.94);
        }
      }
    }


    // Depth-scaled sparks/crystals. Each has a trail; hero particles cross the
    // lens while distant sparks stay behind the card. Counts fall on slow hosts.
    const count = hero || (scene.tier === "CORE" && revealed) ? 0 : mystery
      ? 18
      : settled
        ? Math.min(26, profile.particles)
        : Math.min(
            Math.min(profile.particles, profile.level * 16 + 4),
            economy ? 35 : balanced ? 85 : profile.particles,
          );
    for (let i = 0; i < count; i++) {
      const p = particles[i];
      const loop = (p.phase + t * p.speed * 0.22) % 1;
      const spread = mystery ? 0.6 : 0.55 + charge * 0.3 + impact * 0.65;
      const radius = (cardWidth * 0.45 + p.distance * width * 0.42) * spread;
      const a = p.angle + t * (icon ? 0.045 : -0.025);
      const px = cx + Math.cos(a) * radius;
      const py = cy + Math.sin(a) * radius * 1.18 - loop * height * 0.2;
      const ctx = p.depth > 0.68 ? front : back;
      const alpha =
        Math.sin(loop * Math.PI) *
        (mystery ? 0.25 : charge) *
        (revealed ? Math.max(0.15, 1 - elapsed * 0.3) : 1);
      const size = p.size * (0.5 + p.depth) * (icon ? 1.15 : 1);
      const trail = (5 + p.depth * 17) * (flipping || revealed ? 1.6 : 1);
      ctx.globalAlpha = clamp(alpha * 0.65);
      ctx.strokeStyle = mystery
        ? "#83cfff"
        : i % 5 === 0
          ? palette.hot
          : palette.main;
      ctx.lineWidth = size * 0.4;
      ctx.beginPath();
      ctx.moveTo(px, py);
      ctx.lineTo(px - Math.cos(a) * trail, py - Math.sin(a) * trail);
      ctx.stroke();
      light(
        ctx,
        mystery ? blue : star,
        px,
        py,
        size * 9,
        size * 9,
        alpha * 0.7,
      );
      ctx.globalAlpha = clamp(alpha);
      ctx.fillStyle = mystery ? "#e3f3ff" : palette.hot;
      if (!mystery && profile.crystals && i % 4 === 0) {
        ctx.beginPath();
        ctx.moveTo(px, py - size * 2.3);
        ctx.lineTo(px + size, py);
        ctx.lineTo(px, py + size * 2.3);
        ctx.lineTo(px - size, py);
        ctx.closePath();
        ctx.fill();
      } else ctx.fillRect(px, py, size * 0.7, size * 1.5);
    }
    // Lens stars sit outside the shell; the bright perimeter itself is SVG and
    // moves with the actual 3D card, so light never floats on a flat rectangle.
    if (!mystery)
      for (const side of [-1, 1]) {
        const px = cx + side * cardWidth * 0.46;
        const py = cy - side * cardHeight * 0.43;
        light(front, star, px, py, 125, 13, charge * 0.65);
        light(front, star, px, py, 13, 70, charge * 0.8);
        light(back, glow, px, py, 100, 100, charge * 0.65);
      }
    if (flash > 0.01) {
      light(back, glow, cx, cy, width * 2.5, height * 1.6, flash);
      light(front, star, cx, cy, width * 1.65, width * 1.65, flash * 0.56);
      light(front, star, cx, cy, width * 2, 32, flash);
    }
    if (scene.tier === "ULTRA_RARE" && revealed && elapsed < 1.5 && !scene.reduced) {
      const shock = new Path2D();
      shock.ellipse(
        cx,
        cy,
        Math.max(1, width * impact),
        Math.max(1, height * 0.72 * impact),
        -0.2,
        0,
        TAU,
      );
      stroke(front, shock, 0.6 * (1 - impact), 0.7);
    }
    back.globalAlpha = front.globalAlpha = 1;
    frames++;
    const cost = performance.now() - start;
    renderTotal += cost;
    overBudget = cost > 7 ? overBudget + 1 : Math.max(0, overBudget - 0.5);
    if (frames % 30 === 0) {
      surface.host.dataset.vfxFrames = String(frames);
      surface.host.dataset.vfxRenderMs = (renderTotal / frames).toFixed(2);
    }
  }
  let recenter = false;
  function tick(now: number) {
    if (recenter) {
      centre = (surface.card.parentElement?.offsetTop ?? 0) + cardHeight / 2;
      recenter = false;
    }
    if (stopped || document.hidden) {
      frame = 0;
      return;
    }
    if (last && now - last > 27 && now - last < 100) slow++;
    else slow = Math.max(0, slow - 0.25);
    last = now;
    if (!balanced && (slow >= 18 || overBudget >= 10)) {
      balanced = true;
      slow = overBudget = 0;
      resize();
    } else if (balanced && !economy && (slow >= 24 || overBudget >= 12)) {
      economy = true;
      resize();
    }
    // Preserve the DOM card's full-rate 3D movement while bounding expensive
    // atmospheric drawing to ~30fps on the fallback. No React/timeline changes.
    if (!economy || scene.reduced || !lastDraw || now - lastDraw >= 30) {
      try {
        draw(now);
      } catch {
        // A decorative surface can disappear independently of the receipt.
        surface.front.width = surface.back.width = 1;
        stopped = true;
        frame = 0;
        return;
      }
      lastDraw = now;
    }
    const tail = scene.tier === "ICON" ? 4800 : scene.tier === "LEGENDARY" ? 3900 : 1500;
    const finished = scene.phase === "revealed" && now - phaseAt >= tail;
    if (!scene.reduced && !finished) frame = requestAnimationFrame(tick);
    else frame = 0;
  }
  function restart() {
    cancelAnimationFrame(frame);
    // The real card, serial, frame and static heading remain in the DOM.
    // Skip and reduced motion need no extra canvas paint or frozen particles.
    for (const canvas of [surface.back, surface.front]) {
      canvas.style.visibility = scene.reduced ? "hidden" : "";
    }
    if (scene.reduced) {
      frame = 0;
      return;
    }
    last = 0;
    lastDraw = 0;
    if (!document.hidden && !stopped) frame = requestAnimationFrame(tick);
  }
  const observer = new ResizeObserver(resize);
  observer.observe(surface.host);
  observer.observe(surface.card);
  document.addEventListener("visibilitychange", restart);
  resize();
  restart();
  return {
    update(next: Scene) {
      if (next.phase !== scene.phase) {
        phaseAt = performance.now();
        // ResizeObserver owns buffer allocation. The arena moves only the
        // anchor, so remeasure its position without clearing both canvases.
        if (scene.phase === "mystery") recenter = true;
      }
      if (next.tier !== scene.tier) {
        palette = cinemaPalettes[next.tier];
        glow = sprite(palette.main, false);
        star = sprite(palette.hot, true);
        rayTexture = beamSprite(palette.main);
      }
      const wasReduced = scene.reduced;
      scene = next;
      if (scene.reduced || wasReduced !== scene.reduced || !frame) restart();
    },
    destroy() {
      stopped = true;
      cancelAnimationFrame(frame);
      observer.disconnect();
      document.removeEventListener("visibilitychange", restart);
      // Release backing-store memory when the viewer closes.
      surface.back.width = surface.front.width = 1;
      surface.back.height = surface.front.height = 1;
    },
  };
}
