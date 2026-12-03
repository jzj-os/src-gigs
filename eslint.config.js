import tseslint from 'typescript-eslint';

export default tseslint.config(
  {
    ignores: [
      '**/dist/**',
      '**/coverage/**',
      '**/node_modules/**',
      'packages/core/src/generated/**',
      // Agent worktree 与本地辅助文件不参与 lint
      '.claude/**',
      // 运行时数据（含真实浏览器 profile），不参与 lint
      'data/**',
    ],
  },
  ...tseslint.configs.recommended,
  {
    rules: {
      '@typescript-eslint/no-explicit-any': 'error',
      '@typescript-eslint/no-non-null-assertion': 'error',
      '@typescript-eslint/consistent-type-imports': 'error',
    },
  },
  {
    // 01-architecture.md §1：server 不 import @os/collectors，也不调用 LLM
    files: ['apps/server/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['@os/collectors', '@os/collectors/*'],
              message: 'server 不允许依赖采集包（01-architecture.md §1）',
            },
          ],
        },
      ],
    },
  },
);
