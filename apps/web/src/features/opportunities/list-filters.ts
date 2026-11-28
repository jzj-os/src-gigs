import {
  AnalysisStatusSchema,
  CategorySchema,
  OpportunitySortSchema,
  OpportunityStatusSchema,
  RecommendationSchema,
  type AnalysisStatus,
  type Category,
  type OpportunitySort,
  type OpportunityStatus,
  type Recommendation,
} from '@os/shared';

// 08-web.md §3.2：列表筛选状态，与 URL query 双向同步。
// 枚举值用 shared 的 zod schema 校验，非法值直接忽略。
export interface OpportunityFilters {
  readonly q: string;
  readonly source: readonly string[];
  readonly category: readonly Category[];
  readonly status: readonly OpportunityStatus[];
  readonly analysisStatus: readonly AnalysisStatus[];
  readonly recommendation: readonly Recommendation[];
  readonly scoreMin: number | null;
  // API 只有 includeExcluded 一个参数，同时控制重复与已排除的显示
  readonly includeExcluded: boolean;
  readonly sort: OpportunitySort;
  readonly page: number;
  readonly pageSize: number;
}

export const DEFAULT_PAGE_SIZE = 20;

export const DEFAULT_FILTERS: OpportunityFilters = {
  q: '',
  source: [],
  category: [],
  status: ['new', 'following', 'watching'],
  analysisStatus: [],
  recommendation: [],
  scoreMin: null,
  includeExcluded: false,
  sort: 'priority',
  page: 1,
  pageSize: DEFAULT_PAGE_SIZE,
};

function enumValues<S extends { options: readonly unknown[] }>(schema: S): string[] {
  return (schema.options as readonly string[]).slice();
}

function parseEnumArray<T extends string>(
  params: URLSearchParams,
  key: string,
  allowed: readonly T[],
): T[] {
  const values = params.getAll(key);
  return values.filter((value): value is T => (allowed as readonly string[]).includes(value));
}

function parsePositiveInt(value: string | null): number | null {
  if (value === null || value === '') return null;
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : null;
}

const STATUS_VALUES = enumValues(OpportunityStatusSchema) as OpportunityStatus[];
const CATEGORY_VALUES = enumValues(CategorySchema) as Category[];
const ANALYSIS_STATUS_VALUES = enumValues(AnalysisStatusSchema) as AnalysisStatus[];
const RECOMMENDATION_VALUES = enumValues(RecommendationSchema) as Recommendation[];
const SORT_VALUES = enumValues(OpportunitySortSchema) as OpportunitySort[];

export function parseFilters(params: URLSearchParams): OpportunityFilters {
  const q = params.get('q') ?? '';
  const scoreMinRaw = parsePositiveInt(params.get('scoreMin'));
  const page = parsePositiveInt(params.get('page')) ?? DEFAULT_FILTERS.page;
  const pageSize = parsePositiveInt(params.get('pageSize')) ?? DEFAULT_FILTERS.pageSize;
  const status = parseEnumArray(params, 'status', STATUS_VALUES);
  const sortRaw = params.get('sort');
  return {
    q,
    source: params.getAll('source').filter((value) => value !== ''),
    category: parseEnumArray(params, 'category', CATEGORY_VALUES),
    status: status.length > 0 ? status : DEFAULT_FILTERS.status,
    analysisStatus: parseEnumArray(params, 'analysisStatus', ANALYSIS_STATUS_VALUES),
    recommendation: parseEnumArray(params, 'recommendation', RECOMMENDATION_VALUES),
    scoreMin: scoreMinRaw,
    includeExcluded: params.get('includeExcluded') === 'true',
    sort:
      sortRaw !== null && (SORT_VALUES as string[]).includes(sortRaw)
        ? (sortRaw as OpportunitySort)
        : DEFAULT_FILTERS.sort,
    page,
    pageSize: [20, 50, 100].includes(pageSize) ? pageSize : DEFAULT_PAGE_SIZE,
  };
}

export function filtersToSearchParams(filters: OpportunityFilters): URLSearchParams {
  const params = new URLSearchParams();
  if (filters.q !== '') params.set('q', filters.q);
  for (const key of ['source', 'category', 'analysisStatus', 'recommendation'] as const) {
    for (const value of filters[key]) {
      params.append(key, value);
    }
  }
  // status 等于默认值时不写入（URL 保持干净）
  const statusIsDefault =
    filters.status.length === DEFAULT_FILTERS.status.length &&
    filters.status.every((value) => DEFAULT_FILTERS.status.includes(value));
  if (!statusIsDefault) {
    for (const value of filters.status) {
      params.append('status', value);
    }
  }
  if (filters.scoreMin !== null) params.set('scoreMin', String(filters.scoreMin));
  if (filters.includeExcluded) params.set('includeExcluded', 'true');
  if (filters.sort !== DEFAULT_FILTERS.sort) params.set('sort', filters.sort);
  if (filters.page !== 1) params.set('page', String(filters.page));
  if (filters.pageSize !== DEFAULT_FILTERS.pageSize)
    params.set('pageSize', String(filters.pageSize));
  return params;
}

/** 发给 API 的查询对象（source 等空数组不传，与 ListOpportunitiesQuery 对齐） */
export function toApiQuery(filters: OpportunityFilters): Record<string, unknown> {
  return {
    q: filters.q !== '' ? filters.q : undefined,
    source: filters.source.length > 0 ? filters.source : undefined,
    category: filters.category.length > 0 ? filters.category : undefined,
    status: filters.status.length > 0 ? filters.status : undefined,
    analysisStatus: filters.analysisStatus.length > 0 ? filters.analysisStatus : undefined,
    recommendation: filters.recommendation.length > 0 ? filters.recommendation : undefined,
    scoreMin: filters.scoreMin ?? undefined,
    includeExcluded: filters.includeExcluded,
    sort: filters.sort,
    page: filters.page,
    pageSize: filters.pageSize,
  };
}
