import { useState } from 'react';
import { AutomationAnalysisSchema, ProjectAnalysisSchema } from '@os/shared';

import type { LatestAnalysisDTO } from '../../../api/opportunities';

// 08-web.md §3.3 左栏 6：风险与待确认。风险表、合规标记（红色）、缺失信息、
// 客户澄清问题（复制按钮 + 全部复制）
export function RisksSection({ latest }: { latest: LatestAnalysisDTO | null }): React.JSX.Element {
  if (latest === null) return <p className="text-neutral-500">暂无风险分析。</p>;
  const data = parseResult(latest);
  if (data === null) return <p className="text-neutral-500">风险数据无法解析。</p>;

  return (
    <div className="space-y-3">
      {data.risks.length > 0 && (
        <table className="w-full border text-xs">
          <thead>
            <tr className="bg-neutral-50 text-left">
              <th className="border px-2 py-1">类型</th>
              <th className="border px-2 py-1">严重度</th>
              <th className="border px-2 py-1">描述</th>
              <th className="border px-2 py-1">应对</th>
            </tr>
          </thead>
          <tbody>
            {data.risks.map((risk) => (
              <tr key={risk.description}>
                <td className="border px-2 py-1">{RISK_TYPE_LABELS[risk.type] ?? risk.type}</td>
                <td
                  className={`border px-2 py-1 ${risk.severity === 'high' ? 'font-semibold text-red-600' : ''}`}
                >
                  {RISK_SEVERITY_LABELS[risk.severity] ?? risk.severity}
                </td>
                <td className="border px-2 py-1">{risk.description}</td>
                <td className="border px-2 py-1">{risk.mitigation ?? '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {data.complianceFlags.length > 0 && (
        <ul className="space-y-1">
          {data.complianceFlags.map((flag) => (
            <li key={flag} className="rounded bg-red-100 px-2 py-1 text-xs text-red-700">
              合规标记：{COMPLIANCE_LABELS[flag] ?? flag}
            </li>
          ))}
        </ul>
      )}
      {data.missingInformation.length > 0 && (
        <div>
          <h4 className="mb-1 text-xs font-semibold text-neutral-500">缺失信息</h4>
          <ul className="list-disc pl-5 text-xs">
            {data.missingInformation.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        </div>
      )}
      {data.customerQuestions.length > 0 && <QuestionList questions={data.customerQuestions} />}
    </div>
  );
}

const RISK_TYPE_LABELS: Record<string, string> = {
  scope: '范围',
  acceptance: '验收',
  client_dependency: '客户依赖',
  technical: '技术',
  schedule: '排期',
  payment: '付款',
  after_sales: '售后',
  compliance: '合规',
  other: '其他',
};

const RISK_SEVERITY_LABELS: Record<string, string> = {
  low: '低',
  medium: '中',
  high: '高',
};

const COMPLIANCE_LABELS: Record<string, string> = {
  platform_rule_violation: '违反平台规则',
  fake_content: '虚假内容',
  bulk_account: '批量账号',
  copyright: '版权风险',
  personal_data_unauthorized: '未授权个人信息',
  illegal: '违法违规',
  off_platform_trade: '绕开平台交易',
};

function parseResult(latest: LatestAnalysisDTO): {
  risks: { type: string; severity: string; description: string; mitigation?: string }[];
  complianceFlags: readonly string[];
  missingInformation: readonly string[];
  customerQuestions: readonly string[];
} | null {
  if (latest.analysis.type === 'development') {
    const parsed = ProjectAnalysisSchema.safeParse(latest.analysis.result);
    return parsed.success ? parsed.data : null;
  }
  const parsed = AutomationAnalysisSchema.safeParse(latest.analysis.result);
  return parsed.success ? parsed.data : null;
}

function QuestionList({ questions }: { questions: readonly string[] }): React.JSX.Element {
  const [copied, setCopied] = useState<string | null>(null);
  const copy = (text: string, key: string): void => {
    void navigator.clipboard.writeText(text).then(() => {
      setCopied(key);
      setTimeout(() => setCopied(null), 1500);
    });
  };
  return (
    <div>
      <div className="mb-1 flex items-center justify-between">
        <h4 className="text-xs font-semibold text-neutral-500">待客户澄清</h4>
        <button
          type="button"
          onClick={() =>
            copy(questions.map((question, index) => `${index + 1}. ${question}`).join('\n'), 'all')
          }
          className="text-xs text-blue-600 underline"
        >
          全部复制
        </button>
      </div>
      <ul className="space-y-1">
        {questions.map((question, index) => (
          <li
            key={question}
            className="flex items-start justify-between gap-2 rounded bg-neutral-50 px-2 py-1 text-xs"
          >
            <span>
              {index + 1}. {question}
            </span>
            <button
              type="button"
              onClick={() => copy(question, String(index))}
              className="shrink-0 text-blue-600 underline"
            >
              {copied === String(index) ? '已复制' : '复制'}
            </button>
          </li>
        ))}
      </ul>
      {copied === 'all' && <p className="mt-1 text-xs text-green-600">已复制全部问题</p>}
    </div>
  );
}
