// 10-rl-monitor.md「部署与跨机边界」：快照文件的默认位置。
// 采集机（macOS）每批结束原子替换 ~/Library/Application Support/RLMonitor/latest.json；
// 其他系统（如 mini）按 XDG 放在 ~/.local/share/rl-monitor/latest.json。
// 环境变量 RL_MONITOR_SNAPSHOT 可覆盖，用于跨机部署时指向同步来的脱敏副本。

export interface RlSnapshotPathEnv {
  readonly platform: string;
  readonly homedir: string;
  readonly xdgDataHome?: string | undefined;
}

const MACOS_DIRECTORY = 'Library/Application Support/RLMonitor';
const XDG_DIRECTORY = 'rl-monitor';
const SNAPSHOT_FILENAME = 'latest.json';

export function defaultRlSnapshotPath(env: RlSnapshotPathEnv): string {
  if (env.platform === 'darwin') {
    return `${env.homedir}/${MACOS_DIRECTORY}/${SNAPSHOT_FILENAME}`;
  }
  const dataHome =
    env.xdgDataHome === undefined || env.xdgDataHome === ''
      ? `${env.homedir}/.local/share`
      : env.xdgDataHome;
  return `${dataHome}/${XDG_DIRECTORY}/${SNAPSHOT_FILENAME}`;
}
