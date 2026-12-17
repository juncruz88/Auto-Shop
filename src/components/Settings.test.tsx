// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import Settings from './Settings';
import { addDays, prettyDate } from '../lib/format';
import type { CreditMove, DayClose, Payment } from '../types';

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
  useShop: () => ({
    state: mocks.state,
    dispatch: mocks.dispatch,
    money: (value: number) => `₱${value.toFixed(2)}`,
  }),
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

describe('Settings local backup rows', () => {
  it('marks an app-storage snapshot without the bare app class', async () => {
    render(<Settings />);

    const note = await waitFor(() => {
      const el = document.querySelector('.local-backup-storage');
      if (!el) throw new Error('no note yet');
      return el;
    });

    // A bare "app" class also matches the app shell rule (min-height: 100vh),
    // which stretched the row to a full screen on a phone.
    expect(note.classList.contains('app')).toBe(false);
    expect(note.classList.contains('is-app')).toBe(true);
    expect(note.textContent).toContain('App storage only');
  });

  it('marks a shared-downloads snapshot without the bare shared class', async () => {
    mocks.listLocalBackups.mockResolvedValue([{ ...mocks.backup, storage: 'shared' }]);
    render(<Settings />);

    const note = await waitFor(() => {
      const el = document.querySelector('.local-backup-storage');
      if (!el) throw new Error('no note yet');
      return el;
    });

    expect(note.classList.contains('shared')).toBe(false);
    expect(note.classList.contains('is-shared')).toBe(true);
    expect(note.textContent).toContain('Shared Downloads');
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
    delete (mocks.state as { dayCloses?: DayClose[] }).dayCloses;
  });

  function dayClose(date: string, countedCash: number): DayClose {
    return {
      id: `dc-${date}`,
      date,
      countedCash,
      expectedCash: countedCash,
      expectedGcash: 0,
      expectedMaya: 0,
      expectedBank: 0,
      expectedTotal: countedCash,
      variance: 0,
      note: '',
      closedAt: `${date}T21:00:00.000Z`,
    };
  }

  /** The visible warning block. The same words are also read out as the
   * dialog's description, so a text query would match twice. */
  async function expectPastDayNamed(dialog: HTMLElement, subject: string) {
    const note = await waitFor(() => {
      const text = dialog.querySelector('.backup-notes')?.textContent ?? '';
      if (!text.includes(`${subject} has money records dated`)) throw new Error('no note yet');
      return text;
    });
    expect(note).toContain(prettyDate(past));
    expect(note).toContain('Cash-up total for that past day');
  }

  function shownNote(dialog: HTMLElement): string {
    return dialog.querySelector('.backup-notes')?.textContent ?? '';
  }

  /** A whole backup file that holds one cash receipt on each of the given days. */
  function backupFile(days: string[]) {
    const fileState = {
      customers: [
        {
          id: 'c1',
          name: 'Old Customer',
          phone: '',
          email: '',
          address: '',
          notes: '',
          createdAt: '2026-11-01T00:00:00.000Z',
        },
      ],
      vehicles: [
        {
          id: 'v1',
          customerId: 'c1',
          year: 2016,
          make: 'Toyota',
          model: 'Hilux',
          vin: '',
          plate: 'NBC 4821',
          mileage: 100000,
        },
      ],
      items: [],
      jobs: [
        {
          id: 'j1',
          number: 1001,
          customerId: 'c1',
          vehicleId: 'v1',
          status: 'completed',
          technician: '',
          promisedAt: days[0],
          mileageIn: 100000,
          notes: '',
          createdAt: `${days[0]}T08:00:00.000Z`,
          items: [],
          taxRate: 0.1,
        },
      ],
      payments: days.map((date, index) => ({
        id: `pay-file-${index}`,
        jobId: 'j1',
        amount: 100,
        method: 'cash',
        reference: '',
        date,
        createdAt: `${date}T09:00:00.000Z`,
      })),
      creditMoves: [],
      dayCloses: [],
      appointments: [],
      settings: { shopName: 'Old Shop', currency: 'PHP' },
      taxRate: 0.1,
      nextJobNumber: 1002,
    };
    return new File(
      [JSON.stringify({ app: 'ridgeline-autoshop', state: fileState })],
      'shop-backup.json',
      { type: 'application/json' },
    );
  }

  it('names the day before a local snapshot restore', async () => {
    render(<Settings />);

    fireEvent.click(await screen.findByRole('button', { name: 'Restore' }));
    await expectPastDayNamed(await screen.findByRole('dialog'), 'This snapshot');
  });

  it('names the day before a file restore', async () => {
    render(<Settings />);

    const input = document.querySelector('input[type="file"]')!;
    fireEvent.change(input, { target: { files: [backupFile([past])] } });
    await expectPastDayNamed(await screen.findByRole('dialog'), 'This backup');
  });

  it('names the days in the file, not the days in the open shop', async () => {
    const fileDays = [addDays(-10), addDays(-12)];
    render(<Settings />);

    const input = document.querySelector('input[type="file"]')!;
    fireEvent.change(input, { target: { files: [backupFile(fileDays)] } });

    const dialog = await screen.findByRole('dialog');
    const note = await waitFor(() => {
      const text = shownNote(dialog);
      if (!text.includes('This backup has money records dated')) throw new Error('no note yet');
      return text;
    });
    // The incoming sentence names the file's days only. The shop's own day is
    // named later, as a total the restore removes.
    const incoming = note.slice(0, note.indexOf('Restoring it'));
    expect(incoming).toContain(prettyDate(fileDays[0]));
    expect(incoming).toContain(prettyDate(fileDays[1]));
    expect(incoming).not.toContain(prettyDate(past));
    expect(note).toContain('The shop has totals for');
    expect(note).toContain(prettyDate(past));
  });

  it('names the days in the snapshot, not the days in the open shop', async () => {
    const snapshotDay = addDays(-20);
    mocks.getLocalBackup.mockResolvedValue({
      ...mocks.backup,
      state: {
        ...mocks.state,
        payments: [
          {
            id: 'pay-snap',
            jobId: 'job-1',
            amount: 90,
            method: 'cash' as const,
            reference: '',
            date: snapshotDay,
            createdAt: `${snapshotDay}T09:00:00.000Z`,
          },
        ],
      },
    });
    render(<Settings />);

    fireEvent.click(await screen.findByRole('button', { name: 'Restore' }));

    const dialog = await screen.findByRole('dialog');
    const note = await waitFor(() => {
      const text = shownNote(dialog);
      if (!text.includes('This snapshot has money records dated')) throw new Error('no note yet');
      return text;
    });
    const incoming = note.slice(0, note.indexOf('Restoring it'));
    expect(incoming).toContain(prettyDate(snapshotDay));
    expect(incoming).not.toContain(prettyDate(past));
  });

  it('opens the snapshot question only after the snapshot is read', async () => {
    const snapshotDay = addDays(-20);
    let read: (value: unknown) => void = () => {};
    mocks.getLocalBackup.mockReturnValue(
      new Promise((resolve) => {
        read = resolve;
      }),
    );
    render(<Settings />);

    fireEvent.click(await screen.findByRole('button', { name: 'Restore' }));
    await waitFor(() => expect(mocks.getLocalBackup).toHaveBeenCalledTimes(1));
    expect(screen.queryByRole('dialog')).toBeNull();

    await act(async () => {
      read({
        ...mocks.backup,
        state: {
          ...mocks.state,
          payments: [
            {
              id: 'pay-snap',
              jobId: 'job-1',
              amount: 90,
              method: 'cash' as const,
              reference: '',
              date: snapshotDay,
              createdAt: `${snapshotDay}T09:00:00.000Z`,
            },
          ],
        },
      });
    });

    // The question opens with the note already in it, so the warning never
    // arrives late.
    const dialog = await screen.findByRole('dialog');
    expect(shownNote(dialog)).toContain(prettyDate(snapshotDay));
  });

  it('opens no question when the snapshot cannot be read', async () => {
    mocks.getLocalBackup.mockResolvedValue(null);
    render(<Settings />);

    fireEvent.click(await screen.findByRole('button', { name: 'Restore' }));
    expect((await screen.findByRole('alert')).textContent).toContain(
      'That local backup is no longer available.',
    );
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('names the day before a demo reset', async () => {
    render(<Settings />);

    fireEvent.click(await screen.findByRole('button', { name: 'Reset demo data' }));
    await expectPastDayNamed(await screen.findByRole('dialog'), 'The shop');
  });

  it('names the counted cash of a closed past day before a reset', async () => {
    (mocks.state as { dayCloses?: DayClose[] }).dayCloses = [dayClose(past, 3200)];
    render(<Settings />);

    fireEvent.click(await screen.findByRole('button', { name: 'Reset demo data' }));
    const dialog = await screen.findByRole('dialog');
    const note = await waitFor(() => {
      const text = shownNote(dialog);
      if (!text.includes('The shop has money records dated')) throw new Error('no note yet');
      return text;
    });
    expect(note).toContain(prettyDate(past));
    expect(note).toMatch(/closed with .*3200\.00 counted/);
    expect(note).toContain('This also drops the closed day');
  });

  it('names the closed day a file restore drops', async () => {
    const closedDay = addDays(-4);
    (mocks.state as { dayCloses?: DayClose[] }).dayCloses = [dayClose(closedDay, 500)];
    render(<Settings />);

    const input = document.querySelector('input[type="file"]')!;
    fireEvent.change(input, { target: { files: [backupFile([past])] } });

    const dialog = await screen.findByRole('dialog');
    const note = await waitFor(() => {
      const text = shownNote(dialog);
      if (!text.includes('This also drops')) throw new Error('no note yet');
      return text;
    });
    expect(note).toContain('This also drops the closed day');
    expect(note).toContain(prettyDate(closedDay));
  });

  it('names a shop-only past day as missing from the incoming file', async () => {
    const fileDay = addDays(-10);
    render(<Settings />);

    const input = document.querySelector('input[type="file"]')!;
    fireEvent.change(input, { target: { files: [backupFile([fileDay])] } });

    const dialog = await screen.findByRole('dialog');
    const note = await waitFor(() => {
      const text = shownNote(dialog);
      if (!text.includes('The shop has totals for')) throw new Error('no note yet');
      return text;
    });
    expect(note).toContain(`The shop has totals for ${prettyDate(past)}`);
    expect(note).toContain('removed too');
  });

  it('says it is reading a snapshot and starts only one read', async () => {
    let read: (value: unknown) => void = () => {};
    mocks.getLocalBackup.mockReturnValue(
      new Promise((resolve) => {
        read = resolve;
      }),
    );
    render(<Settings />);

    fireEvent.click(await screen.findByRole('button', { name: 'Restore' }));
    const reading = await screen.findByRole('button', { name: 'Reading…' });
    fireEvent.click(reading);

    expect(mocks.getLocalBackup).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('dialog')).toBeNull();

    await act(async () => {
      read({ ...mocks.backup, state: mocks.state });
    });
    await screen.findByRole('dialog');
  });

  it('reads the warning with the dialog title', async () => {
    render(<Settings />);

    const input = document.querySelector('input[type="file"]')!;
    fireEvent.change(input, { target: { files: [backupFile([past])] } });

    const dialog = await screen.findByRole('dialog');
    const id = dialog.getAttribute('aria-describedby');
    expect(id).toBe('file-money-note');
    expect(document.getElementById(id!)?.textContent ?? '').toContain(prettyDate(past));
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

describe('Settings add work from another phone', () => {
  function mergeFile(empty = false) {
    const fileState = {
      customers: empty
        ? []
        : [
            {
              id: 'c1',
              name: 'New Customer',
              phone: '',
              email: '',
              address: '',
              notes: '',
              createdAt: '2026-11-01T00:00:00.000Z',
            },
          ],
      vehicles: empty
        ? []
        : [
            {
              id: 'v1',
              customerId: 'c1',
              year: 2016,
              make: 'Toyota',
              model: 'Hilux',
              vin: '',
              plate: 'NBC 4821',
              mileage: 100000,
            },
          ],
      items: [],
      jobs: empty
        ? []
        : [
            {
              id: 'j1',
              number: 1001,
              customerId: 'c1',
              vehicleId: 'v1',
              status: 'approved',
              technician: '',
              promisedAt: '2026-12-01',
              mileageIn: 100000,
              notes: '',
              createdAt: '2026-12-01T08:00:00.000Z',
              items: [],
              taxRate: 0.1,
            },
          ],
      payments: empty
        ? []
        : [
            {
              id: 'pay-1',
              jobId: 'j1',
              amount: 100,
              method: 'cash',
              reference: '',
              date: '2026-12-01',
              createdAt: '2026-12-01T09:00:00.000Z',
            },
          ],
      creditMoves: [],
      dayCloses: [],
      appointments: [],
      settings: { shopName: 'Other Shop', currency: 'PHP' },
      taxRate: 0.1,
      nextJobNumber: 1002,
    };
    return new File(
      [JSON.stringify({ app: 'ridgeline-autoshop', state: fileState })],
      'other-phone-backup.json',
      { type: 'application/json' },
    );
  }

  function mergeInput() {
    return document.querySelectorAll('input[type="file"]')[1];
  }

  beforeEach(() => {
    mocks.saveLocalBackup.mockResolvedValue({ storage: 'app' });
  });

  it('shows what another phone adds and dispatches a merge after the safety snapshot', async () => {
    render(<Settings />);

    fireEvent.change(mergeInput(), { target: { files: [mergeFile()] } });
    const dialog = await screen.findByRole('dialog', { name: 'Add work from another phone?' });
    expect(within(dialog).getByText('1 work order')).toBeTruthy();
    expect(within(dialog).getByText('1 customer')).toBeTruthy();
    expect(within(dialog).getByText('1 vehicle')).toBeTruthy();
    expect(within(dialog).getByText('1 payment')).toBeTruthy();

    fireEvent.click(within(dialog).getByRole('button', { name: 'Add work' }));

    await waitFor(() => expect(mocks.dispatch).toHaveBeenCalledTimes(1));
    expect(mocks.dispatch).toHaveBeenCalledWith({
      type: 'data/merge',
      incoming: expect.objectContaining({ jobs: [expect.objectContaining({ id: 'j1' })] }),
    });
    expect(mocks.saveLocalBackup).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(await screen.findByText('Work from the other phone added.')).toBeTruthy();
  });

  it('stops the merge when the safety snapshot cannot be saved', async () => {
    mocks.saveLocalBackup.mockRejectedValue(new Error('Quota exceeded.'));
    render(<Settings />);

    fireEvent.change(mergeInput(), { target: { files: [mergeFile()] } });
    const dialog = await screen.findByRole('dialog', { name: 'Add work from another phone?' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Add work' }));

    await waitFor(() =>
      expect(within(dialog).getByRole('alert').textContent).toContain(
        'Could not save a safety snapshot: Quota exceeded.',
      ),
    );
    expect(mocks.dispatch).not.toHaveBeenCalled();
  });

  it('says when the backup has no new work for this phone', async () => {
    render(<Settings />);

    fireEvent.change(mergeInput(), { target: { files: [mergeFile(true)] } });

    expect(await screen.findByText('That backup has no new work for this phone.')).toBeTruthy();
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});
