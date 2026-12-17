// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import StorageWarning from './StorageWarning';
import { STORAGE_ISSUE_MESSAGE } from '../lib/storage';

afterEach(cleanup);

describe('StorageWarning', () => {
  it('shows the full message and opens settings', () => {
    const onOpenSettings = vi.fn();
    render(<StorageWarning issue="full" onOpenSettings={onOpenSettings} />);

    expect(screen.getByRole('alert').textContent).toContain(STORAGE_ISSUE_MESSAGE.full);
    fireEvent.click(screen.getByRole('button', { name: 'Open settings' }));
    expect(onOpenSettings).toHaveBeenCalledTimes(1);
  });

  it('shows the message when the phone blocks saving', () => {
    render(<StorageWarning issue="unavailable" onOpenSettings={() => {}} />);

    expect(screen.getByRole('alert').textContent).toContain(STORAGE_ISSUE_MESSAGE.unavailable);
  });
});
