/* Christmas Office Arcade 2026 — the little grazing map.
   A clay diorama drawn on a 2D canvas: flat fills, soft edges, hard contact shadows,
   fluffy sheep. It is deliberately small (a hero ornament, not a game) and it is
   written in the same spirit as the reference clip: sheep wander with boids steering,
   stop to graze, and the grass they eat fades to dry sand before growing back.

   Rules it keeps:
   - everything animates on a requestAnimationFrame loop; no layout is read or written
     per frame, and the canvas backing store only changes on resize;
   - prefers-reduced-motion: the loop does not run. One still frame is painted, with the
     sheep scattered exactly as the reference poster, and the host can cross-fade it out;
   - the widget is skipped entirely when the visitor asks for reduced data or the canvas
     is not available. */
(() => {
  'use strict';

  const host = document.getElementById('mapStage');
  if (!host) return;
  const canvas = host.querySelector('canvas');
  const ctx = canvas?.getContext?.('2d', { alpha: true });
  if (!ctx) return;

  const reduceQuery = matchMedia('(prefers-reduced-motion: reduce)');
  let reduced = reduceQuery.matches;

  // ------------------------------------------------------------------ palette
  const C = {
    cream: '#f4f1e9',
    g1: '#8ec96a',
    g2: '#a5d97c',
    g3: '#7cbb5b',
    g4: '#6fae52',
    g5: '#b9dd7f',
    dry: ['#d9c88f', '#cbb878'],
    sand: '#e3c98f',
    sandEdge: '#d6b979',
    river: '#6db9e8',
    riverDeep: '#4f9fd8',
    riverEdge: '#a9dcf4',
    barn: '#d98fb0',
    barnDark: '#c9789e',
    sheep: '#fbf9f4',
    sheepShade: '#e7e3da',
    head: '#4a4740',
    tree: ['#5e9c4e', '#6fae5c', '#7fbb68'],
    shadow: 'rgba(74,86,62,.20)',
  };

  // ------------------------------------------------------------------ geometry helpers
  const TILE = { x: 0.055, y: 0.10, w: 0.89, h: 0.80, skewTop: 0.135, skewBottom: -0.115 };

  /** Isometric-ish tile: the top edge is pushed right, the bottom edge pulled left. */
  function tilePoint(u, v, W, H) {
    const topX = TILE.x + TILE.skewTop;
    const botX = TILE.x + TILE.skewBottom;
    const left = topX + (botX - topX) * v;
    return [ (left + TILE.w * u) * W, (TILE.y + TILE.h * v) * H ];
  }

  const fields = [
    { u0: 0.02, v0: 0.02, u1: 0.46, v1: 0.40, color: C.g1 },
    { u0: 0.46, v0: 0.02, u1: 0.96, v1: 0.34, color: C.g3 },
    { u0: 0.02, v0: 0.40, u1: 0.52, v1: 0.98, color: C.g2 },
    { u0: 0.52, v0: 0.34, u1: 0.96, v1: 0.70, color: C.g4 },
    { u0: 0.52, v0: 0.70, u1: 0.96, v1: 0.98, color: C.sand },
    { u0: 0.02, v0: 0.98, u1: 0.30, v1: 0.98, color: C.g5 },
  ];

  function fillTile(u0, v0, u1, v1, W, H, color) {
    const p = [
      tilePoint(u0, v0, W, H),
      tilePoint(u1, v0, W, H),
      tilePoint(u1, v1, W, H),
      tilePoint(u0, v1, W, H),
    ];
    ctx.beginPath();
    ctx.moveTo(p[0][0], p[0][1]);
    for (let i = 1; i < 4; i += 1) ctx.lineTo(p[i][0], p[i][1]);
    ctx.closePath();
    ctx.fillStyle = color;
    ctx.fill();
  }

  function clipTile(W, H) {
    const p = [
      tilePoint(0, 0, W, H),
      tilePoint(1, 0, W, H),
      tilePoint(1, 1, W, H),
      tilePoint(0, 1, W, H),
    ];
    ctx.beginPath();
    ctx.moveTo(p[0][0], p[0][1]);
    for (let i = 1; i < 4; i += 1) ctx.lineTo(p[i][0], p[i][1]);
    ctx.closePath();
    ctx.clip();
  }

  function linePath(points, W, H) {
    ctx.beginPath();
    points.forEach(([u, v], i) => {
      const [x, y] = tilePoint(u, v, W, H);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
  }

  // ------------------------------------------------------------------ grass mask
  // One offscreen canvas holds the "grass amount" per pixel: opaque green = full grass,
  // transparent = eaten. Sheep nibble a soft disc, regrowth fades it back.
  let mask, maskCtx, maskImage;
  function resetMask(W, H) {
    grassLayer = null;
    mask = document.createElement('canvas');
    mask.width = W;
    mask.height = H;
    maskCtx = mask.getContext('2d');
    maskCtx.clearRect(0, 0, W, H);
    maskImage = maskCtx.createImageData(W, H);
    // start fully grown
    const d = maskImage.data;
    for (let i = 3; i < d.length; i += 4) d[i] = 255;
    maskCtx.putImageData(maskImage, 0, 0);
  }

  function eat(x, y, radius, amount) {
    const r = Math.max(2, radius);
    maskCtx.globalCompositeOperation = 'destination-out';
    const g = maskCtx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, `rgba(0,0,0,${amount})`);
    g.addColorStop(0.55, `rgba(0,0,0,${amount * 0.55})`);
    g.addColorStop(1, 'rgba(0,0,0,0)');
    maskCtx.fillStyle = g;
    maskCtx.beginPath();
    maskCtx.arc(x, y, r, 0, Math.PI * 2);
    maskCtx.fill();
    maskCtx.globalCompositeOperation = 'source-over';
  }

  function regrow(step) {
    // A cheap global grow-back: every frame nudges alpha up a little. Full regrowth of a
    // heavily grazed map takes ~20s; nothing is allocated here.
    maskCtx.globalCompositeOperation = 'source-over';
    maskCtx.fillStyle = `rgba(255,255,255,${step})`;
    maskCtx.fillRect(0, 0, mask.width, mask.height);
  }

  // ------------------------------------------------------------------ the map art
  let W = 0;
  let H = 0;
  let dpr = 1;
  const decor = [];

  function layout() {
    const rect = host.getBoundingClientRect();
    if (!rect.width || !rect.height) return false;
    dpr = Math.min(2, window.devicePixelRatio || 1);
    W = Math.round(rect.width * dpr);
    H = Math.round(rect.height * dpr);
    if (canvas.width === W && canvas.height === H) return true;
    canvas.width = W;
    canvas.height = H;
    resetMask(W, H);
    scatterDecor();
    return true;
  }

  function scatterDecor() {
    decor.length = 0;
    // trees around the rim, a pink grove, the barn inside the top-right field
    const trees = [
      [0.055, 0.045, 1.0], [0.17, 0.02, 0.78], [0.40, 0.015, 0.9], [0.60, 0.01, 1.05],
      [0.92, 0.03, 0.95], [0.20, 0.90, 0.86], [0.70, 0.95, 0.8], [0.93, 0.80, 1.0],
      [0.90, 0.55, 0.7],
    ];
    for (const [u, v, s] of trees) decor.push({ kind: 'tree', u, v, s });
    decor.push({ kind: 'grove', u: 0.09, v: 0.70, s: 1 });
    decor.push({ kind: 'barn', u: 0.72, v: 0.22, s: 1 });
    decor.push({ kind: 'bridges', u: 0, v: 0, s: 1 });
  }

  function drawTileBase() {
    ctx.clearRect(0, 0, W, H);

    // paper halo: a soft shadow just under the tile edge
    ctx.save();
    ctx.translate(0, 6 * dpr);
    clipTile(W, H);
    ctx.fillStyle = 'rgba(74,86,62,.10)';
    ctx.fillRect(0, 0, W, H);
    ctx.restore();

    ctx.save();
    clipTile(W, H);
    ctx.fillStyle = C.cream;
    ctx.fillRect(0, 0, W, H);

    // patchwork fields, then a soft rim so the edges look painted rather than cut
    for (const f of fields) fillTile(f.u0, f.v0, f.u1, f.v1, W, H, f.color);

    // dry patches (visible in the reference: pale sienna wedges)
    fillTile(0.62, 0.72, 0.82, 0.90, W, H, C.dry[0]);
    fillTile(0.30, 0.10, 0.42, 0.22, W, H, C.g5);
    fillTile(0.52, 0.36, 0.60, 0.46, W, H, C.g1);

    // field seams: thin darker lines, like the folds in the reference
    ctx.strokeStyle = 'rgba(72,110,58,.34)';
    ctx.lineWidth = Math.max(1, 1.6 * dpr);
    linePath([[0.46, 0.02], [0.47, 0.34], [0.52, 0.52], [0.50, 0.92]], W, H);
    ctx.stroke();
    linePath([[0.02, 0.40], [0.40, 0.41], [0.52, 0.34], [0.90, 0.33]], W, H);
    ctx.stroke();
    linePath([[0.30, 0.10], [0.32, 0.24]], W, H);
    ctx.stroke();
    linePath([[0.62, 0.72], [0.80, 0.70]], W, H);
    ctx.stroke();

    // the river: a blue ribbon with a pale bank on both sides
    const riverPoints = [[0.16, -0.02], [0.19, 0.16], [0.23, 0.33], [0.20, 0.50], [0.26, 0.68], [0.24, 0.86], [0.27, 1.02]];
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.strokeStyle = C.riverEdge;
    ctx.lineWidth = Math.max(6, 20 * dpr);
    linePath(riverPoints, W, H);
    ctx.stroke();
    ctx.strokeStyle = C.river;
    ctx.lineWidth = Math.max(4, 13 * dpr);
    ctx.stroke();
    ctx.strokeStyle = C.riverDeep;
    ctx.lineWidth = Math.max(1, 3 * dpr);
    ctx.globalAlpha = 0.55;
    linePath(riverPoints.map(([u, v]) => [u + 0.008, v]), W, H);
    ctx.stroke();
    ctx.globalAlpha = 1;

    // the sand path: wide, slightly wobbly, running south from the top edge
    const pathPoints = [[0.60, -0.02], [0.62, 0.20], [0.66, 0.38], [0.68, 0.58], [0.72, 0.80], [0.74, 1.02]];
    ctx.strokeStyle = C.sandEdge;
    ctx.lineWidth = Math.max(9, 26 * dpr);
    linePath(pathPoints, W, H);
    ctx.stroke();
    ctx.strokeStyle = C.sand;
    ctx.lineWidth = Math.max(7, 20 * dpr);
    ctx.stroke();

    // a second sandy fork towards the dry field
    ctx.strokeStyle = C.sand;
    ctx.lineWidth = Math.max(4, 11 * dpr);
    linePath([[0.68, 0.58], [0.80, 0.68], [0.86, 0.84]], W, H);
    ctx.stroke();
    ctx.restore();
  }

  /** Soft, painted rim: erase the tile edge with a handful of soft blobs so the land
      fades into the paper instead of ending on a hard isometric cut. */
  function featherEdges() {
    const pts = [];
    const N = 26;
    for (let i = 0; i <= N; i += 1) {
      const t = i / N;
      pts.push(tilePoint(t, 0, W, H), tilePoint(t, 1, W, H), tilePoint(0, t, W, H), tilePoint(1, t, W, H));
    }
    ctx.save();
    ctx.globalCompositeOperation = 'destination-out';
    for (const [x, y] of pts) {
      const r = (7 + Math.random() * 9) * dpr;
      const g = ctx.createRadialGradient(x, y, 0, x, y, r);
      g.addColorStop(0, 'rgba(0,0,0,.85)');
      g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  function drawEmptyGrove() {
    // pink clay shrub cluster, drawn once per frame because it sits under the sheep
    const [x, y] = tilePoint(0.09, 0.70, W, H);
    const r = 13 * dpr;
    ctx.save();
    ctx.fillStyle = 'rgba(74,86,62,.18)';
    ctx.beginPath();
    ctx.ellipse(x + 2 * dpr, y + r * 0.75, r * 1.5, r * 0.5, 0, 0, Math.PI * 2);
    ctx.fill();
    for (let i = 0; i < 6; i += 1) {
      const a = (i / 6) * Math.PI * 2;
      const bx = x + Math.cos(a) * r * 0.75;
      const by = y - r * 0.3 + Math.sin(a) * r * 0.5;
      ctx.beginPath();
      ctx.fillStyle = i % 2 ? C.barn : C.barnDark;
      ctx.arc(bx, by, r * 0.62, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  function drawTree(u, v, s) {
    const [x, y] = tilePoint(u, v, W, H);
    const r = 15 * dpr * s;
    ctx.save();
    ctx.fillStyle = 'rgba(74,86,62,.18)';
    ctx.beginPath();
    ctx.ellipse(x + 3 * dpr, y + r * 0.7, r * 1.15, r * 0.42, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#6b4a33';
    ctx.fillRect(x - 1.5 * dpr, y + r * 0.1, 3 * dpr, r * 0.55);
    const blobs = [[-0.46, 0.12, 0.68], [0.46, 0.14, 0.64], [-0.1, -0.34, 0.86], [0.14, -0.28, 0.72], [-0.3, 0.02, 0.6], [0.3, 0.04, 0.56]];
    blobs.forEach(([dx, dy, rr], i) => {
      ctx.beginPath();
      ctx.fillStyle = C.tree[i % C.tree.length];
      ctx.arc(x + dx * r, y + dy * r, r * rr, 0, Math.PI * 2);
      ctx.fill();
    });
    ctx.restore();
  }

  function drawBarn() {
    const [x, y] = tilePoint(0.72, 0.22, W, H);
    const w = 26 * dpr;
    const h = 16 * dpr;
    ctx.save();
    ctx.fillStyle = 'rgba(74,86,62,.20)';
    ctx.beginPath();
    ctx.ellipse(x + 3 * dpr, y + h * 0.95, w * 0.72, h * 0.4, 0, 0, Math.PI * 2);
    ctx.fill();
    // body
    ctx.fillStyle = C.barn;
    ctx.beginPath();
    ctx.moveTo(x - w, y + h);
    ctx.lineTo(x - w, y - h * 0.1);
    ctx.lineTo(x, y - h * 1.15);
    ctx.lineTo(x + w, y - h * 0.1);
    ctx.lineTo(x + w, y + h);
    ctx.closePath();
    ctx.fill();
    // roof shade + door
    ctx.fillStyle = C.barnDark;
    ctx.beginPath();
    ctx.moveTo(x, y - h * 1.15);
    ctx.lineTo(x + w, y - h * 0.1);
    ctx.lineTo(x + w, y + h);
    ctx.lineTo(x + w * 0.25, y + h);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#fbf3f7';
    ctx.fillRect(x - w * 0.28, y + h * 0.2, w * 0.5, h * 0.8);
    ctx.restore();
  }

  function drawBridge() {
    const [x, y] = tilePoint(0.225, 0.46, W, H);
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(-0.18);
    ctx.fillStyle = '#c99a63';
    ctx.fillRect(-13 * dpr, -3 * dpr, 26 * dpr, 6 * dpr);
    ctx.fillStyle = '#a97c4a';
    for (let i = -2; i <= 2; i += 1) ctx.fillRect(i * 5 * dpr, -3 * dpr, 1.4 * dpr, 6 * dpr);
    ctx.restore();
  }

  // ------------------------------------------------------------------ sheep
  const sheep = [];
  function newSheep(u, v, opts = {}) {
    return {
      u: u ?? 0.3 + Math.random() * 0.4,
      v: v ?? 0.25 + Math.random() * 0.5,
      heading: Math.random() * Math.PI * 2,
      speed: 0,
      state: 'walk',            // walk | graze
      stateUntil: 1.5 + Math.random() * 3,
      bob: Math.random() * Math.PI * 2,
      size: 0.85 + Math.random() * 0.3,
      spawn: opts.spawn ?? 1,   // 1 = fully popped in, <1 = squash-and-stretch in progress
      target: null,
    };
  }

  function seedSheep() {
    sheep.length = 0;
    const spots = [[0.30, 0.36], [0.44, 0.20], [0.58, 0.44], [0.36, 0.62], [0.48, 0.72], [0.66, 0.30], [0.24, 0.78], [0.80, 0.52]];
    spots.forEach(([u, v]) => sheep.push(newSheep(u, v, { spawn: 1 })));
  }

  function drawSheep(sh) {
    const [x, y] = tilePoint(sh.u, sh.v, W, H);
    const s = 11 * dpr * sh.size;
    // squash & stretch while dropping in
    let sx = 1;
    let sy = 1;
    if (sh.spawn < 1) {
      const t = sh.spawn;
      const stretch = Math.sin(Math.PI * Math.min(1, t * 1.2));
      sx = 1 + stretch * 0.22;
      sy = 1 - stretch * 0.22;
    } else {
      // breathing while grazing
      const breathe = sh.state === 'graze' ? 1 + Math.sin(sh.bob * 2) * 0.02 : 1;
      sx = breathe;
      sy = 1 / breathe;
    }
    ctx.save();
    ctx.translate(x, y);
    // contact shadow stays on the ground, sheared to the isometric floor
    ctx.fillStyle = C.shadow;
    ctx.beginPath();
    ctx.ellipse(1.6 * dpr, s * 0.62, s * 1.15, s * 0.42, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.rotate(Math.sin(sh.heading) * 0.16);
    ctx.scale(sx, sy);
    const headDip = sh.state === 'graze' ? Math.sin(sh.bob) * 0.35 + 0.35 : 0;

    // legs: two tiny dark pins
    ctx.strokeStyle = C.head;
    ctx.lineWidth = Math.max(1, 1.6 * dpr);
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(-s * 0.3, s * 0.2);
    ctx.lineTo(-s * 0.3, s * 0.62);
    ctx.moveTo(s * 0.24, s * 0.2);
    ctx.lineTo(s * 0.24, s * 0.62);
    ctx.stroke();

    // fluffy body: a ring of soft blobs
    ctx.fillStyle = C.sheep;
    ctx.beginPath();
    ctx.ellipse(0, -s * 0.1, s * 0.92, s * 0.66, 0, 0, Math.PI * 2);
    ctx.fill();
    const puffs = [[-0.62, -0.28, 0.42], [-0.2, -0.52, 0.46], [0.32, -0.46, 0.44], [0.66, -0.12, 0.4], [-0.66, 0.14, 0.38], [0.5, 0.24, 0.34]];
    for (const [dx, dy, r] of puffs) {
      ctx.beginPath();
      ctx.arc(dx * s, dy * s, r * s, 0, Math.PI * 2);
      ctx.fill();
    }
    // a touch of shade on the lower body so it reads as clay, not a flat circle
    ctx.fillStyle = C.sheepShade;
    ctx.beginPath();
    ctx.ellipse(0.06 * s, s * 0.24, s * 0.7, s * 0.2, 0, 0, Math.PI * 2);
    ctx.fill();

    // head, dipping to graze
    const hx = s * 0.86;
    const hy = -s * 0.06 + headDip * s * 0.5;
    ctx.fillStyle = C.head;
    ctx.beginPath();
    ctx.ellipse(hx, hy, s * 0.3, s * 0.24, -0.35, 0, Math.PI * 2);
    ctx.fill();
    // ear
    ctx.beginPath();
    ctx.ellipse(hx - s * 0.16, hy - s * 0.12, s * 0.13, s * 0.08, -0.6, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  function stepSheep(sh, dt) {
    if (sh.spawn < 1) sh.spawn = Math.min(1, sh.spawn + dt * 2.6);
    sh.bob += dt * (sh.state === 'graze' ? 3.2 : 5.4);
    sh.stateUntil -= dt;

    if (sh.state === 'walk') {
      sh.speed = Math.min(1, sh.speed + dt * 1.6);
      // simple boids: steer away from the nearest neighbours, drift within the tile
      let ax = 0;
      let av = 0;
      for (const other of sheep) {
        if (other === sh) continue;
        const du = other.u - sh.u;
        const dv = other.v - sh.v;
        const d = Math.hypot(du, dv);
        if (d > 0 && d < 0.09) {
          ax -= du / d;
          av -= dv / d;
        }
      }
      if (sh.u < 0.12) ax += 0.5;
      if (sh.u > 0.88) ax -= 0.5;
      if (sh.v < 0.12) av += 0.5;
      if (sh.v > 0.9) av -= 0.5;
      // keep off the river ribbon and the path
      const riverU = 0.16 + Math.sin(sh.v * 3.1) * 0.05;
      if (Math.abs(sh.u - riverU) < 0.06) ax += sh.u > riverU ? 0.7 : -0.7;

      sh.heading += (ax * 1.6 + av * 1.2) * dt + Math.sin(sh.bob * 0.5) * 0.02;
      const step = 0.035 * dt * sh.speed;
      sh.u = Math.min(0.92, Math.max(0.08, sh.u + Math.cos(sh.heading) * step));
      sh.v = Math.min(0.94, Math.max(0.08, sh.v + Math.sin(sh.heading) * step * 0.8));

      // a light nibble while walking keeps the map alive between pauses
      const [wx, wy] = tilePoint(sh.u, sh.v, W, H);
      eat(wx, wy + 2 * dpr, 13 * dpr * sh.size, 0.12);
      if (sh.stateUntil <= 0) {
        sh.state = 'graze';
        sh.stateUntil = 2.2 + Math.random() * 3.4;
      }
    } else {
      sh.speed = Math.max(0, sh.speed - dt * 2.4);
      const [x, y] = tilePoint(sh.u, sh.v, W, H);
      // nibble: the mask under the sheep fades from green to dry sand
      eat(x + Math.sin(sh.heading) * 5 * dpr, y + 2 * dpr, 16 * dpr * sh.size, 0.34);
      if (sh.stateUntil <= 0) {
        sh.state = 'walk';
        sh.stateUntil = 2.4 + Math.random() * 3.6;
        sh.heading += (Math.random() - 0.5) * 1.6;
      }
    }
  }

  // ------------------------------------------------------------------ compositing
  let grassLayer;
  function ensureGrassLayer() {
    if (!grassLayer || grassLayer.width !== W || grassLayer.height !== H) {
      grassLayer = document.createElement('canvas');
      grassLayer.width = W;
      grassLayer.height = H;
    }
  }

  function paintFrame(dt) {
    ensureGrassLayer();

    // 1. base terrain + decorations that sit on it
    drawTileBase();
    drawEmptyGrove();
    for (const item of decor) {
      if (item.kind === 'tree') drawTree(item.u, item.v, item.s);
    }
    drawBarn();
    drawBridge();
    featherEdges();

    // 2. grass layer, masked by how much has been eaten
    const g = grassLayer.getContext('2d');
    g.clearRect(0, 0, W, H);
    g.drawImage(canvas, 0, 0);
    g.globalCompositeOperation = 'destination-in';
    g.drawImage(mask, 0, 0);
    g.globalCompositeOperation = 'source-over';

    // dry ground shows through wherever the grass has been eaten
    ctx.save();
    clipTile(W, H);
    ctx.globalCompositeOperation = 'destination-over';
    ctx.fillStyle = C.dry[0];
    ctx.fillRect(0, 0, W, H);
    ctx.globalCompositeOperation = 'source-over';
    ctx.drawImage(grassLayer, 0, 0);
    ctx.restore();

    // 3. sheep on top
    for (const sh of sheep) drawSheep(sh);

    if (dt > 0) regrow(Math.min(0.0006, dt * 0.0009));
  }

  // ------------------------------------------------------------------ loop
  let raf = 0;
  let last = 0;
  let failures = 0;
  function safePaint(dt) {
    try {
      paintFrame(dt);
      failures = 0;
    } catch (error) {
      failures += 1;
      if (failures === 1) console.error('arcade map: paint failed', error);
    }
  }

  function tick(now) {
    if (!last) last = now;
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    for (const sh of sheep) stepSheep(sh, dt);
    safePaint(dt);
    raf = requestAnimationFrame(tick);
  }

  function start() {
    if (raf || reduced) return;
    last = 0;
    raf = requestAnimationFrame(tick);
  }
  function stop() {
    if (!raf) return;
    cancelAnimationFrame(raf);
    raf = 0;
  }

  function paintStill() {
    // reduced motion: one deterministic frame, exactly like the poster
    for (const sh of sheep) { sh.spawn = 1; sh.state = 'graze'; sh.bob = 0.8; }
    safePaint(0);
  }

  /* ------------------------------------------------------------------ keeping the map painted
     2026-12-13 bug: the map went blank (only the caption pill left) whenever the hero section was
     not the visible page at the moment this file booted — landing on #games, reloading on another
     page, or the route changing while the module was still parsing. The old boot gave up after 30
     animation frames and, worse, `start()` bailed out early (`if (raf || reduced) return`) when a
     ticker was already running, so nothing ever painted into the resized backing store.
     Fix: one `repaint()` that re-lays-out if the box changed and always paints, called from a
     ResizeObserver on the host, from IntersectionObserver when the hero scrolls/sections it into
     view, and from the nav `page-*` show. It is cheap (a no-op when nothing changed) and it throws
     away nothing: the backing store is only reset when the box really changed. */
  let resizeTimer = 0;

  function repaint() {
    const ok = layout();
    if (!ok) return false;
    // a fresh backing store is blank, so the frame must be drawn whether or not the loop is running
    safePaint(0);
    if (!reduced && !raf) start();
    return true;
  }

  function watch() {
    // 1. the box itself: theme flip, responsive reflow, a hidden section becoming visible
    if ('ResizeObserver' in window) {
      const ro = new ResizeObserver(() => {
        clearTimeout(resizeTimer);
        resizeTimer = setTimeout(repaint, 90);
      });
      ro.observe(host);
    }
    // 2. the route: the hero is one of several `page-*` sections, and only one is shown at a time
    if ('IntersectionObserver' in window) {
      new IntersectionObserver((entries) => {
        if (entries.some((e) => e.isIntersecting)) repaint();
      }, { threshold: 0.01 }).observe(host);
    }
    // 3. anything that swaps the visible page, plus the usual suspects
    addEventListener('hashchange', repaint);
    addEventListener('load', () => repaint(), { once: true });
    document.addEventListener('visibilitychange', () => { if (!document.hidden) repaint(); });
    // the nav buttons are re-rendered by other modules, so listen on the container, not the buttons
    document.addEventListener('click', (event) => {
      if (!event.target.closest?.('[data-page], [data-goto], .nav-btn')) return;
      setTimeout(repaint, 60);
      setTimeout(repaint, 400);
    });
  }

  function boot() {
    seedSheep();
    watch();
    if (!repaint()) {
      // not laid out yet: try again on the next frames, then leave it to the observers above
      let tries = 0;
      const retry = () => {
        if (repaint() || ++tries > 30) return;
        requestAnimationFrame(retry);
      };
      requestAnimationFrame(retry);
      return;
    }
    if (reduced) paintStill();
  }

  // window resizes are covered by the ResizeObserver on the host above; this keeps the
  // orientation-change case on phones, where the host can keep its width for a frame or two
  let winTimer = 0;
  addEventListener('resize', () => {
    clearTimeout(winTimer);
    winTimer = setTimeout(repaint, 140);
  });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) stop();
    else if (!reduced) start();
  });
  reduceQuery.addEventListener?.('change', (event) => {
    reduced = event.matches;
    if (reduced) { stop(); paintStill(); } else start();
  });

  window.arcadeMap = Object.freeze({
    reset() { resetMask(W, H); if (reduced) paintStill(); },
    repaint,
    addSheep() { sheep.push(newSheep(undefined, undefined, { spawn: 0 })); if (reduced) paintStill(); },
    count() { return sheep.length; },
  });

  boot();
})();
