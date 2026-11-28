---
name: classify
version: 1.0.0
---

# Classify

## 任务

阅读 `<opportunity>` 标签内的需求，判断它属于哪一类：

- development：需要交付软件代码或系统（网站、小程序、后台、API、Agent、脚本工具等），交付物是"程序"。
- automation：交付物是"处理结果"（整理后的数据、报表、文案、翻译、标注结果等），可以借助程序或 AI 批量完成。
- other：设计、硬件、线下、人工客服等两类都不是的需求。
- 同时符合两类时，按"客户最终要的交付物"判断。

## 输出结构

- category：development / automation / other 三选一。
- confidence：0–1，判断把握。说明不足时给低置信度。
- reason：≤300 字，引用需求原文说明判断依据。

## 输出示例

```json
{
  "category": "development",
  "confidence": 0.9,
  "reason": "需求要求开发微信小程序及配套后台系统，交付物是程序，属于 development。"
}
```
