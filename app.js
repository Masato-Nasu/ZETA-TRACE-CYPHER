const ZETA_DIGITS = "16449340668482264364724151666460251892189499012067984377355582293700074704032008738336289006197587053040043189623371906796287246870050077879351029463308662768317333093677626050952510068721400547968115587948903608232777619198407564558769632356367097100969489020859320080516364788783388460444451840598251452506833876314227658793929588063204472197908477340910590208378289549278263890379763583343942045159120818099593454448774587965008808894087011116347106931614618428879815486244835909183448757387428394082760287563214346010013576620982048720690400073826635603024022844629630324566097171951427721315951255679986190871931543953524106380440721421339654750580158723165839947624349142243348362904887009665059862263034109596736552811371670326911498784034357161605776676333067252736894238416640889536227595400772794748127102520498378433230017165744810302860434966884794216728433597281997793810008466560780537782885947278625931618664588292160658193859232415325806461781201884649777625984977560609384606051467685834725623197101836301479837488962159297027632358745738223006797795679319515651996612383618366168655665797003758579395038193467059393114859491596635058620858526381064548879582000789743717215693657490825080352045741139287635530947709860823922939866707500525803645340315412739072742722890227479742157521265272866790504356086447019522174348296308095407209404388845394174205278719269341962282024749751511874134727875179936647336874820752335660885793907659619607908126511591050729219558844613572641252614751578071609175156885327683293665654765588128436115113494859670092266296975220677781810295008702914015225183747431377217755317906719967001114954768292364207502705341165049051072861188854707754573575854747032957919907087156125812402558853000196898875722439717953811180793070896494335953356183275794651103546695668292833094507406208425346300827605686180238175238239659462458207920249063737872085300479379967603565543851521312093605893490413075491311959041935877531888380567912171377264570722995635142812810658216832092872867483537830128254732917028021436897618019637363184980566899586355341068647425930801883367749469866838428949777402705311753583758607474169405737637153525165870187112803861643246178480126671392369158545043444646648471950875283006191625838679257789892298444165212547711817391890576286084578861368469335293800824741929432439323626468769086749231576094206150249840056930228249239061832435185795019030056175145835716574335223282351666140476391283940576264724881002052041812033788626252366555788937763981538291415976032314805706590691944583703140205153805821921917295905553978794000789946";

const ZETA_DECIMAL_DIGITS = ZETA_DIGITS.slice(1);
const MASK64 = (1n << 64n) - 1n;
const MAGIC = [0x5a, 0x32, 0x43, 0x32]; // Z2C2
const CARRIER_MAGIC = [0x5a, 0x52, 0x57, 0x31]; // ZRW1
const APP_VERSION = '0.4.0';
const CARRIER_VERSION_V1 = 1; // v0.3 PNG compatibility
const CARRIER_VERSION_V2 = 2; // v0.4 hardened carrier
const DEFAULT_ITERATIONS_V3 = 250000;
const DEFAULT_ITERATIONS_V4 = 320000;
const TAG_BYTES = 16;
const MAX_MESSAGE_BYTES = 6000;
const DECODER_DISTANCE_LIMIT = 130;
const MAX_KDF_ITERATIONS = 1000000;
function validateIterations(value) {
  if(!Number.isSafeInteger(value)||value<1||value>MAX_KDF_ITERATIONS)throw new Error('鍵導出の反復回数が範囲外です。');
  return value;
}


const CELL_SIZE = 28;
const ROW_GAP = 4;
const MARGIN = 28;
const LINE_RADIUS = 1;
const MAX_COLS = 72;
const TEMPLATE_POINT_COUNT = CELL_SIZE * CELL_SIZE;

let generatedPngName = '';
let loadedPngImageData = null;
let templateTable = null;
let templateMaps = null;

const $ = (id) => document.getElementById(id);
const refs = {
  messageInput: $('messageInput'),
  encodePassword: $('encodePassword'),
  decodePassword: $('decodePassword'),
  plainOutput: $('plainOutput'),
  statusText: $('statusText'),
  encodeCanvas: $('encodeCanvas'),
  decodeCanvas: $('decodeCanvas'),
  encodeInfo: $('encodeInfo'),
  decodeInfo: $('decodeInfo'),
  loadPngFile: $('loadPngFile'),
  savePngBtn: $('savePngBtn'),
};

function setStatus(message, type = '') {
  refs.statusText.textContent = message;
  refs.statusText.className = type ? `status ${type}` : 'status';
}

function utf8Bytes(text) {
  return new TextEncoder().encode(text);
}

function rotl(x, k) {
  return ((x << BigInt(k)) | (x >> BigInt(64 - k))) & MASK64;
}

function read64(bytes, offset) {
  let v = 0n;
  for (let i = 0; i < 8; i++) v |= BigInt(bytes[offset + i] || 0) << BigInt(i * 8);
  return v & MASK64;
}

class Xoshiro256StarStar {
  constructor(seedBytes) {
    this.s = [read64(seedBytes, 0), read64(seedBytes, 8), read64(seedBytes, 16), read64(seedBytes, 24)];
    if (this.s.every(v => v === 0n)) this.s[0] = 0x9e3779b97f4a7c15n;
  }
  next() {
    const result = (rotl((this.s[1] * 5n) & MASK64, 7) * 9n) & MASK64;
    const t = (this.s[1] << 17n) & MASK64;
    this.s[2] ^= this.s[0];
    this.s[3] ^= this.s[1];
    this.s[1] ^= this.s[2];
    this.s[0] ^= this.s[3];
    this.s[2] ^= t;
    this.s[3] = rotl(this.s[3], 45);
    return result;
  }
}

function concatBytes(...arrays) {
  const total = arrays.reduce((n, a) => n + a.length, 0);
  const out = new Uint8Array(total);
  let p = 0;
  for (const a of arrays) { out.set(a, p); p += a.length; }
  return out;
}

function uint32Bytes(n) {
  return new Uint8Array([(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255]);
}

function readUint32(bytes, pos) {
  return ((bytes[pos] << 24) | (bytes[pos + 1] << 16) | (bytes[pos + 2] << 8) | bytes[pos + 3]) >>> 0;
}

function constantTimeEqual(a, b) {
  const len = Math.max(a.length, b.length);
  let diff = a.length ^ b.length;
  for (let i = 0; i < len; i++) diff |= (a[i] || 0) ^ (b[i] || 0);
  return diff === 0;
}

async function sha256(bytes) {
  return new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
}

async function deriveSeed(password, salt, iterations) {
  iterations=validateIterations(iterations);
  const material = await crypto.subtle.importKey('raw', utf8Bytes(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', salt, iterations, hash: 'SHA-256' }, material, 256);
  return new Uint8Array(bits);
}

async function deriveKeysV4(password, salt) {
  const material = await crypto.subtle.importKey('raw', utf8Bytes(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', salt, iterations: DEFAULT_ITERATIONS_V4, hash: 'SHA-256' }, material, 512);
  const keymat = new Uint8Array(bits);
  return {
    routeKey: keymat.slice(0, 32),
    authKey: keymat.slice(32, 64),
  };
}

async function importHmacKey(keyBytes) {
  return crypto.subtle.importKey('raw', keyBytes, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
}

async function hmacSha256(key, bytes) {
  return new Uint8Array(await crypto.subtle.sign('HMAC', key, bytes));
}

function zetaDigit(line, digit, mix) {
  const m = BigInt(ZETA_DECIMAL_DIGITS.length);
  const idx = Number((BigInt(line) * 1315423911n + BigInt(digit) * 2654435761n + (mix & 0xffffffffn)) % m);
  return ZETA_DECIMAL_DIGITS.charCodeAt(idx) - 48;
}

function zetaWindowByte(line, digit, mix) {
  let acc = Number((mix ^ BigInt(line) ^ (BigInt(digit) << 17n)) & 0xffn);
  for (let k = 0; k < 8; k++) {
    const d = zetaDigit(
      line + k * 977,
      digit + k * 37,
      mix ^ (BigInt(k + 1) * 0x9e3779b97f4a7c15n)
    );
    acc = ((acc * 17) ^ (d + k * 29)) & 255;
  }
  return acc;
}

// Legacy v0.3 stream: kept so PNGs made with v0.3 still decode.
function makeKeystreamV3(length, seedBytes) {
  const rng = new Xoshiro256StarStar(seedBytes);
  const stream = new Uint8Array(length);
  for (let i = 0; i < length; i++) {
    let b = 0;
    for (let bit = 0; bit < 8; bit++) {
      const a = rng.next();
      const c = rng.next();
      const line = 1000000 + Number(a % 900000000n);
      const digit = 1 + Number(c % BigInt(Math.min(1800, ZETA_DECIMAL_DIGITS.length - 1)));
      const invert = Number((c >> 23n) & 1n);
      const zd = zetaDigit(line, digit, a ^ c);
      const bitVal = (zd & 1) ^ invert;
      b |= bitVal << bit;
    }
    stream[i] = b;
  }
  return stream;
}

// v0.4 stream: ZETA route remains essential; HMAC only hardens route selection and mixing.
async function makeKeystreamV4(length, routeKeyBytes) {
  const key = await importHmacKey(routeKeyBytes);
  const stream = new Uint8Array(length);
  const domain = utf8Bytes('ZETATRACECYPHER:ROUTE:V4');
  let previous = new Uint8Array(32);
  let counter = 0;
  let p = 0;

  while (p < length) {
    const block = await hmacSha256(key, concatBytes(domain, uint32Bytes(counter), uint32Bytes(length), previous));
    for (let j = 0; j < block.length && p < length; j++) {
      const a = read64(block, (j * 3) % 24);
      const c = read64(block, (j * 7) % 24);
      const line = 1000000 + Number((a ^ BigInt(p) ^ BigInt(counter)) % 900000000n);
      const digitLimit = Math.max(16, Math.min(1800, ZETA_DECIMAL_DIGITS.length - 8));
      const digit = 1 + Number((c ^ (a >> 17n)) % BigInt(digitLimit));
      const zbyte = zetaWindowByte(line, digit, a ^ c ^ BigInt(p));
      const folded = Number((a >> BigInt((j % 8) * 8)) & 255n);
      stream[p++] = (zbyte ^ block[j] ^ block[(j + 11) & 31] ^ folded) & 255;
    }
    previous = block;
    counter++;
  }
  return stream;
}

function xorBytes(a, b) {
  const out = new Uint8Array(a.length);
  for (let i = 0; i < a.length; i++) out[i] = a[i] ^ b[i];
  return out;
}

function crc32(bytes) {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    crc ^= bytes[i];
    for (let j = 0; j < 8; j++) crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1));
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function buildCarrierBytes({ salt, iterations, data, carrierVersion = CARRIER_VERSION_V2 }) {
  const header = concatBytes(
    new Uint8Array(CARRIER_MAGIC),
    new Uint8Array([carrierVersion, 0]),
    uint32Bytes(iterations >>> 0),
    salt,
    uint32Bytes(data.length >>> 0),
    data
  );
  return concatBytes(header, uint32Bytes(crc32(header)));
}

function parseCarrierBytes(bytes) {
  if (bytes.length < 34) throw new Error('PNGデータが短すぎます。');
  for (let i = 0; i < 4; i++) if (bytes[i] !== CARRIER_MAGIC[i]) throw new Error('ZETA TRACE PNGではありません。');
  const version = bytes[4];
  if (version !== CARRIER_VERSION_V1 && version !== CARRIER_VERSION_V2) throw new Error('未対応のPNGバージョンです。');
  const iterations = readUint32(bytes, 6);
  if(iterations!==0)validateIterations(iterations);
  const salt = bytes.slice(10, 26);
  const dataLength = readUint32(bytes, 26);
  if(dataLength>MAX_MESSAGE_BYTES+16+TAG_BYTES)throw new Error('PNG内のデータが上限を超えています。');
  const end = 30 + dataLength;
  const crcPos = end;
  if (bytes.length < crcPos + 4) throw new Error('PNG内のデータが途中で切れています。');
  const body = bytes.slice(0, crcPos);
  const expected = readUint32(bytes, crcPos);
  const actual = crc32(body);
  if (expected !== actual) throw new Error('PNGからデータを正しく復元できません。');
  return { version, iterations, salt, data: bytes.slice(30, end), carrierLength: crcPos + 4 };
}

function zetaStageShift(stage) {
  const idx = (stage * 73 + 41) % ZETA_DECIMAL_DIGITS.length;
  return (ZETA_DECIMAL_DIGITS.charCodeAt(idx) - 48) & 3;
}

function setBitmapPixel(bitmap, x, y) {
  if (x < 0 || y < 0 || x >= CELL_SIZE || y >= CELL_SIZE) return;
  bitmap[y * CELL_SIZE + x] = 1;
}

function setThickPixel(bitmap, x, y) {
  for (let dy = -LINE_RADIUS; dy <= LINE_RADIUS; dy++) {
    for (let dx = -LINE_RADIUS; dx <= LINE_RADIUS; dx++) {
      setBitmapPixel(bitmap, x + dx, y + dy);
    }
  }
}

function drawLineToBitmap(bitmap, x0, y0, x1, y1) {
  x0 = Math.round(x0); y0 = Math.round(y0); x1 = Math.round(x1); y1 = Math.round(y1);
  let dx = Math.abs(x1 - x0);
  let sx = x0 < x1 ? 1 : -1;
  let dy = -Math.abs(y1 - y0);
  let sy = y0 < y1 ? 1 : -1;
  let err = dx + dy;
  while (true) {
    setThickPixel(bitmap, x0, y0);
    if (x0 === x1 && y0 === y1) break;
    const e2 = 2 * err;
    if (e2 >= dy) { err += dy; x0 += sx; }
    if (e2 <= dx) { err += dx; y0 += sy; }
  }
}

function makeTemplateBitmap(byte, mirrored = false) {
  // v0.2: each encrypted byte becomes a denser 8-step walk.
  // The high/low vertical bands keep decoding stable, while zeta jitter softens the repeated cell feel.
  const topBand = [6, 8, 5, 9, 7, 6, 8, 5];
  const bottomBand = [21, 18, 22, 19, 20, 22, 18, 21];
  const points = [[0, 14]];

  for (let stage = 0; stage < 8; stage++) {
    const bit = (byte >> (7 - stage)) & 1;
    const zi = (byte * 37 + stage * 113 + zetaStageShift(stage) * 19 + 17) % ZETA_DECIMAL_DIGITS.length;
    const zd = ZETA_DECIMAL_DIGITS.charCodeAt(zi) - 48;
    const jitter = (zd % 3) - 1;
    const x = 3 + stage * 3;
    const y = (bit ? bottomBand[stage] : topBand[stage]) + jitter;
    points.push([x, y]);
  }

  points.push([27, 14]);

  const bitmap = new Uint8Array(TEMPLATE_POINT_COUNT);
  for (let i = 0; i < points.length - 1; i++) {
    let [x0, y0] = points[i];
    let [x1, y1] = points[i + 1];
    if (mirrored) { x0 = CELL_SIZE - 1 - x0; x1 = CELL_SIZE - 1 - x1; }
    drawLineToBitmap(bitmap, x0, y0, x1, y1);
  }
  return bitmap;
}

function isComparableTemplatePixel(index) {
  const x = index % CELL_SIZE;
  // Row-wrap connectors touch the outer edge of a cell.
  // Keep those edge pixels visual-only so PNG reading remains stable.
  return x >= 2 && x < CELL_SIZE - 2;
}

function hashBitmap(bitmap) {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < bitmap.length; i++) {
    if (!isComparableTemplatePixel(i)) continue;
    h ^= bitmap[i];
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h.toString(16);
}

function hammingDistance(a, b) {
  let d = 0;
  for (let i = 0; i < a.length; i++) {
    if (!isComparableTemplatePixel(i)) continue;
    if (a[i] !== b[i]) d++;
  }
  return d;
}

function buildTemplates() {
  const normal = [];
  const mirrored = [];
  const normalMap = new Map();
  const mirroredMap = new Map();
  for (let byte = 0; byte < 256; byte++) {
    const nb = makeTemplateBitmap(byte, false);
    const mb = makeTemplateBitmap(byte, true);
    normal.push(nb);
    mirrored.push(mb);
    normalMap.set(hashBitmap(nb), byte);
    mirroredMap.set(hashBitmap(mb), byte);
  }
  return { normal, mirrored, normalMap, mirroredMap };
}

function ensureTemplates() {
  if (!templateTable) {
    templateTable = buildTemplates();
    templateMaps = templateTable;
  }
  return templateTable;
}

function computeLayout(byteLength) {
  const cols = Math.min(MAX_COLS, Math.max(1, Math.ceil(Math.sqrt(byteLength * 1.35))));
  const rows = Math.ceil(byteLength / cols);
  const padded = rows * cols;
  const width = MARGIN * 2 + cols * CELL_SIZE;
  const height = MARGIN * 2 + rows * CELL_SIZE + Math.max(0, rows - 1) * ROW_GAP;
  return { cols, rows, padded, width, height };
}

function whiteImageData(width, height) {
  const imageData = new ImageData(width, height);
  const d = imageData.data;
  for (let i = 0; i < d.length; i += 4) {
    d[i] = 255; d[i + 1] = 255; d[i + 2] = 255; d[i + 3] = 255;
  }
  return imageData;
}

function drawBitmapAt(imageData, bitmap, ox, oy) {
  const data = imageData.data;
  const width = imageData.width;
  for (let y = 0; y < CELL_SIZE; y++) {
    for (let x = 0; x < CELL_SIZE; x++) {
      if (!bitmap[y * CELL_SIZE + x]) continue;
      const px = ox + x;
      const py = oy + y;
      const p = (py * width + px) * 4;
      data[p] = 0; data[p + 1] = 0; data[p + 2] = 0; data[p + 3] = 255;
    }
  }
}

function drawThickLineImageData(imageData, x0, y0, x1, y1) {
  const bitmap = new Uint8Array(imageData.width * imageData.height);
  const oldCell = CELL_SIZE;
  // Simple local Bresenham directly on the full image.
  x0 = Math.round(x0); y0 = Math.round(y0); x1 = Math.round(x1); y1 = Math.round(y1);
  let dx = Math.abs(x1 - x0);
  let sx = x0 < x1 ? 1 : -1;
  let dy = -Math.abs(y1 - y0);
  let sy = y0 < y1 ? 1 : -1;
  let err = dx + dy;
  const put = (x, y) => {
    const data = imageData.data;
    for (let yy = -LINE_RADIUS; yy <= LINE_RADIUS; yy++) {
      for (let xx = -LINE_RADIUS; xx <= LINE_RADIUS; xx++) {
        const px = x + xx;
        const py = y + yy;
        if (px < 0 || py < 0 || px >= imageData.width || py >= imageData.height) continue;
        const p = (py * imageData.width + px) * 4;
        data[p] = 0; data[p + 1] = 0; data[p + 2] = 0; data[p + 3] = 255;
      }
    }
  };
  while (true) {
    put(x0, y0);
    if (x0 === x1 && y0 === y1) break;
    const e2 = 2 * err;
    if (e2 >= dy) { err += dy; x0 += sx; }
    if (e2 <= dx) { err += dx; y0 += sy; }
  }
}

function renderWalkPngToCanvas(canvas, carrierBytes) {
  const templates = ensureTemplates();
  const layout = computeLayout(carrierBytes.length);
  const padded = new Uint8Array(layout.padded);
  padded.set(carrierBytes);

  canvas.width = layout.width;
  canvas.height = layout.height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  const imageData = whiteImageData(layout.width, layout.height);

  let index = 0;
  for (let row = 0; row < layout.rows; row++) {
    const rtl = row % 2 === 1;
    for (let colInOrder = 0; colInOrder < layout.cols; colInOrder++) {
      const col = rtl ? layout.cols - 1 - colInOrder : colInOrder;
      const x = MARGIN + col * CELL_SIZE;
      const y = MARGIN + row * (CELL_SIZE + ROW_GAP);
      const byte = padded[index++];
      drawBitmapAt(imageData, rtl ? templates.mirrored[byte] : templates.normal[byte], x, y);
    }
    if (row < layout.rows - 1) {
      const edgeCol = rtl ? 0 : layout.cols - 1;
      const x = MARGIN + edgeCol * CELL_SIZE + (rtl ? 0 : CELL_SIZE - 1);
      const y0 = MARGIN + row * (CELL_SIZE + ROW_GAP) + Math.floor(CELL_SIZE / 2);
      const y1 = MARGIN + (row + 1) * (CELL_SIZE + ROW_GAP) + Math.floor(CELL_SIZE / 2);
      drawThickLineImageData(imageData, x, y0, x, y1);
    }
  }

  ctx.putImageData(imageData, 0, 0);
  return layout;
}

function luminanceAt(imageData, x, y) {
  x = Math.max(0, Math.min(imageData.width - 1, Math.floor(x)));
  y = Math.max(0, Math.min(imageData.height - 1, Math.floor(y)));
  const p = (y * imageData.width + x) * 4;
  const d = imageData.data;
  return (d[p] * 0.299 + d[p + 1] * 0.587 + d[p + 2] * 0.114);
}

function estimateThreshold(imageData) {
  const d = imageData.data;
  let min = 255;
  let max = 0;
  const step = Math.max(4, Math.floor(d.length / 16000 / 4) * 4);
  for (let p = 0; p < d.length; p += step * 4) {
    const lum = d[p] * 0.299 + d[p + 1] * 0.587 + d[p + 2] * 0.114;
    if (lum < min) min = lum;
    if (lum > max) max = lum;
  }
  // A high threshold keeps anti-aliased / recompressed dark strokes readable,
  // while still rejecting ordinary white background noise.
  return Math.max(110, Math.min(230, (min + max) / 2 + 24));
}

function extractCellBitmap(imageData, x0, y0, cellW = CELL_SIZE, cellH = CELL_SIZE, threshold = 128) {
  const bitmap = new Uint8Array(TEMPLATE_POINT_COUNT);
  for (let y = 0; y < CELL_SIZE; y++) {
    for (let x = 0; x < CELL_SIZE; x++) {
      const sx = x0 + (x + 0.5) * cellW / CELL_SIZE;
      const sy = y0 + (y + 0.5) * cellH / CELL_SIZE;
      const lum = luminanceAt(imageData, sx, sy);
      bitmap[y * CELL_SIZE + x] = lum < threshold ? 1 : 0;
    }
  }
  return bitmap;
}

function exactLayoutFromImage(width, height) {
  if (width <= MARGIN * 2 || height <= MARGIN * 2) throw new Error('PNGサイズが不正です。');
  const colsFloat = (width - MARGIN * 2) / CELL_SIZE;
  if (!Number.isInteger(colsFloat) || colsFloat < 1 || colsFloat > MAX_COLS) throw new Error('PNGレイアウトを認識できません。');
  const cols = colsFloat;
  const rowsFloat = (height - MARGIN * 2 + ROW_GAP) / (CELL_SIZE + ROW_GAP);
  if (!Number.isInteger(rowsFloat) || rowsFloat < 1) throw new Error('PNGレイアウトを認識できません。');
  const rows = rowsFloat;
  return { cols, rows, padded: cols * rows, width, height, scale: 1, scaled: false };
}

function inferLayoutsFromImage(width, height) {
  const candidates = [];
  try { candidates.push(exactLayoutFromImage(width, height)); } catch {}

  for (let cols = 1; cols <= MAX_COLS; cols++) {
    const baseWidth = MARGIN * 2 + cols * CELL_SIZE;
    const scale = width / baseWidth;
    if (!Number.isFinite(scale) || scale <= 0.15 || scale > 8) continue;
    const rowsFloat = (height / scale - (MARGIN * 2 - ROW_GAP)) / (CELL_SIZE + ROW_GAP);
    const rows = Math.round(rowsFloat);
    if (rows < 1) continue;
    const baseHeight = MARGIN * 2 + rows * CELL_SIZE + Math.max(0, rows - 1) * ROW_GAP;
    const expectedHeight = baseHeight * scale;
    const err = Math.abs(expectedHeight - height);
    const rel = err / Math.max(1, height);
    if (err <= 3 || rel <= 0.012) {
      const key = `${cols}x${rows}@${scale.toFixed(6)}`;
      if (!candidates.some(c => `${c.cols}x${c.rows}@${(c.scale || 1).toFixed(6)}` === key)) {
        candidates.push({ cols, rows, padded: cols * rows, width, height, scale, scaled: Math.abs(scale - 1) > 0.001, error: err });
      }
    }
  }

  candidates.sort((a, b) => {
    if (a.scaled !== b.scaled) return a.scaled ? 1 : -1;
    return (a.error || 0) - (b.error || 0);
  });
  if (!candidates.length) throw new Error('PNGレイアウトを認識できません。');
  return candidates;
}

function matchTemplate(bitmap, mirrored) {
  const templates = ensureTemplates();
  const h = hashBitmap(bitmap);
  const direct = mirrored ? templates.mirroredMap.get(h) : templates.normalMap.get(h);
  if (direct !== undefined) return direct;

  let bestByte = -1;
  let bestDistance = Infinity;
  const table = mirrored ? templates.mirrored : templates.normal;
  for (let byte = 0; byte < 256; byte++) {
    const d = hammingDistance(bitmap, table[byte]);
    if (d < bestDistance) { bestDistance = d; bestByte = byte; }
  }
  if (bestDistance <= DECODER_DISTANCE_LIMIT) return bestByte;
  throw new Error('PNGの線パターンを読み取れません。');
}

function carrierBytesFromLayout(imageData, layout, maxBytes = Infinity) {
  const bytes = [];
  const threshold = estimateThreshold(imageData);
  const s = layout.scale || 1;
  const cellW = CELL_SIZE * s;
  const cellH = CELL_SIZE * s;
  const gapH = ROW_GAP * s;
  const margin = MARGIN * s;
  const limit = Math.min(layout.padded, maxBytes);

  for (let row = 0; row < layout.rows; row++) {
    const rtl = row % 2 === 1;
    for (let colInOrder = 0; colInOrder < layout.cols; colInOrder++) {
      if (bytes.length >= limit) return new Uint8Array(bytes);
      const col = rtl ? layout.cols - 1 - colInOrder : colInOrder;
      const x = margin + col * cellW;
      const y = margin + row * (cellH + gapH);
      const bitmap = extractCellBitmap(imageData, x, y, cellW, cellH, threshold);
      bytes.push(matchTemplate(bitmap, rtl));
    }
  }
  return new Uint8Array(bytes);
}

function carrierBytesFromImageData(imageData) {
  const layouts = inferLayoutsFromImage(imageData.width, imageData.height);
  let lastError = null;

  for (const layout of layouts) {
    try {
      const head = carrierBytesFromLayout(imageData, layout, Math.min(34, layout.padded));
      if (head.length < 34) continue;
      for (let i = 0; i < 4; i++) if (head[i] !== CARRIER_MAGIC[i]) throw new Error('magic mismatch');
      const full = carrierBytesFromLayout(imageData, layout);
      // parseCarrierBytes verifies length and CRC. Return the full padded stream after validation.
      parseCarrierBytes(full);
      return full;
    } catch (err) {
      lastError = err;
    }
  }
  throw lastError && lastError.message && lastError.message !== 'magic mismatch'
    ? lastError
    : new Error('PNGからデータを正しく復元できません。');
}

function imageFileToImageData(file, canvas) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      URL.revokeObjectURL(url);
      canvas.width = img.naturalWidth;
      canvas.height = img.naturalHeight;
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      ctx.imageSmoothingEnabled = false;
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, 0, 0);
      resolve(ctx.getImageData(0, 0, canvas.width, canvas.height));
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('PNGを読み込めませんでした。'));
    };
    img.src = url;
  });
}

async function makeTagV4(authKeyBytes, salt, iterations, cipher) {
  const key = await importHmacKey(authKeyBytes);
  const domain = utf8Bytes('ZETATRACECYPHER:AUTH:V4');
  const full = await hmacSha256(key, concatBytes(domain, salt, uint32Bytes(iterations), uint32Bytes(cipher.length), cipher));
  return full.slice(0, TAG_BYTES);
}

function verifyPlainPayload(plain) {
  for (let i = 0; i < MAGIC.length; i++) {
    if (plain[i] !== MAGIC[i]) throw new Error('復号できません。');
  }

  const len = readUint32(plain, 4);
  if (len > plain.length - 16) throw new Error('復号できません。');
  return { digest: plain.slice(8, 16), msgBytes: plain.slice(16, 16 + len) };
}

async function decodePayloadToText(plain) {
  const { digest, msgBytes } = verifyPlainPayload(plain);
  const check = (await sha256(msgBytes)).slice(0, 8);
  if (!constantTimeEqual(digest, check)) throw new Error('復号できません。');
  return new TextDecoder('utf-8', { fatal: true }).decode(msgBytes);
}

async function createCipherFromMessage(message, password) {
  const messageBytes = utf8Bytes(message);
  if (messageBytes.length > MAX_MESSAGE_BYTES) throw new Error(`${MAX_MESSAGE_BYTES} bytes以内にしてください。`);
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const keys = await deriveKeysV4(password, salt);
  const digest = (await sha256(messageBytes)).slice(0, 8);
  const payload = concatBytes(new Uint8Array(MAGIC), uint32Bytes(messageBytes.length), digest, messageBytes);
  const stream = await makeKeystreamV4(payload.length, keys.routeKey);
  const cipher = xorBytes(payload, stream);
  const tag = await makeTagV4(keys.authKey, salt, DEFAULT_ITERATIONS_V4, cipher);
  return { salt, data: concatBytes(cipher, tag), messageBytes, iterations: DEFAULT_ITERATIONS_V4, carrierVersion: CARRIER_VERSION_V2 };
}

async function decodeCipherToMessage(data, salt, iterations, password, carrierVersion = CARRIER_VERSION_V1) {
  if (carrierVersion >= CARRIER_VERSION_V2) {
    if (data.length <= TAG_BYTES) throw new Error('復号できません。');
    const cipher = data.slice(0, data.length - TAG_BYTES);
    const tag = data.slice(data.length - TAG_BYTES);
    const keys = await deriveKeysV4(password, salt);
    const expected = await makeTagV4(keys.authKey, salt, iterations || DEFAULT_ITERATIONS_V4, cipher);
    if (!constantTimeEqual(tag, expected)) throw new Error('復号できません。');
    const stream = await makeKeystreamV4(cipher.length, keys.routeKey);
    return decodePayloadToText(xorBytes(cipher, stream));
  }

  const seed = await deriveSeed(password, salt, iterations || DEFAULT_ITERATIONS_V3);
  const stream = makeKeystreamV3(data.length, seed);
  return decodePayloadToText(xorBytes(data, stream));
}

async function encode() {
  try {
    const password = refs.encodePassword.value;
    const message = refs.messageInput.value;
    if (!message) throw new Error('文章を入力してください。');
    if (!password) throw new Error('パスワードを入力してください。');

    setStatus('PNG生成中…');
    refs.savePngBtn.disabled = true;
    ensureTemplates();

    const { salt, data, messageBytes, iterations, carrierVersion } = await createCipherFromMessage(message, password);
    const carrierBytes = buildCarrierBytes({ salt, iterations, data, carrierVersion });
    const layout = renderWalkPngToCanvas(refs.encodeCanvas, carrierBytes);
    generatedPngName = `zeta-trace-v04-${new Date().toISOString().replace(/[:.]/g, '-')}.png`;
    refs.encodeInfo.textContent = `${carrierBytes.length} bytes / ${layout.cols}×${layout.rows} cells / ${refs.encodeCanvas.width}×${refs.encodeCanvas.height}px`;
    refs.savePngBtn.disabled = false;
    setStatus(`PNGを生成しました。本文 ${messageBytes.length} bytes。`, 'ok');
  } catch (err) {
    setStatus(err.message || String(err), 'error');
  }
}

function savePng() {
  if (refs.savePngBtn.disabled) return;
  refs.encodeCanvas.toBlob((blob) => {
    if (!blob) { setStatus('PNG保存に失敗しました。', 'error'); return; }
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = generatedPngName || 'zeta-trace.png';
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(a.href);
    setStatus('PNGを保存しました。', 'ok');
  }, 'image/png');
}

async function loadPngFile(event) {
  try {
    const file = event.target.files && event.target.files[0];
    if (!file) return;
    if (file.type && !file.type.startsWith('image/')) throw new Error('画像ファイルを選択してください。');
    setStatus('PNG読み込み中…');
    loadedPngImageData = await imageFileToImageData(file, refs.decodeCanvas);
    refs.plainOutput.value = '';
    refs.decodeInfo.textContent = `${file.name} / ${loadedPngImageData.width}×${loadedPngImageData.height}px`;
    setStatus('PNGを読み込みました。', 'ok');
  } catch (err) {
    loadedPngImageData = null;
    refs.decodeInfo.textContent = '読み込み失敗';
    setStatus(err.message || String(err), 'error');
  } finally {
    event.target.value = '';
  }
}

async function decode() {
  try {
    const password = refs.decodePassword.value;
    if (!loadedPngImageData) throw new Error('PNGを読み込んでください。');
    if (!password) throw new Error('パスワードを入力してください。');
    setStatus('復号中…');
    refs.plainOutput.value = '';
    ensureTemplates();

    const bytes = carrierBytesFromImageData(loadedPngImageData);
    const carrier = parseCarrierBytes(bytes);
    const message = await decodeCipherToMessage(carrier.data, carrier.salt, carrier.iterations, password, carrier.version);
    refs.plainOutput.value = message;
    refs.decodeInfo.textContent = `復元 ${carrier.carrierLength} bytes / data ${carrier.data.length} bytes / carrier v${carrier.version}`;
    setStatus('復号しました。', 'ok');
  } catch (err) {
    refs.plainOutput.value = '';
    setStatus(err.message || String(err), 'error');
  }
}

async function copyText(text, okMessage) {
  if (!text) { setStatus('コピーする内容がありません。', 'error'); return; }
  try {
    await navigator.clipboard.writeText(text);
    setStatus(okMessage, 'ok');
  } catch {
    setStatus('コピーできませんでした。', 'error');
  }
}

function clearEncode() {
  refs.messageInput.value = '';
  refs.encodeInfo.textContent = '未生成';
  refs.savePngBtn.disabled = true;
  refs.encodeCanvas.width = 1;
  refs.encodeCanvas.height = 1;
  setStatus('クリアしました。');
}

function clearDecode() {
  loadedPngImageData = null;
  refs.decodeInfo.textContent = '未読み込み';
  refs.decodeCanvas.width = 1;
  refs.decodeCanvas.height = 1;
  refs.plainOutput.value = '';
  setStatus('クリアしました。');
}

function togglePassword(input, button) {
  const showing = input.type === 'text';
  input.type = showing ? 'password' : 'text';
  button.textContent = showing ? '表示' : '隠す';
}

async function cleanupOldServiceWorkers() {
  if (!('serviceWorker' in navigator)) return;
  try {
    const regs = await navigator.serviceWorker.getRegistrations();
    for (const reg of regs) await reg.unregister();
    if ('caches' in window) {
      const keys = await caches.keys();
      await Promise.all(keys.map(key => caches.delete(key)));
    }
  } catch {}
}

$('encodeBtn').addEventListener('click', encode);
$('decodeBtn').addEventListener('click', decode);
$('savePngBtn').addEventListener('click', savePng);
$('loadPngFile').addEventListener('change', loadPngFile);
$('copyPlainBtn').addEventListener('click', () => copyText(refs.plainOutput.value, 'コピーしました。'));
$('clearEncodeBtn').addEventListener('click', clearEncode);
$('clearDecodeBtn').addEventListener('click', clearDecode);
$('showEncodePassword').addEventListener('click', () => togglePassword(refs.encodePassword, $('showEncodePassword')));
$('showDecodePassword').addEventListener('click', () => togglePassword(refs.decodePassword, $('showDecodePassword')));

cleanupOldServiceWorkers();
