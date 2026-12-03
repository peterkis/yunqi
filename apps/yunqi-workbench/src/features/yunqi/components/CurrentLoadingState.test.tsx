import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { CurrentLoadingState } from './CurrentLoadingState';

describe('current fusion loading reservation', () => {
  it('reserves the known default controls without exposing interactive controls or invented facts', () => {
    const { container } = render(<CurrentLoadingState />);
    expect(container.querySelector('select')).toHaveValue('6');
    const controls = container.querySelectorAll('select, button');
    expect(controls.length).toBeGreaterThan(0);
    for (const control of controls) {
      expect(control).toBeDisabled();
      expect(control.closest('[inert][aria-hidden="true"]')).not.toBeNull();
    }
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
    expect(screen.queryByRole('combobox')).not.toBeInTheDocument();
    expect(screen.queryByRole('radio')).not.toBeInTheDocument();
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    expect(container.querySelector('time, [data-progress], .fusion-loop')).not.toBeInTheDocument();
    expect(container.textContent).not.toMatch(/20\d{2}|丙午|水运太过|还有\s*\d+\s*天/);
  });

  it('announces only the supplied delayed loading message', () => {
    render(<CurrentLoadingState message="正在加载" />);
    expect(screen.getByRole('status')).toHaveTextContent('正在加载');
    expect(screen.queryByRole('group')).not.toBeInTheDocument();
    expect(screen.queryByRole('region')).not.toBeInTheDocument();
  });
});
