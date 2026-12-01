import { parsePairs, pairedSummary } from './model.mjs';

const byId = id => document.getElementById(id);
const editor = byId('pairs');
const example = editor.defaultValue;
const plot = byId('difference-plot');
const svgNS = 'http://www.w3.org/2000/svg';
let current = null;
let plottedWidth = 0;

function display(value, precision = 7) {
  if (value === 0) return '0';
  const rounded = Number(value.toPrecision(precision));
  return Math.abs(rounded) < 1e-4 || Math.abs(rounded) >= 1e8 ? rounded.toExponential() : String(rounded);
}

function metric(id, value, exact = false) {
  const element = byId(id);
  if (value == null) {
    element.textContent = '—';
    element.removeAttribute('data-value');
  } else {
    element.textContent = exact ? String(value) : display(value);
    element.dataset.value = String(value);
  }
}

function svgNode(tag, attrs = {}, text = null) {
  const node = document.createElementNS(svgNS, tag);
  for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, String(value));
  if (text !== null) node.textContent = text;
  return node;
}

function drawPlot() {
  if (!current) return;
  const { rows, summary, label } = current;
  const { differences, ci, mean } = summary;
  const width = Math.max(200, Math.floor(plot.getBoundingClientRect().width) || 320);
  plottedWidth = width;
  let left = Math.min(0, ...differences, mean, ci?.lower ?? mean);
  let right = Math.max(0, ...differences, mean, ci?.upper ?? mean);
  if (left === right) { left = -1; right = 1; }
  const x = value => 16 + (value - left) / (right - left) * (width - 32);
  const radius = rows.length > 60 ? 2.7 : 4;
  const pitch = 2 * radius + 2;
  const groups = new Map();
  differences.forEach((d, i) => {
    const group = groups.get(d);
    if (group) group.count++;
    else groups.set(d, { first: i, count: 1 });
  });

  const lanes = [];
  const countDescriptions = [];
  differences.forEach((d, i) => {
    const { first, count } = groups.get(d);
    const badge = count > 6 ? `×${count}` : '';
    if (badge && i !== first) return;

    const cx = x(d);
    const textWidth = badge.length * 8;
    const shortSide = radius + (badge ? 4 : 0);
    const longSide = shortSide + (badge ? textWidth + 4 : 0);
    const faceLeft = cx + longSide > width - 2;
    const start = cx - (faceLeft ? longSide : shortSide);
    const end = cx + (faceLeft ? shortSide : longSide);
    const textX = faceLeft ? start + 4 : cx + shortSide;
    let lane = lanes.find(occupied => occupied.every(mark => mark.end + 2 <= start || end + 2 <= mark.start));
    if (!lane) { lane = []; lanes.push(lane); }
    lane.push({ d, i, cx, start, end, badge, count, textX, textWidth });
    if (badge) countDescriptions.push(`差 ${d} は ${count} ペア`);
  });

  const points = document.createDocumentFragment();
  let stackHeight = 0;
  for (const lane of lanes) {
    const lanePitch = lane.some(mark => mark.badge) ? 20 : pitch;
    const cy = 12 + stackHeight + (lanePitch - pitch) / 2;
    stackHeight += lanePitch;
    for (const { d, i, cx, start, end, badge, count, textX, textWidth } of lane) {
      const dot = svgNode('circle', { cx, cy, r: radius, class: 'observation', 'data-difference': d });
      if (badge) {
        const description = `${label} = ${d}：${count} ペア`;
        const group = svgNode('g', { 'aria-label': description });
        dot.setAttribute('data-count', count);
        group.append(svgNode('title', {}, description),
          svgNode('rect', { x: start, y: cy - 9, width: end - start, height: 18, rx: 9, fill: 'var(--bt-tint)' }),
          dot, svgNode('text', { x: textX, y: cy + 4, textLength: textWidth, lengthAdjust: 'spacingAndGlyphs' }, badge));
        points.append(group);
      } else {
        const description = `${rows[i].id}：${label} = ${d}`;
        dot.setAttribute('data-id', rows[i].id);
        dot.setAttribute('aria-label', description);
        dot.append(svgNode('title', {}, description));
        points.append(dot);
      }
    }
  }
  const y = 26 + stackHeight;
  const axisY = y + 26;
  plot.setAttribute('viewBox', `0 0 ${width} ${axisY + 23}`);
  const dotKey = byId('chart').querySelector('.legend .dot');
  dotKey.nextSibling.textContent = countDescriptions.length ? 'ペアの差（×は同じ差のペア数）' : '各ペア';
  const pointDescription = countDescriptions.length
    ? `全 ${rows.length} ペア。数字のない点は 1 ペア、× の数字は同じ差のペア数です。${countDescriptions.join('、')}。`
    : `${rows.length} 個の点が各ペア、`;
  const drawing = document.createDocumentFragment();
  drawing.append(svgNode('title', { id: 'plot-title' }, `${label} の差の分布`),
    svgNode('desc', { id: 'plot-desc' }, `右ほど値が大きく、破線は差 0 です。${pointDescription}白抜きの丸が平均差 ${mean} を示します。${ci ? `横線は信頼区間 ${ci.lower} から ${ci.upper} です。` : '信頼区間は算出していません。'}各ペアの数値は図の下の表で確認できます。`));
  function line(x1, y1, x2, y2, attrs) {
    drawing.append(svgNode('line', { x1, y1, x2, y2, ...attrs }));
  }
  line(x(0), 3, x(0), y + 8, { class: 'zero-line', 'data-zero': 0, 'aria-label': '差が 0 の位置' });
  drawing.append(points);
  if (ci) {
    line(x(ci.lower), y, x(ci.upper), y, { class: 'ci-line', 'data-ci': '', 'aria-label': '平均差の信頼区間' });
    for (const end of [ci.lower, ci.upper]) line(x(end), y - 5, x(end), y + 5, { class: 'ci-line' });
  }
  drawing.append(svgNode('circle', { cx: x(mean), cy: y, r: 5, class: 'mean-point', 'data-mean': mean, 'aria-label': `平均差 ${mean}` }));
  drawing.append(svgNode('text', { x: x(0), y: y + 21, 'text-anchor': 'middle' }, '0'));
  line(x(left), axisY, x(right), axisY, { class: 'axis' });
  for (const [value, anchor] of [[left, 'start'], [right, 'end']]) {
    line(x(value), axisY - 3, x(value), axisY + 3, { class: 'axis' });
    if (value !== 0) drawing.append(svgNode('text', { x: x(value), y: axisY + 17, 'text-anchor': anchor }, display(value, 4)));
  }
  plot.replaceChildren(drawing);
}

function renderList(rows, differences) {
  const body = document.createDocumentFragment();
  rows.forEach(({ id }, i) => {
    const tr = document.createElement('tr');
    const name = document.createElement('th');
    name.scope = 'row';
    name.textContent = id;
    const cell = document.createElement('td');
    cell.textContent = String(differences[i]);
    tr.append(name, cell);
    body.append(tr);
  });
  byId('difference-rows').replaceChildren(body);
}

function interpretation(s, label) {
  if (s.status === 'single') return '1 ペアでは差のばらつきを推定できないため、信頼区間は算出できません。';
  if (s.status === 'constant') return '観測した差がすべて同じで、標本標準偏差は 0 です。推定に使えるばらつきがないため、ここでは信頼区間を示しません。';
  let text;
  if (s.ci.lower <= 0 && s.ci.upper >= 0) {
    text = `${label} の区間は 0 を含みます。この結果だけで、差がないことや同等性は示せません。`;
  } else {
    text = `${label} の区間は全体が 0 より${s.ci.lower > 0 ? '大きい' : '小さい'}側にあります。`;
  }
  if (s.ci.lower === s.mean || s.ci.upper === s.mean) {
    text += ` 数値の精度により端点が平均差に重なります。計算上の半幅は ${display(s.margin)} です。`;
  }
  return text;
}

function update(message = '') {
  const direction = byId('direction-ba').checked ? 'ba' : 'ab';
  const label = direction === 'ab' ? 'A−B' : 'B−A';
  const confidence = Number(byId('confidence').value);
  const level = `${Math.round(100 * confidence)}%`;
  byId('headline-direction').textContent = label;
  byId('result-direction').textContent = label;
  byId('difference-heading').textContent = `差（${label}）`;
  byId('ci-level').textContent = level;
  byId('coverage').textContent = `同じ抽出の仕組みと手順で区間を繰り返し作ると、その約 ${level} が固定された母平均差を含みます。今回の区間に母平均差が入る確率を表すものではありません。`;
  let rows, summary;
  try {
    rows = parsePairs(editor.value);
    summary = pairedSummary(rows, { direction, confidence });
  } catch (error) {
    current = null;
    for (const id of ['pair-count', 'mean-difference', 'ci-lower', 'ci-upper', 'sd', 'se', 'df']) metric(id, null);
    byId('ci-status').textContent = '入力を修正すると、平均差と信頼区間を表示します。';
    plot.replaceChildren();
    byId('difference-rows').replaceChildren();
    byId('chart').hidden = byId('pair-list').hidden = true;
    editor.setAttribute('aria-invalid', 'true');
    byId('status').textContent = error.message;
    return;
  }
  current = { rows, summary, label };
  editor.setAttribute('aria-invalid', 'false');
  byId('status').textContent = message;
  const s = summary;
  const exact = s.ci && (display(s.ci.lower) === display(s.mean) || display(s.ci.upper) === display(s.mean));
  metric('pair-count', s.n);
  metric('mean-difference', s.mean, exact);
  metric('ci-lower', s.ci?.lower, exact);
  metric('ci-upper', s.ci?.upper, exact);
  metric('sd', s.sd);
  metric('se', s.se);
  metric('df', s.df);
  byId('ci-status').textContent = interpretation(s, label);
  byId('chart').hidden = byId('pair-list').hidden = false;
  renderList(rows, s.differences);
  drawPlot();
}

editor.addEventListener('input', () => update());
for (const id of ['direction-ab', 'direction-ba', 'confidence']) byId(id).addEventListener('change', () => update());
byId('reset-example').addEventListener('click', () => {
  editor.value = example;
  byId('direction-ab').checked = true;
  byId('confidence').value = '0.95';
  update('合成例と初期設定に戻しました。');
});
window.addEventListener('resize', () => {
  if (current && Math.floor(plot.getBoundingClientRect().width) !== plottedWidth) drawPlot();
});
update();
