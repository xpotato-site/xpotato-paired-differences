const MAX_ROWS = 200;
const MAX_CHARS = 16384;
const ID = /^[A-Za-z0-9_-]{1,24}$/;
const DECIMAL = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/;
const COLUMNS = ['ID', 'A', 'B'];

export class PairInputError extends Error {
  constructor(detail, row = null, column = null) {
    const field = COLUMNS[column - 1];
    const where = row === null ? '' : `${row} 行目・${column} 列目${field ? `（${field}）` : ''}：`;
    super(where + detail);
    this.name = 'PairInputError';
    this.row = row;
    this.column = column;
  }
}

function checkId(id, seen, row) {
  if (typeof id !== 'string' || !ID.test(id)) {
    throw new PairInputError('ID は半角英数字・ハイフン・アンダースコアの 1〜24 文字で入力してください。', row, 1);
  }
  if (seen.has(id)) throw new PairInputError(`ID「${id}」は ${seen.get(id)} 行目と重複しています。`, row, 1);
  seen.set(id, row);
}

function readNumber(token, row, column) {
  if (!token) throw new PairInputError('値がありません。', row, column);
  if (token.length > 64 || !DECIMAL.test(token)) {
    throw new PairInputError('64 文字以内の半角の十進数を入力してください（指数表記可）。', row, column);
  }
  // Compare decimal orders before conversion, including at a boundary that would round to 1e9.
  const [mantissa, exponent = '0'] = token.replace(/^[+-]/, '').split(/[eE]/);
  const [integer, fraction = ''] = mantissa.split('.');
  const significant = (integer + fraction).replace(/^0+/, '');
  if (!significant) return 0;
  const order = Number(exponent) + significant.length - fraction.length - 1;
  if (order < -100 || order > 9 || (order === 9 && !/^10*$/.test(significant))) {
    throw new PairInputError('ゼロ以外の絶対値は 1e-100 以上 1e9 以下にしてください。', row, column);
  }
  return Number(token);
}

export function parsePairs(text) {
  if (typeof text !== 'string') throw new TypeError('入力には文字列が必要です。');
  if (text.length > MAX_CHARS) throw new PairInputError('入力全体を 16,384 文字以内にしてください。');
  const lines = text.split(/\r\n|[\r\n]/);
  let first = 0;
  let end = lines.length;
  while (first < end && !lines[first].trim()) first++;
  while (end > first && !lines[end - 1].trim()) end--;
  if (first === end) throw new PairInputError('ID, A, B の順に 1 ペア以上入力してください。');
  const seen = new Map();
  const rows = [];
  for (let i = first; i < end; i++) {
    const row = i + 1;
    if (rows.length === MAX_ROWS) throw new PairInputError('ペア数は 200 までです。', row, 1);
    if (!lines[i].trim()) throw new PairInputError('途中に空行があります。', row, 1);
    const [id, aText, bText, extra] = lines[i].split(/[,\t]/).map(field => field.trim());
    checkId(id, seen, row);
    const a = readNumber(aText, row, 2);
    const b = readNumber(bText, row, 3);
    if (extra !== undefined) throw new PairInputError('余分な列があります。1 行は ID, A, B の 3 列です。', row, 4);
    rows.push({ id, a, b });
  }
  return rows;
}

// Lanczos approximation with g = 7. All arguments here are at least 1/2.
const LANCZOS = [676.5203681218851, -1259.1392167224028, 771.3234287776531,
  -176.61502916214059, 12.507343278686905, -0.13857109526572012,
  9.984369578019572e-6, 1.5056327351493116e-7];

function logGamma(z) {
  let sum = 0.9999999999998099;
  for (let i = 0; i < LANCZOS.length; i++) sum += LANCZOS[i] / (z + i);
  const t = z + 6.5;
  return 0.5 * Math.log(2 * Math.PI) + (z - 0.5) * Math.log(t) - t + Math.log(sum);
}

function nonzero(x) {
  return Math.abs(x) < 1e-300 ? (x < 0 ? -1e-300 : 1e-300) : x;
}

function betaFraction(a, b, x) {
  let c = 1;
  let d = 1 / nonzero(1 - (a + b) * x / (a + 1));
  let h = d;
  for (let m = 1; m <= 256; m++) {
    const k = 2 * m;
    const even = m * (b - m) * x / ((a + k - 1) * (a + k));
    d = 1 / nonzero(1 + even * d);
    c = nonzero(1 + even / c);
    h *= d * c;
    const odd = -(a + m) * (a + b + m) * x / ((a + k) * (a + k + 1));
    d = 1 / nonzero(1 + odd * d);
    c = nonzero(1 + odd / c);
    const step = d * c;
    h *= step;
    if (Math.abs(step - 1) <= 4 * Number.EPSILON) return h;
  }
  throw new RangeError('ベータ連分数が収束しませんでした。');
}

function regularizedBeta(x, a, b, logBeta) {
  if (x === 0 || x === 1) return x;
  const front = Math.exp(a * Math.log(x) + b * Math.log1p(-x) - logBeta);
  if (x < (a + 1) / (a + b + 2)) return front * betaFraction(a, b, x) / a;
  return 1 - front * betaFraction(b, a, 1 - x) / b;
}

export function studentTQuantile(probability, df) {
  if (!Number.isInteger(df) || df < 1 || df >= MAX_ROWS) throw new RangeError('自由度は 1〜199 の整数です。');
  if (!Number.isFinite(probability) || probability < 1e-12 || probability > 1 - 1e-12) {
    throw new RangeError('対応する累積確率は 1e-12 から 1−1e-12 までです。');
  }
  if (probability === 0.5) return 0;
  const a = df / 2;
  const logBeta = logGamma(a) + logGamma(0.5) - logGamma(a + 0.5);
  const tail = Math.min(probability, 1 - probability);
  const central = Math.abs(probability - 0.5);
  function belowQuantile(t) {
    const square = t * t;
    if (central < 0.25) {
      return 0.5 * regularizedBeta(square / (df + square), 0.5, a, logBeta) < central;
    }
    return 0.5 * regularizedBeta(df / (df + square), a, 0.5, logBeta) > tail;
  }
  let low = 0;
  let high = 1;
  while (belowQuantile(high)) high *= 2;
  for (let i = 0; i < 100; i++) {
    const mid = low + (high - low) / 2;
    if (mid === low || mid === high) break;
    if (belowQuantile(mid)) low = mid;
    else high = mid;
  }
  const t = low + (high - low) / 2;
  return probability < 0.5 ? -t : t;
}

function compensatedSum(values) {
  let sum = 0;
  let correction = 0;
  for (const value of values) {
    const next = sum + value;
    correction += Math.abs(sum) >= Math.abs(value) ? (sum - next) + value : (value - next) + sum;
    sum = next;
  }
  return sum + correction;
}

function validMeasurement(value) {
  const magnitude = Math.abs(value);
  return Number.isFinite(value) && (value === 0 || (magnitude >= 1e-100 && magnitude <= 1e9));
}

export function pairedSummary(rows, { direction = 'ab', confidence = 0.95 } = {}) {
  if (!Array.isArray(rows) || rows.length < 1 || rows.length > MAX_ROWS) throw new RangeError('1〜200 ペアが必要です。');
  if (direction !== 'ab' && direction !== 'ba') throw new RangeError('差の向きは ab または ba です。');
  if (![0.9, 0.95, 0.99].includes(confidence)) throw new RangeError('信頼水準は 90%、95%、99% のいずれかです。');
  const seen = new Map();
  const differences = rows.map(({ id, a, b }, i) => {
    checkId(id, seen, i + 1);
    if (!validMeasurement(a)) throw new PairInputError('A の値が範囲外です。', i + 1, 2);
    if (!validMeasurement(b)) throw new PairInputError('B の値が範囲外です。', i + 1, 3);
    return direction === 'ab' ? a - b : b - a;
  });
  const n = differences.length;
  const df = n - 1;
  const first = differences[0];
  const result = { direction, confidence, n, df, differences, mean: first, sd: null, se: null,
    critical: null, margin: null, ci: null, status: 'single' };
  if (n === 1) return result;
  const min = Math.min(...differences);
  const max = Math.max(...differences);
  if (min === max) return { ...result, sd: 0, se: 0, status: 'constant' };

  // Close values share a large offset. Remove it before centering to retain sub-ULP mean offsets.
  // For widely separated values, sum the original differences to preserve cancellation residuals.
  const close = max - min <= Math.max(Math.abs(min), Math.abs(max)) / 2;
  const values = close ? differences.map(d => d - first) : differences;
  const center = compensatedSum(values) / n;
  const mean = close ? first + center : center;
  const sd = Math.hypot(...values.map(d => d - center)) / Math.sqrt(df);
  const se = sd / Math.sqrt(n);
  const critical = studentTQuantile((1 + confidence) / 2, df);
  const margin = critical * se;
  return { ...result, mean, sd, se, critical, margin, ci: { lower: mean - margin, upper: mean + margin }, status: 'ok' };
}
