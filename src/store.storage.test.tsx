// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ShopProvider, useShop } from './store';

function Probe() {
  const { state, dispatch, storageIssue } = useShop();
  return (
    <div>
      <span data-testid="issue">{storageIssue ?? 'none'}</span>
      <span data-testid="items">{state.items.length}</span>
      <button
        onClick={() =>
          dispatch({
            type: 'item/save',
            item: {
              id: 'part-test',
              kind: 'part',
              name: 'Test part',
              price: 10,
              stock: 1,
              reorderAt: 0,
              sku: 'TEST-1',
            },
          })
        }
      >
        Add part
      </button>
    </div>
  );
}

function quotaError(): Error {
  const error = new Error('full');
  error.name = 'QuotaExceededError';
  return error;
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('ShopProvider storage warning', () => {
  it('reports a full phone when the shop cannot be saved', () => {
    vi.stubGlobal('localStorage', {
      getItem: () => null,
      setItem: () => {
        throw quotaError();
      },
    });
    render(
      <ShopProvider>
        <Probe />
      </ShopProvider>,
    );

    expect(screen.getByTestId('issue').textContent).toBe('full');
  });

  it('clears the warning after a save works again', () => {
    let full = true;
    vi.stubGlobal('localStorage', {
      getItem: () => null,
      setItem: () => {
        if (full) throw quotaError();
      },
    });
    render(
      <ShopProvider>
        <Probe />
      </ShopProvider>,
    );
    expect(screen.getByTestId('issue').textContent).toBe('full');
    const before = Number(screen.getByTestId('items').textContent);

    full = false;
    act(() => {
      fireEvent.click(screen.getByRole('button', { name: 'Add part' }));
    });

    expect(screen.getByTestId('issue').textContent).toBe('none');
    expect(Number(screen.getByTestId('items').textContent)).toBe(before + 1);
  });
});
