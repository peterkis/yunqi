import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState, type ReactNode } from 'react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import type { SetNotchFrame } from '../../lib/notch-geometry';
import { ThemeProvider } from '../../providers/ThemeProvider';
import type { PanelSummaryViewModel } from '../../features/yunqi/presentation/panel-summary';
import { PanelShell } from './PanelShell';
import { PanelSummary } from './PanelSummary';
import { PanelView } from './PanelView';

function LocationProbe() {
  const { pathname, search, hash } = useLocation();
  return <output aria-label="测试地址">{pathname}{search}{hash}</output>;
}

function renderShell(route = '/yunqi/current', children: ReactNode = <h2>页面内容</h2>, actions?: ReactNode) {
  return render(<MemoryRouter initialEntries={[route]}>
    <ThemeProvider><PanelShell actions={actions}>{children}</PanelShell></ThemeProvider>
    <LocationProbe />
  </MemoryRouter>);
}

const snapshot: PanelSummaryViewModel = {
  year: 2026, ganzhi: '丙午', annual: '水运太过', yearElement: 'water', yearProgress: 0.29,
  sitian: '少阴君火', sitianElement: 'fire', zaiquan: '阳明燥金', zaiquanElement: 'metal',
  stage: '五之气', guestQi: '少阳相火', guestElement: 'fire',
  relation: { label: '相生 · 相得', badgeLabel: '相得', tone: 'favorable', explanation: '主气生客气，保留方向并说明相得。' },
};

describe('PanelShell', () => {
  it('offers only the desktop host a bottom height grip with pointer and keyboard controls', async () => {
    const resize = vi.fn(async (_step?: -1 | 1) => {});
    const user = userEvent.setup();
    const view = render(<MemoryRouter><ThemeProvider><PanelShell onResizeHeight={resize}>内容</PanelShell></ThemeProvider></MemoryRouter>);
    const grip = screen.getByRole('button', { name: '调整窗口高度' });
    await user.pointer([{ keys: '[MouseLeft>]', target: grip }, { keys: '[/MouseLeft]' }]);
    grip.focus();
    await user.keyboard('{ArrowUp}{ArrowDown}');
    expect(resize.mock.calls).toEqual([[], [-1], [1]]);
    view.unmount();
    renderShell();
    expect(screen.queryByRole('button', { name: '调整窗口高度' })).toBeNull();
  });
  it.each([
    ['/', '当下运气'], ['/yunqi/current', '当下运气'],
    ['/yunqi/birth', '先天对照'], ['/yunqi/constitution', '体质量表'],
  ])('provides a branded panel and exactly three segments on %s', (route, label) => {
    renderShell(route);
    const banner = screen.getByRole('banner');
    expect(banner).toHaveTextContent('运气通');
    expect(banner).toHaveTextContent('测试版 · 待接入HIS');
    expect(banner).not.toHaveTextContent(/姓名|年龄|TCM YunQi Lab/);
    const nav = screen.getByRole('navigation', { name: '工作台导航' });
    expect(within(nav).getAllByRole('link').map((link) => link.textContent)).toEqual(['当下运气', '先天对照', '体质量表']);
    expect(nav.querySelectorAll('[aria-current="page"]')).toHaveLength(route === '/' ? 0 : 1);
    if (route !== '/') expect(within(nav).getByRole('link', { name: label })).toHaveAttribute('aria-current', 'page');
    expect(screen.getByRole('main', { name: label })).toHaveAttribute('tabindex', '0');
    expect(screen.getByRole('link', { name: '跳至主要内容' })).toHaveAttribute('href', '#workbench-content');
    const footer = screen.getByRole('contentinfo');
    expect(footer.querySelector('.panel-shell__credit')).toHaveTextContent('中医科 × 信息管理部');
    expect(within(footer).getByText('联合研发')).toBeVisible();
    expect(within(footer).getByText('© 2026-2027')).toBeVisible();
    expect(document.title).toBe(`${label} · 运气通`);
  });

  it.each([
    ['/yunqi/year', '年度详情'], ['/yunqi/year/2026', '年度详情'],
    ['/yunqi/year/abc', '年度详情'], ['/yunqi/calculate', '指定时点'],
    ['/yunqi/inquiry', '问诊规划'], ['/unknown', '页面未找到'],
    ['/yunqi/inquiry/patient', '页面未找到'],
  ])('shows deterministic drill-down navigation even on a direct visit to %s', async (route, title) => {
    const user = userEvent.setup();
    renderShell(route);
    expect(screen.queryByRole('navigation', { name: '工作台导航' })).not.toBeInTheDocument();
    expect(screen.getByRole('banner')).toHaveTextContent('运气通');
    const drilldown = screen.getByRole('region', { name: '页面导航' });
    expect(within(drilldown).getByRole('heading', { name: title })).toBeInTheDocument();
    expect(document.title).toBe(`${title} · 运气通`);
    expect(screen.getByRole('main', { name: title })).toHaveAttribute('tabindex', '0');
    await user.click(within(drilldown).getByRole('button', { name: '返回' }));
    expect(screen.getByLabelText('测试地址')).toHaveTextContent('/yunqi/current');
    expect(screen.getByRole('main')).toHaveFocus();
    expect(screen.getByRole('link', { name: '当下运气' })).toHaveAttribute('aria-current', 'page');
  });

  it('moves focus and resets only the content scroll when switching segments; the skip link also focuses content', async () => {
    const user = userEvent.setup();
    renderShell();
    const main = screen.getByRole('main');
    const anchor = document.querySelector('.panel-back-to-top');
    expect(anchor).toBeInTheDocument();
    main.scrollTop = 200;
    await user.click(screen.getByRole('link', { name: '先天对照' }));
    expect(document.querySelector('.panel-back-to-top')).toBe(anchor);
    expect(main).toHaveFocus();
    expect(main).toHaveAccessibleName('先天对照');
    expect(main.scrollTop).toBe(0);
    expect(screen.getByRole('link', { name: '当下运气' })).not.toHaveAttribute('aria-current');
    await user.click(screen.getByRole('link', { name: '体质量表' }));
    expect(main).toHaveFocus();
    expect(main).toHaveAccessibleName('体质量表');
    await user.click(screen.getByRole('link', { name: '跳至主要内容' }));
    expect(main).toHaveFocus();
  });

  it('keeps the existing accessible theme labels and toggles both directions', async () => {
    const user = userEvent.setup();
    const { container } = renderShell();
    const dark = screen.getByRole('button', { name: '切换至深色主题' });
    expect(dark.querySelector('svg.lucide-moon')).not.toBeNull();
    await user.click(dark);
    expect(container.querySelector('.theme-root')).toHaveAttribute('data-theme', 'dark');
    const light = screen.getByRole('button', { name: '切换至浅色主题' });
    expect(light.querySelector('svg.lucide-sun')).not.toBeNull();
    await user.click(light);
    expect(container.querySelector('.theme-root')).toHaveAttribute('data-theme', 'light');
  });

  it('collapses to a keyboard button, retains the view and scroll, and restores trigger focus without persisting state', async () => {
    const user = userEvent.setup();
    const storage = vi.spyOn(Storage.prototype, 'setItem');
    const view = renderShell('/yunqi/birth?mode=local', <>
      <PanelSummary viewModel={snapshot} />
      <input aria-label="本地草稿" defaultValue="会话内容" />
    </>);
    const main = screen.getByRole('main');
    main.scrollTop = 200;
    const collapse = screen.getByRole('button', { name: '收起为贴顶刘海' });
    collapse.focus();
    await user.keyboard('{Enter}');
    const glance = screen.getByRole('button', { name: /^速览运气通/ });
    expect(glance.closest('.panel-viewport')).toHaveClass('panel-viewport--collapsed');
    expect(glance).toHaveFocus();
    expect(glance).toHaveAttribute('aria-expanded', 'false');
    expect(glance).toHaveAccessibleName(/^速览运气通.*丙午.*五之气.*相得/);
    expect(glance).toHaveAccessibleDescription(expect.stringContaining(snapshot.annual));
    expect(glance).not.toHaveAccessibleName(/司天|在泉|客气|相生/);
    const compact = glance.querySelector('.yqt-notch__compact')!;
    const ring = compact.querySelector('.yqt-notch__progress-ring')!;
    expect(ring).toHaveAttribute('aria-hidden', 'true');
    expect(ring).toHaveTextContent(/^$/);
    expect(ring.nextElementSibling).toHaveTextContent('丙午 · 五之气');
    expect(compact).not.toHaveTextContent(snapshot.annual);
    expect(compact.querySelector('.yqt-notch__arc')).toHaveAttribute('stroke-dasharray', '29 100');
    expect(compact.querySelector('.yqt-notch__dot')).toHaveAttribute('data-element', 'fire');
    expect(compact.querySelector('.yqt-notch__badge')).toHaveAttribute('data-tone', 'favorable');
    await user.keyboard(' ');
    const expand = screen.getByRole('button', { name: /^展开运气通/ });
    expect(expand).toBe(glance);
    expect(expand).toHaveFocus();
    expect(expand).toHaveAccessibleName(/^展开运气通.*丙午.*水运太过.*少阴君火.*阳明燥金.*五之气.*少阳相火.*相生/);
    expect(expand).not.toHaveAccessibleName(/丙午.*丙午|速览运气通/);
    const preview = expand.querySelector('.yqt-notch__preview')!;
    expect(preview.querySelector('.yqt-notch__progress-ring')?.nextElementSibling).toHaveTextContent('丙午 · 2026 年度运气');
    const hint = preview.querySelector('.yqt-notch__header .yqt-notch__hint')!;
    expect(hint).toHaveTextContent(/^展开$/);
    expect(hint.querySelector('svg')).toHaveAttribute('aria-hidden', 'true');
    expect(preview.querySelector('.yqt-notch__badge')).toHaveTextContent(snapshot.relation!.label);
    expect(preview.querySelector('.yqt-notch__badge .yqt-notch__separator')).toHaveAttribute('aria-hidden', 'true');
    expect(Array.from(preview.querySelectorAll<HTMLElement>('.yqt-notch__qi .yqt-notch__dot'),
      dot => dot.dataset.element)).toEqual(['fire', 'metal']);
    expect(preview.querySelector('.yqt-notch__footer')).toHaveTextContent('客气少阳相火');
    expect(expand).toHaveAccessibleDescription(expect.stringContaining('运气年度进度29%'));
    expect(expand.closest('.yqt-notch')).toHaveAttribute('data-state', 'preview');
    expect(expand).toHaveAccessibleDescription(expect.stringContaining(snapshot.relation!.explanation));
    expect(expand.closest('.yqt-notch')).toHaveTextContent(snapshot.annual);
    expect(screen.queryByRole('main')).not.toBeInTheDocument();
    expect(screen.getByLabelText('测试地址')).toHaveTextContent('/yunqi/birth?mode=local');
    expect(storage).not.toHaveBeenCalled();
    await user.keyboard(' ');
    expect(collapse.closest('.panel-viewport')).not.toHaveClass('panel-viewport--collapsed');
    expect(collapse).toHaveFocus();
    expect(screen.getByLabelText('本地草稿')).toHaveValue('会话内容');
    expect(main.scrollTop).toBe(200);
    await user.click(collapse);
    await user.keyboard('{Enter}{Escape}');
    expect(screen.getByRole('button', { name: /^速览运气通/ })).toHaveFocus();
    await user.keyboard('{Enter}{Enter}');
    expect(collapse).toHaveFocus();
    // A fresh page instance starts expanded, irrespective of the last local state.
    await user.click(collapse);
    view.unmount();
    renderShell('/yunqi/birth');
    expect(screen.getByRole('main')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^展开运气通/ })).not.toBeInTheDocument();
    storage.mockRestore();
  });

  it('releases edited/unmounted snapshots and shows an empty preview without adding data', async () => {
    const user = userEvent.setup();
    function Result() {
      const [visible, setVisible] = useState(true);
      const [updated, setUpdated] = useState(false);
      return <>
        {visible && <PanelSummary viewModel={updated ? {
          year: 2027, ganzhi: '丁未', annual: '年度新摘要', yearElement: 'wood',
          sitian: '太阴湿土', sitianElement: 'earth', zaiquan: '太阳寒水', zaiquanElement: 'water',
        } : snapshot} />}
        <button onClick={() => setUpdated(true)}>更新摘要</button>
        <button onClick={() => setVisible(false)}>编辑输入</button>
      </>;
    }
    renderShell('/yunqi/current', <Result />, <button>可选操作</button>);
    expect(screen.getByRole('button', { name: '可选操作' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: '更新摘要' }));
    await user.click(screen.getByRole('button', { name: '收起为贴顶刘海' }));
    await user.keyboard('{Enter}');
    const annual = screen.getByRole('button', { name: /^展开运气通/ });
    expect(annual).toHaveAccessibleDescription(expect.stringContaining('丁未，年度新摘要'));
    expect(annual).not.toHaveAccessibleDescription(expect.stringContaining('进度'));
    expect(annual.querySelector('.yqt-notch__compact-title')).toHaveTextContent('丁未 · 年度新摘要');
    expect(annual.querySelector('.yqt-notch__track')).toHaveAttribute('data-static');
    expect(annual.querySelector('.yqt-notch__arc, .yqt-notch__footer')).toBeNull();
    expect(screen.getByRole('button', { name: /^展开运气通/ })).not.toHaveAccessibleDescription(expect.stringContaining('五之气'));
    await user.click(screen.getByRole('button', { name: /^展开运气通/ }));
    await user.click(screen.getByRole('button', { name: '编辑输入' }));
    await user.click(screen.getByRole('button', { name: '收起为贴顶刘海' }));
    await user.keyboard('{Enter}');
    const empty = screen.getByRole('button', { name: /^展开运气通/ });
    expect(empty).toHaveAccessibleName(/^展开运气通.*本视图暂无运气摘要/);
    expect(empty).not.toHaveAccessibleName(/教学参考/);
    expect(empty).toHaveAccessibleDescription('本视图暂无运气摘要');
    expect(empty.closest('.yqt-notch')!.querySelector('.yqt-notch__progress-ring')).toBeNull();
  });

  it('presents the accepted silhouette, cancels a pending leave on re-entry, and commits the endpoint', async () => {
    const user = userEvent.setup();
    let acknowledge!: (value: boolean) => void;
    const setFrame = vi.fn<SetNotchFrame>().mockResolvedValue(true);
    render(<MemoryRouter><ThemeProvider><PanelShell onNotchFrame={setFrame}>内容</PanelShell></ThemeProvider></MemoryRouter>);
    await user.click(screen.getByRole('button', { name: '收起为贴顶刘海' }));
    const notch = screen.getByRole('button', { name: /^速览运气通/ });
    expect(notch.style.width).toBe('187.6px');
    setFrame.mockImplementationOnce(() => new Promise(resolve => { acknowledge = resolve; }));
    fireEvent.pointerEnter(notch, { pointerType: 'mouse' });
    await waitFor(() => expect(setFrame.mock.calls.at(-1)?.[0]).toMatchObject({
      commit: false, settledCompact: false, shape: { width: 372, height: 168 }, previous: { width: 187.6, height: 36 },
    }));
    expect(notch.style.width).toBe('187.6px');
    fireEvent.pointerLeave(notch, { pointerType: 'mouse' });
    fireEvent.pointerEnter(notch, { pointerType: 'mouse' });
    await act(async () => acknowledge(true));
    await waitFor(() => expect(setFrame.mock.calls.at(-1)?.[0]).toMatchObject({ commit: true, settledCompact: false, shape: { width: 372 } }));
    expect(notch.style.width).toBe('372px');
    fireEvent.pointerLeave(notch, { pointerType: 'mouse' });
    await waitFor(() => expect(setFrame.mock.calls.at(-1)?.[0]).toMatchObject({ commit: true, settledCompact: true, shape: { width: 187.6 } }));
    expect(notch).toHaveAttribute('data-state', 'compact');
    expect(notch.style.width).toBe('187.6px');
  });

  it('ignores a late open acknowledgement after the pointer leaves', async () => {
    const user = userEvent.setup();
    let acknowledge!: (value: boolean) => void;
    const setFrame = vi.fn<SetNotchFrame>().mockResolvedValue(true);
    render(<MemoryRouter><ThemeProvider><PanelShell onNotchFrame={setFrame}>内容</PanelShell></ThemeProvider></MemoryRouter>);
    await user.click(screen.getByRole('button', { name: '收起为贴顶刘海' }));
    const notch = screen.getByRole('button', { name: /^速览运气通/ });
    setFrame.mockImplementationOnce(() => new Promise(resolve => { acknowledge = resolve; }));
    fireEvent.pointerEnter(notch, { pointerType: 'mouse' });
    await waitFor(() => expect(setFrame.mock.calls[0]?.[0].shape.width).toBe(372));
    fireEvent.pointerLeave(notch, { pointerType: 'mouse' });
    await waitFor(() => expect(notch).toHaveAttribute('data-state', 'compact'));
    await act(async () => acknowledge(true));
    await waitFor(() => expect(setFrame.mock.calls.at(-1)?.[0]).toMatchObject({ commit: true, shape: { width: 187.6 } }));
    const [first, second] = setFrame.mock.calls;
    expect(second![0].epoch).toBeGreaterThan(first![0].epoch);
    expect(notch.style.width).toBe('187.6px');
    expect(notch).not.toHaveTextContent('窗口调整失败');
  });

  it('offers keyboard restore when the host stops acknowledging frames', async () => {
    vi.useFakeTimers();
    try {
      const restore = vi.fn();
      const setFrame = vi.fn<SetNotchFrame>(() => new Promise(() => {}));
      render(<MemoryRouter><ThemeProvider><PanelShell onAfterExpand={restore} onNotchFrame={setFrame}>内容</PanelShell></ThemeProvider></MemoryRouter>);
      fireEvent.click(screen.getByRole('button', { name: '收起为贴顶刘海' }));
      const notch = screen.getByRole('button', { name: /^速览运气通/ });
      fireEvent.pointerEnter(notch, { pointerType: 'mouse' });
      expect(setFrame).toHaveBeenCalledOnce();
      await act(async () => { await vi.advanceTimersByTimeAsync(3100); });
      expect(screen.getByRole('alert')).toHaveTextContent('窗口调整失败');
      vi.useRealTimers();
      notch.focus();
      await userEvent.setup().keyboard('{Enter}');
      expect(restore).toHaveBeenCalledOnce();
    } finally {
      vi.useRealTimers();
    }
  });

  it('opens a touch preview and restores the panel on a second tap anywhere on it', async () => {
    const user = userEvent.setup();
    renderShell();
    const collapse = screen.getByRole('button', { name: '收起为贴顶刘海' });
    await user.click(collapse);
    const notch = screen.getByRole('button', { name: /^速览运气通/ });
    await user.pointer([{ keys: '[TouchA>]', target: notch }, { keys: '[/TouchA]' }]);
    expect(notch).toHaveAccessibleName(/^展开运气通/);
    await user.pointer([{ keys: '[TouchA>]', target: notch }, { keys: '[/TouchA]' }]);
    expect(collapse).toHaveFocus();
    expect(screen.getByRole('main')).toBeVisible();
  });

  it('renders an explicitly supplied strong relation on both notch layers', async () => {
    const user = userEvent.setup();
    const relation = { label: '强克', badgeLabel: '强克', explanation: '测试明确标记的强克关系。', tone: 'alert' } as const;
    renderShell('/yunqi/current', <PanelSummary viewModel={{ ...snapshot, relation }} />);
    await user.click(screen.getByRole('button', { name: '收起为贴顶刘海' }));
    const notch = screen.getByRole('button', { name: /^速览运气通/ });
    const badges = notch.querySelectorAll('.yqt-notch__badge[data-tone="alert"]');
    expect(Array.from(badges, badge => badge.textContent)).toEqual(['强克', '强克']);
  });

  it('restores on a single click in the preview body and retracts on window blur', async () => {
    const user = userEvent.setup();
    renderShell('/yunqi/current', <PanelSummary viewModel={snapshot} />);
    const collapse = screen.getByRole('button', { name: '收起为贴顶刘海' });
    await user.click(collapse);
    const notch = screen.getByRole('button', { name: /^速览运气通/ });
    fireEvent.pointerEnter(notch, { pointerType: 'mouse' });
    expect(notch).toHaveAccessibleName(/^展开运气通/);
    act(() => { window.dispatchEvent(new Event('blur')); });
    expect(notch).toHaveAttribute('data-state', 'compact');
    fireEvent.pointerEnter(notch, { pointerType: 'mouse' });
    expect(notch).toHaveAccessibleName(/^展开运气通/);
    fireEvent.click(within(notch.querySelector<HTMLElement>('.yqt-notch__preview')!).getByText(snapshot.annual));
    expect(collapse).toHaveFocus();
  });

  it('keeps a working restore action if updating the native preview clip fails', async () => {
    const user = userEvent.setup();
    const restore = vi.fn<() => void>();
    render(<MemoryRouter><ThemeProvider><PanelShell onAfterExpand={restore}
      onNotchFrame={async frame => { if (frame.shape.height > 36) throw new Error('resize failed'); return true; }}>内容</PanelShell></ThemeProvider></MemoryRouter>);
    await user.click(screen.getByRole('button', { name: '收起为贴顶刘海' }));
    await user.keyboard('{Enter}');
    expect(await screen.findByRole('alert')).toHaveTextContent('窗口调整失败');
    await user.keyboard('{Enter}');
    expect(restore).toHaveBeenCalledOnce();
  });

  it('renders session actions outside scrolling content and releases hidden or unmounted result navigation', async () => {
    const user = userEvent.setup();
    function Session() {
      const [visible, setVisible] = useState(true);
      const [mounted, setMounted] = useState(true);
      const [result, setResult] = useState(false);
      return <>
        {mounted && <PanelView enabled={visible} actions={<button onClick={() => setResult(true)}>会话操作</button>}
          drilldown={result ? { title: '体质测评结果', onBack: () => setResult(false) } : undefined} />}
        <button onClick={() => setVisible((value) => !value)}>切换显示</button>
        <button onClick={() => setMounted(false)}>卸载会话</button>
      </>;
    }
    renderShell('/yunqi/constitution', <Session />);
    expect(screen.getByRole('main').querySelector('button')).toHaveTextContent('切换显示');
    expect(screen.getByRole('button', { name: '会话操作' }).closest('.panel-shell__actions')).not.toBeNull();
    await user.click(screen.getByRole('button', { name: '会话操作' }));
    expect(screen.getByRole('main')).toHaveAccessibleName('体质测评结果');
    expect(document.title).toBe('体质测评结果 · 运气通');
    await user.click(screen.getByRole('button', { name: '返回' }));
    expect(screen.getByRole('navigation', { name: '工作台导航' })).toBeVisible();
    await user.click(screen.getByRole('button', { name: '切换显示' }));
    expect(screen.queryByRole('button', { name: '会话操作' })).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: '切换显示' }));
    expect(screen.getByRole('button', { name: '会话操作' })).toBeVisible();
    await user.click(screen.getByRole('button', { name: '卸载会话' }));
    expect(document.querySelector('.panel-shell__actions')).toBeNull();
    expect(document.title).toBe('体质量表 · 运气通');
  });
});
