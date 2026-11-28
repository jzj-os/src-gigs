# 分类示例

以下示例供分类时对照参考。输入格式同用户提示词，输出为 JSON。示例中的"需求"对应用户提示词中 `<opportunity>` 内的文本。

## 示例 1（development）

需求：开发一个企业官网，含产品展示、新闻发布后台，交付源码。
输出：
{"category": "development", "confidence": 0.95, "reason": "交付物是官网源码与后台系统，属于程序开发。"}

## 示例 2（development）

需求：现有 Python 数据处理脚本，需要开发一个 Web 管理界面和 API 供内部使用，要求交付可部署的代码。
输出：
{"category": "development", "confidence": 0.9, "reason": "要求交付 Web 管理界面、API 与可部署代码，交付物是程序。"}

## 示例 3（development，边界情况）

需求：把 300 份 PDF 里的表格批量提取成 Excel，客户说"写个程序就行，最好会 Python"。
说明：客户最终要的交付物是整理好的 Excel 数据，程序只是手段，属于 automation。
输出：
{"category": "automation", "confidence": 0.7, "reason": "客户要的是提取后的 Excel 数据而非程序本身，程序只是处理手段，属于 automation，置信度较低。"}

## 示例 4（automation）

需求：每天从各平台后台导出订单数据并整理成汇总报表，长期合作，按月结算。
输出：
{"category": "automation", "confidence": 0.9, "reason": "交付物是每日汇总报表这一处理结果，按月长期重复，属于 automation。"}

## 示例 5（automation）

需求：批量翻译 200 篇商品文案并做本地化润色，一周内交付。
输出：
{"category": "automation", "confidence": 0.85, "reason": "交付物是翻译后的文案，属于批量处理结果，属于 automation。"}

## 示例 6（automation）

需求：给 5000 条电商评论打情绪标签（正面/负面/中性），整理成表格。
输出：
{"category": "automation", "confidence": 0.9, "reason": "交付物是打完标签的数据表格，属于批量标注结果，属于 automation。"}

## 示例 7（other）

需求：为公司设计一套新logo和VI手册，需要源文件。
输出：
{"category": "other", "confidence": 0.9, "reason": "交付物是设计源文件，既非程序也非数据处理结果，属于 other。"}

## 示例 8（other）

需求：周末展会现场协助接待，需要到场地，两天。
输出：
{"category": "other", "confidence": 0.95, "reason": "线下人工接待，无法远程借助程序或 AI 完成，属于 other。"}
