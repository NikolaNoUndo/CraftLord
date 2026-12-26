// The pilot on your panel, drawn in code: leather helmet, goggles, a scarf in the
// colour of the plane. The picture is 126 x 80; the panel cuts its sides at a slant.
export interface Dress { main: string; light: string; dark: string }

const LINE = '#17110f';

export function drawPilot(c: CanvasRenderingContext2D, coat: Dress, hurt: boolean) {
  const path = (d: string, fill?: string | CanvasGradient, line = 0) => { const p = new Path2D(d); if (fill) { c.fillStyle = fill; c.fill(p); } if (line) { c.lineWidth = line; c.strokeStyle = LINE; c.stroke(p); } return p; };
  const down = (a: string, b: string, y0: number, y1: number) => { const g = c.createLinearGradient(0, y0, 0, y1); g.addColorStop(0, a); g.addColorStop(1, b); return g; };
  c.lineJoin = c.lineCap = 'round';

  // Behind: the plane's colours in broad slanted stripes.
  c.fillStyle = coat.main; c.fillRect(0, 0, 126, 80);
  c.fillStyle = 'rgba(10,8,12,.42)'; c.fillRect(0, 0, 126, 80);
  path('M92 0H126V22L104 80H62Z', coat.main);
  path('M108 0H116L86 80H78Z', coat.light);

  c.save(); c.translate(4, 3);
  // Jacket with a sheepskin collar.
  path('M4 84C6 70 16 64 32 61L74 62C90 65 98 72 102 84Z', down('#6b442b', '#3d2518', 60, 80), 2.2);
  path('M14 80C10 68 20 59 33 58L42 80Z', '#ead9ba', 2);
  path('M14 80C11 71 17 63 26 60C22 67 24 74 28 80Z', '#c2a987');
  path('M96 82C98 70 88 62 76 61L68 82Z', '#ead9ba', 2);
  // Scarf.
  path('M30 60C38 66 62 69 78 60L82 70C70 79 42 80 28 71Z', coat.main, 2.2);
  path('M29 66C42 74 66 75 81 66L82 70C70 79 42 80 28 71Z', 'rgba(20,8,14,.34)');
  path('M44 67C42 71 42 74 43 77M60 68C61 71 61 74 60 77', undefined, 1.4);

  // Face, turned a little to the right.
  const skin = path('M42 22L80 21C84 26 84 31 84 35L90 44C91 46 89 47.500 86 48C87 50 87 51 86 53C87 55 86 56.500 85 57C85 62 82 66 76 67C66 68 52 63 45 54Z', '#eab68e', 2.2);
  c.save(); c.clip(skin);
  path('M40 20H92V41C78 45 62 44 52 48C54 58 62 66 76 67L74 74L38 66Z', '#c98a65'); // shadow of the goggles and the jaw
  path('M84 35L90 44C91 46 89 47.500 86 48L80 47C82 44 82 40 80 36Z', '#f3c7a3');
  c.restore();
  path('M80 47.500C82 48.600 84 48.600 86 48', undefined, 1.5); // nose
  path(hurt ? 'M71 55.500C76 53 81 53.200 85.500 55.200L85 57.400C81 56 76 56.200 72 57.800Z' : 'M73 54.500C77 55.300 81.500 55 86 53.600', hurt ? '#fff4e6' : undefined, 1.6); // mouth
  path('M77 60.500C79 61.200 81 61 82.500 60.200', undefined, 1.1);
  if (hurt) { path('M57 53L66 50.500L67.500 54.500L58.500 57Z', '#f7ead2', 1.3); path('M60.500 52L62 56M63.500 51.200L65 55.200', undefined, 0.8); path('M52 50C53 53 52 55 53 58', undefined, 0); }

  // Helmet.
  const cap = path('M78 25C82 13 72 2 52 1C28 0 14 14 15 33C15 46 20 57 30 63C36 66 43 66 47 62C44 56 44 50 48 44C52 38 48 30 56 27C63 24.500 71 24 78 25Z', down('#a9683a', '#6d3d22', 2, 62), 2.4);
  c.save(); c.clip(cap);
  path('M12 20C16 44 26 58 48 66L20 70L6 40Z', 'rgba(38,16,10,.42)');
  path('M36 5C48 1 64 4 72 12C62 8 48 8 38 13Z', 'rgba(255,214,160,.42)');
  c.setLineDash([2.2, 2.2]); path('M27 6C22 18 24 30 34 40M55 1C57 10 57 18 55 27', undefined, 1); c.setLineDash([]);
  c.restore();
  path('M42 60C48 68 60 72 70 68', undefined, 4.2); c.lineWidth = 2; c.strokeStyle = '#7a4527'; c.stroke(new Path2D('M42 60C48 68 60 72 70 68')); // chin strap
  // Ear piece.
  c.beginPath(); c.arc(32, 45, 9.5, 0, 7); c.fillStyle = '#4c2a19'; c.fill(); c.lineWidth = 2.2; c.strokeStyle = LINE; c.stroke();
  c.beginPath(); c.arc(32, 45, 5.4, 0, 7); c.fillStyle = coat.light; c.fill(); c.lineWidth = 1.6; c.stroke();
  c.beginPath(); c.arc(32, 45, 1.8, 0, 7); c.fillStyle = LINE; c.fill();

  // Goggles.
  path('M15 26C24 24 36 25 50 28L50 38C38 34 26 33 16 35Z', '#2c2422', 2);
  path('M16 27.500C26 26 38 27.500 49 30', undefined, 0);
  path('M70 32L79 31L79 36L70 38Z', '#8a6a35', 1.8);
  const lens = hurt ? ['#ffd08a', '#e2482a'] : ['#bff3ff', '#2f8fd0'];
  for (const [d, glass, shine] of [
    ['M50 27C56 23 67 24 72 28C75 32 74 41 69 44.500C63 48 54 47 50 43C46 39 46 31 50 27Z', 'M52 29.500C57 26.500 66 27 70 30.500C72 33.500 71 39.500 67.500 42C63 44.700 55.500 44 52.500 41C49.500 38 49.500 32.500 52 29.500Z', 'M56 28L62 27.500L55 43L52 40.500Z'],
    ['M77 27C81 24 86 25 88 28C90 32 90 39 87 42.500C84 45.500 79 45 77 42C74.500 38 74.500 31 77 27Z', 'M79 29C81.500 27.200 84.500 27.500 86 30C87.300 33 87.300 37.500 85.500 40.200C83.500 42.500 80.500 42 79 39.800C77.300 36.800 77.300 32 79 29Z', 'M82 28.300L84.500 28.700L80.500 41L79 39.500Z'],
  ]) { path(d, '#caa056', 2.2); const g = path(glass, down(lens[0], lens[1], 27, 44), 1.4); c.save(); c.clip(g); path(shine, 'rgba(255,255,255,.75)'); path('M46 26H90V31C78 29 60 29 46 33Z', 'rgba(20,14,20,.3)'); c.restore(); }
  if (hurt) path('M66 28L63 34L67 36L64 42M67 36L71 37', undefined, 1);
  c.restore();
}
