/** 自动更新所处阶段。 */
export type UpdatePhase =
  | "disabled"
  | "idle"
  | "checking"
  | "available"
  | "not-available"
  | "downloading"
  | "downloaded"
  | "error";

/** 主进程推给界面、或界面主动读取的当前更新快照。 */
export type UpdateState = {
  phase: UpdatePhase;
  currentVersion: string;
  availableVersion?: string;
  releaseDate?: string;
  releaseNotes?: string;
  /** 下载进度百分比（0–100 的整数）。 */
  progress?: number;
  /** 最近一次完成检查的 ISO 时间。 */
  checkedAt?: string;
  /** 错误提示或未启用原因。 */
  message?: string;
};
