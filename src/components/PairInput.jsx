import PersonPicker from './PersonPicker';

function PairInput({ pair, pairLabel, helpId, roster, onChange, onRemove }) {
  const renderParticipant = (field, label) => {
    if (roster) {
      return (
        <PersonPicker
          className={`pair-${field}`}
          label={label}
          describedBy={helpId}
          roster={roster}
          value={pair[field] ?? ''}
          onChange={(id) => onChange(field, id)}
        />
      );
    }

    const props = {
      className: `pair-${field}`,
      'aria-label': label,
      'aria-describedby': helpId,
      value: pair[field] ?? '',
      onChange: (e) =>
        onChange(field, Number.parseInt(e.target.value, 10) || ''),
    };

    return (
      <input
        {...props}
        type="number"
        placeholder={label}
        min="1"
        inputMode="numeric"
      />
    );
  };

  return (
    <fieldset className="pair-item">
      <legend className="visually-hidden">{pairLabel}</legend>
      <span className="pair-label" aria-hidden="true">
        PAIR
      </span>
      {renderParticipant('u', 'Participant 1')}
      <span>×</span>
      {renderParticipant('v', 'Participant 2')}
      <button
        type="button"
        className="remove-pair"
        onClick={onRemove}
        aria-label={`Remove ${pairLabel}`}
      >
        Remove
      </button>
    </fieldset>
  );
}

export default PairInput;
