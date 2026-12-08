import { Component, type ReactNode } from 'react';

/** Shows a readable message instead of a blank page if rendering fails. */
export class ErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null };
  static getDerivedStateFromError(error: Error) { return { error }; }
  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div style={{ maxWidth: 560, margin: '80px auto', padding: 24, fontFamily: 'system-ui, sans-serif' }}>
        <h1 style={{ fontSize: 22, marginBottom: 8 }}>Something went wrong</h1>
        <p style={{ color: '#555' }}>The page hit an unexpected error. Reload to try again. If it keeps happening, clear this site's saved settings.</p>
        <pre style={{ whiteSpace: 'pre-wrap', background: '#f4f4f4', padding: 12, borderRadius: 8, fontSize: 13 }}>{this.state.error.message}</pre>
        <button onClick={() => { localStorage.clear(); location.reload(); }} style={{ marginTop: 12, padding: '8px 14px', borderRadius: 8, border: '1px solid #ccc', background: 'white', cursor: 'pointer' }}>Clear saved settings and reload</button>
      </div>
    );
  }
}
