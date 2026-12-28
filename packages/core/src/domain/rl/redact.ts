import { toSafeRlUrl, type RlSite } from '@os/shared';

// 10-rl-monitor.md「数据边界」：原站链接只保留站内地址（协议 + 主机 + 端口 + 路径），
// 其余置空（调用方回退到列表页入口）。入库与出库（导出、查询）都经过这里：
// 即使数据库或快照文件被写入外站链接、带凭据或带令牌的链接，也不会原样输出给调用方。
export function safeRlUrl(site: RlSite, url: string | null): string | null {
  return url === null ? null : toSafeRlUrl(site, url);
}
