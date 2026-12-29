import { useEffect, useRef, useState } from 'react';
import Button from './Button.jsx';
import Badge from './Badge.jsx';
import { canAttestRequirement } from '../services/requirementReviewStore.js';
import './RequirementReviewModal.css';

const STATUS_TONES = {
  missing: 'danger',
  partial: 'warning',
  unverified: 'neutral',
};

const DECISION_OPTIONS = [
  {
    value: 'confirmed',
    label: 'I genuinely have this skill',
    hint: 'Explicitly confirm possession of this skill.',
  },
  {
    value: 'related',
    label: 'I have related experience',
    hint: 'Describe work or study that shows a transferable capability.',
  },
  {
    value: 'skipped',
    label: 'Skip this requirement',
    hint: 'Do not add anything for this requirement.',
  },
  {
    value: 'unverified',
    label: 'Leave unverified',
    hint: 'Come back to this later.',
  },
];

export default function RequirementReviewModal({ isOpen, ...props }) {
  return isOpen ? <ReviewDialog {...props} /> : null;
}

function ReviewDialog({
  onClose,
  requirements,
  initialReviews = {},
  onSave,
  isSaving = false,
  error = '',
}) {
  // A new dialog mounts for each open; edits are never reset by parent renders.
  const [draft, setDraft] = useState(() => Object.fromEntries(
    (requirements || []).filter((req) => initialReviews[req.id])
      .map((req) => [req.id, { ...initialReviews[req.id] }]),
  ));
  const dialogRef = useRef(null);
  const previousFocusRef = useRef(null);

  useEffect(() => {
    previousFocusRef.current = document.activeElement;
    const timer = setTimeout(() => dialogRef.current?.focus(), 0);
    return () => {
      clearTimeout(timer);
      previousFocusRef.current?.focus?.();
    };
  }, []);

  useEffect(() => {
    const handler = (e) => {
      if (e.key === 'Escape' && !isSaving) {
        e.stopPropagation();
        onClose();
      } else if (e.key === 'Tab') {
        const focusables = dialogRef.current?.querySelectorAll(
          'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])',
        );
        if (!focusables || focusables.length === 0) return;
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };

    document.addEventListener('keydown', handler);
    return () => document.removeEventListener('keydown', handler);
  }, [onClose, isSaving]);

  const setDecision = (reqId, decision) =>
    setDraft((prev) => ({
      ...prev,
      [reqId]: { ...(prev[reqId] || {}), decision },
    }));

  const setContext = (reqId, context) =>
    setDraft((prev) => ({
      ...prev,
      [reqId]: { ...(prev[reqId] || {}), context },
    }));

  const reviewedCount = Object.values(draft).filter((d) => d.decision).length;
  const total = (requirements || []).length;

  return (
    <div
      className="modal-backdrop"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className="requirement-review-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="review-modal-title"
        ref={dialogRef}
        tabIndex={-1}
      >
        <header className="modal-header">
          <h2 id="review-modal-title">Review Requirements</h2>
          <button
            type="button"
            className="modal-close"
            onClick={onClose}
            disabled={isSaving}
            aria-label="Close review"
          >
            ×
          </button>
        </header>

        <p className="modal-intro">
          These requirements appear in the job posting but are not clearly
          supported by your profile. Review them carefully and select only the
          capabilities you genuinely possess. Confirmed skills apply only to this application and are your own attestation, not independent verification.
        </p>

        <div className="modal-body">
          {(requirements || []).map((req) => {
            const d = draft[req.id] || {};
            const needsContext =
              d.decision === 'confirmed' || d.decision === 'related';
            return (
              <section key={req.id} className="review-item">
                <header className="review-item-header">
                  <div>
                    <h3>{req.requirement}</h3>
                    <div className="review-item-meta">
                      <Badge tone={STATUS_TONES[req.status] || 'neutral'}>
                        {req.status}
                      </Badge>
                      <span>
                        {req.importance === 'required' ? 'Required' : 'Preferred'}
                      </span>
                      {req.category && <span>{req.category}</span>}
                    </div>
                  </div>
                </header>

                {req.sourceQuote && <p><strong>Job posting:</strong> {req.sourceQuote}</p>}
                {req.aiSuggestion && <p>AI suggestion (not verified): {req.aiSuggestion.explanation}</p>}
                {!canAttestRequirement(req) && <p>To confirm this requirement, add the actual qualification, dates or specific capability to your Career Profile and re-run the match.</p>}
                {req.explanation && (
                  <p className="review-item-explanation">{req.explanation}</p>
                )}

                {req.evidence?.length > 0 && (
                  <details className="review-item-evidence">
                    <summary>Show related evidence</summary>
                    {req.evidence.map((e, i) => (
                      <div key={i} className="review-evidence-item">
                        <strong>{e.sourceTitle}</strong>
                        <p>{e.text}</p>
                      </div>
                    ))}
                  </details>
                )}

                <fieldset className="review-options" disabled={isSaving}>
                  <legend>Your decision</legend>
                  {DECISION_OPTIONS.filter((opt) => opt.value !== 'confirmed' || canAttestRequirement(req)).map((opt) => (
                    <label key={opt.value} className="review-option">
                      <input
                        type="radio"
                        name={`decision-${req.id}`}
                        value={opt.value}
                        checked={d.decision === opt.value}
                        onChange={() => setDecision(req.id, opt.value)}
                      />
                      <span>
                        <strong>{opt.label}</strong>
                        <small>{opt.hint}</small>
                      </span>
                    </label>
                  ))}
                  {d.decision && <button type="button" className="modal-close" onClick={()=>setDraft(prev=>{const next={...prev}; delete next[req.id]; return next;})}>Clear decision</button>}
                </fieldset>

                {needsContext && (
                  <label className="review-context">
                    <span>
                      Optional context (real project, role, or training where you
                      used this)
                    </span>
                    <textarea
                      rows={2}
                      disabled={isSaving}
                      value={d.context || ''}
                      onChange={(e) => setContext(req.id, e.target.value)}
                      placeholder="e.g., Used this in a personal project in 2023"
                    />
                  </label>
                )}
              </section>
            );
          })}
        </div>

        {error && <p role="alert" className="form-error">{error}</p>}
        <footer className="modal-footer">
          <span className="review-summary">
            {reviewedCount} of {total} reviewed
          </span>
          <div className="modal-actions">
            <Button variant="secondary" onClick={onClose} disabled={isSaving}>
              Cancel
            </Button>
            <Button onClick={() => onSave(draft)} disabled={isSaving}>{isSaving ? 'Saving…' : 'Save Review'}</Button>
          </div>
        </footer>
      </div>
    </div>
  );
}