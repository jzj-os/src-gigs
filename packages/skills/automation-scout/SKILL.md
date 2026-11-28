---
name: automation-scout
version: 1.0.0
---

# Automation Scout

## 任务

对 `<opportunity>` 标签内的自动化兼职类需求做完整分析，逐项输出：

1. 概括需求：summary。
2. 拆解工作流：把工作拆成步骤，每步标注 automatable（full/partial/manual）与 method（script/rpa/llm/agent/human），即 workflow。
3. 输入输出与验收：inputRequirements（做这单需要客户提供什么）、outputRequirements（交付什么）、acceptanceCriteria（客户如何算验收通过）。
4. 工具链与人工检查点：toolchain（拟使用的程序/AI 工具）、humanCheckpoints（哪些环节必须人工把关）。
5. 五个维度的等级判断：feasibility（自动化可行性）、repeatability（重复执行价值）、humanIntervention（人工介入成本，人工介入越少等级越高）、complianceRisk（合规与交付风险，风险越低等级越高）、productizationPotential（产品化潜力，不计入总分）。信息不足时 level 填 null 并写入 missingInformation。
6. 覆盖率与投入估算：automationCoverage（0–1，可自动化的工作量占比）、effort（setupHours 一次性搭建工时、runs 预计执行次数、humanHoursPerRun 每次人工投入、aiCostPerRunCny 每次模型/工具费用）与 externalCostsCny。
7. 风险清单 risks 与合规红线 complianceFlags。
8. 信息缺口 missingInformation、要问客户的问题 customerQuestions、假设 assumptions。
9. 跟进建议 followUpAdvice。

## 输出结构

- summary：≤500 字的需求概括。
- workflow：1–20 步，每步 step ≤200 字，automatable ∈ full/partial/manual，method ∈ script/rpa/llm/agent/human。
- inputRequirements / outputRequirements / acceptanceCriteria：各 ≤10 条。
- toolchain：≤10 条（每条 ≤100 字）。
- humanCheckpoints：≤10 条。
- 各维度：level 0–5（判定标准见 rubric）、confidence 0–1、evidence 1–5 条（每条 ≤300 字）。
- automationCoverage：0–1。
- effort：setupHours 0–500、runs 1–100000（整数）、humanHoursPerRun 0–100、aiCostPerRunCny 0–10000、confidence 0–1。
- externalCostsCny：0–1000000（元）。
- risks：≤10 条，type ∈ scope/acceptance/client_dependency/technical/schedule/payment/after_sales/compliance/other，severity ∈ low/medium/high，description ≤300 字，mitigation 可选 ≤300 字。
- complianceFlags：≤7 条，枚举 platform_rule_violation / fake_content / bulk_account / copyright / personal_data_unauthorized / illegal / off_platform_trade。
- missingInformation / customerQuestions / assumptions：各 ≤10 条。
- followUpAdvice：≤500 字。

## 输出示例

```json
{
  "summary": "客户需要每天把三个电商平台的订单导出并整理成统一格式的日报表，长期按月合作。",
  "workflow": [
    { "step": "从各平台后台导出订单 CSV", "automatable": "partial", "method": "rpa" },
    { "step": "字段映射、去重与汇总", "automatable": "full", "method": "script" },
    { "step": "生成日报表并核对总数", "automatable": "full", "method": "script" },
    { "step": "发送报表给客户并说明异常", "automatable": "partial", "method": "human" }
  ],
  "inputRequirements": ["各平台后台账号与导出权限", "报表格式样例"],
  "outputRequirements": ["每日统一格式的订单汇总报表"],
  "acceptanceCriteria": ["报表订单数与各平台后台一致", "每天固定时间前送达"],
  "toolchain": ["Python + pandas", "Playwright"],
  "humanCheckpoints": ["发送前抽查异常订单", "平台改版时人工维护脚本"],
  "feasibility": {
    "level": 4,
    "confidence": 0.8,
    "evidence": ["导出和汇总步骤规则明确", "平台后台导出可能需要人工登录"]
  },
  "repeatability": {
    "level": 5,
    "confidence": 0.9,
    "evidence": ["每天执行一次，长期按月合作"]
  },
  "humanIntervention": {
    "level": 4,
    "confidence": 0.7,
    "evidence": ["登录和异常处理需人工介入，其余自动"]
  },
  "complianceRisk": {
    "level": 4,
    "confidence": 0.7,
    "evidence": ["用客户自己的账号导出自己店铺的订单，无违规采集"]
  },
  "productizationPotential": {
    "level": 3,
    "confidence": 0.5,
    "evidence": ["多店铺场景可复用，但平台对接需逐家适配"]
  },
  "automationCoverage": 0.8,
  "effort": {
    "setupHours": 8,
    "runs": 60,
    "humanHoursPerRun": 0.1,
    "aiCostPerRunCny": 0.5,
    "confidence": 0.6
  },
  "externalCostsCny": 50,
  "risks": [
    {
      "type": "technical",
      "severity": "medium",
      "description": "平台后台改版会导致脚本失效",
      "mitigation": "加监控告警，改版时人工修复"
    }
  ],
  "complianceFlags": [],
  "missingInformation": ["平台后台是否支持开放 API", "报表截止时间要求"],
  "customerQuestions": ["是否可以提供开放 API 或只能后台导出？", "每日报表的截止时间点？"],
  "assumptions": ["按每日一次执行、合作 2 个月估算 runs"],
  "followUpAdvice": "值得跟进：流程重复性高，先确认导出方式再报价。"
}
```
