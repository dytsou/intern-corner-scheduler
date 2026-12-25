import { useState } from 'react';
import ErrorMessage from './ErrorMessage';
import { parseRoster } from '../services/roster';

// Shown as the placeholder of the names box. Copying it gives a roster that imports.
const NAMES_EXAMPLE = ['林雅婷', '李怡君', '王小明', '陳美玲'].join('\n');

const MODES = [
  { id: 'manual', label: 'Enter numbers' },
  { id: 'paste', label: 'Paste names' },
  { id: 'file', label: 'Import CSV' },
];

function RosterImport({ mode, onModeChange, imported, onImport, onClear }) {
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

  // Typing the numbers means no roster. The numbers stay as they are.
  const chooseMode = (next) => {
    onModeChange(next);
    setError(null);
    if (next === 'manual') onClear();
  };

  const handleClear = () => {
    setText('');
    chooseMode('manual');
  };

  // Arrow keys move between modes, as the tab pattern asks.
  const handleTabKey = (e) => {
    const step = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
    if (!step) return;
    e.preventDefault();
    const index = MODES.findIndex(({ id }) => id === mode);
    const next = MODES[(index + step + MODES.length) % MODES.length].id;
    chooseMode(next);
    document.getElementById(`roster-tab-${next}`).focus();
  };

  return (
    <div className="participant-source">
      <h3 id="participants-title">Participants</h3>
      <div
        role="tablist"
        aria-labelledby="participants-title"
        className="tab-list"
      >
        {MODES.map(({ id, label }) => (
          <button
            key={id}
            type="button"
            role="tab"
            id={`roster-tab-${id}`}
            className="tab"
            aria-selected={mode === id}
            aria-controls={`roster-panel-${id}`}
            tabIndex={mode === id ? 0 : -1}
            onClick={() => chooseMode(id)}
            onKeyDown={handleTabKey}
          >
            {label}
          </button>
        ))}
      </div>

      <div
        role="tabpanel"
        id="roster-panel-manual"
        aria-labelledby="roster-tab-manual"
        className="form-group"
        hidden={mode !== 'manual'}
      >
        <small>Type the number of participants and tables below.</small>
      </div>

      <div
        role="tabpanel"
        id="roster-panel-paste"
        aria-labelledby="roster-tab-paste"
        className="form-group"
        hidden={mode !== 'paste'}
      >
        <label htmlFor="roster-text">Names or CSV text</label>
        <textarea
          id="roster-text"
          rows="6"
          spellCheck="false"
          placeholder={NAMES_EXAMPLE}
          aria-describedby="roster-paste-help"
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
        <small id="roster-paste-help">
          One name per line. To mark hosts or pairs, paste CSV text with a
          header row.
        </small>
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
        hidden={mode !== 'file'}
      >
        <label htmlFor="roster-file">Choose a CSV file</label>
        <input
          type="file"
          id="roster-file"
          accept=".csv"
          aria-describedby="roster-csv-help"
          onChange={handleFileChange}
        />
        <small id="roster-csv-help">
          Columns: <code>name</code>, <code>host</code>, <code>same_once</code>,
          and <code>never_together</code>. The headers 姓名, 桌長, 同桌一次, and
          不同桌 also work. In Excel, save the file as &quot;CSV UTF-8&quot;.
        </small>
      </div>

      <ErrorMessage message={error} onDismiss={() => setError(null)} />
      {imported && (
        <div className="roster-status">
          <output className="roster-summary">
            Roster loaded. People: {imported.roster.length}, hosts:{' '}
            {imported.hosts}, same-once pairs: {imported.same_once_pairs.length}
            , never-together pairs: {imported.never_together_pairs.length}.
          </output>
          <button type="button" className="btn-secondary" onClick={handleClear}>
            Clear roster
          </button>
        </div>
      )}
    </div>
  );
}

export default RosterImport;
