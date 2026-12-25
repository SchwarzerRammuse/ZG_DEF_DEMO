// V4.0 A1 返工（R10 P1-3）：跨模块共享常量
export const REBUILD_HOLD_SEC = 0.8;   // 长按 E 重建所需秒数（gameplay/update.js 与 ui/hud.js 进度条共用）
export const JUMP_BUFFER_SEC = 0.18;  // 跳跃输入缓冲（input/controls.js 键盘与触屏共用）
export const AUDIO_MASTER_GAIN = 0.2; // 程序化音效主增益（audio/sfx.js 初始化与静音切换共用）
