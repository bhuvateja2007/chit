import React, {useState} from 'react';
import {ChitsTournamentGameState} from '../chitsEngine';
import {THEME} from '../constants';

export interface DecisionsArbiterModalProps {
  isOpen: boolean;
  onClose: () => void;
  gameState: ChitsTournamentGameState;
  resolvePlayerName: (id: string | null | undefined) => string;
  onApplyRecommendedSuspect?: (chitIndex: number) => void;
}

interface DecisionAnalysisResponse {
  model: string;
  deceptionProbability: number | null;
  deceptionConfidence: number | null;
  recommendedSuspect: string | null;
  suspectProbabilities: Record<string, number> | null;
  suspectConfidence: number | null;
  intrigueScore: number | null;
  intrigueNormalized: number | null;
  intrigueConfidence: number | null;
  intrigueLegend: Record<string, string> | null;
}

export function DecisionsArbiterModal({
  isOpen,
  onClose,
  gameState,
  resolvePlayerName,
  onApplyRecommendedSuspect,
}: DecisionsArbiterModalProps) {
  const [parlorNote, setParlorNote] = useState(
    'Seat 2 hesitated before confirming their folded chit, while Seat 4 leads in cumulative LC points.',
  );
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [analysis, setAnalysis] = useState<DecisionAnalysisResponse | null>(
    null,
  );

  if (!isOpen) return null;

  const suspectChits = gameState.chits.filter(
    (c) => c.index !== gameState.policeChitIndex,
  );

  const handleRunDecision = async () => {
    setLoading(true);
    setError(null);
    try {
      const suspectsPayload = suspectChits.map((c) => ({
        chitIndex: c.index,
        playerName: c.claimedByPlayerId
          ? resolvePlayerName(c.claimedByPlayerId)
          : `Seat ${c.index + 1}`,
        lcPoints: c.claimedByPlayerId
          ? gameState.lcTotals?.[c.claimedByPlayerId] ?? 0
          : 0,
      }));

      const res = await fetch('/api/decisions/analyze-parlor', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({
          round: gameState.round,
          maxRounds: gameState.maxRounds,
          phase: gameState.phase,
          policeName: resolvePlayerName(gameState.policePlayerId),
          suspects: suspectsPayload,
          parlorNote: parlorNote.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(
          data?.error ||
            `Gemini Decision-1 request failed with status ${res.status}.`,
        );
        setAnalysis(null);
        return;
      }
      setAnalysis(data as DecisionAnalysisResponse);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Network error contacting Gemini Decision-1 server route.',
      );
      setAnalysis(null);
    } finally {
      setLoading(false);
    }
  };

  const recommendedIndex = (() => {
    if (!analysis?.recommendedSuspect) return null;
    const match = analysis.recommendedSuspect.match(/chit_(\d+)/);
    if (!match) return null;
    const zeroBased = Number(match[1]) - 1;
    return zeroBased >= 0 && zeroBased < 5 ? zeroBased : null;
  })();

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="decisions-arbiter-title"
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4"
      style={{backgroundColor: 'rgba(10, 9, 13, 0.88)'}}>
      <div className="w-full max-w-lg rounded-2xl border-2 border-[#D9A441]/70 bg-[#17141F] p-4 sm:p-5 text-[#F5EAD6] shadow-2xl flex flex-col gap-3 max-h-[calc(100dvh-24px)] overflow-y-auto">
        <div className="flex items-center justify-between gap-2 border-b border-[#D9A441]/25 pb-2">
          <div>
            <h2
              id="decisions-arbiter-title"
              style={{fontFamily: THEME.fontDisplay}}
              className="text-lg sm:text-xl font-black text-[#F3CF7A] tracking-wider">
              Royal Parlor Arbiter
            </h2>
            <p className="text-xs text-[#F5EAD6]/70">
              Calibrated bluff check, suspect ranking & intrigue rubric via{' '}
              <span className="font-mono text-[#F3CF7A]">gemini-decision-1</span>
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[40px] px-3 py-1.5 rounded-lg bg-[#241F2E] hover:bg-[#312A3F] border border-[#D9A441]/40 text-xs font-bold text-[#F5EAD6] cursor-pointer whitespace-nowrap shrink-0">
            Close
          </button>
        </div>

        <div className="space-y-1.5 text-left">
          <label
            htmlFor="parlor-observation-input"
            className="block text-xs font-bold text-[#F3CF7A]">
            Table Observation & Bluff Notes
          </label>
          <textarea
            id="parlor-observation-input"
            rows={2}
            value={parlorNote}
            onChange={(e) => setParlorNote(e.target.value)}
            placeholder="Describe table cues, chit draw timing, or suspect claims..."
            className="w-full rounded-xl bg-[#110F17] border border-[#D9A441]/40 px-3 py-2 text-xs text-[#F5EAD6] focus:outline-none focus:border-[#F3CF7A]"
          />
        </div>

        <button
          type="button"
          disabled={loading || !parlorNote.trim()}
          onClick={handleRunDecision}
          className="w-full min-h-[44px] py-2.5 px-4 rounded-xl bg-[#D9A441] hover:bg-[#F3CF7A] disabled:bg-[#2A2533] disabled:text-[#8E8270] text-[#1A1208] font-black text-xs tracking-wider transition-colors cursor-pointer whitespace-nowrap">
          {loading
            ? 'Evaluating with Gemini Decision-1...'
            : 'Score & Decide Table Cues'}
        </button>

        {error && (
          <div className="rounded-xl border border-[#E0485A]/60 bg-[#35121B] p-3 text-xs text-[#FFD5DB]">
            {error}
          </div>
        )}

        {analysis && (
          <div className="space-y-2.5 text-left">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <div className="rounded-xl border border-[#D9A441]/30 bg-[#110F17] p-3">
                <div className="text-[11px] text-[#F5EAD6]/70 font-semibold">
                  Bluff / Deception Signal (noul)
                </div>
                <div className="mt-1 text-lg font-mono font-black tabular-nums text-[#F3CF7A]">
                  {analysis.deceptionProbability !== null
                    ? `${Math.round(analysis.deceptionProbability * 100)}% Yes`
                    : 'N/A'}
                </div>
                <div className="text-[11px] text-[#F5EAD6]/60 font-mono tabular-nums">
                  Confidence:{' '}
                  {analysis.deceptionConfidence !== null
                    ? `${Math.round(analysis.deceptionConfidence * 100)}%`
                    : '—'}
                </div>
              </div>

              <div className="rounded-xl border border-[#D9A441]/30 bg-[#110F17] p-3">
                <div className="text-[11px] text-[#F5EAD6]/70 font-semibold">
                  Parlor Intrigue Rubric (score)
                </div>
                <div className="mt-1 text-lg font-mono font-black tabular-nums text-[#F3CF7A]">
                  {analysis.intrigueScore !== null
                    ? `${analysis.intrigueScore.toFixed(2)} / 3.00`
                    : 'N/A'}
                </div>
                <div className="text-[11px] text-[#F5EAD6]/60 font-mono tabular-nums">
                  Normalized:{' '}
                  {analysis.intrigueNormalized !== null
                    ? `${Math.round(analysis.intrigueNormalized * 100)}%`
                    : '—'}
                </div>
              </div>
            </div>

            <div className="rounded-xl border border-[#4A8FE7]/40 bg-[#110F17] p-3 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold text-[#8CC4FF]">
                  Suspect Choice Distribution (choice)
                </span>
                <span className="text-xs font-mono tabular-nums text-[#F3CF7A]">
                  Top: {analysis.recommendedSuspect || '—'}
                </span>
              </div>

              {analysis.suspectProbabilities && (
                <div className="space-y-1">
                  {Object.entries(analysis.suspectProbabilities).map(
                    ([key, prob]) => {
                      const pct = Math.round(Number(prob) * 100);
                      return (
                        <div
                          key={key}
                          className="flex items-center justify-between text-xs font-mono tabular-nums">
                          <span className="text-[#F5EAD6]/85">
                            {key.replace('_', ' #').toUpperCase()}
                          </span>
                          <span className="text-[#F3CF7A] font-bold">
                            {pct}%
                          </span>
                        </div>
                      );
                    },
                  )}
                </div>
              )}

              {recommendedIndex !== null &&
                gameState.phase === 'DEDUCTION' &&
                onApplyRecommendedSuspect && (
                  <button
                    type="button"
                    onClick={() => {
                      onApplyRecommendedSuspect(recommendedIndex);
                      onClose();
                    }}
                    className="w-full min-h-[40px] mt-1 py-2 px-3 rounded-lg bg-[#213B63] hover:bg-[#2B4D82] border border-[#4A8FE7]/60 text-xs font-bold text-[#F5EAD6] cursor-pointer whitespace-nowrap">
                    Highlight Recommended Suspect (Chit #{recommendedIndex + 1})
                  </button>
                )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
