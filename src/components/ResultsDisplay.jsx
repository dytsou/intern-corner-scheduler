import { useEffect, useRef, useState } from 'react';
import Statistics from './Statistics';
import RoundSelector from './RoundSelector';
import TableAssignments from './TableAssignments';
import PairStatus from './PairStatus';
import { scheduleToCsv } from '../services/roster';
import { TRADEOFFS, describeTradeoff } from '../services/tradeoffs';

function ResultsDisplay({ schedule, onReset }) {
  const [currentRound, setCurrentRound] = useState(0);
  const notice = useRef(null);
  // Excel needs the BOM to read Chinese names.
  const csv = `\uFEFF${scheduleToCsv(schedule)}`;

  // The button that opened these results is gone, and it held the focus.
  useEffect(() => {
    notice.current?.focus();
  }, []);

  return (
    <section className="card" id="results-section">
      <h2>Schedule Results</h2>
      {schedule.tradeoff && (
        <p className="tradeoff-notice" ref={notice} tabIndex={-1}>
          <strong>This schedule does not keep every rule.</strong>{' '}
          {TRADEOFFS[schedule.tradeoff].label}: {describeTradeoff(schedule)}
        </p>
      )}

      <Statistics schedule={schedule} />

      <RoundSelector
        numRounds={schedule.rounds}
        currentRound={currentRound}
        onRoundChange={setCurrentRound}
      />

      <TableAssignments schedule={schedule} currentRound={currentRound} />

      <PairStatus schedule={schedule} />

      <div className="button-row">
        <a
          className="btn-secondary"
          href={`data:text/csv;charset=utf-8,${encodeURIComponent(csv)}`}
          download="schedule.csv"
        >
          Download CSV
        </a>
        <button type="button" className="btn-secondary" onClick={onReset}>
          Create New Schedule
        </button>
      </div>
    </section>
  );
}

export default ResultsDisplay;
