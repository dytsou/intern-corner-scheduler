import { useState } from 'react';
import ScheduleForm from './components/ScheduleForm';
import ResultsDisplay from './components/ResultsDisplay';
import ErrorMessage from './components/ErrorMessage';
import Header from './components/Header';
import GenerationLoadingScreen from './components/GenerationLoadingScreen';
import TradeoffPanel from './components/TradeoffPanel';
import Footer from './components/Footer';
import {
  cancelScheduleSolve,
  solveScheduleLocally,
} from './services/schedulerClient';
import { TRADEOFFS, describeFailure } from './services/tradeoffs';
import './App.css';

function App() {
  const [schedule, setSchedule] = useState(null);
  const [error, setError] = useState(null);
  const [failure, setFailure] = useState(null);
  const [tradingOff, setTradingOff] = useState(false);
  const [loading, setLoading] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [statusMessage, setStatusMessage] = useState('');

  const handleScheduleSubmit = async (formData) => {
    setError(null);
    setFailure(null);
    setTradingOff(false);
    setLoading(true);
    setStatusMessage('Generating schedule in your browser…');

    try {
      const result = await solveScheduleLocally(formData, {
        onStatus(stage, kind) {
          if (stage === 'solving') {
            setStatusMessage('Solving in a browser worker…');
          } else {
            setTradingOff(true);
            setStatusMessage(
              `No schedule that keeps every rule was found. Trying a trade-off: ${TRADEOFFS[kind].label}…`
            );
          }
        },
      });
      const solverStatus = String(result.solver_status).toUpperCase();

      if (solverStatus === 'OPTIMAL' || solverStatus === 'FEASIBLE') {
        setSchedule({ ...result, roster: formData.roster });
        setStatusMessage(
          `Schedule generated locally. Solver status: ${solverStatus}.`
        );
      } else if (result.tradeoffs) {
        setStatusMessage('');
        setFailure({
          message: describeFailure(solverStatus, formData.time_limit_seconds),
          tradeoffs: result.tradeoffs.map((option) => ({
            ...option,
            roster: formData.roster,
          })),
        });
      } else if (solverStatus === 'MODEL_INVALID') {
        setStatusMessage('');
        setError(
          'The browser solver rejected this schedule model. Check the inputs and try again.'
        );
      } else {
        setStatusMessage('');
        setError(
          `The browser solver stopped with status ${solverStatus || 'unknown'}. You can review the inputs and try again.`
        );
      }
    } catch (err) {
      if (err?.name === 'AbortError') {
        setStatusMessage(
          'Schedule generation was cancelled. The browser worker has stopped.'
        );
        return;
      }
      const detail = err instanceof Error ? err.message : String(err);
      setStatusMessage('');
      setError(
        `The browser solver could not start or finish. ${detail || 'Please try again.'}`
      );
    } finally {
      setLoading(false);
    }
  };

  const handleCancelSchedule = async () => {
    if (cancelling) return;

    setCancelling(true);
    setStatusMessage('Stopping the browser worker…');
    setError(null);
    try {
      await cancelScheduleSolve();
    } catch (err) {
      const detail = err instanceof Error ? err.message : String(err);
      setStatusMessage('The browser worker could not be stopped.');
      setError(detail || 'Try again after the current solve finishes.');
    } finally {
      setCancelling(false);
    }
  };

  const handleTradeoffChoice = (option) => {
    setFailure(null);
    setSchedule(option);
    setStatusMessage(
      `Schedule generated locally. Solver status: ${option.solver_status}.`
    );
  };

  const handleReset = () => {
    setSchedule(null);
    setError(null);
    setStatusMessage('');
  };

  return (
    <>
      <div
        className="container"
        aria-hidden={loading || undefined}
        inert={loading || undefined}
      >
        <Header />
        <div className="main-content">
          {statusMessage && (
            <p
              className="solver-status"
              role="status"
              aria-live="polite"
              aria-atomic="true"
            >
              {statusMessage}
            </p>
          )}
          {!schedule ? (
            <ScheduleForm
              onSubmit={handleScheduleSubmit}
              onCancel={handleCancelSchedule}
              onRosterImport={() => setFailure(null)}
              loading={loading}
              cancelling={cancelling}
            />
          ) : (
            <ResultsDisplay schedule={schedule} onReset={handleReset} />
          )}
          {failure && (
            <TradeoffPanel failure={failure} onChoose={handleTradeoffChoice} />
          )}
          {error && (
            <ErrorMessage message={error} onDismiss={() => setError(null)} />
          )}
        </div>
        <Footer />
      </div>
      {loading && (
        <GenerationLoadingScreen
          statusMessage={statusMessage}
          showStatus={tradingOff}
          cancelling={cancelling}
          error={error}
          onCancel={handleCancelSchedule}
          onDismissError={() => setError(null)}
        />
      )}
    </>
  );
}

export default App;
