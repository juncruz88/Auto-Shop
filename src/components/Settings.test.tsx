// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import Settings from './Settings';
import { addDays, prettyDate } from '../lib/format';
import type { CreditMove, Payment } from '../types';

const mocks = vi.hoisted(() => {
  const state = {
    customers: [],
    vehicles: [],
    items: [],
    jobs: [],
    payments: [] as Payment[],
    creditMoves: [] as CreditMove[],
    appointments: [],
    settings: { shopName: 'Current Shop', currency: 'PHP' },
    taxRate: 0.1,
    nextJobNumber: 1001,
  };
  const backup = {
    id: 'idb:1',
    storage: 'app' as const,
    savedAt: '2026-12-06T10:00:00.000Z',
    customers: 0,
    vehicles: 0,
    jobs: 0,
    items: 0,
    appointments: 0,
    state,
  };
  return {
    state,
    backup,
    dispatch: vi.fn(),
    saveLocalBackup: vi.fn(),
    listLocalBackups: vi.fn(),
    getLocalBackup: vi.fn(),
  };
});

vi.mock('../store', () => ({
  useShop: () => ({ state: mocks.state, dispatch: mocks.dispatch }),
}));

vi.mock('../lib/useBackupHealth', () => ({
  useBackupHealth: () => ({ summary: '' }),
}));

vi.mock('../lib/pin', () => ({
  PIN_LENGTH: 4,
  hasPin: () => false,
  requestLock: vi.fn(),
}));

vi.mock('./PinModal', () => ({ default: () => null }));

vi.mock('../lib/localBackups', () => ({
  MAX_LOCAL_BACKUPS: 10,
  chooseExternalBackupFolder: vi.fn(),
  clearExternalBackupFolder: vi.fn(),
  getExternalBackupStatus: () => ({
    available: false,
    configured: false,
    ready: false,
    label: '',
  }),
  getLocalBackup: mocks.getLocalBackup,
  listLocalBackups: mocks.listLocalBackups,
  saveLocalBackup: mocks.saveLocalBackup,
}));

vi.mock('../lib/backup', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../lib/backup')>();
  return { ...actual, saveBackupFile: vi.fn() };
});

const SAFETY_ERROR =
  'Could not save a safety snapshot: Quota exceeded. The current shop was not replaced.';

async function submitTypedConfirm(phrase: string, action: string) {
  const dialog = await screen.findByRole('dialog');
  fireEvent.change(within(dialog).getByLabelText(/Type .* to confirm/i), {
    target: { value: phrase },
  });
  fireEvent.click(within(dialog).getByRole('button', { name: action }));
  return dialog;
}

async function expectBlocked(phrase: string, action: string) {
  const dialog = await submitTypedConfirm(phrase, action);
  await waitFor(() =>
    expect(within(dialog).getByRole('alert').textContent).toContain(SAFETY_ERROR),
  );
}

async function expectCompleted(phrase: string, action: string) {
  await submitTypedConfirm(phrase, action);
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
}

function expectImportDispatched() {
  expect(mocks.dispatch).toHaveBeenCalledTimes(1);
  expect(mocks.dispatch).toHaveBeenCalledWith(expect.objectContaining({ type: 'data/import' }));
}

beforeEach(() => {
  mocks.dispatch.mockReset();
  mocks.saveLocalBackup.mockReset().mockRejectedValue(new Error('Quota exceeded.'));
  mocks.listLocalBackups.mockReset().mockResolvedValue([mocks.backup]);
  mocks.getLocalBackup
    .mockReset()
    .mockResolvedValue({ ...mocks.backup, state: mocks.state });
});

afterEach(() => {
  cleanup();
});

describe('Settings tax rate', () => {
  it('saves an edited tax rate with the shop details', () => {
    render(<Settings />);

    fireEvent.change(screen.getByLabelText(/tax rate/i), { target: { value: '7.5' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));

    expect(mocks.dispatch).toHaveBeenCalledTimes(1);
    expect(mocks.dispatch).toHaveBeenCalledWith({
      type: 'settings/save',
      settings: { shopName: 'Current Shop', currency: 'PHP' },
      taxRate: 0.075,
    });
  });
});

describe('Settings safety gate', () => {
  it('does not dispatch when a local snapshot restore cannot save its safety snapshot', async () => {
    render(<Settings />);

    fireEvent.click(await screen.findByRole('button', { name: 'Restore' }));
    await expectBlocked('REPLACE', 'Replace data');

    expect(mocks.saveLocalBackup).toHaveBeenCalledTimes(1);
    expect(mocks.dispatch).not.toHaveBeenCalled();
  });

  it('does not dispatch when a file restore cannot save its safety snapshot', async () => {
    const json = JSON.stringify({ app: 'ridgeline-autoshop', state: mocks.state });
    const file = new File([json], 'shop-backup.json', { type: 'application/json' });
    render(<Settings />);

    const input = document.querySelector('input[type="file"]')!;
    fireEvent.change(input, { target: { files: [file] } });
    await expectBlocked('REPLACE', 'Replace data');

    expect(mocks.saveLocalBackup).toHaveBeenCalledTimes(1);
    expect(mocks.dispatch).not.toHaveBeenCalled();
  });

  it('does not dispatch when a demo reset cannot save its safety snapshot', async () => {
    render(<Settings />);

    fireEvent.click(await screen.findByRole('button', { name: 'Reset demo data' }));
    await expectBlocked('RESET', 'Reset data');

    expect(mocks.saveLocalBackup).toHaveBeenCalledTimes(1);
    expect(mocks.dispatch).not.toHaveBeenCalled();
  });
});

describe('Settings names the past money days a replace rewrites', () => {
  const past = addDays(-3);

  beforeEach(() => {
    mocks.saveLocalBackup.mockResolvedValue({ storage: 'app' });
    mocks.state.payments = [
      {
        id: 'pay-1',
        jobId: 'job-1',
        amount: 120,
        method: 'cash',
        reference: '',
        date: past,
        createdAt: `${past}T09:00:00.000Z`,
      },
    ];
  });

  afterEach(() => {
    mocks.state.payments = [];
  });

  function expectPastDayNamed(dialog: HTMLElement) {
    const note =
      within(dialog).getByText(/The shop has money records dated/).textContent ?? '';
    expect(note).toContain(prettyDate(past));
    expect(note).toContain('Cash-up total for that past day');
  }

  it('names the day before a local snapshot restore', async () => {
    render(<Settings />);

    fireEvent.click(await screen.findByRole('button', { name: 'Restore' }));
    expectPastDayNamed(await screen.findByRole('dialog'));
  });

  it('names the day before a file restore', async () => {
    const json = JSON.stringify({ app: 'ridgeline-autoshop', state: mocks.state });
    const file = new File([json], 'shop-backup.json', { type: 'application/json' });
    render(<Settings />);

    const input = document.querySelector('input[type="file"]')!;
    fireEvent.change(input, { target: { files: [file] } });
    expectPastDayNamed(await screen.findByRole('dialog'));
  });

  it('names the day before a demo reset', async () => {
    render(<Settings />);

    fireEvent.click(await screen.findByRole('button', { name: 'Reset demo data' }));
    expectPastDayNamed(await screen.findByRole('dialog'));
  });
});

describe('Settings destructive actions', () => {
  beforeEach(() => {
    mocks.saveLocalBackup.mockResolvedValue({ storage: 'app' });
  });

  it('dispatches a local restore and closes the dialog when the safety snapshot succeeds', async () => {
    render(<Settings />);

    fireEvent.click(await screen.findByRole('button', { name: 'Restore' }));
    await expectCompleted('REPLACE', 'Replace data');

    expect(mocks.saveLocalBackup).toHaveBeenCalledTimes(1);
    expectImportDispatched();
  });

  it('dispatches a file restore and closes the dialog when the safety snapshot succeeds', async () => {
    const json = JSON.stringify({ app: 'ridgeline-autoshop', state: mocks.state });
    const file = new File([json], 'shop-backup.json', { type: 'application/json' });
    render(<Settings />);

    const input = document.querySelector('input[type="file"]')!;
    fireEvent.change(input, { target: { files: [file] } });
    await expectCompleted('REPLACE', 'Replace data');

    expect(mocks.saveLocalBackup).toHaveBeenCalledTimes(1);
    expectImportDispatched();
  });

  it('dispatches a demo reset and closes the dialog when the safety snapshot succeeds', async () => {
    render(<Settings />);

    fireEvent.click(await screen.findByRole('button', { name: 'Reset demo data' }));
    await expectCompleted('RESET', 'Reset data');

    expect(mocks.saveLocalBackup).toHaveBeenCalledTimes(1);
    expect(mocks.dispatch).toHaveBeenCalledTimes(1);
    expect(mocks.dispatch).toHaveBeenCalledWith({ type: 'reset' });
  });
});
