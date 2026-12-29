import { Component, type ReactNode } from 'react';
import { ALG_STORAGE_KEY } from '../services/ALGStorage';
import { algDownloadText } from '../utils/ALGUtils';

/**
 * D8: a render crash must not white-screen the clinic. The fallback offers
 * a reload and a backup export of the saved data exactly as stored, so no
 * record is trapped behind a broken screen.
 */
interface State { failed: boolean }
export default class ALGErrorBoundary extends Component<{ children: ReactNode }, State> {
  state: State = { failed: false };
  static getDerivedStateFromError(): State { return { failed: true }; }
  componentDidCatch(error: Error): void {
    console.error('Clinic app screen error', error);
  }
  private exportBackup = (): void => {
    try {
      const raw = localStorage.getItem(ALG_STORAGE_KEY) ?? '{}';
      algDownloadText('clinic-backup-recovery.json', raw);
    } catch { /* storage unavailable */ }
  };
  render(): ReactNode {
    if (!this.state.failed) return this.props.children;
    return (
      <div style={{ maxWidth: 560, margin: '48px auto', padding: '0 20px', fontFamily: 'system-ui, sans-serif' }}>
        <h1 style={{ fontSize: 20 }}>Something went wrong on this screen</h1>
        <p>Your clinic data is saved on this device and has not been changed. Reload the app to continue, or export a backup first to keep a copy somewhere safe.</p>
        <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
          <button onClick={() => window.location.reload()} style={{ padding: '10px 20px', fontSize: 16, cursor: 'pointer' }}>Reload app</button>
          <button onClick={this.exportBackup} style={{ padding: '10px 20px', fontSize: 16, cursor: 'pointer' }}>Export backup</button>
        </div>
      </div>
    );
  }
}
