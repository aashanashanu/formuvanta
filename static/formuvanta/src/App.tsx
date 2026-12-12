import { useEffect, useState } from 'react';

import type { FoundationStatus } from '../../../src/shared/contracts';
import Registry from './Registry';
import ImpactWorkspace from './ImpactWorkspace';

type ConnectionState =
  | { kind: 'loading' }
  | { kind: 'ready'; message: string; demoSeedAvailable: boolean }
  | { kind: 'error'; message: string };

function App() {
  const [connection, setConnection] = useState<ConnectionState>({
    kind: 'loading',
  });
  const [seedStatus, setSeedStatus] = useState('');
  const [seedPending, setSeedPending] = useState(false);
  const [view, setView] = useState<'registry' | 'impact'>('impact');
  const [registryVisited, setRegistryVisited] = useState(false);

  useEffect(() => {
    let active = true;

    import('@forge/bridge')
      .then(({ invoke }) => invoke<FoundationStatus>('getFoundationStatus'))
      .then((response) => {
        const status = 'body' in response ? response.body : response;
        if (active) {
          setConnection({
            kind: 'ready', message: status.message, demoSeedAvailable: status.demoSeedAvailable,
          });
        }
      })
      .catch((error: unknown) => {
        if (active) {
          setConnection({
            kind: 'error',
            message:
              error instanceof Error
                ? error.message
                : 'The Forge backend could not be reached.',
          });
        }
      });

    return () => {
      active = false;
    };
  }, []);

  async function seedDemo() {
    if (!window.confirm('Add synthetic NutriCraft demo data to this installation? Jira administrators only. It is refused if you already have your own suppliers, ingredients, or products.')) {
      return;
    }
    setSeedPending(true);
    setSeedStatus('');
    try {
      const { invoke } = await import('@forge/bridge');
      const response = await invoke<{ jobId: string }>('seedNutricraft', { confirm: true });
      const result = 'body' in response ? response.body : response;
      setSeedStatus(`Demo seed queued (job ${result.jobId}). Check Forge logs for completion or errors.`);
    } catch (error: unknown) {
      setSeedStatus(error instanceof Error ? error.message : 'Unable to queue the demo seed.');
    } finally {
      setSeedPending(false);
    }
  }

  return (
    <div className="app-shell">
      <header className="app-header">
        <div className="brand-mark" aria-hidden="true">
          <span>F</span>
        </div>
        <div className="brand-lockup">
          <span className="brand-name">FormuVanta<span className="brand-period">.</span></span>
          <span className="brand-caption">QUALITY INTELLIGENCE</span>
        </div>
        <span className="header-label">Built for better decisions</span>
      </header>

      <main className="dashboard">
        <section className="hero" aria-labelledby="hero-title">
          <div className="hero-copy">
            <p className="hero-eyebrow"><span aria-hidden="true" /> YOUR QUALITY INTELLIGENCE WORKSPACE</p>
            <h1 id="hero-title">See the change.<br /><span>Trace the impact.</span></h1>
            <p className="intro">
              Follow supplier specification changes through formulations, products,
              production, and quality review.
            </p>
            <p className="hero-note">From ingredient to insight <span aria-hidden="true">↗</span></p>
          </div>
          <div className="hero-path" aria-hidden="true">
            <div className="hero-path-heading"><span>THE BIG PICTURE</span><span>01 — 03</span></div>
            <div className="hero-path-item"><span className="hero-path-number">01</span><span><strong>Specification</strong><small>Understand the change</small></span><span className="hero-path-symbol">✳</span></div>
            <div className="hero-path-item"><span className="hero-path-number">02</span><span><strong>Impact</strong><small>Connect the dots</small></span><span className="hero-path-symbol">◇</span></div>
            <div className="hero-path-item"><span className="hero-path-number">03</span><span><strong>Review</strong><small>Bring the evidence together</small></span><span className="hero-path-symbol">↗</span></div>
          </div>
        </section>

        <section className="foundation-card">
          <div className="card-heading">
            <div className="connection-copy">
              <p className="eyebrow">WORKSPACE STATUS</p>
              <h2>Forge connection</h2>
              <p className="status-message" aria-live="polite">
                {connection.kind === 'loading'
                  ? 'Checking the Forge backend connection…'
                  : connection.message}
              </p>
            </div>
            <span className={`status-pill status-${connection.kind}`}>
              <span className="status-dot" aria-hidden="true" />
              {connection.kind === 'loading'
                ? 'Connecting'
                : connection.kind === 'ready'
                  ? 'Connected'
                  : 'Connection error'}
            </span>
          </div>
          {connection.kind === 'ready' && connection.demoSeedAvailable && (
            <div className="seed-actions">
              <button type="button" onClick={seedDemo} disabled={seedPending}>
                {seedPending ? 'Queuing demo data…' : 'Load synthetic demo data'}
              </button>
                  {seedStatus && <p role="status">{seedStatus}</p>}
            </div>
          )}
        </section>
        {connection.kind === 'ready' && (
          <>
            <nav className="primary-tabs" aria-label="Primary workspace">
              <button type="button" aria-pressed={view === 'impact'} className={view === 'impact' ? 'active' : ''} onClick={() => setView('impact')}>Impact workspace</button>
              <button type="button" aria-pressed={view === 'registry'} className={view === 'registry' ? 'active' : ''} onClick={() => {
                setView('registry');
                setRegistryVisited(true);
              }}>Specification registry</button>
            </nav>
            <div hidden={view !== 'impact'}><ImpactWorkspace /></div>
            {registryVisited && <div hidden={view !== 'registry'}><Registry /></div>}
          </>
        )}
      </main>
    </div>
  );
}

export default App;
