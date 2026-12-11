import { useEffect, useRef, useState, type FormEvent } from 'react';

import type { Allergen, Ingredient, IngredientVersion, Supplier } from '../../../src/db/repositories/registry';
import type { DeclarationType, EvidenceStatus, SpecificationComparison, SpecificationSnapshot } from '../../../src/shared/specifications';

type Declaration = { allergenId: string; declarationType: DeclarationType; evidenceStatus: EvidenceStatus };
type Component = { ingredientId: string; versionId: string };
type Evidence = { reference: string; evidenceStatus: EvidenceStatus; sourceText: string };
type RequestKind = 'supplier' | 'ingredient' | 'allergen' | 'version';
type PendingSave = {
  name: string;
  payload: Record<string, unknown>;
  kind: RequestKind;
  requestId: string;
  form: HTMLFormElement;
};

async function call<T extends object>(name: string, payload: Record<string, unknown> = {}): Promise<T> {
  const { invoke } = await import('@forge/bridge');
  const result = await invoke<T>(name, payload);
  return 'body' in result ? result.body : result;
}

function message(error: unknown): string {
  return error instanceof Error ? error.message : 'The request failed.';
}

function StatusOptions() {
  return <><option>DECLARED</option><option>CONFIRMED</option><option>UNKNOWN</option><option>UNVERIFIED</option></>;
}

function RequestId({ value }: { value: string }) {
  return <details className="registry-hint"><summary>Retry safety</summary>If a save fails, retry unchanged to resume it safely. Request ID: <code>{value}</code></details>;
}

export default function Registry() {
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [allergens, setAllergens] = useState<Allergen[]>([]);
  const [ingredients, setIngredients] = useState<Ingredient[]>([]);
  const [versions, setVersions] = useState<IngredientVersion[]>([]);
  const [supplierId, setSupplierId] = useState('');
  const [ingredientId, setIngredientId] = useState('');
  const [beforeId, setBeforeId] = useState('');
  const [afterId, setAfterId] = useState('');
  const [comparison, setComparison] = useState<SpecificationComparison | null>(null);
  const [profile, setProfile] = useState<SpecificationSnapshot | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [pendingSave, setPendingSave] = useState<PendingSave | null>(null);
  const [refresh, setRefresh] = useState(0);
  const [requestIds, setRequestIds] = useState<Record<RequestKind, string>>(() => ({
    supplier: crypto.randomUUID(), ingredient: crypto.randomUUID(),
    allergen: crypto.randomUUID(), version: crypto.randomUUID(),
  }));
  const [declarations, setDeclarations] = useState<Declaration[]>([]);
  const [components, setComponents] = useState<Component[]>([]);
  const [allIngredients, setAllIngredients] = useState<{ id: string; label: string }[]>([]);
  const [componentVersions, setComponentVersions] = useState<Record<string, IngredientVersion[]>>({});
  const [evidence, setEvidence] = useState<Evidence[]>([]);
  const comparisonGeneration = useRef(0);
  const profileGeneration = useRef(0);

  function clearResults() {
    comparisonGeneration.current += 1;
    profileGeneration.current += 1;
    setComparison(null);
    setProfile(null);
  }

  useEffect(() => {
    let active = true;
    Promise.all([call<Supplier[]>('listSuppliers', { limit: 100 }), call<Allergen[]>('listAllergens')])
      .then(([nextSuppliers, nextAllergens]) => {
        if (!active) return;
        setSuppliers(nextSuppliers);
        setAllergens(nextAllergens);
        setSupplierId((current) => nextSuppliers.some((item) => item.id === current) ? current : nextSuppliers[0]?.id ?? '');
        return Promise.all(nextSuppliers.map((supplier) => call<Ingredient[]>('listIngredients', { supplierId: supplier.id, limit: 100 })
          .then((items) => items.map((item) => ({ id: item.id, label: `${item.name} — ${supplier.name}` })))));
      })
      .then((groups) => { if (active && groups) setAllIngredients(groups.flat().sort((a, b) => a.label.localeCompare(b.label))); })
      .catch((cause: unknown) => { if (active) setError(message(cause)); });
    return () => { active = false; };
  }, [refresh]);

  async function pickComponentIngredient(index: number, id: string) {
    setComponents((current) => current.map((entry, i) => i === index ? { ingredientId: id, versionId: '' } : entry));
    if (!id || componentVersions[id]) return;
    try {
      const items = await call<IngredientVersion[]>('listIngredientVersions', { ingredientId: id, limit: 100 });
      setComponentVersions((current) => ({ ...current, [id]: items }));
    } catch (cause: unknown) {
      setError(message(cause));
    }
  }

  useEffect(() => {
    let active = true;
    if (supplierId) {
      call<Ingredient[]>('listIngredients', { supplierId, limit: 100 })
        .then((items) => { if (active) {
          setIngredients(items);
          setIngredientId((current) => items.some((item) => item.id === current) ? current : items[0]?.id ?? '');
        } })
        .catch((cause: unknown) => { if (active) setError(message(cause)); });
    }
    return () => { active = false; };
  }, [supplierId, refresh]);

  useEffect(() => {
    let active = true;
    if (ingredientId) {
      call<IngredientVersion[]>('listIngredientVersions', { ingredientId, limit: 100 })
        .then((items) => {
          if (active) {
            setVersions(items);
            setBeforeId(items[0]?.id ?? '');
            setAfterId(items[1]?.id ?? '');
          }
        })
        .catch((cause: unknown) => { if (active) setError(message(cause)); });
    }
    return () => { active = false; };
  }, [ingredientId, refresh]);

  async function save(name: string, payload: Record<string, unknown>, kind: RequestKind, requestId: string, form: HTMLFormElement) {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await call<{ id: string }>(name, { ...payload, requestId });
      setNotice('Saved. Historical versions and evidence remain unchanged.');
      setRequestIds((current) => ({ ...current, [kind]: crypto.randomUUID() }));
      setPendingSave(null);
      form.reset();
      clearResults();
      if (name === 'createIngredientVersion') {
        setDeclarations([]);
        setComponents([]);
        setEvidence([]);
      }
      setRefresh((value) => value + 1);
    } catch (cause: unknown) {
      setPendingSave({ name, payload, kind, requestId, form });
      setError(`${message(cause)} The result may be incomplete or already saved. Retry the original request.`);
    } finally {
      setBusy(false);
    }
  }

  function submitSupplier(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const fields = new FormData(form);
    void save('createSupplier', { name: fields.get('name'), reference: fields.get('reference') }, 'supplier', requestIds.supplier, form);
  }
  function submitIngredient(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const fields = new FormData(form);
    void save('createIngredient', {
      supplierId, name: fields.get('name'), category: fields.get('category'), supplierReference: fields.get('reference'),
    }, 'ingredient', requestIds.ingredient, form);
  }
  function submitAllergen(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const fields = new FormData(form);
    void save('createAllergen', { code: fields.get('code'), name: fields.get('name') }, 'allergen', requestIds.allergen, form);
  }
  function submitVersion(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const fields = new FormData(form);
    void save('createIngredientVersion', {
      ingredientId, versionNumber: Number(fields.get('versionNumber')), effectiveDate: fields.get('effectiveDate'),
      formulationText: fields.get('formulationText'), verificationStatus: fields.get('verificationStatus'),
      declarationCompleteness: fields.get('declarationCompleteness'), supplierName: fields.get('supplierName'),
      supplierReference: fields.get('supplierReference'), declarations, components, evidence,
    }, 'version', requestIds.version, form);
  }
  async function compare() {
    const generation = ++comparisonGeneration.current;
    setError('');
    setComparison(null);
    try {
      const result = await call<SpecificationComparison>('compareSpecifications', { beforeId, afterId });
      if (generation === comparisonGeneration.current) setComparison(result);
    } catch (cause: unknown) {
      if (generation === comparisonGeneration.current) setError(message(cause));
    }
  }
  async function openProfile(versionId: string) {
    const generation = ++profileGeneration.current;
    setError('');
    setProfile(null);
    try {
      const result = await call<SpecificationSnapshot>('getSpecification', { versionId });
      if (generation === profileGeneration.current) setProfile(result);
    } catch (cause: unknown) {
      if (generation === profileGeneration.current) setError(message(cause));
    }
  }
  async function retryMigrations() {
    setBusy(true);
    setError('');
    try {
      await call<{ queued: boolean }>('retrySchemaMigrations');
      setNotice('Schema migration queued. Check Forge logs for completion, then reload the registry.');
    } catch (cause: unknown) {
      setError(message(cause));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="registry" aria-labelledby="registry-title">
      <p className="eyebrow">SUPPLIERS &amp; INGREDIENTS</p>
      <h2 id="registry-title">Specification registry</h2>
      <p>Inspect historical specifications and compare declarations. Only Jira administrators can add records.</p>
      <p className="registry-hint">Each list displays at most 100 records; additional records are not shown.</p>
      {error && <p className="registry-error" role="alert">{error}</p>}
      {notice && <p role="status">{notice}</p>}
      <button type="button" disabled={busy || !!pendingSave} onClick={() => { setError(''); clearResults(); setRefresh((value) => value + 1); }}>Reload registry</button>
      <button type="button" disabled={busy || !!pendingSave} onClick={() => void retryMigrations()}>Retry schema setup (Jira admins)</button>
      {pendingSave && (
        <div className="registry-result" role="alert">
          <p>Request <code>{pendingSave.requestId}</code> is unresolved. Retry uses the original data. Leaving this page loses the retry data.</p>
          <button type="button" disabled={busy} onClick={() => void save(pendingSave.name, pendingSave.payload, pendingSave.kind, pendingSave.requestId, pendingSave.form)}>Retry original request</button>
          <button type="button" disabled={busy} onClick={() => {
            if (window.confirm('The original request may already have succeeded. Check the registry before starting a new request. Discard its retry data?')) {
              setRequestIds((current) => ({ ...current, [pendingSave.kind]: crypto.randomUUID() }));
              setPendingSave(null);
              setError('');
            }
          }}>Discard retry data</button>
        </div>
      )}
      <div className="registry-grid">
        <label>Supplier
          <select value={supplierId} disabled={busy || !!pendingSave} onChange={(event) => {
            setSupplierId(event.target.value);
            setIngredients([]); setIngredientId(''); setVersions([]); clearResults();
          }}>
            <option value="">Select a supplier</option>
            {suppliers.map((supplier) => <option key={supplier.id} value={supplier.id}>{supplier.name}</option>)}
          </select>
        </label>
        <label>Ingredient
          <select value={ingredientId} disabled={busy || !!pendingSave} onChange={(event) => {
            setIngredientId(event.target.value); setVersions([]); clearResults();
          }}>
            <option value="">Select an ingredient</option>
            {ingredients.map((ingredient) => <option key={ingredient.id} value={ingredient.id}>{ingredient.name}</option>)}
          </select>
        </label>
      </div>
      {ingredientId && <details className="registry-hint"><summary>Technical ID (for Rovo and MCP tools)</summary>Ingredient ID: <code>{ingredientId}</code></details>}
      {ingredientId && (
        <div>
          <h3>Version history</h3>
          {versions.length === 0 ? <p>No published versions.</p> : (
            <ul>{versions.map((version) => (
              <li key={version.id}>
                <button type="button" onClick={() => void openProfile(version.id)}>Version {version.version_number}</button>
                {' '}— {version.effective_date} — {version.verification_status}
                <details className="registry-hint"><summary>Technical ID</summary><code>{version.id}</code></details>
              </li>
            ))}</ul>
          )}
          {profile && (
            <div className="registry-result">
              <h3>Version {profile.versionNumber}</h3>
              <p>{profile.formulationText}</p>
              <p>Verification: {profile.verificationStatus}; declaration completeness: {profile.declarationCompleteness}</p>
              <p>Supplier: {profile.supplier ? `${profile.supplier.name} (${profile.supplier.reference})` : 'UNKNOWN'}</p>
              <h4>Declarations</h4>
              {profile.declarations.length === 0 ? <p>No declarations recorded; absence is not proof of safety.</p> :
                <ul>{profile.declarations.map((item) => <li key={`${item.allergenId}:${item.declarationType}`}>{item.allergenName}: {item.declarationType} ({item.evidenceStatus})</li>)}</ul>}
              <h4>Components</h4>
              {profile.components.length === 0 ? <p>No components recorded.</p> :
                <ul>{profile.components.map((item) => <li key={item.ingredientId}>{item.ingredientName}, version {item.versionNumber}</li>)}</ul>}
              <h4>Evidence</h4>
              {profile.evidence.length === 0 ? <p>No source evidence recorded.</p> :
                <ul>{profile.evidence.map((item, index) => <li key={`${item.reference}:${index}`}>{item.reference} ({item.evidenceStatus}): {item.sourceText}</li>)}</ul>}
            </div>
          )}
          {versions.length >= 2 && (
            <div className="registry-result">
              <h3>Compare versions</h3>
              <div className="registry-grid">
                <label>Previous version<select value={beforeId} onChange={(event) => { setBeforeId(event.target.value); comparisonGeneration.current += 1; setComparison(null); }}>
                  {versions.map((version) => <option key={version.id} value={version.id}>Version {version.version_number}</option>)}
                </select></label>
                <label>Proposed version<select value={afterId} onChange={(event) => { setAfterId(event.target.value); comparisonGeneration.current += 1; setComparison(null); }}>
                  {versions.map((version) => <option key={version.id} value={version.id}>Version {version.version_number}</option>)}
                </select></label>
              </div>
              <button type="button" onClick={() => void compare()}>Compare specifications</button>
              {comparison && <Comparison result={comparison} />}
            </div>
          )}
        </div>
      )}
      <details>
        <summary>Add supplier</summary>
        <form onSubmit={submitSupplier}>
          <fieldset disabled={busy || !!pendingSave}>
          <RequestId value={requestIds.supplier} />
          <label>Name<input name="name" required maxLength={255} /></label>
          <label>Supplier reference<input name="reference" required maxLength={100} /></label>
          <button disabled={busy}>Add supplier</button>
          </fieldset>
        </form>
      </details>
      <details>
        <summary>Add ingredient</summary>
        <form onSubmit={submitIngredient}>
          <fieldset disabled={busy || !!pendingSave}>
          <RequestId value={requestIds.ingredient} />
          <p>Supplier: {suppliers.find((supplier) => supplier.id === supplierId)?.name ?? 'Select a supplier above'}</p>
          <label>Name<input name="name" required maxLength={255} /></label>
          <label>Category<input name="category" required maxLength={100} /></label>
          <label>Supplier ingredient reference<input name="reference" required maxLength={100} /></label>
          <button disabled={busy || !supplierId}>Add ingredient</button>
          </fieldset>
        </form>
      </details>
      <details>
        <summary>Add allergen category</summary>
        <form onSubmit={submitAllergen}>
          <fieldset disabled={busy || !!pendingSave}>
          <RequestId value={requestIds.allergen} />
          <label>Code (uppercase, digits, underscores)<input name="code" required pattern="[A-Z][A-Z0-9_]*" maxLength={100} /></label>
          <label>Name<input name="name" required maxLength={255} /></label>
          <button disabled={busy}>Add allergen</button>
          </fieldset>
        </form>
      </details>
      <details>
        <summary>Add immutable specification version</summary>
        <form onSubmit={submitVersion}>
          <fieldset disabled={busy || !!pendingSave}>
          <RequestId value={requestIds.version} />
          <p>Ingredient: {ingredients.find((item) => item.id === ingredientId)?.name ?? 'Select an ingredient above'}</p>
          <div className="registry-grid">
            <label>Version number<input name="versionNumber" type="number" min="1" required /></label>
            <label>Effective date<input name="effectiveDate" type="date" required /></label>
            <label>Supplier name on specification<input name="supplierName" required maxLength={255} /></label>
            <label>Supplier reference on specification<input name="supplierReference" required maxLength={100} /></label>
            <label>Specification verification<select name="verificationStatus" defaultValue="UNKNOWN"><StatusOptions /></select></label>
            <label>Declaration completeness<select name="declarationCompleteness" defaultValue="UNKNOWN"><option>UNKNOWN</option><option>UNVERIFIED</option><option>COMPLETE</option></select></label>
          </div>
          <label>Formulation text<textarea name="formulationText" required maxLength={60000} /></label>
          <h4>Allergen declarations</h4>
          {declarations.map((item, index) => (
            <div className="registry-row" key={index}>
              <label>Allergen<select value={item.allergenId} onChange={(event) => setDeclarations(declarations.map((entry, i) => i === index ? { ...entry, allergenId: event.target.value } : entry))}>
                <option value="">Select allergen</option>{allergens.map((allergen) => <option value={allergen.id} key={allergen.id}>{allergen.name}</option>)}
              </select></label>
              <label>Declaration<select value={item.declarationType} onChange={(event) => setDeclarations(declarations.map((entry, i) => i === index ? { ...entry, declarationType: event.target.value as DeclarationType } : entry))}>
                <option>CONTAINS</option><option>CROSS_CONTACT</option><option>MAY_CONTAIN</option>
              </select></label>
              <label>Evidence status<select value={item.evidenceStatus} onChange={(event) => setDeclarations(declarations.map((entry, i) => i === index ? { ...entry, evidenceStatus: event.target.value as EvidenceStatus } : entry))}><StatusOptions /></select></label>
              <button type="button" onClick={() => setDeclarations(declarations.filter((_, i) => i !== index))}>Remove</button>
            </div>
          ))}
          <button type="button" onClick={() => setDeclarations([...declarations, { allergenId: '', declarationType: 'CONTAINS', evidenceStatus: 'UNKNOWN' }])}>Add declaration</button>
          <h4>Nested components</h4>
          <p className="registry-hint">Choose an existing ingredient and one of its published versions.</p>
          {components.map((item, index) => (
            <div className="registry-row" key={index}>
              <label>Ingredient<select value={item.ingredientId} onChange={(event) => void pickComponentIngredient(index, event.target.value)}>
                <option value="">Select ingredient</option>{allIngredients.map((entry) => <option key={entry.id} value={entry.id}>{entry.label}</option>)}
              </select></label>
              <label>Version<select value={item.versionId} disabled={!item.ingredientId} onChange={(event) => setComponents(components.map((entry, i) => i === index ? { ...entry, versionId: event.target.value } : entry))}>
                <option value="">Select version</option>{(componentVersions[item.ingredientId] ?? []).map((entry) => <option key={entry.id} value={entry.id}>Version {entry.version_number} ({entry.effective_date})</option>)}
              </select></label>
              <button type="button" onClick={() => setComponents(components.filter((_, i) => i !== index))}>Remove</button>
            </div>
          ))}
          <button type="button" onClick={() => setComponents([...components, { ingredientId: '', versionId: '' }])}>Add component</button>
          <h4>Source evidence</h4>
          {evidence.map((item, index) => (
            <div className="registry-row" key={index}>
              <label>Reference<input value={item.reference} onChange={(event) => setEvidence(evidence.map((entry, i) => i === index ? { ...entry, reference: event.target.value } : entry))} /></label>
              <label>Status<select value={item.evidenceStatus} onChange={(event) => setEvidence(evidence.map((entry, i) => i === index ? { ...entry, evidenceStatus: event.target.value as EvidenceStatus } : entry))}><StatusOptions /></select></label>
              <label>Source text<textarea value={item.sourceText} onChange={(event) => setEvidence(evidence.map((entry, i) => i === index ? { ...entry, sourceText: event.target.value } : entry))} /></label>
              <button type="button" onClick={() => setEvidence(evidence.filter((_, i) => i !== index))}>Remove</button>
            </div>
          ))}
          <button type="button" onClick={() => setEvidence([...evidence, { reference: '', evidenceStatus: 'UNKNOWN', sourceText: '' }])}>Add evidence</button>
          <p><button disabled={busy || !ingredientId}>Publish version</button></p>
          </fieldset>
        </form>
      </details>
    </section>
  );
}

function Comparison({ result }: { result: SpecificationComparison }) {
  return (
    <div aria-live="polite">
      <p>{result.requiresReview ? 'Human review required.' : 'No recorded differences or unresolved evidence.'}</p>
      <p>Removed declarations are not proof that an ingredient is allergen-free.</p>
      <h4>Declarations added</h4>
      {result.addedDeclarations.length ? <ul>{result.addedDeclarations.map((item) => <li key={`${item.allergenId}:${item.declarationType}`}>{item.allergenName}: {item.declarationType} ({item.evidenceStatus})</li>)}</ul> : <p>None recorded.</p>}
      <h4>Declarations removed</h4>
      {result.removedDeclarations.length ? <ul>{result.removedDeclarations.map((item) => <li key={`${item.allergenId}:${item.declarationType}`}>{item.allergenName}: {item.declarationType} ({item.evidenceStatus})</li>)}</ul> : <p>None recorded.</p>}
      <h4>Declaration verification changes</h4>
      {result.changedDeclarationStatuses.length ? <ul>{result.changedDeclarationStatuses.map((item) => <li key={`${item.after.allergenId}:${item.after.declarationType}`}>{item.after.allergenName} {item.after.declarationType}: {item.before.evidenceStatus} → {item.after.evidenceStatus}</li>)}</ul> : <p>None recorded.</p>}
      <p>Formulation changed: {result.formulationChanged ? 'Yes' : 'No'}. Supplier comparison: {result.supplierComparison}.</p>
      <h4>Component changes</h4>
      <ul>
        {result.addedComponents.map((item) => <li key={`added:${item.ingredientId}`}>Added: {item.ingredientName}, version {item.versionNumber}</li>)}
        {result.removedComponents.map((item) => <li key={`removed:${item.ingredientId}`}>Removed: {item.ingredientName}, version {item.versionNumber}</li>)}
        {result.changedComponents.map((item) => <li key={`changed:${item.after.ingredientId}`}>{item.after.ingredientName}: version {item.before.versionNumber} → {item.after.versionNumber}</li>)}
      </ul>
      <h4>Unresolved information</h4>
      {result.unresolved.length ? <ul>{result.unresolved.map((item, index) => <li key={`${item}:${index}`}>{item}</li>)}</ul> : <p>None recorded.</p>}
      <h4>Source evidence</h4>
      {([['Previous', result.before], ['Proposed', result.after]] as const).map(([label, version]) => (
        <div key={label}><strong>{label}:</strong> {version.evidence.length ? <ul>{version.evidence.map((item, index) => <li key={`${item.reference}:${index}`}>{item.reference} ({item.evidenceStatus}): {item.sourceText}</li>)}</ul> : ' No evidence recorded.'}</div>
      ))}
    </div>
  );
}
