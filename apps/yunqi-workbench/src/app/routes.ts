import { matchPath } from 'react-router-dom';
import { parseYearParam } from '../lib/year-validator';
import type { NavSegmentViewModel } from '../components/design/SegmentedNav';
import { birthPage, prepareAssessment } from './session-pages';

export const navigationItems = [
  { label: '当下运气', to: '/yunqi/current', end: true },
  { label: '先天对照', to: '/yunqi/birth', end: true, onIntent: birthPage.preload },
  { label: '体质量表', to: '/yunqi/constitution', end: true, onIntent: prepareAssessment },
] as const satisfies readonly NavSegmentViewModel[];

export type PanelRouteViewModel = {
  readonly id: string;
  readonly title: string;
} & (
  | { readonly kind: 'segment' }
  | { readonly kind: 'drilldown'; readonly subtitle: string; readonly backTo: string; readonly backState?: { readonly annualStep?: number } }
);

const drilldownRoutes = [
  { id: 'classics', path: '/yunqi/current/classics', title: '原文与释义', subtitle: '全年与当下阶段 · 文献阅读', backTo: '/yunqi/current' },
  { id: 'birth-classics', path: '/yunqi/birth/classics', title: '原文与释义', subtitle: '先天 · 出生阶段', backTo: '/yunqi/birth' },
  { id: 'annual', path: '/yunqi/year/:year?', title: '年度详情', subtitle: '指定运气年 · 教学参考', backTo: '/yunqi/current' },
  { id: 'calculate', path: '/yunqi/calculate', title: '指定时点', subtitle: '提交后分析', backTo: '/yunqi/current' },
  { id: 'inquiry', path: '/yunqi/inquiry', title: '问诊规划', subtitle: '只读规划 · 尚未上线', backTo: '/yunqi/current' },
] as const;

export function annualStepFrom(state: unknown): number | undefined {
  if (!state || typeof state !== 'object' || !('annualStep' in state)) return;
  const index = state.annualStep;
  return typeof index === 'number' && Number.isInteger(index) && index >= 1 && index <= 6 ? index : undefined;
}

export function getPanelRoute(pathname: string, state?: unknown): PanelRouteViewModel {
  const segment = navigationItems.find((item) => matchPath(item.to, pathname));
  if (segment) return { id: segment.to, kind: 'segment', title: segment.label };
  // The root redirect belongs to the current area, so it does not steal initial focus.
  if (pathname === '/') return { id: '/yunqi/current', kind: 'segment', title: '当下运气' };
  const drilldown = drilldownRoutes.find((item) => matchPath(item.path, pathname));
  if (drilldown) {
    if (drilldown.id === 'calculate' && state && typeof state === 'object' && 'fromAnnualYear' in state && typeof state.fromAnnualYear === 'number') {
      const origin = parseYearParam(String(state.fromAnnualYear));
      if (origin.ok) return { ...drilldown, kind: 'drilldown', backTo: `/yunqi/year/${origin.year}`, backState: { annualStep: annualStepFrom(state) } };
    }
    return { ...drilldown, kind: 'drilldown' };
  }
  return { id: 'not-found', kind: 'drilldown', title: '页面未找到', subtitle: '此地址不在已批准的功能范围', backTo: '/yunqi/current' };
}
