/**
 * 메인 페이지 목록에 놓는 "인터뷰 스튜디오"(`?content=interview-studio`)의 그린 미리 보기 (docs/content/home/drawnPreview.md).
 * 조명을 받고 앉은 점토 청년과, 그를 담는 카메라의 작은 화면을 붓으로 칠하듯 그린다. 메인 페이지는 다른 콘텐츠를
 * 가져오지 않으므로(R5) 색과 자리는 여기 따로 적는다: 장면의 값이 바뀌어도 이 그림은 따라 바뀌지 않는다.
 * 오른쪽 아래는 플레이 버튼 자리라 비워 둔다.
 */

/** 그림을 짠 크기. 다른 크기면 늘려 칠한다 */
const SIZE = { width: 640, height: 480 } as const;

const SKIN = { light: '#f3cfa4', shade: '#cf9a70' };
const HOODIE = { light: '#5fb3b3', shade: '#377e85', dark: '#2a6068' };
const TROUSERS = { light: '#cdb88f', shade: '#a18a63' };
const INK = '#3a2a22';

type Context = CanvasRenderingContext2D;

/** 왼쪽 위에서 오는 주광: 밝은 쪽에서 그늘로 */
function lit(c: Context, x0: number, x1: number, light: string, shade: string): CanvasGradient {
  const fill = c.createLinearGradient(x0, 0, x1, 0);
  fill.addColorStop(0, light);
  fill.addColorStop(0.45, light);
  fill.addColorStop(1, shade);
  return fill;
}

function blob(c: Context, fill: string | CanvasGradient, x: number, y: number, rx: number, ry: number, turn = 0): void {
  c.fillStyle = fill;
  c.beginPath();
  c.ellipse(x, y, rx, ry, turn, 0, Math.PI * 2);
  c.fill();
}

function box(c: Context, fill: string | CanvasGradient, x: number, y: number, w: number, h: number, r: number): void {
  c.fillStyle = fill;
  c.beginPath();
  c.roundRect(x, y, w, h, r);
  c.fill();
}

/** 둥근 끝의 굵은 획: 팔, 다리, 스탠드 */
function limb(c: Context, stroke: string | CanvasGradient, width: number, points: readonly (readonly [number, number])[]): void {
  c.strokeStyle = stroke;
  c.lineWidth = width;
  c.beginPath();
  points.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y)));
  c.stroke();
}

function backdrop(c: Context): void {
  const { width, height } = SIZE;
  const wall = c.createLinearGradient(0, 0, 0, height);
  wall.addColorStop(0, '#5b4336');
  wall.addColorStop(1, '#7a5642');
  c.fillStyle = wall;
  c.fillRect(0, 0, width, height);
  c.fillStyle = '#a8734b';
  c.fillRect(0, 392, width, height - 392);
  // 벽에서 바닥으로 이어 내린 종이
  c.fillStyle = '#e2cfae';
  c.beginPath();
  c.moveTo(92, 34);
  c.lineTo(556, 34);
  c.lineTo(562, 372);
  c.quadraticCurveTo(572, 420, 604, 448);
  c.lineTo(40, 448);
  c.quadraticCurveTo(80, 420, 88, 372);
  c.closePath();
  c.fill();
  box(c, '#8a6a4e', 78, 22, 492, 18, 9);
  // 주광이 번진 자리와 반대편 그늘
  const glow = c.createRadialGradient(236, 170, 10, 236, 170, 330);
  glow.addColorStop(0, 'rgb(255 244 214 / 0.85)');
  glow.addColorStop(0.5, 'rgb(255 236 200 / 0.25)');
  glow.addColorStop(1, 'rgb(96 62 50 / 0.42)');
  c.fillStyle = glow;
  c.fillRect(0, 0, width, height);
}

function softbox(c: Context): void {
  limb(c, INK, 7, [[92, 400], [92, 168]]);
  limb(c, INK, 6, [[58, 430], [92, 384], [128, 428]]);
  c.save();
  c.translate(96, 128);
  c.rotate(-0.24);
  box(c, INK, -52, -66, 96, 132, 16);
  box(c, '#fff6de', -36, -58, 84, 116, 14);
  c.restore();
}

/** 앉은 청년. 머리 가운데가 (328, 142) */
function sitter(c: Context): void {
  blob(c, 'rgb(74 46 36 / 0.32)', 352, 418, 104, 15);
  // 걸상
  limb(c, '#8b5a38', 11, [[296, 326], [280, 414]]);
  limb(c, '#74492d', 11, [[366, 326], [386, 412]]);
  box(c, '#9b6741', 278, 312, 104, 18, 9);
  // 다리와 신발
  limb(c, TROUSERS.shade, 36, [[350, 306], [378, 344], [372, 396]]);
  limb(c, TROUSERS.light, 38, [[312, 306], [290, 346], [296, 398]]);
  blob(c, '#c9553c', 286, 412, 27, 13);
  blob(c, '#a8432f', 372, 409, 26, 12);
  // 몸통, 모자, 소매
  const cloth = lit(c, 258, 400, HOODIE.light, HOODIE.shade);
  c.fillStyle = cloth;
  c.beginPath();
  c.moveTo(290, 200);
  c.quadraticCurveTo(328, 184, 366, 200);
  c.quadraticCurveTo(396, 218, 390, 312);
  c.quadraticCurveTo(328, 332, 268, 312);
  c.quadraticCurveTo(260, 218, 290, 200);
  c.fill();
  limb(c, HOODIE.shade, 31, [[374, 224], [396, 270], [352, 284]]);
  limb(c, HOODIE.light, 32, [[282, 224], [258, 274], [286, 306]]);
  blob(c, HOODIE.dark, 328, 200, 43, 17);
  blob(c, cloth, 328, 206, 45, 15);
  box(c, SKIN.shade, 314, 172, 28, 30, 12);
  limb(c, '#f4ead6', 3, [[317, 214], [315, 244]]);
  limb(c, '#f4ead6', 3, [[340, 214], [342, 240]]);
  // 찻잔과 손
  box(c, '#f7efdf', 318, 258, 27, 32, 6);
  blob(c, SKIN.shade, 344, 278, 14, 12);
  blob(c, SKIN.light, 292, 310, 15, 11);
  // 머리: 왼쪽에서 빛을 받고 살짝 왼쪽을 본다
  blob(c, SKIN.shade, 368, 146, 8, 13);
  blob(c, lit(c, 288, 372, SKIN.light, SKIN.shade), 328, 138, 41, 51);
  blob(c, '#fffaf0', 308, 136, 10, 10);
  blob(c, '#fffaf0', 337, 136, 10, 10);
  blob(c, INK, 304, 137, 4.5, 5);
  blob(c, INK, 333, 137, 4.5, 5);
  limb(c, INK, 5, [[297, 120], [314, 117]]);
  limb(c, INK, 5, [[329, 117], [346, 121]]);
  blob(c, '#e2ad80', 318, 153, 8, 9);
  c.strokeStyle = '#8c5642';
  c.lineWidth = 3.5;
  c.beginPath();
  c.arc(321, 163, 11, 0.35, 2.5);
  c.stroke();
}

/** 앞에 선 카메라와, 청년이 담긴 작은 화면 */
function camera(c: Context): void {
  limb(c, '#2c201b', 10, [[176, 480], [186, 430]]);
  limb(c, '#2c201b', 10, [[226, 480], [214, 430]]);
  box(c, '#33262a', 134, 338, 134, 98, 18);
  box(c, '#45343a', 158, 320, 60, 26, 10);
  blob(c, '#ff7d5c', 250, 352, 5, 5);
  c.save();
  c.beginPath();
  c.roundRect(148, 354, 92, 66, 8);
  c.clip();
  c.fillStyle = '#a98a6c';
  c.fillRect(148, 354, 92, 66);
  blob(c, HOODIE.light, 206, 426, 27, 25);
  blob(c, SKIN.light, 206, 388, 12, 15);
  c.strokeStyle = 'rgb(58 42 34 / 0.3)';
  c.lineWidth = 1.5;
  for (const t of [1 / 3, 2 / 3]) {
    c.beginPath();
    c.moveTo(148 + 92 * t, 354);
    c.lineTo(148 + 92 * t, 420);
    c.moveTo(148, 354 + 66 * t);
    c.lineTo(240, 354 + 66 * t);
    c.stroke();
  }
  c.restore();
}

export function paintInterviewStudio(context: Context, width: number, height: number): void {
  context.save();
  context.scale(width / SIZE.width, height / SIZE.height);
  context.lineCap = 'round';
  context.lineJoin = 'round';
  backdrop(context);
  softbox(context);
  sitter(context);
  camera(context);
  context.restore();
}
