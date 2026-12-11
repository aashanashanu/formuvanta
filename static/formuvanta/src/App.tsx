import { token } from '@atlaskit/tokens';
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

  const cardStyle = {
    backgroundColor: token('elevation.surface', '#FFFFFF'),
    borderColor: token('color.border', '#DFE1E6'),
  };

  return (
    <div className="app-shell">
      <header className="app-header">
        <div className="brand-mark" aria-hidden="true">
          FV
        </div>
        <span className="brand-name">FormuVanta</span>
        <span className="header-label">Quality intelligence</span>
      </header>

      <main className="dashboard">
        <p className="eyebrow">OVERVIEW</p>
        <h1>Ingredient change intelligence</h1>
        <p className="intro">
          Trace supplier specification changes through formulations, products,
          production, and quality review.
        </p>

        <section className="foundation-card" style={cardStyle}>
          <div className="card-heading">
            <div>
              <p className="eyebrow">WORKSPACE STATUS</p>
              <h2>Forge foundation</h2>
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

          <p className="status-message" aria-live="polite">
            {connection.kind === 'loading'
              ? 'Checking the Forge backend connection…'
              : connection.message}
          </p>
          {connection.kind === 'ready' && connection.demoSeedAvailable && (
            <div>
              <button type="button" onClick={seedDemo} disabled={seedPending}>
                {seedPending ? 'Queuing demo data…' : 'Load synthetic demo data'}
              </button>
              <p role="status">{seedStatus}</p>
            </div>
          )}
        </section>
        {connection.kind === 'ready' && (
          <>
            <nav className="primary-tabs" aria-label="Primary workspace">
              <button type="button" className={view === 'impact' ? 'active' : ''} onClick={() => setView('impact')}>Impact workspace</button>
              <button type="button" className={view === 'registry' ? 'active' : ''} onClick={() => {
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
