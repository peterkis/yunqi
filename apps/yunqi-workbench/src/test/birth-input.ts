import { expect, vi } from 'vitest';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';

export function panelActions() {
  const bar = document.querySelector<HTMLElement>('.panel-shell__actions');
  expect(bar).toBeVisible();
  return within(bar!);
}

export function birthSubmitButton() {
  const form = screen.getByRole('form', { name: '出生运气输入' });
  const submit = within(form).getByText('确认并对照', { selector: 'button[type="submit"]' });
  expect(submit).toHaveRole('button');
  expect(submit).toHaveAccessibleName('确认并对照');
  expect(submit).toBeVisible();
  return submit;
}

export async function fillBirthDate(value: string) {
  // A retained questionnaire and the comparison can both have many hidden
  // controls. Work only through the currently accessible birth form.
  const form = screen.getByRole('form', { name: '出生运气输入' });
  const fields = within(form);
  fireEvent.click(fields.getByRole('radio', { name: '按出生年份' }));
  const parts = value.split('-');
  // The three live slots stay mounted while editing. Check DOM order and
  // accessible names on the controls themselves after one role lookup.
  const inputs = fields.getAllByRole('textbox');
  expect(inputs).toHaveLength(3);
  ['年', '月', '日'].forEach((name, index) => {
    expect(inputs[index]).toHaveAccessibleName(name);
    fireEvent.change(inputs[index], { target: { value: parts[index] } });
  });
  expect(inputs[2]).toBeInTheDocument();
  if (!inputs[2].getAttribute('aria-invalid')) {
    if (vi.isFakeTimers()) {
      await act(async () => { await vi.advanceTimersByTimeAsync(1); });
      await act(async () => { await vi.advanceTimersByTimeAsync(200); });
      expect(form.querySelector('[data-preview-date]')).toHaveAttribute('data-preview-date', value);
      return;
    }
    await waitFor(() => expect(form.querySelector('[data-preview-date]')).toHaveAttribute('data-preview-date', value));
  }
}
