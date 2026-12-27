import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import useUnsavedChanges from '../hooks/useUnsavedChanges.js';
import Button from '../components/Button.jsx';
import Card from '../components/Card.jsx';
import Badge from '../components/Badge.jsx';
import PageHeader from '../components/PageHeader.jsx';
import EmptyState from '../components/EmptyState.jsx';
import ErrorState from '../components/ErrorState.jsx';
import RequirementReviewModal from '../components/RequirementReviewModal.jsx';
import { applicationJobAnalysis, applicationPath } from '../services/applicationNavigation.js';
import { loadProfileRecord, profileRevision } from '../services/careerProfileStore.js';
import { updateApplication } from '../services/applicationStore.js';
import {
  getRequirementId,
  getReviewableRequirements,
  pruneStaleReviews,
} from '../services/requirementReviewStore.js';
import './MatchAnalysis.css';

function relationshipTone(relationship) {
  const map = {
    EXACT_MATCH: 'success',
    ALIAS_MATCH: 'success',
    STRONG_CONTEXT_MATCH: 'success',
    PARTIAL_MATCH: 'warning',
    TRANSFERABLE: 'warning',
    RELATED_BUT_DIFFERENT: 'warning',
    MISSING: 'danger',
    UNVERIFIED: 'neutral',
  };
  return map[relationship] || 'neutral';
}

function labelize(value) {
  return String(value || '').replace(/_/g, ' ').toLowerCase();
}

function RequirementItem({ item, review }) {
  return (
    <div className="requirement-item">
      <div className="requirement-item-header">
        <div>
          <span className="requirement-text">{item.requirement}</span>
          <div className="requirement-meta">
            {item.relationship && (
              <Badge tone={relationshipTone(item.relationship)}>
                {labelize(item.relationship)}
              </Badge>
            )}
            {item.importance && (
              <span>
                {item.importance === 'required' ? 'Required' : 'Preferred'}
              </span>
            )}
            {item.category && <span>{item.category}</span>}
            {item.aiAssisted && <Badge tone="info">AI-assisted</Badge>}
            {review?.decision === 'confirmed' && (
              <Badge tone="success">You confirmed</Badge>
            )}
            {review?.decision === 'related' && (
              <Badge tone="warning">You noted related experience</Badge>
            )}
            {review?.decision === 'skipped' && (
              <Badge tone="neutral">You skipped</Badge>
            )}
            {review?.decision === 'unverified' && (
              <Badge tone="neutral">You left unverified</Badge>
            )}
          </div>
        </div>
        <span className="requirement-score">{item.score}%</span>
      </div>

      {item.explanation && (
        <p className="requirement-explanation">{item.explanation}</p>
      )}

      {review?.context && (
        <p className="requirement-explanation">
          <em>Your context:</em> {review.context}
        </p>
      )}

      {item.evidence?.length > 0 && (
        <div className="requirement-evidence">
          {item.evidence.map((evidence, index) => (
            <div key={`${evidence.sourceId}-${index}`} className="evidence-item">
              <strong>{evidence.sourceTitle}</strong>
              <p>{evidence.text}</p>
              <span className="evidence-source">Source: {evidence.sourceType}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function RequirementList({ items, reviewsById = {}, emptyText = 'Nothing to show.' }) {
  if (!items || items.length === 0) {
    return <p className="section-empty">{emptyText}</p>;
  }
  return (
    <div className="match-list">
      {items.map((item, index) => {
        const id = getRequirementId(item);
        return (
          <Card key={`${item.requirement}-${index}`}>
            <RequirementItem item={item} review={reviewsById[id]} />
          </Card>
        );
      })}
    </div>
  );
}

function AiStatusBanner({ matchAnalysis }) {
  const status = matchAnalysis.aiStatus;
  if (!status) return null;

  if (status === 'used') {
    return (
      <div className="profile-status">
        <Card>
          <p>
            AI-assisted terminology matching was applied to{' '}
            {matchAnalysis.aiAssistedCount} requirement
            {matchAnalysis.aiAssistedCount === 1 ? '' : 's'}. These are
            additional <em>related</em> relationships, not confirmed matches.
            All underlying evidence comes from your Career Profile.
          </p>
        </Card>
      </div>
    );
  }

  if (status === 'unavailable') {
    return (
      <div className="profile-status">
        <Card>
          <p>
            AI-assisted terminology matching was unavailable. The results below
            are the deterministic evidence-based comparison of your Career
            Profile against the job requirements.
          </p>
        </Card>
      </div>
    );
  }

  if (status === 'no_improvement') {
    return (
      <div className="profile-status">
        <Card>
          <p>
            AI-assisted terminology matching found no additional related
            relationships beyond what deterministic matching already identified.
          </p>
        </Card>
      </div>
    );
  }

  return null;
}

export default function MatchAnalysis({ application, setApplication }) {
  const navigate = useNavigate();
  const matchAnalysis = application.matchAnalysis;
  const jobAnalysis = applicationJobAnalysis(application);
  const applicationId = application.id;

  const [isReviewOpen, setIsReviewOpen] = useState(false);
  const [reviewError, setReviewError] = useState('');
  const reviews = application.requirementReviews || {};
  const [isSavingReview, setIsSavingReview] = useState(false);
  useUnsavedChanges(isReviewOpen);

  const reviewableRequirements = useMemo(() => {
    if (!matchAnalysis) return [];
    return getReviewableRequirements(matchAnalysis).map((req) => ({
      ...req,
      id: getRequirementId(req),
    }));
  }, [matchAnalysis]);

  if (!matchAnalysis || !jobAnalysis) {
    return (
      <div>
        <PageHeader
          title="Match Analysis"
          description="Compare your Career Profile with a Job Analysis."
        />
        <EmptyState
          title="No match analysis available"
          description="Run a match from the Job Analysis page first."
          actionLabel="Open Job Analysis"
          actionTo={applicationPath('job', applicationId)}
        />
      </div>
    );
  }

  const handleGeneratePackage = () => {
    navigate(applicationPath('documents', applicationId));
  };

  const handleSaveReview = async (draft) => {
    if (!applicationId) {
      setReviewError('Cannot save review without an application ID.');
      return;
    }

    if (isSavingReview) return;
    setIsSavingReview(true);
    setReviewError('');
    try {
      if (application.matchProfileRevision !== profileRevision(await loadProfileRecord())) {
        throw new Error('The Career Profile has changed or this match predates revision tracking. Re-run Job Analysis before reviewing skills.');
      }
      const existing = reviews;
      const pruned = pruneStaleReviews(matchAnalysis, existing);

      const merged = { ...pruned };
      for (const req of reviewableRequirements) {
        const d = draft[req.id];
        if (d?.decision) {
          merged[req.id] = {
            decision: d.decision,
            context: String(d.context || '').trim(),
            reviewedAt: new Date().toISOString(),
            snapshot: {
              requirement: req.requirement,
              importance: req.importance,
              category: req.category,
              status: req.status,
              relationship: req.relationship,
            },
          };
        }
      }

      const saved = await updateApplication(applicationId, {
        requirementReviews: merged,
        resumeNeedsReview: Boolean(application.generatedResume),
        letterNeedsReview: Boolean(application.coverLetter),
      }, { expectedRevision: application.revision ?? 0 });
      setApplication(saved);
      setIsReviewOpen(false);
      setReviewError('');
    } catch (err) {
      console.error('Review save error:', err);
      setReviewError(err.message || 'Could not save review. Please try again.');
    } finally {
      setIsSavingReview(false);
    }
  };

  return (
    <div>
      <PageHeader
        title="Match Analysis"
        description={`${jobAnalysis.job.title || 'Job'} at ${jobAnalysis.job.company || 'Company'}`}
        actions={
          <div className="button-row">
            {reviewableRequirements.length > 0 && applicationId && (
              <Button variant="secondary" onClick={() => setIsReviewOpen(true)}>
                Review Requirements ({reviewableRequirements.length})
              </Button>
            )}
            <Button onClick={handleGeneratePackage} size="lg">
              Generate Application Package
            </Button>
          </div>
        }
      />

      {reviewError && (
        <div className="profile-status">
          <ErrorState title="Review save failed" message={reviewError} />
        </div>
      )}

      <AiStatusBanner matchAnalysis={matchAnalysis} />

      <div className="analysis-overview">
        <Card>
          <p className="stat-label">Overall Match</p>
          <p className="match-value">{matchAnalysis.overallScore}%</p>
          <div className="match-track">
            <div
              className="match-fill"
              style={{ width: `${matchAnalysis.overallScore}%` }}
            />
          </div>
        </Card>
      </div>

      <div className="analysis-grid">
        <Card>
          <h2>Breakdown</h2>
          <div className="breakdown-list">
            {Object.entries(matchAnalysis.breakdown).map(([key, value]) => (
              <div className="breakdown-item" key={key}>
                <span>{key}</span>
                <span>{value}%</span>
              </div>
            ))}
          </div>
        </Card>
      </div>

      <div className="page-section">
        <h2>Strong Matches</h2>
        <RequirementList items={matchAnalysis.strongMatches} reviewsById={reviews} />
      </div>

      <div className="page-section">
        <h2>Related &amp; Transferable</h2>
        <RequirementList
          items={matchAnalysis.relatedOrTransferable || []}
          reviewsById={reviews}
        />
      </div>

      <div className="page-section">
        <h2>All Requirements</h2>
        <RequirementList items={matchAnalysis.requirements} reviewsById={reviews} />
      </div>

      <div className="analysis-grid">
        <Card>
          <h2>Missing Requirements</h2>
          <RequirementList
            items={matchAnalysis.missingRequirements}
            reviewsById={reviews}
          />
        </Card>

        <Card>
          <h2>Partial Matches</h2>
          <RequirementList
            items={matchAnalysis.partialMatches}
            reviewsById={reviews}
          />
        </Card>
      </div>

      <div className="page-section">
        <h2>Unverified Requirements</h2>
        <RequirementList
          items={matchAnalysis.unverifiedRequirements}
          reviewsById={reviews}
        />
      </div>

      <div className="page-section">
        <Button to={applicationPath('job', applicationId)} variant="secondary" size="sm">
          Back to Job Analysis
        </Button>
      </div>

      <RequirementReviewModal
        isOpen={isReviewOpen}
        onClose={() => { if (!isSavingReview) setIsReviewOpen(false); }}
        requirements={reviewableRequirements}
        initialReviews={reviews}
        onSave={handleSaveReview}
        isSaving={isSavingReview}
        error={reviewError}
      />
    </div>
  );
}