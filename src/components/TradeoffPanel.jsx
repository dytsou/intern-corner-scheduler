import { useEffect, useRef } from 'react';
import { hasSolution } from '../services/cpSatScheduler';
import {
  NO_TRADEOFF,
  TRADEOFFS,
  describeTradeoff,
} from '../services/tradeoffs';

function TradeoffPanel({ failure, onChoose }) {
  const panel = useRef(null);
  const options = failure.tradeoffs.filter((option) =>
    hasSolution(option.solver_status)
  );
  const failed = failure.tradeoffs.filter(
    (option) => !options.includes(option)
  );

  // The loading screen held the focus and is gone now.
  useEffect(() => {
    panel.current.focus();
  }, []);

  return (
    <section
      ref={panel}
      className="card"
      id="tradeoff-section"
      tabIndex={-1}
      aria-labelledby="tradeoff-title"
    >
      <h2 id="tradeoff-title">No schedule yet</h2>
      <p role="alert">{failure.message}</p>
      <p>
        {options.length > 0
          ? 'Choose the kind of rule to bend. Every other rule and the number of rounds stay the same.'
          : NO_TRADEOFF}
      </p>
      {options.length > 0 && (
        <ul className="tradeoff-options">
          {options.map((option) => (
            <li key={option.tradeoff}>
              <button
                type="button"
                className="btn-secondary"
                aria-describedby={`tradeoff-${option.tradeoff}`}
                onClick={() => onChoose(option)}
              >
                {TRADEOFFS[option.tradeoff].label}
              </button>
              <p id={`tradeoff-${option.tradeoff}`}>
                {describeTradeoff(option)}
              </p>
            </li>
          ))}
        </ul>
      )}
      {failed.map(({ tradeoff }) => (
        <p key={tradeoff}>{TRADEOFFS[tradeoff].label}: no schedule found.</p>
      ))}
    </section>
  );
}

export default TradeoffPanel;
