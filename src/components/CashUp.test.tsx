// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import CashUp from './CashUp';
import { today } from '../lib/format';
import { longDate } from '../lib/invoice';
import type { DayClose, MoneyLogEntry } from '../types';

const mocks = vi.hoisted(() => ({
  state: {
    customers: [],
    vehicles: [],
    items: [],
    jobs: [],
    payments: [],
    creditMoves: [],
    dayCloses: [] as DayClose[],
    moneyLog: [] as MoneyLogEntry[],
    appointments: [],
    settings: { shopName: 'Ridgeline Auto Service', currency: 'PHP' },
    nextJobNumber: 1044,
    taxRate: 0,
  },
  dispatch: vi.fn(),
  money: (value: number) => `₱${value.toFixed(2)}`,
}));

vi.mock('../store', () => ({
  useShop: () => ({
    state: mocks.state,
    dispatch: mocks.dispatch,
    money: mocks.money,
  }),
}));

const close = (date: string): DayClose => ({
  id: `close-${date}`,
  date,
  countedCash: 0,
  expectedCash: 0,
  expectedGcash: 0,
  expectedMaya: 0,
  expectedBank: 0,
  expectedTotal: 0,
  variance: 0,
  note: '',
  closedAt: `${date}T20:00:00.000Z`,
});

const logEntry = (extra: Partial<MoneyLogEntry>): MoneyLogEntry => ({
  id: 'log-1',
  at: `${today()}T09:00:00.000Z`,
  kind: 'receipt',
  date: today(),
  amount: 120,
  jobNumber: 1043,
  detail: 'Cash receipt',
  ...extra,
});

describe('CashUp', () => {
  let confirm: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    mocks.dispatch.mockClear();
    mocks.state.dayCloses = [];
    mocks.state.moneyLog = [];
    localStorage.removeItem('ridgeline:off-device-backup');
    confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    delete (navigator as { share?: unknown }).share;
  });

  it('asks about the backup before locking a day, and a cancel locks nothing', () => {
    render(<CashUp />);

    fireEvent.change(screen.getByLabelText(/cash counted/i), { target: { value: '0' } });
    fireEvent.click(screen.getByRole('button', { name: 'Lock the day' }));

    expect(confirm).toHaveBeenCalledTimes(1);
    expect(String(confirm.mock.calls[0][0])).toContain(
      'No copy of the shop records has been saved off this phone',
    );
    expect(mocks.dispatch).not.toHaveBeenCalled();
  });

  it('locks the day when the person says yes', () => {
    confirm.mockReturnValue(true);

    render(<CashUp />);
    fireEvent.change(screen.getByLabelText(/cash counted/i), { target: { value: '0' } });
    fireEvent.click(screen.getByRole('button', { name: 'Lock the day' }));

    expect(mocks.dispatch).toHaveBeenCalledWith(
      expect.objectContaining({ type: 'day/close' }),
    );
  });

  it('refuses a reopen with no reason, then reopens with the reason given', async () => {
    mocks.state.dayCloses = [close(today())];
    render(<CashUp />);

    fireEvent.click(screen.getByRole('button', { name: 'Reopen day' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText(/Type .* to confirm/i), {
      target: { value: 'REOPEN' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Reopen day' }));

    await waitFor(() =>
      expect(within(dialog).getByRole('alert').textContent).toContain(
        'Say why you are reopening this day.',
      ),
    );
    expect(mocks.dispatch).not.toHaveBeenCalled();

    fireEvent.change(within(dialog).getByLabelText(/why are you reopening/i), {
      target: { value: 'Bank deposit was late' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Reopen day' }));

    await waitFor(() =>
      expect(mocks.dispatch).toHaveBeenCalledWith({
        type: 'day/reopen',
        date: today(),
        reason: 'Bank deposit was late',
      }),
    );
  });

  it('names the counted cash and the difference before a reopen', async () => {
    mocks.state.dayCloses = [
      { ...close(today()), countedCash: 3200, expectedCash: 3120, variance: 80 },
    ];
    render(<CashUp />);

    fireEvent.click(screen.getByRole('button', { name: 'Reopen day' }));
    const dialog = await screen.findByRole('dialog');

    expect(
      within(dialog).getByText(
        'This day was closed with ₱3200.00 counted, ₱80.00 over the expected cash.',
        { selector: 'p.muted' },
      ),
    ).toBeTruthy();
    expect(dialog.getAttribute('aria-describedby')).toBe('reopen-counted');
    expect(
      within(dialog).getByText(/₱3200.00 counted/, { selector: '#reopen-counted' }),
    ).toBeTruthy();
  });

  it('lists a restore line for the day without an amount', () => {
    mocks.state.moneyLog = [
      logEntry({
        id: 'log-restore',
        kind: 'data-restored',
        amount: 0,
        detail: 'Backup restored; the total went from ₱0.00 to ₱120.00',
      }),
    ];

    render(<CashUp />);

    expect(screen.getByText('Backup restored; the total went from ₱0.00 to ₱120.00')).toBeTruthy();
    expect(screen.queryByText('-₱0.00')).toBeNull();
  });

  it('shares a close-out message for a closed day', async () => {
    const share = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'share', { value: share, configurable: true });
    mocks.state.dayCloses = [
      {
        ...close(today()),
        countedCash: 3200,
        expectedCash: 3120,
        expectedGcash: 500,
        expectedTotal: 3620,
        variance: 80,
        note: 'Paid the courier from the drawer',
      },
    ];

    render(<CashUp />);
    fireEvent.click(screen.getByRole('button', { name: 'Share close-out' }));

    await waitFor(() => expect(share).toHaveBeenCalledTimes(1));
    const shared = share.mock.calls[0][0] as { title: string; text: string };
    expect(shared.title).toBe(`Day close — ${longDate(today())} — Ridgeline Auto Service`);
    expect(shared.text).toContain('Total collected: ₱3620.00');
    expect(shared.text).toContain('Cash: ₱3120.00');
    expect(shared.text).toContain('GCash: ₱500.00');
    expect(shared.text).toContain('Counted cash: ₱3200.00');
    expect(shared.text).toContain('Difference: ₱80.00 over');
    expect(shared.text).toContain('Note: Paid the courier from the drawer');
  });

  it('lists the money changes for the chosen day only', () => {
    mocks.state.moneyLog = [
      logEntry({}),
      logEntry({
        id: 'log-2',
        at: '2026-01-01T09:00:00.000Z',
        date: '2026-01-01',
        kind: 'refund',
        amount: 20,
        detail: 'Refund by Cash',
      }),
    ];

    render(<CashUp />);

    expect(screen.getByText('Cash receipt')).toBeTruthy();
    expect(screen.getByText('+₱120.00')).toBeTruthy();
    expect(screen.queryByText('Refund by Cash')).toBeNull();
  });
});
