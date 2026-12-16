import { useEffect, useRef, useState, type ChangeEvent, type MouseEvent } from 'react';
import { useShop } from '../store';
import { CURRENCIES, formatMoney, plural, taxPercent } from '../lib/format';
import { readBackup, saveBackupFile, type RestorePreview } from '../lib/backup';
import {
  MAX_LOCAL_BACKUPS,
  chooseExternalBackupFolder,
  clearExternalBackupFolder,
  getExternalBackupStatus,
  getLocalBackup,
  listLocalBackups,
  saveLocalBackup,
  type ExternalBackupStatus,
  type LocalBackupSummary,
} from '../lib/localBackups';
import {
  closedDaysDroppedNote,
  incomingMoneyDaysNote,
  moneyHistoryDaysNote,
  pastMoneyDays,
} from '../lib/payments';
import { mergeAdded, mergeBackup, type MergeCounts } from '../lib/merge';
import { runWithSafetySnapshot } from '../lib/safetyGate';
import { useBackupHealth } from '../lib/useBackupHealth';
import { PIN_LENGTH, hasPin, requestLock } from '../lib/pin';
import PinModal, { type PinMode } from './PinModal';
import { Button, Field, Modal, MoneyNote, PageHeader, TypedConfirm } from './ui';
import type { AppState } from '../types';

const MAX_BACKUP_BYTES = 10 * 1024 * 1024;
const RELEASES_URL = 'https://github.com/juncruz88/Auto-Shop/releases/latest';
const APK_URL = '/downloads/ridgeline-auto-shop.apk';
const HTML_URL = '/downloads/ridgeline-auto-shop.html';
const SINGLE_FILE = typeof __SINGLE_FILE__ !== 'undefined' && __SINGLE_FILE__;

type AndroidAppBridge = { openReleases?: () => void };

function openReleases(event: MouseEvent<HTMLAnchorElement>) {
  const bridge = (window as Window & { AndroidApp?: AndroidAppBridge }).AndroidApp;
  if (!bridge?.openReleases) return;
  event.preventDefault();
  bridge.openReleases();
}

/** The rate as a percentage typed into the field: 0.0825 → "8.25". */
function rateInput(rate: number): string {
  return Number.isFinite(rate) ? String(Number((rate * 100).toFixed(2))) : '0';
}

function formatSavedAt(value: string): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString();
}

export default function Settings() {
  const { state, dispatch, money } = useShop();
  const offDevice = useBackupHealth();
  const [shopName, setShopName] = useState(state.settings.shopName);
  const [currency, setCurrency] = useState(state.settings.currency);
  const [address, setAddress] = useState(state.settings.address ?? '');
  const [phone, setPhone] = useState(state.settings.phone ?? '');
  const [taxPercentInput, setTaxPercentInput] = useState(() => rateInput(state.taxRate));
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [pending, setPending] = useState<RestorePreview | null>(null);
  const [pendingLocal, setPendingLocal] = useState<LocalBackupSummary | null>(null);
  const [pendingLocalState, setPendingLocalState] = useState<AppState | null>(null);
  const [pendingReset, setPendingReset] = useState(false);
  const [pendingMerge, setPendingMerge] = useState<{
    incoming: AppState;
    counts: MergeCounts;
    fileName: string;
  } | null>(null);
  const [mergeBusy, setMergeBusy] = useState(false);
  const [mergeError, setMergeError] = useState('');
  const [pinSet, setPinSet] = useState(() => hasPin());
  const [pinMode, setPinMode] = useState<PinMode | null>(null);
  const [localBackups, setLocalBackups] = useState<LocalBackupSummary[]>([]);
  // The snapshot being read, so the list can say so and refuse a second read.
  const [readingLocal, setReadingLocal] = useState<string | null>(null);
  const readingRef = useRef<string | null>(null);
  const [snapshotting, setSnapshotting] = useState(false);
  const [external, setExternal] = useState<ExternalBackupStatus>(() =>
    getExternalBackupStatus(),
  );
  const lastConfigured = useRef(external.configured);
  const [folderError, setFolderError] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);
  const mergeRef = useRef<HTMLInputElement>(null);
  const noticeTimer = useRef<number | undefined>(undefined);

  const typedTax = Number(taxPercentInput);
  const taxValid =
    taxPercentInput.trim() !== '' &&
    Number.isFinite(typedTax) &&
    typedTax >= 0 &&
    typedTax <= 50;
  const nextTaxRate = taxValid ? Math.round(typedTax * 100) / 10000 : state.taxRate;
  const dirty =
    shopName.trim() !== state.settings.shopName ||
    currency !== state.settings.currency ||
    address.trim() !== (state.settings.address ?? '') ||
    phone.trim() !== (state.settings.phone ?? '') ||
    nextTaxRate !== state.taxRate;
  // A replace drops the money records and the counts, so each past Cash-up day
  // and each closed day it rewrites is named in the question. The words come
  // from the one shared rule in `src/lib/payments.ts`.
  const shopPastDays = pastMoneyDays(state.payments ?? [], state.creditMoves ?? []);
  const droppedClosedDays = closedDaysDroppedNote(state.dayCloses ?? []).trim();
  const pastMoneyNote = [
    moneyHistoryDaysNote(state.payments ?? [], state.creditMoves ?? [], undefined, {
      money,
      closes: state.dayCloses ?? [],
    }).trim(),
    droppedClosedDays,
  ]
    .filter(Boolean)
    .join(' ');
  // Past days the open shop holds and the incoming data does not, so a restore
  // can say which of this shop's totals disappear with it.
  function missingShopDays(incoming: AppState): string[] {
    const incomingDays = new Set(
      pastMoneyDays(incoming.payments ?? [], incoming.creditMoves ?? []).map((day) => day.date),
    );
    return shopPastDays.filter((day) => !incomingDays.has(day.date)).map((day) => day.date);
  }
  // A restore brings its own money records in, so the days it names are the
  // past days in the incoming file or snapshot, not the days in the open shop.
  const fileMoneyNote = pending
    ? [
        incomingMoneyDaysNote(
          pending.state.payments ?? [],
          pending.state.creditMoves ?? [],
          undefined,
          'This backup',
          {
            money,
            closes: pending.state.dayCloses ?? [],
            missingDays: missingShopDays(pending.state),
          },
        ).trim(),
        droppedClosedDays,
      ]
        .filter(Boolean)
        .join(' ')
    : '';
  const snapshotMoneyNote = pendingLocalState
    ? [
        incomingMoneyDaysNote(
          pendingLocalState.payments ?? [],
          pendingLocalState.creditMoves ?? [],
          undefined,
          'This snapshot',
          {
            money,
            closes: pendingLocalState.dayCloses ?? [],
            missingDays: missingShopDays(pendingLocalState),
          },
        ).trim(),
        droppedClosedDays,
      ]
        .filter(Boolean)
        .join(' ')
    : '';

  useEffect(() => {
    setShopName(state.settings.shopName);
    setCurrency(state.settings.currency);
    setTaxPercentInput(rateInput(state.taxRate));
  }, [state.settings.shopName, state.settings.currency, state.taxRate]);

  useEffect(() => () => window.clearTimeout(noticeTimer.current), []);

  async function reloadLocalBackups() {
    try {
      setLocalBackups(await listLocalBackups());
    } catch {
      setLocalBackups([]);
    }
  }

  useEffect(() => {
    void reloadLocalBackups();
    const refresh = () => {
      void reloadLocalBackups();
      const next = getExternalBackupStatus();
      if (!lastConfigured.current && next.configured) {
        flash(`Automatic copies now go to ${next.label || 'the chosen folder'}.`);
      }
      lastConfigured.current = next.configured;
      setExternal(next);
    };
    window.addEventListener('android-auto-backups-changed', refresh);
    return () => window.removeEventListener('android-auto-backups-changed', refresh);
  }, []);

  function flash(message: string) {
    setNotice(message);
    window.clearTimeout(noticeTimer.current);
    noticeTimer.current = window.setTimeout(() => setNotice(''), 6000);
  }

  function chooseFolder() {
    setFolderError('');
    chooseExternalBackupFolder();
  }

  function removeFolder() {
    if (
      !window.confirm(
        'Stop copying snapshots to this folder? Files already in the folder are not deleted.',
      )
    ) {
      return;
    }
    setFolderError('');
    clearExternalBackupFolder();
    setExternal(getExternalBackupStatus());
    flash('Backup folder removed.');
  }

  function save() {
    const name = shopName.trim() || 'My Auto Shop';
    dispatch({
      type: 'settings/save',
      settings: {
        shopName: name,
        currency,
        ...(address.trim() ? { address: address.trim() } : {}),
        ...(phone.trim() ? { phone: phone.trim() } : {}),
      },
      taxRate: nextTaxRate,
    });
    setShopName(name);
    setAddress(address.trim());
    setPhone(phone.trim());
    setTaxPercentInput(rateInput(nextTaxRate));
    flash('Shop details saved.');
  }

  async function downloadBackup() {
    setError('');
    const result = await saveBackupFile(state);
    if (result === 'cancelled') return;
    flash(
      result === 'android'
        ? 'Choose a location — SD card, Downloads or cloud storage.'
        : result === 'saved'
          ? 'Backup saved.'
          : 'Backup downloaded.',
    );
  }

  async function readBackupFile(file: File): Promise<RestorePreview | null> {
    setError('');
    if (file.size > MAX_BACKUP_BYTES) {
      setError('That backup is over 10 MB, which is too large to restore.');
      return null;
    }
    try {
      return readBackup(await file.text(), state.settings);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'That backup could not be read.');
      return null;
    }
  }

  async function chooseBackup(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    const preview = await readBackupFile(file);
    if (preview) setPending(preview);
  }

  async function chooseMergeFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    const preview = await readBackupFile(file);
    if (!preview) return;
    const merged = mergeBackup(state, preview.state);
    if (!mergeAdded(merged.counts)) {
      flash('That backup has no new work for this phone.');
      return;
    }
    setMergeError('');
    setPendingMerge({ incoming: preview.state, counts: merged.counts, fileName: file.name });
  }

  async function confirmMerge() {
    if (!pendingMerge || mergeBusy) return;
    setMergeBusy(true);
    setMergeError('');
    const incoming = pendingMerge.incoming;
    const result = await runWithSafetySnapshot(
      () => saveLocalBackup(state),
      () => dispatch({ type: 'data/merge', incoming }),
    );
    setMergeBusy(false);
    if (!result.ok) {
      setMergeError(result.error);
      return;
    }
    setPendingMerge(null);
    flash('Work from the other phone added.');
    await reloadLocalBackups();
  }

  async function snapshotNow() {
    setError('');
    setFolderError('');
    setSnapshotting(true);
    try {
      const result = await saveLocalBackup(state);
      const folder = getExternalBackupStatus();
      const base =
        result.storage === 'shared'
          ? 'Snapshot saved to shared Downloads'
          : 'Snapshot saved in app storage';

      if (result.external === 'saved') {
        flash(`${base} and copied to ${folder.label || 'the backup folder'}.`);
      } else {
        flash(`${base}.`);
      }

      if (result.external === 'failed') {
        setFolderError(
          `${base}, but the backup folder copy failed. ${
            result.externalError || 'Check the folder or connection.'
          }`,
        );
      }

      await reloadLocalBackups();
      setExternal(folder);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save a local snapshot.');
    } finally {
      setSnapshotting(false);
    }
  }

  /**
   * Reads the snapshot first, then opens the question, so the past days it
   * holds are named from the first moment and never change under the user.
   */
  async function openLocalBackup(backup: LocalBackupSummary) {
    // One read at a time: a second press while the first is in flight is ignored.
    if (readingRef.current) return;
    readingRef.current = backup.id;
    setReadingLocal(backup.id);
    setError('');
    setPendingLocalState(null);
    try {
      const record = await getLocalBackup(backup.id);
      if (!record) {
        setError('That local backup is no longer available.');
        return;
      }
      setPendingLocalState(record.state);
      setPendingLocal(backup);
    } catch {
      setError('That local backup could not be read.');
    } finally {
      readingRef.current = null;
      setReadingLocal(null);
    }
  }

  async function restoreLocalBackup(backup: LocalBackupSummary): Promise<string | null> {
    setError('');
    try {
      const record = await getLocalBackup(backup.id);
      if (!record) return 'That local backup is no longer available.';
      const preview = readBackup(JSON.stringify(record.state), state.settings);
      const result = await runWithSafetySnapshot(
        () => saveLocalBackup(state),
        () => dispatch({ type: 'data/import', state: preview.state }),
      );
      if (!result.ok) return result.error;
      flash('Local backup restored.');
      await reloadLocalBackups();
      return null;
    } catch (err) {
      return err instanceof Error ? err.message : 'That local backup could not be restored.';
    }
  }

  return (
    <div className="page">
      <PageHeader
        title="Shop settings"
        subtitle="The name, address, phone, currency, tax rate and backups used by this shop."
      />
      {notice ? (
        <p className="page-status" role="status">
          {notice}
        </p>
      ) : null}
      {error ? (
        <p className="form-error" role="alert">
          {error}
        </p>
      ) : null}

      <section className="card">
        <div className="card-head">
          <h2>Shop details</h2>
          <span className="muted">Saved on this device</span>
        </div>
        <div className="form-grid cols-2">
          <Field label="Shop name">
            <input
              value={shopName}
              onChange={(event) => setShopName(event.target.value)}
              placeholder="Ridgeline Auto Service"
            />
          </Field>
          <Field label="Currency" hint={`Example: ${formatMoney(1234.5, currency)}`}>
            <select value={currency} onChange={(event) => setCurrency(event.target.value)}>
              {CURRENCIES.map((option) => (
                <option key={option.code} value={option.code}>
                  {option.label}
                </option>
              ))}
            </select>
          </Field>
          <Field
            label="Address"
            className="span-2"
            hint="Shown at the top of an invoice or receipt. Leave it blank to hide it."
          >
            <input
              value={address}
              onChange={(event) => setAddress(event.target.value)}
              placeholder="Street, barangay, city"
              maxLength={200}
            />
          </Field>
          <Field label="Phone" hint="Shown under the address on an invoice.">
            <input
              type="tel"
              value={phone}
              onChange={(event) => setPhone(event.target.value)}
              placeholder="0917 000 0000"
              maxLength={40}
            />
          </Field>
          <Field
            label="Tax rate (%)"
            hint={
              taxValid
                ? `Added to new work orders; work orders already written up keep their own rate, unless marked tax exempt. Currently ${taxPercent(state.taxRate)}.`
                : 'Enter a rate between 0 and 50.'
            }
          >
            <input
              type="number"
              min="0"
              max="50"
              step="0.01"
              inputMode="decimal"
              value={taxPercentInput}
              onChange={(event) => setTaxPercentInput(event.target.value)}
            />
          </Field>
        </div>
        <div className="settings-actions">
          <Button onClick={save} disabled={!shopName.trim() || !dirty || !taxValid}>
            Save changes
          </Button>
        </div>
      </section>

      <section className="card">
        <div className="card-head">
          <h2>Screen lock</h2>
          <span className="muted">This phone only</span>
        </div>
        <p className="muted settings-copy">
          A {PIN_LENGTH}-digit PIN keeps the shop out of casual hands. It is asked when the app
          opens, and again after the app has been in the background for two minutes. The PIN
          lives on this phone — there is no account — and it does not encrypt the shop data, so
          keep backups as well.
        </p>
        <div className={`backup-health ${pinSet ? 'ok' : 'due'}`}>
          <span className="cell-sub">PIN</span>
          <strong>
            {pinSet
              ? 'On — asked when the app opens'
              : 'Off — anyone holding this phone can open the shop'}
          </strong>
        </div>
        <div className="settings-actions">
          {pinSet ? (
            <>
              <Button variant="secondary" onClick={() => setPinMode('change')}>
                Change PIN
              </Button>
              <Button variant="ghost" onClick={() => setPinMode('remove')}>
                Remove PIN
              </Button>
              <Button variant="ghost" onClick={requestLock}>
                Lock now
              </Button>
            </>
          ) : (
            <Button onClick={() => setPinMode('set')}>Add a PIN</Button>
          )}
        </div>
      </section>

      <section className="card">
        <div className="card-head">
          <h2>Backup & restore</h2>
          <span className="muted">JSON file</span>
        </div>
        <p className="muted settings-copy">
          A backup holds customers, vehicles, work orders, inventory, the schedule, closed cash-up
          days and shop settings. You choose where it is saved — on Android the system dialog can write to
          Downloads, an SD card or cloud storage — and the same file moves between the browser,
          the single-file app, iPhone and the Android app.
        </p>
        <div className={`backup-health ${offDevice.state === 'ok' ? 'ok' : 'due'}`}>
          <span className="cell-sub">Copy off this phone</span>
          <strong>{offDevice.summary}</strong>
          {offDevice.state === 'ok' ? null : (
            <span className="backup-health-hint">
              Save the file to Google Drive, iCloud, an SD card or a computer — somewhere a lost
              phone cannot take with it.
            </span>
          )}
        </div>
        <div className="settings-actions">
          <Button onClick={downloadBackup}>Download backup</Button>
          <Button variant="secondary" onClick={() => fileRef.current?.click()}>
            Restore from file
          </Button>
          <input
            ref={fileRef}
            type="file"
            accept="*/*"
            className="visually-hidden"
            onChange={chooseBackup}
          />
        </div>
        <p className="muted settings-copy">
          Have a backup from another phone? Add its new customers, work orders, payments, photos
          and appointments to this phone. Records this phone already has stay as they are. A new
          work order whose number is in use takes the next free number. Shop settings, closed
          days and stock of parts already here stay as they are on this phone.
        </p>
        <div className="settings-actions">
          <Button variant="secondary" onClick={() => mergeRef.current?.click()}>
            Add work from another phone
          </Button>
          <input
            ref={mergeRef}
            type="file"
            accept="*/*"
            className="visually-hidden"
            onChange={chooseMergeFile}
          />
        </div>
      </section>

      <section className="card">
        <div className="card-head">
          <h2>Local backups</h2>
          <span className="muted">Last {MAX_LOCAL_BACKUPS}</span>
        </div>
        <p className="muted settings-copy">
          Automatic snapshots are kept on this device. On Android, copies are also saved to
          Downloads/Ridgeline Auto Shop, and optionally to an extra folder, so they survive
          clearing the app's data. Android 9 and older ask for storage access the first time. On
          the web, a full site-data clear removes them, so keep an exported JSON backup as well.
        </p>
        <div className="settings-actions">
          <Button onClick={() => void snapshotNow()} disabled={snapshotting}>
            {snapshotting ? 'Saving snapshot...' : 'Snapshot now'}
          </Button>
        </div>
        {localBackups.length === 0 ? (
          <p className="muted">No local snapshots yet. One is saved automatically as you work.</p>
        ) : (
          <ul className="local-backups">
            {localBackups.map((backup) => (
              <li className="local-backup" key={backup.id}>
                <div>
                  <strong>{formatSavedAt(backup.savedAt)}</strong>
                  <span>
                    {plural(backup.jobs, 'work order')} · {plural(backup.customers, 'customer')}
                  </span>
                  <span
                    className={`local-backup-storage ${backup.storage === 'shared' ? 'is-shared' : 'is-app'}`}
                  >
                    {backup.storage === 'shared'
                      ? 'Shared Downloads · survives Clear storage'
                      : 'App storage only · removed by Clear storage'}
                  </span>
                </div>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => void openLocalBackup(backup)}
                  disabled={readingLocal !== null}
                >
                  {readingLocal === backup.id ? 'Reading…' : 'Restore'}
                </Button>
              </li>
            ))}
          </ul>
        )}
        {!external.available ? (
          <p className="muted">
            Automatic copies to an SSD, SD card or Google Drive folder are available in the
            Android app. In the browser, use Download backup to save a file to another drive.
          </p>
        ) : null}
      </section>

      {external.available ? (
        <section className="card">
          <div className="card-head">
            <h2>Extra backup folder</h2>
            <span className="muted">SSD, SD card or Google Drive</span>
          </div>
          <p className="muted settings-copy">
            Choose a folder once and every snapshot is copied there automatically, in addition to
            shared Downloads. Use Android's folder picker to pick a folder on Google Drive, an SD
            card, a USB disk or your computer. A Google Drive folder needs a connection while the
            snapshot is written; the Drive app can finish syncing afterward.
          </p>
          <div className="backup-folder">
            <span className="cell-sub">Automatic copies go to</span>
            <strong>{external.configured ? external.label : 'No folder chosen'}</strong>
            {external.configured && external.ready ? (
              <span className="cell-sub">{offDevice.summary}</span>
            ) : null}
            {!external.configured ? (
              <span className="cell-sub">
                No automatic off-phone copy yet. Choose a folder once and every snapshot is
                copied there about every five minutes while you work.
              </span>
            ) : null}
            {external.configured && !external.ready ? (
              <span className="form-error">
                Access to this folder was lost. Choose it again to resume automatic copies.
              </span>
            ) : null}
          </div>
          <div className="settings-actions">
            <Button variant="secondary" onClick={chooseFolder}>
              {external.configured ? 'Change folder' : 'Choose folder'}
            </Button>
            {external.configured ? (
              <Button variant="ghost" onClick={removeFolder}>
                Remove
              </Button>
            ) : null}
          </div>
          {folderError ? (
            <p className="form-error" role="alert">
              {folderError}
            </p>
          ) : null}
          <p className="muted">
            Snapshots are copied here automatically while you work. Choose Snapshot now above to
            copy the current shop immediately. To restore a file from this folder, use Restore
            from file.
          </p>
        </section>
      ) : null}

      <section className="card">
        <div className="card-head">
          <h2>Get the app</h2>
          <span className="muted">Android APK · standalone HTML</span>
        </div>
        {SINGLE_FILE ? (
          <p className="muted settings-copy">
            This copy is already the standalone app. The newest APK and HTML build are on the
            releases page.
          </p>
        ) : (
          <>
            <p className="muted settings-copy">
              Install on Android with the APK, or save the single-file HTML for iPhone and
              offline use. Both download straight from this site — no GitHub account needed.
            </p>
            <div className="settings-actions">
              <a className="btn btn-primary" href={APK_URL} download>
                Download APK
              </a>
              <a className="btn btn-secondary" href={HTML_URL} download>
                Download single-file HTML
              </a>
            </div>
          </>
        )}
        <div className="settings-actions">
          <a
            className="btn btn-ghost"
            href={RELEASES_URL}
            target="_blank"
            rel="noopener noreferrer"
            onClick={openReleases}
          >
            Check for updates
          </a>
        </div>
      </section>

      <section className="card">
        <div className="card-head">
          <h2>Maintenance</h2>
        </div>
        <p className="muted settings-copy">
          Reset replaces customers, vehicles, work orders, inventory and appointments with the demo
          set. Your shop name, currency and tax rate are kept.
        </p>
        <div className="settings-actions">
          <Button variant="danger" onClick={() => setPendingReset(true)}>
            Reset demo data
          </Button>
          <span className="muted">Typing RESET is required, and a snapshot is saved first.</span>
        </div>
      </section>

      {pendingMerge ? (
        <Modal
          title="Add work from another phone?"
          subtitle={pendingMerge.fileName}
          onClose={() => {
            if (!mergeBusy) setPendingMerge(null);
          }}
          size="sm"
          footer={
            <>
              <Button
                variant="ghost"
                onClick={() => setPendingMerge(null)}
                disabled={mergeBusy}
              >
                Cancel
              </Button>
              <Button onClick={() => void confirmMerge()} disabled={mergeBusy}>
                {mergeBusy ? 'Adding…' : 'Add work'}
              </Button>
            </>
          }
        >
          <ul className="backup-counts">
            {pendingMerge.counts.jobs ? (
              <li>{plural(pendingMerge.counts.jobs, 'work order')}</li>
            ) : null}
            {pendingMerge.counts.customers ? (
              <li>{plural(pendingMerge.counts.customers, 'customer')}</li>
            ) : null}
            {pendingMerge.counts.vehicles ? (
              <li>{plural(pendingMerge.counts.vehicles, 'vehicle')}</li>
            ) : null}
            {pendingMerge.counts.payments ? (
              <li>{plural(pendingMerge.counts.payments, 'payment')}</li>
            ) : null}
            {pendingMerge.counts.creditMoves ? (
              <li>{plural(pendingMerge.counts.creditMoves, 'credit move')}</li>
            ) : null}
            {pendingMerge.counts.items ? (
              <li>{plural(pendingMerge.counts.items, 'catalog item')}</li>
            ) : null}
            {pendingMerge.counts.appointments ? (
              <li>{plural(pendingMerge.counts.appointments, 'appointment')}</li>
            ) : null}
          </ul>
          {pendingMerge.counts.renumbered ? (
            <p className="muted">
              {plural(pendingMerge.counts.renumbered, 'work order')}{' '}
              {pendingMerge.counts.renumbered === 1 ? 'takes' : 'take'} the next free number.
            </p>
          ) : null}
          {pendingMerge.counts.kept ? (
            <p className="muted">
              Already on this phone: {plural(pendingMerge.counts.kept, 'record')} kept as they are.
            </p>
          ) : null}
          {pendingMerge.counts.closedDayPayments ? (
            <p className="muted">
              Not added: {plural(pendingMerge.counts.closedDayPayments, 'payment')} dated on a closed
              day.
            </p>
          ) : null}
          {pendingMerge.counts.skippedMoves ? (
            <p className="muted">
              Not added: {plural(pendingMerge.counts.skippedMoves, 'credit move')} that touch a work
              order or closed day already on this phone.
            </p>
          ) : null}
          {pendingMerge.counts.photosDropped ? (
            <p className="muted">
              Not added: {plural(pendingMerge.counts.photosDropped, 'photo')} over the phone's photo
              storage limit.
            </p>
          ) : null}
          <p className="muted">
            Shop settings, closed days and stock of parts already here stay as they are on this
            phone. A safety snapshot is saved first.
          </p>
          {mergeError ? (
            <p className="form-error" role="alert">
              {mergeError}
            </p>
          ) : null}
        </Modal>
      ) : null}

      {pending ? (
        <TypedConfirm
          title="Restore this backup?"
          subtitle="The current shop data will be replaced."
          phrase="REPLACE"
          confirmLabel="Replace data"
          descriptionId="file-money-note"
          onClose={() => setPending(null)}
          onConfirm={async () => {
            const result = await runWithSafetySnapshot(
              () => saveLocalBackup(state),
              () => dispatch({ type: 'data/import', state: pending.state }),
            );
            if (!result.ok) return result.error;
            flash('Backup restored.');
            await reloadLocalBackups();
            return null;
          }}
        >
          <div className="backup-summary">
            <div>
              <span className="cell-sub">Shop</span>
              <strong>{pending.state.settings.shopName}</strong>
            </div>
            <div>
              <span className="cell-sub">Currency</span>
              <strong>{pending.state.settings.currency}</strong>
            </div>
          </div>
          <ul className="backup-counts">
            <li>{plural(pending.state.customers.length, 'customer')}</li>
            <li>{plural(pending.state.vehicles.length, 'vehicle')}</li>
            <li>{plural(pending.state.jobs.length, 'work order')}</li>
            <li>
              {plural(
                pending.state.items.filter((item) => item.kind === 'part').length,
                'part',
              )}
            </li>
            <li>{plural(pending.state.appointments.length, 'appointment')}</li>
          </ul>
          {pending.notes.length > 0 ? (
            <div className="backup-notes" role="status">
              <strong>Some entries were repaired or skipped</strong>
              <ul>
                {pending.notes.map((note) => (
                  <li key={note}>{note}</li>
                ))}
              </ul>
            </div>
          ) : null}
          <MoneyNote id="file-money-note">{fileMoneyNote}</MoneyNote>
          <p className="muted">Its shop name, currency and tax rate are applied too.</p>
        </TypedConfirm>
      ) : null}

      {pinMode ? (
        <PinModal
          mode={pinMode}
          onClose={() => setPinMode(null)}
          onDone={(message) => {
            setPinMode(null);
            setPinSet(hasPin());
            flash(message);
          }}
        />
      ) : null}

      {pendingLocal ? (
        <TypedConfirm
          title="Restore this local snapshot?"
          subtitle="The current shop data will be replaced."
          phrase="REPLACE"
          confirmLabel="Replace data"
          descriptionId="snapshot-money-note"
          onClose={() => {
            setPendingLocal(null);
            setPendingLocalState(null);
            setReadingLocal(null);
          }}
          onConfirm={() => restoreLocalBackup(pendingLocal)}
        >
          <div className="backup-summary">
            <div>
              <span className="cell-sub">Saved</span>
              <strong>{formatSavedAt(pendingLocal.savedAt)}</strong>
            </div>
            <div>
              <span className="cell-sub">Contains</span>
              <strong>
                {plural(pendingLocal.jobs, 'work order')} ·{' '}
                {plural(pendingLocal.customers, 'customer')}
              </strong>
            </div>
          </div>
          <MoneyNote id="snapshot-money-note">{snapshotMoneyNote}</MoneyNote>
          <p className="muted">A safety snapshot of the current shop is saved first.</p>
        </TypedConfirm>
      ) : null}

      {pendingReset ? (
        <TypedConfirm
          title="Reset to the demo shop?"
          subtitle="Customers, vehicles, work orders, inventory and appointments are replaced."
          phrase="RESET"
          confirmLabel="Reset data"
          descriptionId="reset-money-note"
          onClose={() => setPendingReset(false)}
          onConfirm={async () => {
            setError('');
            const result = await runWithSafetySnapshot(
              () => saveLocalBackup(state),
              () => dispatch({ type: 'reset' }),
            );
            if (!result.ok) return result.error;
            flash('Demo data restored.');
            await reloadLocalBackups();
            return null;
          }}
        >
          <MoneyNote id="reset-money-note">{pastMoneyNote}</MoneyNote>
          <p className="muted">
            The shop name, currency and tax rate are kept. A safety snapshot is saved first.
          </p>
        </TypedConfirm>
      ) : null}
    </div>
  );
}
