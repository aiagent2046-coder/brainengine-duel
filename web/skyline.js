/* Original, asset-free skyline. Draw once into the arena's cached 480 x 188 canvas. */
globalThis.paintSkyline = function paintSkyline(ctx) {
  'use strict';
  let seed = 0x4152454e;
  const rng = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  const rect = (x, y, w, h, color) => {
    ctx.fillStyle = color;
    ctx.fillRect(x | 0, y | 0, w | 0, h | 0);
  };
  const line = (x0, y0, x1, y1, color) => {
    let dx = Math.abs(x1 - x0), sx = x0 < x1 ? 1 : -1;
    let dy = -Math.abs(y1 - y0), sy = y0 < y1 ? 1 : -1;
    let error = dx + dy;
    for (;;) {
      rect(x0, y0, 1, 1, color);
      if (x0 === x1 && y0 === y1) break;
      const e2 = error * 2;
      if (e2 >= dy) { error += dy; x0 += sx; }
      if (e2 <= dx) { error += dx; y0 += sy; }
    }
  };
  const mix = (a, b, t) => 'rgb(' + a.map((v, i) => Math.round(v + (b[i] - v) * t)).join(',') + ')';

  ctx.save();
  ctx.imageSmoothingEnabled = false;
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'source-over';
  ctx.clearRect(0, 0, 480, 188);

  // A broad, calm gradient gives each silhouette its own depth plane.
  for (let y = 0; y < 144; y++) {
    const color = y < 68
      ? mix([12, 13, 34], [40, 27, 68], y / 68)
      : mix([40, 27, 68], [123, 57, 91], (y - 68) / 75);
    rect(0, y, 480, 1, color);
  }

  // Sparse stars arranged away from the focal disk and future HUD.
  for (let i = 0; i < 37; i++) {
    const x = 12 + Math.floor(rng() * 456);
    const y = 11 + Math.floor(rng() * 79);
    if (x > 190 && x < 290 && y > 46) continue;
    rect(x, y, 1, 1, i % 5 ? '#7c7298' : '#c2abc4');
    if (i % 11 === 0) rect(x - 1, y, 3, 1, '#9d8fae');
  }

  // Flat atmospheric veils, rather than blurry filters, retain the pixel language.
  rect(119, 86, 245, 20, 'rgba(172,76,116,0.05)');
  rect(147, 68, 186, 52, 'rgba(206,93,115,0.04)');
  rect(171, 58, 138, 68, 'rgba(255,132,127,0.035)');

  // The sun is scan-converted by integer rows; sparse slits carry the retro motif.
  for (let y = -38; y <= 38; y++) {
    const screenY = 92 + y;
    if (screenY === 102 || screenY === 112 || screenY === 113 || screenY === 123 || screenY === 124) continue;
    const half = Math.floor(Math.sqrt(38 * 38 - y * y));
    const t = (y + 38) / 76;
    const color = t < 0.48
      ? mix([255, 220, 133], [255, 166, 126], t / 0.48)
      : mix([255, 166, 126], [229, 88, 124], (t - 0.48) / 0.52);
    rect(240 - half, screenY, half * 2 + 1, 1, color);
  }

  // Long, low clouds: uneven stepped edges with restrained illuminated undersides.
  const cloud = (x, y, width, tint, light) => {
    rect(x + 12, y, width - 42, 1, tint);
    rect(x + 4, y + 1, width - 18, 2, tint);
    rect(x, y + 3, width, 1, tint);
    rect(x + 19, y + 4, width - 27, 1, light);
    rect(x + width - 15, y + 2, 23, 1, tint);
  };
  cloud(40, 47, 106, '#493452', '#6b455f');
  cloud(108, 76, 112, '#744666', '#a16b7b');
  cloud(276, 63, 127, '#543851', '#805365');
  cloud(334, 91, 99, '#69415e', '#9e6175');
  rect(169, 66, 51, 1, '#a16979');
  rect(178, 67, 29, 1, '#be7b82');
  rect(259, 86, 56, 1, '#c47983');
  rect(271, 87, 57, 1, '#956079');

  // Far city: muted purple, small windows, and a low central skyline.
  const far = [
    [0, 89, 18], [20, 98, 12], [35, 77, 16], [54, 94, 22],
    [78, 86, 15], [96, 101, 20], [118, 90, 17], [138, 105, 19],
    [160, 99, 13], [176, 109, 17], [195, 113, 9], [207, 117, 15],
    [261, 116, 13], [277, 111, 17], [298, 99, 12], [313, 104, 23],
    [339, 86, 17], [359, 96, 12], [374, 79, 20], [397, 91, 24],
    [424, 101, 15], [442, 83, 16], [461, 97, 19]
  ];
  for (const [x, y, width] of far) {
    rect(x, y, width, 127 - y, '#49324f');
    rect(x + 2, y - 2, width - 5, 2, '#49324f');
    if (width < 18) rect(x + (width >> 1), y - 6, 1, 5, '#62415e');
    for (let wy = y + 6; wy < 123; wy += 5) {
      for (let wx = x + 3; wx < x + width - 2; wx += 5) {
        if (rng() > 0.66) rect(wx, wy, 1, 2, rng() > 0.6 ? '#c38b9e' : '#776992');
      }
    }
  }
  rect(0, 122, 480, 3, '#49314e');
  rect(158, 121, 164, 1, '#b86e91');

  // Water and a fragmented sunset path. Horizontal marks get wider toward the viewer.
  for (let y = 125; y < 145; y++) {
    rect(0, y, 480, 1, mix([45, 33, 66], [14, 24, 46], (y - 125) / 19));
    const width = 25 + (y - 125) * 3;
    const x = 240 - (width >> 1);
    if (y % 3 !== 0) {
      rect(x + Math.floor(rng() * 8), y, width - 11, 1,
        y < 131 ? '#b36a84' : y < 138 ? '#775377' : '#443855');
      rect(x + 5 + Math.floor(rng() * 6), y, 8 + Math.floor(rng() * 15), 1, '#ce8490');
    }
  }
  rect(27, 128, 73, 1, '#335d70');
  rect(54, 132, 38, 1, '#284859');
  rect(374, 128, 48, 1, '#7d465b');
  rect(396, 134, 32, 1, '#54384f');
  rect(168, 136, 23, 1, '#57466b');
  rect(286, 131, 19, 1, '#7e587c');

  // Midground buildings keep the robot silhouettes readable against dark flat facades.
  const tower = (x, y, width, body, edge, light, windows = true) => {
    rect(x, y, width, 145 - y, body);
    rect(x, y, 1, 145 - y, edge);
    rect(x + 2, y - 3, width - 4, 3, body);
    rect(x + 4, y - 4, width - 8, 1, edge);
    if (!windows) return;
    for (let wy = y + 8; wy < 137; wy += 7) {
      for (let wx = x + 5; wx < x + width - 4; wx += 6) {
        const n = rng();
        if (n > 0.64) rect(wx, wy, 2, 3, n > 0.91 ? '#ad7191' : light);
      }
    }
  };
  tower(0, 63, 25, '#171b36', '#3b3453', '#77749d');
  tower(27, 88, 23, '#22203d', '#473756', '#7c648d');
  tower(53, 75, 28, '#20213d', '#3e3b59', '#47798a');
  tower(86, 106, 22, '#1b2038', '#3f3454', '#466278', false);
  tower(109, 92, 29, '#202039', '#3e3350', '#466278', false);
  tower(143, 112, 31, '#24213e', '#463451', '#6d6384');
  tower(310, 111, 24, '#24203b', '#46334b', '#74586e');
  tower(338, 96, 31, '#201d35', '#413149', '#67506f', false);
  tower(372, 108, 20, '#201d35', '#413149', '#67506f', false);
  tower(397, 82, 29, '#241d37', '#51364f', '#9b647a');
  tower(431, 68, 23, '#1c1c33', '#48394e', '#80738e');
  tower(459, 89, 21, '#211b33', '#49324b', '#956279');

  // Recognizable skyline landmarks: antenna arrays, skybridge and neon trims.
  rect(11, 43, 1, 17, '#65516c');
  rect(8, 49, 7, 1, '#65516c');
  rect(10, 42, 3, 2, '#e4a1ab');
  rect(64, 58, 2, 13, '#50667c');
  rect(60, 62, 10, 1, '#476174');
  rect(63, 56, 4, 2, '#79b6b8');
  rect(439, 45, 2, 19, '#70546b');
  rect(435, 52, 10, 1, '#70546b');
  rect(438, 43, 4, 2, '#ee929f');
  rect(22, 108, 34, 5, '#20243b');
  rect(24, 109, 30, 1, '#46889a');
  rect(420, 112, 16, 6, '#292139');
  rect(421, 113, 14, 1, '#b06289');
  rect(55, 81, 1, 44, '#3c7685');
  rect(55, 90, 1, 15, '#7bc7ca');
  rect(422, 89, 1, 41, '#775275');
  rect(422, 99, 1, 14, '#ed8aa8');
  rect(32, 118, 13, 3, '#317184');
  rect(34, 119, 9, 1, '#83d6d0');
  rect(403, 122, 13, 3, '#8d456c');
  rect(405, 123, 9, 1, '#f695b4');

  // The deck is deliberately quiet beneath the fighters, with perspective at its edges.
  rect(0, 144, 480, 31, '#101c32');
  rect(0, 144, 480, 1, '#4a4766');
  rect(16, 145, 448, 1, '#1d3048');
  rect(0, 146, 480, 2, '#15243c');
  line(92, 147, 28, 173, '#28334c');
  line(180, 147, 150, 173, '#202c43');
  line(300, 147, 330, 173, '#202c43');
  line(388, 147, 452, 173, '#313047');
  rect(45, 155, 390, 1, '#1b2940');
  rect(19, 166, 442, 1, '#1b2a43');
  rect(0, 173, 480, 2, '#324058');
  rect(0, 175, 480, 13, '#0a1225');
  rect(0, 175, 480, 1, '#1e2b43');

  // Two restrained strips light the platform, cyan on the left and ember on the right.
  rect(15, 170, 151, 3, '#163f55');
  rect(24, 170, 130, 1, '#58c5ce');
  rect(39, 170, 95, 1, '#a8f0e8');
  rect(314, 170, 151, 3, '#512f3d');
  rect(326, 170, 130, 1, '#e88a72');
  rect(346, 170, 95, 1, '#ffd09b');
  rect(22, 176, 135, 2, '#163348');
  rect(323, 176, 135, 2, '#352638');
  for (const x of [18, 77, 168, 240, 311, 402, 461]) {
    rect(x, 181, 3, 2, '#344159');
    rect(x, 183, 3, 1, '#111a2c');
  }
  for (const x of [182, 193, 204, 273, 284, 295]) rect(x, 178, 5, 4, '#151e32');
  rect(226, 179, 28, 5, '#17233a');
  rect(233, 180, 14, 1, '#45647a');

  // Low corner fixtures frame the scene without occupying either fighter's space.
  rect(0, 134, 16, 39, '#0c1429');
  rect(4, 133, 9, 4, '#29334c');
  rect(8, 138, 2, 22, '#21576a');
  rect(8, 141, 2, 11, '#72d7d5');
  rect(464, 134, 16, 39, '#101329');
  rect(467, 133, 9, 4, '#413047');
  rect(470, 138, 2, 22, '#683b50');
  rect(470, 141, 2, 11, '#ffa88b');
  ctx.restore();
};
