import { useState } from 'react';
import ErrorMessage from './ErrorMessage';
import { parseRoster } from '../services/roster';

// Shown as the placeholder. A user who copies it gets a roster that imports.
const ROSTER_EXAMPLE = [
  'name,host,same_once,never_together',
  '林雅婷,1,,',
  '李怡君,1,,',
  '王小明,,陳美玲,',
  '陳美玲,,,',
].join('\n');

const TABS = [
  { id: 'paste', label: 'Paste text' },
  { id: 'file', label: 'CSV file' },
];

function RosterImport({ imported, onImport, onClear }) {
  const [tab, setTab] = useState('paste');
  const [text, setText] = useState('');
  const [error, setError] = useState(null);

  const importRoster = (source) => {
    try {
      onImport(parseRoster(source));
      setError(null);
    } catch (err) {
      setError(err.message);
    }
  };

  const handleFileChange = async (e) => {
    const [file] = e.target.files;
    // Without this, the browser sends no change event for the same file.
    e.target.value = '';
    if (!file) return;

    try {
      const source = new TextDecoder('utf-8', { fatal: true }).decode(
        await file.arrayBuffer()
      );
      setText(source);
      importRoster(source);
    } catch (err) {
      setError(
        err instanceof TypeError
          ? `${file.name} is not UTF-8. In Excel, save it as "CSV UTF-8" and choose it again.`
          : `${file.name} could not be read. ${err.message}`
      );
    }
  };

  const handleClear = () => {
    setText('');
    setError(null);
    onClear();
  };

  // Arrow keys move between tabs, as the tab pattern asks.
  const handleTabKey = (e) => {
    const step = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
    if (!step) return;
    e.preventDefault();
    const index = TABS.findIndex(({ id }) => id === tab);
    const next = TABS[(index + step + TABS.length) % TABS.length].id;
    setTab(next);
    document.getElementById(`roster-tab-${next}`).focus();
  };

  return (
    <fieldset className="pair-rule">
      <legend>Roster (optional)</legend>
      <small id="roster-help">
        Use names instead of numbers. Give one name per line, or a header row
        with <code>name</code> and any of <code>host</code>,{' '}
        <code>same_once</code> and <code>never_together</code>. Separate several
        names in one cell with semicolons. Importing replaces the participants
        and pairs below.
      </small>
      <div className="roster-inputs">
        <div role="tablist" aria-label="Roster source" className="tab-list">
          {TABS.map(({ id, label }) => (
            <button
              key={id}
              type="button"
              role="tab"
              id={`roster-tab-${id}`}
              className="tab"
              aria-selected={tab === id}
              aria-controls={`roster-panel-${id}`}
              tabIndex={tab === id ? 0 : -1}
              onClick={() => setTab(id)}
              onKeyDown={handleTabKey}
            >
              {label}
            </button>
          ))}
        </div>
        <div
          role="tabpanel"
          id="roster-panel-paste"
          aria-labelledby="roster-tab-paste"
          className="form-group"
          hidden={tab !== 'paste'}
        >
          <label htmlFor="roster-text">Paste a roster</label>
          <textarea
            id="roster-text"
            rows="6"
            spellCheck="false"
            placeholder={ROSTER_EXAMPLE}
            aria-describedby="roster-help"
            value={text}
            onChange={(e) => setText(e.target.value)}
          />
          <div className="button-row">
            <button
              type="button"
              className="btn-secondary"
              onClick={() => importRoster(text)}
            >
              Import roster
            </button>
          </div>
        </div>
        <div
          role="tabpanel"
          id="roster-panel-file"
          aria-labelledby="roster-tab-file"
          className="form-group"
          hidden={tab !== 'file'}
        >
          <label htmlFor="roster-file">Choose a CSV file</label>
          <input
            type="file"
            id="roster-file"
            accept=".csv"
            aria-describedby="roster-help"
            onChange={handleFileChange}
          />
        </div>
      </div>
      <ErrorMessage message={error} onDismiss={() => setError(null)} />
      {imported && (
        <output className="roster-summary">
          Roster loaded. People: {imported.roster.length}, hosts:{' '}
          {imported.hosts}, same-once pairs: {imported.same_once_pairs.length},
          never-together pairs: {imported.never_together_pairs.length}.
        </output>
      )}
      <div className="button-row">
        {imported && (
          <button type="button" className="btn-secondary" onClick={handleClear}>
            Clear roster
          </button>
        )}
      </div>
    </fieldset>
  );
}

export default RosterImport;
