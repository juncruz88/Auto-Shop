import { STORAGE_ISSUE_MESSAGE, type StorageIssue } from '../lib/storage';

export default function StorageWarning({
  issue,
  onOpenSettings,
}: {
  issue: StorageIssue;
  onOpenSettings: () => void;
}) {
  return (
    <div className="startup-notice warning" role="alert">
      <span>{STORAGE_ISSUE_MESSAGE[issue]}</span>
      <button type="button" className="startup-notice-dismiss" onClick={onOpenSettings}>
        Open settings
      </button>
    </div>
  );
}
