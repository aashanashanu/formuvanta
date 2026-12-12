import { useEffect, useId, useState, type KeyboardEvent } from 'react';

export type JiraSearchOption = { id: string; label: string };

type Props = {
  label: string;
  placeholder: string;
  disabled?: boolean;
  value: JiraSearchOption | null;
  onChange: (value: JiraSearchOption | null) => void;
  search: (query: string) => Promise<JiraSearchOption[]>;
};

export default function JiraSearchSelect({ label, placeholder, disabled, value, onChange, search }: Props) {
  const id = useId();
  const [query, setQuery] = useState(value?.label ?? '');
  const [options, setOptions] = useState<JiraSearchOption[]>([]);
  const [status, setStatus] = useState('');
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);

  useEffect(() => {
    let active = true;
    if (value || query.trim().length < 3 || disabled) return;
    const timer = window.setTimeout(() => {
      setStatus('Searching Jira...');
      search(query.trim()).then((items) => {
        if (!active) return;
        setOptions(items);
        setStatus(items.length ? `${items.length} results available.` : 'No matches found.');
      }).catch((error: unknown) => {
        if (!active) return;
        setStatus(error instanceof Error ? error.message : 'Jira search failed.');
      });
    }, 300);
    return () => { active = false; window.clearTimeout(timer); };
  }, [query, value, disabled, search]);

  function choose(option: JiraSearchOption) {
    onChange(option);
    setQuery(option.label);
    setOptions([]);
    setStatus('');
    setOpen(false);
    setActiveIndex(-1);
  }

  function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === 'Escape') {
      setOpen(false);
    } else if (event.key === 'ArrowDown' && options.length) {
      event.preventDefault();
      setOpen(true);
      setActiveIndex((index) => Math.min(index + 1, options.length - 1));
    } else if (event.key === 'ArrowUp' && options.length) {
      event.preventDefault();
      setOpen(true);
      setActiveIndex((index) => Math.max(index - 1, 0));
    } else if (event.key === 'Enter' && open && options.length) {
      event.preventDefault();
      choose(options[activeIndex < 0 ? 0 : activeIndex]);
    }
  }

  return (
    <div className="jira-search">
      <label htmlFor={id}>{label}</label>
      <div className="jira-search-input">
        <input id={id} role="combobox" aria-autocomplete="list" aria-expanded={open && options.length > 0}
          aria-controls={`${id}-options`} aria-activedescendant={open && activeIndex >= 0 ? `${id}-option-${activeIndex}` : undefined}
          autoComplete="off" maxLength={100} disabled={disabled} placeholder={placeholder} value={query}
          onFocus={() => setOpen(true)} onKeyDown={onKeyDown}
          onBlur={(event) => {
            if (!event.currentTarget.parentElement?.contains(event.relatedTarget)) setOpen(false);
          }}
          onChange={(event) => {
            setQuery(event.target.value);
            if (value) onChange(null);
            setOptions([]);
            setStatus('');
            setActiveIndex(-1);
            setOpen(true);
          }} />
        {open && options.length > 0 && (
          <ul id={`${id}-options`} role="listbox" className="jira-search-options">
            {options.map((option, index) => (
              <li id={`${id}-option-${index}`} role="option" aria-selected={index === activeIndex} key={option.id}
                onMouseDown={(event) => event.preventDefault()} onClick={() => choose(option)}>
                {option.label}
              </li>
            ))}
          </ul>
        )}
      </div>
      <span className="registry-hint" role="status">{status || (!value && query.trim().length < 3 ? 'Type at least 3 characters to search.' : '')}</span>
    </div>
  );
}
