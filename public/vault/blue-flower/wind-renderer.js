import { width, height, packed } from './material.js';

const viewWidth = 698, viewHeight = 1320;
const cellWidth = 7, cellHeight = 12;
const left = 34, top = 25, plantWidth = 630, plantHeight = 1265;
const blooms = [[.34,.106], [.65,.276], [.38,.39], [.29,.53], [.66,.505], [.57,.16]];
const alphabet = '.,:;~-=+!ivxoak%#@/\\|';
const densitySteps = 18;
const stepsPerInk = 32;
const lightInks = [
  [[10,25,80],[39,86,173],[123,162,213]], [[22,52,40],[53,97,52],[127,151,80]],
  [[97,66,22],[182,135,33],[222,183,75]], [[52,60,107],[110,121,176],[164,174,203]],
];
const darkInks = [
  [[43,67,134],[96,163,243],[218,238,255]], [[38,76,54],[110,156,79],[210,228,155]],
  [[127,82,28],[239,188,69],[254,236,160]], [[72,82,139],[155,170,214],[235,232,246]],
];

function readPigment() {
  const colors = new Uint8Array(width * height);
  const alpha = new Uint8Array(width * height);
  const bytes = Uint8Array.from(atob(packed), ch => ch.charCodeAt(0));
  let offset = 0;
  for (let row = 0; row < height; row++) {
    let x = 0;
    while (x < width) {
      x += bytes[offset++];
      const end = x + bytes[offset++];
      for (; x < end; x++) {
        const i = row * width + x;
        colors[i] = bytes[offset++];
        alpha[i] = bytes[offset++];
      }
    }
  }
  return { colors, alpha };
}
const { colors, alpha } = readPigment();

function glyphAtlas(stops) {
  const atlas = document.createElement('canvas');
  // One row per ink and one column per printable character.
  atlas.width = alphabet.length * cellWidth * 2;
  atlas.height = stops.length * stepsPerInk * cellHeight * 2;
  const ctx = atlas.getContext('2d');
  ctx.scale(2, 2);
  ctx.font = 'bold 11.5px Menlo, Consolas, monospace';
  ctx.textAlign = 'center';
  for (let family = 0; family < stops.length; family++) {
    for (let shade = 0; shade < stepsPerInk; shade++) {
      const position = 2 * shade / (stepsPerInk - 1);
      const band = Math.min(1, Math.floor(position));
      const color = stops[family][band].map((v, c) =>
        Math.round(v + (stops[family][band + 1][c] - v) * (position - band)));
      ctx.fillStyle = 'rgb(' + color.join(',') + ')';
      const y = (stepsPerInk * family + shade) * cellHeight;
      for (let i = 0; i < alphabet.length; i++) {
        ctx.fillText(alphabet[i], (i + .5) * cellWidth, y + 9.5, cellWidth);
      }
    }
  }
  return atlas;
}

function addWave(coefficients, harmonic, amplitude, angle) {
  const i = 2 * (harmonic - 1);
  coefficients[i] += amplitude * Math.cos(angle);
  coefficients[i + 1] += amplitude * Math.sin(angle);
}

function buildGrid() {
  const cells = [];
  for (let y = 0; y + cellHeight <= viewHeight; y += cellHeight) {
    for (let x = 0; x + cellWidth <= viewWidth; x += cellWidth) {
      const u = (x + cellWidth / 2 - left) / plantWidth;
      const v = (y + cellHeight / 2 - top) / plantHeight;
      const horizontal = new Float32Array(6), vertical = new Float32Array(6), light = new Float32Array(6);
      const bend = Math.max(0, 1 - v) ** 1.6;
      addWave(horizontal, 1, 18 * bend, -1.5 * v);
      addWave(horizontal, 2, 4 * bend, .6 - 2 * v);

      // The lip of each flower stays attached. Its outer petals rotate and lift
      // at different phases, and gradually share motion where blossoms meet.
      let total = 0;
      const local = blooms.map(([cx, cy]) => {
        const dx = u - cx, dy = (v - cy) * plantHeight / plantWidth;
        const distance = Math.hypot(dx, dy);
        const weight = Math.exp(-52 * distance * distance);
        total += weight;
        return { distance, angle: Math.atan2(dy, dx), weight };
      });
      local.forEach(({ distance, angle, weight }, i) => {
        const reach = Math.min(1, distance * 5) * weight / (total + .035);
        const azimuth = angle * 1.5 + i * .84;
        addWave(horizontal, 2, 12 * reach * Math.cos(angle), azimuth);
        addWave(vertical, 2, 10 * reach * Math.sin(angle), azimuth - .45);
        addWave(horizontal, 3, 3 * reach, i - angle);
        addWave(light, 2, .09 * reach, azimuth + .7);
      });
      const threshold = ((x / cellWidth * .7548777 + y / cellHeight * .5698403) % 1);
      cells.push({ x, y, u, v, horizontal, vertical, light, threshold });
    }
  }
  return cells;
}

const grid = buildGrid();

function evaluate(coefficients, wave) {
  return coefficients[0]*wave[0] + coefficients[1]*wave[1] +
    coefficients[2]*wave[2] + coefficients[3]*wave[3] +
    coefficients[4]*wave[4] + coefficients[5]*wave[5];
}

export function createWindRenderer(canvas, { paper = false } = {}) {
  const ctx = canvas.getContext('2d');
  const atlas = glyphAtlas(paper ? lightInks : darkInks);
  const wave = new Float64Array(6);
  return function draw(phase) {
    for (let h = 1; h <= 3; h++) {
      wave[h*2-2] = Math.sin(phase*h);
      wave[h*2-1] = Math.cos(phase*h);
    }
    ctx.setTransform(canvas.width / viewWidth, 0, 0, canvas.height / viewHeight, 0, 0);
    ctx.clearRect(0, 0, viewWidth, viewHeight);
    for (const cell of grid) {
      // Inverse sample the deformed pigment field at each stationary screen cell.
      const px = (cell.u - evaluate(cell.horizontal,wave)/plantWidth)*width - .5;
      const py = (cell.v - evaluate(cell.vertical,wave)/plantHeight)*height - .5;
      if (px < -.5 || px >= width-.5 || py < -.5 || py >= height-.5) continue;
      const sx = Math.max(0, Math.min(width-1.001,px));
      const sy = Math.max(0, Math.min(height-1.001,py));
      const x0 = Math.floor(sx), y0 = Math.floor(sy);
      const fx = sx-x0, fy = sy-y0;
      const i0 = y0*width+x0, i1 = i0+width;
      const w0 = (1-fx)*(1-fy)*alpha[i0], w1 = fx*(1-fy)*alpha[i0+1];
      const w2 = (1-fx)*fy*alpha[i1], w3 = fx*fy*alpha[i1+1];
      const cover = w0+w1+w2+w3;
      if (cover < 22) continue;
      const c0 = colors[i0], c1 = colors[i0+1], c2 = colors[i1], c3 = colors[i1+1];
      const family = (w0 >= w1 && w0 >= w2 && w0 >= w3 ? c0 :
        w1 >= w2 && w1 >= w3 ? c1 : w2 >= w3 ? c2 : c3) >> 6;
      const tone = Math.min(1,Math.max(0,((c0&63)*w0+(c1&63)*w1+(c2&63)*w2+(c3&63)*w3)/(cover*63) +
        (family === 1 ? 0 : evaluate(cell.light,wave))));
      let letter = Math.round(Math.max(0,Math.min(densitySteps-1, (1-.78*tone)*(densitySteps-1) + cell.threshold-.5)));
      // Strong engraving contours choose stroke direction from the local gradient.
      const gx = ((c1&63)-(c0&63))*(1-fy)+((c3&63)-(c2&63))*fy;
      const gy = ((c2&63)-(c0&63))*(1-fx)+((c3&63)-(c1&63))*fx;
      if (Math.abs(gx)+Math.abs(gy) > 17+26*cell.threshold) {
        letter = Math.abs(gx) > 2*Math.abs(gy) ? 20 : Math.abs(gy) > 2*Math.abs(gx) ? 5 : gx*gy>0 ? 18 : 19;
      }
      const ink = family*stepsPerInk + Math.round(tone**.8*(stepsPerInk-1));
      ctx.globalAlpha = Math.min(1,cover/230);
      ctx.drawImage(atlas,letter*cellWidth*2,ink*cellHeight*2,cellWidth*2,cellHeight*2,
        cell.x,cell.y,cellWidth,cellHeight);
    }
    ctx.globalAlpha = 1;
  };
}
