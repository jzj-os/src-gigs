// 03-domain.md §3.4：contentHash = sha256(title | description | budgetText | deadlineAt)
import { sha256 } from './fingerprint';

export interface ContentHashInput {
  readonly title: string;
  readonly description: string;
  readonly budgetText?: string | null;
  readonly deadlineAt?: Date | null;
}

export function contentHash(input: ContentHashInput): string {
  const parts = [
    input.title,
    input.description,
    input.budgetText ?? '',
    input.deadlineAt === null || input.deadlineAt === undefined
      ? ''
      : input.deadlineAt.toISOString(),
  ];
  return sha256(parts.join('|'));
}
