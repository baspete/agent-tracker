import { WIDTH, HEIGHT } from './framebuffer.js';
import { CELL_WIDTH } from './font5x7.js';
import { drawBigNumber } from './bigdigits.js';
import { drawTinyText, tinyTextWidth, TINY_HEIGHT } from './font3x5.js';

// Layout (relative to the content origin, which moves for pixel shift):
//   left panel   x 0..47   large busy count, "BUSY" label
//   gap          x 48..54
//   right panel  x 55..253 header, bar chart, minutes-ago labels at the bottom
// The right panel is 199px: 40 columns of a 4px bar + 1px gap, minus the
// last gap, so the default 40 bars fit evenly and end flush with the header.
export const MARGIN = 1; // room for the +/-1px burn-in shift
const CONTENT_W = WIDTH - 2 * MARGIN; // 254
export const CHART_W = 40 * 5 - 1; // 199
export const CHART_X = CONTENT_W - CHART_W; // 55
export const LEFT_W = CHART_X - 7; // 48: left panel width
const LEFT_CX = LEFT_W / 2; // 24
const CONTENT_H = HEIGHT - 2 * MARGIN; // 62
export const CHART_TOP = 10;
export const AXIS_LABEL_Y = CONTENT_H - TINY_HEIGHT; // 57: tiny x-axis labels
export const CHART_BASE = AXIS_LABEL_Y - 3; // 54: lowest bar row; baseline below it
const CHART_H = CHART_BASE - CHART_TOP + 1; // 45

// Grey levels (0..15) before the panel's master contrast is applied. Nothing
// uses full 15: the numbers were too glaring at that level.
export const LEVEL = Object.freeze({
  count: 10,
  text: 10,
  label: 6,
  muted: 5,
  baseline: 2,
  axisLabel: 5,
  onlineLine: 3,
  bar: 8,
  newestBar: 11,
});

// Small, slow cycle of offsets; each step moves at most one pixel.
export const SHIFT_SEQUENCE = [
  [0, 0], [1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1], [0, -1], [1, -1],
];

export function pixelShift(nowMs, minutes) {
  if (!minutes) return [0, 0];
  const step = Math.floor(nowMs / (minutes * 60_000));
  return SHIFT_SEQUENCE[step % SHIFT_SEQUENCE.length];
}

const textWidth = (s) => s.length * CELL_WIDTH - 1;
const HEADER_GAP = 5; // px between a header number and its word

const countWidth = (num, word) => textWidth(num) + HEADER_GAP + textWidth(word);

// "<num> <word>" with the number at text level and the word at label level.
function drawCount(fb, x, y, num, word) {
  fb.drawText(x, y, num, 1, LEVEL.text);
  fb.drawText(x + textWidth(num) + HEADER_GAP, y, word, 1, LEVEL.label);
}

function errorLabel(err) {
  if (err.kind === 'auth') return 'AUTH ERROR';
  if (err.kind === 'network' || err.kind === 'timeout') return 'NET ERROR';
  return 'API ERROR';
}

export function formatAge(ms) {
  const s = Math.max(0, Math.floor(ms / 1000));
  if (s < 60) return `${s}s ago`;
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  return `${Math.floor(s / 3600)}h ago`;
}

export function chartScale(state, config) {
  return Math.max(
    1,
    config.scaleMax ?? 0,
    state.status?.total ?? 0,
    ...state.history
  );
}

// Bar positions across the chart width: uniform bars, the first starting at
// x=0 and the last ending at CHART_W - 1. The width counts a trailing gap
// (CHART_W + 1), so 40 samples give exact 5px steps (4px bar, 1px gap); other
// SAMPLES values spread any leftover pixels over the gaps. Returns the bar
// width and each bar's x offset.
export function barLayout(samples) {
  const barW = Math.max(1, Math.floor((CHART_W + 1) / samples) - 1);
  const span = CHART_W - barW;
  const xs = Array.from({ length: samples }, (_, i) =>
    samples === 1 ? span : Math.round((i * span) / (samples - 1))
  );
  return { barW, xs };
}

export function renderFrame(fb, state, config, { now = Date.now() } = {}) {
  fb.clear();
  const [dx, dy] = pixelShift(now, config.pixelShiftMinutes);
  const ox = MARGIN + dx;
  const oy = MARGIN + dy;
  const status = state.status ?? null;

  // Left: large busy count.
  drawBigNumber(fb, ox + LEFT_CX, oy + 1, status ? String(status.busy) : '--', {
    maxWidth: LEFT_W - 2,
    level: LEVEL.count,
  });
  fb.drawText(ox + LEFT_CX - Math.floor(textWidth('BUSY') / 2), oy + 53, 'BUSY', 1, LEVEL.label);

  // Right header.
  const X = ox + CHART_X;
  const right = ox + CONTENT_W;
  if (state.lastError) {
    fb.drawText(X, oy, errorLabel(state.lastError), 1, LEVEL.text);
    if (state.lastSuccessAt != null) {
      const age = formatAge(now - state.lastSuccessAt);
      fb.drawText(right - textWidth(age), oy, age, 1, LEVEL.muted);
    }
  } else {
    // Busy is the large count on the left, so the header shows online (left),
    // idle (centred in the gap) and queued jobs (right): number bright, word
    // dim. Queued is "--" if its request failed.
    const online = status ? String(status.online) : '--';
    const idle = status ? String(status.online - status.busy) : '--';
    const queued = status?.queued != null ? String(status.queued) : '--';
    const queuedX = right - countWidth(queued, 'QUEUED');
    const gapLeft = X + countWidth(online, 'ONLINE');
    const idleX = Math.round((gapLeft + queuedX - countWidth(idle, 'IDLE')) / 2);
    drawCount(fb, X, oy, online, 'ONLINE');
    drawCount(fb, idleX, oy, idle, 'IDLE');
    drawCount(fb, queuedX, oy, queued, 'QUEUED');
  }

  // Bar chart, newest on the right, spanning the full header width.
  const scale = chartScale(state, config);
  const samples = config.samples;
  const { barW, xs } = barLayout(samples);
  const base = oy + CHART_BASE;
  const history = state.history;
  // Dashed online-count line first, so a bar that reaches it covers it.
  if (status) {
    const lineH = Math.round((status.online / scale) * CHART_H);
    const y = base - lineH + 1;
    for (let x = X; x < X + CHART_W; x += 4) {
      fb.fillRect(x, y, 2, 1, LEVEL.onlineLine);
    }
  }
  for (let slot = 0; slot < samples; slot++) {
    const x = X + xs[slot];
    const slotEnd = X + (slot + 1 < samples ? xs[slot + 1] : CHART_W);
    const hi = history.length - samples + slot;
    // A failed poll (null) leaves an empty slot with a gap in the baseline,
    // so it reads differently from a busy count of zero.
    if (hi >= 0 && history[hi] === null) continue;
    fb.fillRect(x, base + 1, slotEnd - x, 1, LEVEL.baseline);
    if (hi < 0) continue;
    const h = Math.min(
      CHART_H,
      Math.max(0, Math.round((history[hi] / scale) * CHART_H))
    );
    if (h > 0) {
      const level = hi === history.length - 1 ? LEVEL.newestBar : LEVEL.bar;
      fb.fillRect(x, base - h + 1, barW, h, level);
    }
  }

  // Minutes-ago labels: full span flush left, half centred, 0 flush right
  // (under the newest bar).
  const spanMin = (samples * config.pollIntervalSeconds) / 60;
  const fmt = (m) => String(Math.round(m));
  const labelY = oy + AXIS_LABEL_Y;
  const mid = fmt(spanMin / 2);
  const midX = X + Math.round((CHART_W - 1) / 2);
  drawTinyText(fb, X, labelY, fmt(spanMin), LEVEL.axisLabel);
  drawTinyText(fb, midX - Math.floor(tinyTextWidth(mid) / 2), labelY, mid, LEVEL.axisLabel);
  drawTinyText(fb, X + CHART_W - tinyTextWidth('0'), labelY, '0', LEVEL.axisLabel);
}

// Master brightness (SSD1322 master contrast, 0..15) for this moment.
export function brightnessFor(state, config, now) {
  let level = config.brightness ?? 15;
  if (isNight(now, config.nightStartHour, config.nightEndHour)) {
    level = Math.min(level, config.nightBrightness);
  }
  if (isStale(state, config, now)) {
    level = Math.max(1, Math.round(level * 0.35));
  }
  return level;
}

export function isNight(now, start, end) {
  if (start == null || end == null || start === end) return false;
  const hour = new Date(now).getHours();
  return start < end ? hour >= start && hour < end : hour >= start || hour < end;
}

// Stale once the last good poll is older than three poll intervals.
export function isStale(state, config, now) {
  if (state.lastSuccessAt == null) return state.lastError != null;
  return now - state.lastSuccessAt > 3 * config.pollIntervalSeconds * 1000;
}
