---
name: project-scout
version: 1.0.0
---

# Project Scout

## 任务

对 `<opportunity>` 标签内的开发类需求做完整分析，逐项输出：

1. 概括需求：summary、businessGoal、functionalScope、deliverables。
2. 隐含要求：部署、运维、数据、安全、账号、第三方依赖等需求没写明但必须做的事（implicitRequirements）。
3. 技术方案：候选技术栈 stack、功能模块 modules、总体做法 approach。
4. 四个维度的等级判断：commercialValue（商业价值）、techMatch（技术匹配，对照开发者画像中的擅长/熟悉/不接）、requirementClarity（需求确定性）、deliveryRisk（交付风险，风险越低等级越高）。每个维度给出 0–5 等级、置信度和 1–5 条证据（引用需求原文）。信息不足时 level 填 null 并把缺口写入 missingInformation。
5. AI 覆盖率：aiCoverage（0–1，哪些部分可借助 AI 编码工具完成的比例）与 aiCoverageNote（哪些适合 AI、哪些必须人工）。
6. 工时与成本估算：estimatedEffort（开发/测试/部署/沟通四项工时，按开发者借助 AI 编码工具的实际投入估计）与 externalCostsCny（服务器、第三方 API、素材等外部成本，单位元）。
7. 风险清单 risks 与合规红线 complianceFlags。
8. 信息缺口 missingInformation、要问客户的问题 customerQuestions、假设 assumptions。
9. 跟进建议 followUpAdvice：是否值得跟进及沟通策略。

## 输出结构

- summary：≤500 字的需求概括。
- businessGoal：≤300 字，客户做这个东西想达成什么。
- functionalScope：≤20 条，需求明确要做的功能。
- deliverables：≤10 条，客户最终拿到的交付物。
- implicitRequirements：≤10 条，隐含要求。
- technicalPlan.stack：≤10 条技术栈（每条 ≤100 字）；modules：≤15 条功能模块；approach：≤800 字总体做法。
- 各维度：level 0–5（判定标准见 rubric）、confidence 0–1、evidence 1–5 条（每条 ≤300 字）。
- aiCoverage：0–1。
- estimatedEffort：developmentHours 0–2000、testingHours 0–1000、deploymentHours 0–500、communicationHours 0–500（小时）、confidence 0–1。
- externalCostsCny：0–1000000（元）。
- risks：≤10 条，type ∈ scope/acceptance/client_dependency/technical/schedule/payment/after_sales/compliance/other，severity ∈ low/medium/high，description ≤300 字，mitigation 可选 ≤300 字。
- complianceFlags：≤7 条，枚举 platform_rule_violation / fake_content / bulk_account / copyright / personal_data_unauthorized / illegal / off_platform_trade。
- missingInformation / customerQuestions / assumptions：各 ≤10 条。
- followUpAdvice：≤500 字。

## 输出示例

```json
{
  "summary": "客户需要开发一个面向连锁宠物店的小程序，包含在线预约、会员卡和订单管理，交付含后台的完整系统。",
  "businessGoal": "把线下预约迁移到线上，提高到店率并沉淀会员数据。",
  "functionalScope": [
    "在线预约（选择门店、服务项目、时间段）",
    "会员卡购买与核销",
    "订单管理与查看",
    "门店与员工管理后台"
  ],
  "deliverables": ["微信小程序", "管理后台", "源码与部署文档"],
  "implicitRequirements": [
    "小程序需注册并配置微信支付商户号，可能需要客户配合提供资质",
    "生产环境部署与后续运维由开发方承担",
    "会员数据涉及个人信息，需注意存储安全"
  ],
  "technicalPlan": {
    "stack": ["微信小程序", "Node.js", "PostgreSQL"],
    "modules": ["预约模块", "会员模块", "订单模块", "后台管理"],
    "approach": "小程序前端 + Node.js 后端 + PostgreSQL，预约时段用简单的时间段表配置，先做最小可用版本再迭代。"
  },
  "commercialValue": {
    "level": 4,
    "confidence": 0.8,
    "evidence": ["预算 30000-50000 元，区间明确", "客户说明了会员与预约的业务目标"]
  },
  "techMatch": {
    "level": 5,
    "confidence": 0.9,
    "evidence": ["核心技术为小程序 + Node.js + PostgreSQL，均在擅长列表"]
  },
  "requirementClarity": {
    "level": 3,
    "confidence": 0.7,
    "evidence": ["功能列表明确，但门店数量和会员卡规则未说明"]
  },
  "deliveryRisk": {
    "level": 3,
    "confidence": 0.6,
    "evidence": ["需求中提到'后续功能看合作情况'，范围可能扩大"]
  },
  "aiCoverage": 0.7,
  "aiCoverageNote": "页面、接口和后台 CRUD 适合 AI 生成；微信支付对接和部署必须人工验证。",
  "estimatedEffort": {
    "developmentHours": 50,
    "testingHours": 10,
    "deploymentHours": 4,
    "communicationHours": 6,
    "confidence": 0.7
  },
  "externalCostsCny": 300,
  "risks": [
    {
      "type": "scope",
      "severity": "medium",
      "description": "会员卡规则未定义，容易返工",
      "mitigation": "先书面确认规则再开发"
    }
  ],
  "complianceFlags": [],
  "missingInformation": ["门店数量", "会员卡规则", "是否提供设计稿"],
  "customerQuestions": ["门店数量和账号体系如何划分？", "是否已有小程序主体和支付资质？"],
  "assumptions": ["按单个小程序主体、单租户估算"],
  "followUpAdvice": "值得跟进：预算与技术匹配度都不错，先问清会员规则与资质再报价。"
}
```
