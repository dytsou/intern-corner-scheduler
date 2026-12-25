import { useState } from 'react';
import ErrorMessage from './ErrorMessage';
import { parseRoster } from '../services/roster';

function RosterImport({ imported, onImport, onClear }) {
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
        <div className="form-group">
          <label htmlFor="roster-text">Paste a roster</label>
          <textarea
            id="roster-text"
            rows="5"
            spellCheck="false"
            aria-describedby="roster-help"
            value={text}
            onChange={(e) => setText(e.target.value)}
          />
        </div>
        <div className="form-group">
          <label htmlFor="roster-file">Or choose a CSV file</label>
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
        <p className="roster-summary" role="status">
          Roster loaded. People: {imported.roster.length}, hosts:{' '}
          {imported.hosts}, same-once pairs: {imported.same_once_pairs.length},
          never-together pairs: {imported.never_together_pairs.length}.
        </p>
      )}
      <div className="button-row">
        <button
          type="button"
          className="btn-secondary"
          onClick={() => importRoster(text)}
        >
          Import roster
        </button>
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
