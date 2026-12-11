import { useEffect, useState, type FormEvent } from 'react';

import type { ManagementCatalog } from '../../../src/db/repositories/management';

type PendingOperation = {
  name: string;
  payload: Record<string, unknown>;
  requestId: string;
  form: HTMLFormElement;
};

async function call<T>(name: string, payload: Record<string, unknown> = {}): Promise<T> {
  const { invoke } = await import('@forge/bridge');
  const result = await invoke<T>(name, payload);
  if (typeof result === 'object' && result !== null && 'body' in result) {
    return (result as { body: T }).body;
  }
  return result as Awaited<T>;
}

function message(error: unknown): string {
  return error instanceof Error ? error.message : 'The request failed.';
}

function field(form: FormEvent<HTMLFormElement>, name: string): string {
  return String(new FormData(form.currentTarget).get(name) ?? '').trim();
}

function SelectField({
  label, name, options, disabled, multiple = false,
}: {
  label: string;
  name: string;
  options: { id: string; label: string }[];
  disabled: boolean;
  multiple?: boolean;
}) {
  return (
    <label>{label}
      <select name={name} defaultValue={multiple ? [] : ''} required disabled={disabled || options.length === 0}
        multiple={multiple} size={multiple ? 5 : undefined}>
        {!multiple && <option value="">Select {label.toLowerCase()}</option>}
        {options.map((option) => <option key={option.id} value={option.id}>{option.label}</option>)}
      </select>
    </label>
  );
}

export default function Management() {
  const [catalog, setCatalog] = useState<ManagementCatalog | null>(null);
  const [loading, setLoading] = useState(true);
  const [refresh, setRefresh] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [pending, setPending] = useState<PendingOperation | null>(null);
  const [labelDeclarations, setLabelDeclarations] = useState<{ allergenId: string; declarationType: string }[]>([]);
  const [lotConsumptions, setLotConsumptions] = useState<{ ingredientVersionId: string; supplierLotCode: string }[]>([
    { ingredientVersionId: '', supplierLotCode: '' },
  ]);

  useEffect(() => {
    let active = true;
    call<ManagementCatalog>('getManagementCatalog')
      .then((result) => { if (active) setCatalog(result); })
      .catch((cause: unknown) => { if (active) setError(message(cause)); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [refresh]);

  async function save(operation: PendingOperation) {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await call(operation.name, { ...operation.payload, requestId: operation.requestId });
      setPending(null);
      setNotice('Saved as a new historical record. Existing records were not changed.');
      operation.form.reset();
      if (operation.name === 'createProductLabel') setLabelDeclarations([]);
      if (operation.name === 'createProductionLot') {
        setLotConsumptions([{ ingredientVersionId: '', supplierLotCode: '' }]);
      }
      setLoading(true);
      setRefresh((current) => current + 1);
    } catch (cause: unknown) {
      setPending(operation);
      setError(`${message(cause)} The result may be incomplete or already saved; retry the original request.`);
    } finally {
      setBusy(false);
    }
  }

  function submit(name: string, event: FormEvent<HTMLFormElement>, payload: Record<string, unknown>) {
    event.preventDefault();
    void save({ name, payload, requestId: crypto.randomUUID(), form: event.currentTarget });
  }

  function submitText(name: string, event: FormEvent<HTMLFormElement>, fields: string[]) {
    const form = event.currentTarget;
    event.preventDefault();
    const data = new FormData(form);
    void save({
      name,
      payload: Object.fromEntries(fields.map((key) => [key, String(data.get(key) ?? '').trim()])),
      requestId: crypto.randomUUID(),
      form,
    });
  }

  function submitWithData(name: string, event: FormEvent<HTMLFormElement>, build: (data: FormData) => Record<string, unknown>) {
    const form = event.currentTarget;
    event.preventDefault();
    void save({ name, payload: build(new FormData(form)), requestId: crypto.randomUUID(), form });
  }

  if (loading && !catalog) return <p className="impact-loading" aria-live="polite">Loading management records…</p>;

  const disabled = busy || !!pending;
  const recipes = catalog?.recipes.map((item) => ({ id: item.id, label: item.name })) ?? [];
  const products = catalog?.products.map((item) => ({ id: item.id, label: `${item.name} (${item.sku})` })) ?? [];
  const facilities = catalog?.facilities.map((item) => ({ id: item.id, label: `${item.name} (${item.reference})` })) ?? [];
  const lots = catalog?.lots.map((item) => ({ id: item.id, label: `${item.lotCode} — ${item.productName}` })) ?? [];
  const versions = catalog?.versions.map((item) => ({
    id: item.id, label: `${item.ingredientName} — v${item.versionNumber}`,
  })) ?? [];
  const allergens = catalog?.allergens.map((item) => ({ id: item.id, label: item.name })) ?? [];

  return (
    <section className="management registry" aria-labelledby="management-title">
      <p className="eyebrow">APPEND-ONLY RECORD MANAGEMENT</p>
      <h2 id="management-title">Manage operational records</h2>
      <p>Only Jira administrators can add records. Existing specifications, labels, lots, and shipment history are never edited or deleted.</p>
      <p className="registry-hint">Record the ingredient versions actually consumed in each lot. Missing consumption records are not proof that an ingredient was absent. Lot status is set to RECORDED; no release or disposition action is available here.</p>
      {error && <p className="registry-error" role="alert">{error}</p>}
      {notice && <p role="status">{notice}</p>}
      <button type="button" disabled={busy || !!pending} onClick={() => { setError(''); setLoading(true); setRefresh((value) => value + 1); }}>Reload management records</button>
      {loading && <p aria-live="polite">Refreshing management records…</p>}
      {pending && (
        <div className="registry-result" role="alert">
          <p>Request <code>{pending.requestId}</code> is unresolved. Retrying preserves the original request and values.</p>
          <button type="button" disabled={busy} onClick={() => void save(pending)}>Retry original request</button>
        </div>
      )}
      {!catalog ? <p className="impact-empty">Management records are unavailable. Reload to try again.</p> : (
        <>
          <details>
            <summary>Recipes and product formulations</summary>
            <form onSubmit={(event) => submitWithData('createRecipe', event, (data) => ({
              name: String(data.get('name') ?? '').trim(),
              ingredientVersionIds: data.getAll('ingredientVersionIds').map((item) => String(item).trim()),
            }))}>
              <fieldset disabled={disabled}>
                <label>Recipe name<input name="name" required maxLength={255} /></label>
                <SelectField label="Ingredient versions" name="ingredientVersionIds" options={versions} disabled={disabled} multiple />
                <button type="submit">Create recipe</button>
              </fieldset>
            </form>
            <form onSubmit={(event) => submitWithData('createProduct', event, (data) => ({
              name: String(data.get('name') ?? '').trim(),
              sku: String(data.get('sku') ?? '').trim(),
              recipeIds: data.getAll('recipeIds').map((item) => String(item).trim()),
            }))}>
              <fieldset disabled={disabled}>
                <div className="registry-grid">
                  <label>Product name<input name="name" required maxLength={255} /></label>
                  <label>SKU<input name="sku" required maxLength={100} /></label>
                </div>
                <SelectField label="Recipes" name="recipeIds" options={recipes} disabled={disabled} multiple />
                <button type="submit" disabled={recipes.length === 0}>Create product with recipes</button>
              </fieldset>
            </form>
          </details>

          <details>
            <summary>Product-label versions and declarations</summary>
            <form onSubmit={(event) => submit('createProductLabel', event, {
              productId: field(event, 'productId'), versionNumber: Number(field(event, 'versionNumber')),
              effectiveDate: field(event, 'effectiveDate'), labelText: field(event, 'labelText'),
              declarations: labelDeclarations,
            })}>
              <fieldset disabled={disabled}>
                <SelectField label="Product" name="productId" options={products} disabled={disabled} />
                <div className="registry-grid">
                  <label>Label version<input name="versionNumber" type="number" min="1" required /></label>
                  <label>Effective date<input name="effectiveDate" type="date" required /></label>
                </div>
                <label>Label text<textarea name="labelText" required maxLength={60000} /></label>
                <h4>Allergen declarations for this version</h4>
                {labelDeclarations.map((item, index) => (
                  <div className="registry-row" key={index}>
                    <label>Allergen<select required value={item.allergenId} onChange={(event) =>
                      setLabelDeclarations((current) => current.map((entry, i) =>
                        i === index ? { ...entry, allergenId: event.target.value } : entry))}>
                      <option value="">Select allergen</option>
                      {allergens.map((allergen) => <option key={allergen.id} value={allergen.id}>{allergen.label}</option>)}
                    </select></label>
                    <label>Declaration type<select value={item.declarationType} onChange={(event) =>
                      setLabelDeclarations((current) => current.map((entry, i) =>
                        i === index ? { ...entry, declarationType: event.target.value } : entry))}>
                      <option>CONTAINS</option><option>CROSS_CONTACT</option><option>MAY_CONTAIN</option>
                    </select></label>
                    <button type="button" disabled={disabled} onClick={() =>
                      setLabelDeclarations((current) => current.filter((_, i) => i !== index))}>Remove</button>
                  </div>
                ))}
                <button type="button" disabled={disabled || labelDeclarations.length >= 50 || allergens.length === 0}
                  onClick={() => setLabelDeclarations((current) => [...current, { allergenId: '', declarationType: 'CONTAINS' }])}>
                  Add declaration
                </button>
                <button type="submit" disabled={products.length === 0}>Create immutable label version</button>
              </fieldset>
            </form>
          </details>

          <details>
            <summary>Facilities and production</summary>
            <form onSubmit={(event) => submitText('createFacility', event, ['name', 'reference'])}>
              <fieldset disabled={disabled}>
                <div className="registry-grid">
                  <label>Facility name<input name="name" required maxLength={255} /></label>
                  <label>Facility reference<input name="reference" required maxLength={100} /></label>
                </div>
                <button type="submit">Create facility</button>
              </fieldset>
            </form>
            <form onSubmit={(event) => submitWithData('createProductionLot', event, (data) => ({
              facilityId: String(data.get('facilityId') ?? '').trim(),
              productId: String(data.get('productId') ?? '').trim(),
              lotCode: String(data.get('lotCode') ?? '').trim(),
              producedOn: String(data.get('producedOn') ?? '').trim(),
              consumptions: lotConsumptions,
            }))}>
              <fieldset disabled={disabled}>
                <div className="registry-grid">
                  <SelectField label="Facility" name="facilityId" options={facilities} disabled={disabled} />
                  <SelectField label="Product" name="productId" options={products} disabled={disabled} />
                  <label>Lot code<input name="lotCode" required maxLength={100} /></label>
                  <label>Produced on<input name="producedOn" type="date" required /></label>
                </div>
                <h4>Actual ingredient-version consumption</h4>
                {lotConsumptions.map((item, index) => (
                  <div className="registry-row" key={index}>
                    <label>Consumed ingredient version<select required value={item.ingredientVersionId} onChange={(event) =>
                      setLotConsumptions((current) => current.map((entry, i) =>
                        i === index ? { ...entry, ingredientVersionId: event.target.value } : entry))}>
                      <option value="">Select ingredient version</option>
                      {versions.map((version) => <option key={version.id} value={version.id}>{version.label}</option>)}
                    </select></label>
                    <label>Supplier lot code<input required maxLength={100} value={item.supplierLotCode} onChange={(event) =>
                      setLotConsumptions((current) => current.map((entry, i) =>
                        i === index ? { ...entry, supplierLotCode: event.target.value } : entry))} /></label>
                    <button type="button" disabled={disabled || lotConsumptions.length === 1} onClick={() =>
                      setLotConsumptions((current) => current.filter((_, i) => i !== index))}>Remove</button>
                  </div>
                ))}
                <button type="button" disabled={disabled || lotConsumptions.length >= 50 || versions.length === 0}
                  onClick={() => setLotConsumptions((current) => [...current, { ingredientVersionId: '', supplierLotCode: '' }])}>
                  Add consumed ingredient
                </button>
                <button type="submit" disabled={facilities.length === 0 || products.length === 0 || versions.length === 0}>
                  Record lot and actual consumption
                </button>
              </fieldset>
            </form>
          </details>

          <details>
            <summary>Shipments and lot links</summary>
            <form onSubmit={(event) => submitWithData('createShipment', event, (data) => ({
              reference: String(data.get('reference') ?? '').trim(),
              shippedOn: String(data.get('shippedOn') ?? '').trim(),
              status: String(data.get('status') ?? ''),
              productionLotIds: data.getAll('productionLotIds').map((item) => String(item).trim()),
            }))}>
              <fieldset disabled={disabled}>
                <div className="registry-grid">
                  <label>Shipment reference<input name="reference" required maxLength={100} /></label>
                  <label>Shipment date<input name="shippedOn" type="date" required /></label>
                  <label>Recorded status<select name="status" defaultValue="PLANNED">
                    <option>PLANNED</option><option>SHIPPED</option><option>DELIVERED</option>
                  </select></label>
                </div>
                <SelectField label="Included production lots" name="productionLotIds" options={lots} disabled={disabled} multiple />
                <button type="submit" disabled={lots.length === 0}>Create shipment with lot links</button>
              </fieldset>
            </form>
          </details>
        </>
      )}
    </section>
  );
}
