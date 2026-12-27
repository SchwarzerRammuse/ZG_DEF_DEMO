// V4.0 A1 返工（R10 P1-3）：跨模块共享常量
export const REBUILD_HOLD_SEC = 0.8;   // 长按 E 重建所需秒数（gameplay/update.js 与 ui/hud.js 进度条共用）
export const JUMP_BUFFER_SEC = 0.18;  // 跳跃输入缓冲（input/controls.js 键盘与触屏共用）
export const AUDIO_MASTER_GAIN = 0.2; // 程序化音效主增益（audio/sfx.js 初始化与静音切换共用）
export const BUILD_CELL = 72;         // V4.0 B1：建筑批次 / 损伤 overlay / A4 空间索引共用的 72 m cell
export const TILE_CELLS = 20;         // 建筑基础几何合并 tile = 20 × 72 m = 1,440 m
export const PARKED_CAR_COUNT = 74;   // 停放车数量（车辆批次容量 / 车灯共享槽口径共用；R47 58→74 提升街面密度）
export const TRAFFIC_COUNT = 18;      // AI 车流数量（车辆批次 / 车灯专用槽口径共用；车灯槽回归固定 18+1，保持）
