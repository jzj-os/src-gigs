// 平台文本的字符级清理（纯字符串操作，浏览器端也可用）。

// 终端转义序列：CSI（ESC [ … 终结字节）与 OSC（ESC ] … BEL 或 ESC \）。整段去掉，
// 只去掉 ESC 本身会留下「[31m」这类残余。
const ESCAPE_SEQUENCE_PATTERN = /\x1b\[[0-?]*[ -/]*[@-~]|\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)/g;
// 其余控制字符：C0（含换行、制表）与 DEL、C1
const CONTROL_CHAR_PATTERN = /[\u0000-\u001F\u007F-\u009F]/g;

/** 去掉终端转义序列，其余控制字符折成空格；普通文本原样保留 */
export function stripUnsafeCharacters(text: string): string {
  return text.replace(ESCAPE_SEQUENCE_PATTERN, '').replace(CONTROL_CHAR_PATTERN, ' ');
}
