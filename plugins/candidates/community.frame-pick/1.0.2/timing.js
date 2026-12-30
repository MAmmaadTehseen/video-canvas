// 仅打包面板需要的时间规则。与 web/src/utils/canvas/frame.ts 的暂存和步进规则对齐。
export const MAX_STAGED_FRAMES = 9;
const MIN_INTERVAL_SECONDS = 0.015;

/** 与 web/src/utils/canvas/trim.ts 的 thumbTimes 对齐，分段中点精确到百分之一秒。 */
export function thumbTimes(duration, count) {
  if (!(duration > 0) || count <= 0) return [];
  const span = duration / count;
  return Array.from({ length: count }, (_, i) => Math.round((i + 0.5) * span * 100) / 100);
}

/** 满额优先于近邻判断。恰好相差 15 毫秒的两个时刻可以并存。 */
export function canStageFrame(staged, time) {
  if (staged.length >= MAX_STAGED_FRAMES) return { ok: false, reason: "limit" };
  for (const item of staged) {
    if (Math.abs(time - item.time) < MIN_INTERVAL_SECONDS)
      return { ok: false, reason: "duplicate" };
  }
  return { ok: true };
}

/** 常规步长为 1/30 秒，按住 Shift 改为一秒。 */
export function stepFrameTime(time, direction, big, duration) {
  const delta = big ? direction : direction / 30;
  return Math.max(0, Math.min(duration, time + delta));
}
