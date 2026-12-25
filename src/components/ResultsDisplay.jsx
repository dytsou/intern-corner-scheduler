import { useState } from 'react';
import Statistics from './Statistics';
import RoundSelector from './RoundSelector';
import TableAssignments from './TableAssignments';
import PairStatus from './PairStatus';
import { scheduleToCsv } from '../services/roster';

function ResultsDisplay({ schedule, onReset }) {
  const [currentRound, setCurrentRound] = useState(0);
  // Excel needs the BOM to read Chinese names.
  const csv = `\uFEFF${scheduleToCsv(schedule)}`;

  return (
    <section className="card" id="results-section">
      <h2>Schedule Results</h2>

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
