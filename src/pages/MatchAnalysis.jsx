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
  canAttestRequirement,
  getReviewableRequirements,
  pruneStaleReviews,
} from '../services/requirementReviewStore.js';
import { MATCH_VERSION } from '../services/matchEngine.js';
import './MatchAnalysis.css';

function relationshipTone(relationship) {
  const map = {
    EXACT_MATCH: 'success',
    ALIAS_MATCH: 'success',
    STRONG_CONTEXT_MATCH: 'success',
    PARTIAL_MATCH: 'warning',
    TRANSFERABLE: 'warning',
    SEMANTIC_RELATED: 'warning',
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
            {item.critical && <Badge tone="warning">Critical requirement</Badge>}
            {item.status!=='matched' && item.fitCredit>0 && <Badge tone="info">Fit evidence · {item.fitCredit}% credit</Badge>}
            {item.semanticIncreased && <Badge tone="warning">AI-estimated fit</Badge>}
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
        <span className="requirement-score">{item.status === "matched" ? "Confirmed" : "Not confirmed"}</span>
      </div>

      {item.matchedAlternative && <p>Supported alternative: {item.matchedAlternative}</p>}
      {item.sourceQuote && <details><summary>Job-post wording</summary><p>{item.sourceQuote}</p></details>}
      {item.aiSuggestions?.length>0 && <details open={item.semanticIncreased||undefined}>
        <summary>AI semantic assessment ({item.aiSuggestions.length})</summary>
        {item.aiSuggestions.map((suggestion,i)=><div key={i} className="requirement-explanation">
          <p><strong>{suggestion.reviewedRelationship?`Reviewed ${suggestion.reviewedRelationship} estimate · ${suggestion.fitCredit}% potential credit`:'Advisory suggestion · no semantic credit'}</strong></p>
          {suggestion.targetQuote&&<p>Capability: {suggestion.targetQuote}</p>}
          <p>{suggestion.explanation}</p>
          {suggestion.limitation&&<p><strong>Limit:</strong> {suggestion.limitation}</p>}
          <p>Source: {suggestion.evidence?.sourceTitle||'Career Profile'}. Not confirmation of the requirement.</p>
        </div>)}
        <p>Only the strongest estimate is used, never added together. Model review does not independently verify the qualification.</p>
      </details>}
      {!item.aiSuggestions?.length&&item.aiSuggestion&&<p className="requirement-explanation"><strong>Advisory:</strong> {item.aiSuggestion.explanation}</p>}
      {item.facets?.length>1&&<details open={item.status!=='matched'||undefined}><summary>Requirement components (not separately scored)</summary><ul className="check-list">{item.facets.map((f,i)=><li key={i}><strong>{f.label}</strong> — {f.kind==='constraint'&&f.status!=='supported component'?'Constraint not confirmed':f.status}</li>)}</ul></details>}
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
              <span className="evidence-source">Source: {evidence.sourceType}{evidence.alsoListedIn?.length?` · Also listed in: ${evidence.alsoListedIn.join(", ")}`:null}</span>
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

  if(status==='used'||status==='review_unavailable'||status==='refresh_failed_reused')return <div className="profile-status"><Card>
    <p>{matchAnalysis.semanticReused?'Reused the reviewed semantic assessment saved locally for this exact posting and profile. ':''}
      AI assessed {matchAnalysis.aiAssistedCount||0} requirement(s). {matchAnalysis.semanticCreditedCount||0} received increased estimated fit after source checks and a separate AI review. Confirmed coverage cannot change from AI suggestions.</p>
    {status==='review_unavailable'&&<p role="status">Semantic review could not finish. Unreviewed suggestions are advisory only; the deterministic result remains available. A retry can attempt review again.</p>}
    {status==='refresh_failed_reused'&&<p role="status">AI refresh could not finish. Your previous completed assessment was retained.</p>}
    <p>Model agreement is not proof of candidate qualifications. Inspect the original evidence.</p>
  </Card></div>;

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
            No additional semantic relationships were accepted. {matchAnalysis.semanticReused?'Reused the completed local assessment.':''}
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
  const legacyMatch = matchAnalysis?.schemaVersion !== MATCH_VERSION;

  const [isReviewOpen, setIsReviewOpen] = useState(false);
  const [reviewError, setReviewError] = useState('');
  const [requirementFilter,setRequirementFilter]=useState('all');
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

  const displayedRequirements=(matchAnalysis.requirements||[]).filter(r=>requirementFilter==='all'||(requirementFilter==='confirmed'?r.status==='matched':requirementFilter==='related'?r.status!=='matched'&&(r.fitCredit>0||r.aiSuggestion):requirementFilter==='unverified'?r.status==='unverified':r.status!=='matched'));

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
      if (legacyMatch || application.matchProfileRevision !== profileRevision(await loadProfileRecord())) {
        throw new Error('The Career Profile has changed or this match predates revision tracking. Re-run Job Analysis before reviewing skills.');
      }
      const existing = reviews;
      const pruned = pruneStaleReviews(matchAnalysis, existing);

      const merged = { ...pruned };
      for (const req of reviewableRequirements) {
        const d = draft[req.id];
        if (d?.decision && (d.decision !== 'confirmed' || canAttestRequirement(req))) {
          merged[req.id] = {
            decision: d.decision,
            context: String(d.context || '').trim(),
            reviewedAt: new Date().toISOString(),
            matchProfileRevision: application.matchProfileRevision,
            matchVersion: matchAnalysis.schemaVersion,
            snapshot: {
              requirement: req.requirement,
              importance: req.importance,
              category: req.category,
              status: req.status,
              relationship: req.relationship,
            },
          };
        } else {
          delete merged[req.id];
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
            {!legacyMatch && reviewableRequirements.length > 0 && applicationId && (
              <Button variant="secondary" onClick={() => setIsReviewOpen(true)}>
                Review Requirements ({reviewableRequirements.length})
              </Button>
            )}
            <Button onClick={handleGeneratePackage} size="lg" disabled={legacyMatch}>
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

      {legacyMatch && <Card><p role="alert">This saved match uses the previous scoring method. Re-run Match Analysis to use evidence-based coverage.</p><Button to={applicationPath('job',applicationId)}>Refresh Match</Button></Card>}
      <AiStatusBanner matchAnalysis={matchAnalysis} />

      <div className="analysis-overview">
        <Card>
          <p className="stat-label">{legacyMatch?'Legacy score':'Confirmed requirement coverage'}</p>
          <p className="match-value">{matchAnalysis.overallScore == null?'Not enough requirements':`${matchAnalysis.overallScore}%`}</p>
          {!legacyMatch && <p>{matchAnalysis.requiredConfirmed} of {matchAnalysis.requiredCount} required · {matchAnalysis.confirmedCount} of {(matchAnalysis.applicableCount ?? matchAnalysis.requirements.length)} applicable directly supported</p>}
          {!legacyMatch && matchAnalysis.excludedCount > 0 && <p role="status">{matchAnalysis.excludedCount} extracted item(s) excluded because wording could not be located in the saved job posting. Review the original posting.</p>}
          {!legacyMatch && <p>Required coverage: {matchAnalysis.requiredScore == null ? "N/A" : `${matchAnalysis.requiredScore}%`} · Preferred coverage: {matchAnalysis.preferredScore == null ? "N/A" : `${matchAnalysis.preferredScore}%`}</p>}
          {!legacyMatch && <p className="requirement-explanation">This is a profile comparison, not an ATS score, hiring probability or eligibility decision. Counts are for normalized requirements. Related and uncertain requirements receive no confirmed credit.</p>}
          <div className="match-track">
            <div
              className="match-fill"
              style={{ width: `${matchAnalysis.overallScore ?? 0}%` }}
            />
          </div>
        </Card>
        {!legacyMatch && <Card>
          <p className="stat-label">Estimated capability fit</p>
          <p className="match-value">{matchAnalysis.fitScore == null?'Not enough requirements':`${matchAnalysis.fitScore}%`}</p>
          <p>Deterministic evidence only: {matchAnalysis.baseFitScore==null?'N/A':`${matchAnalysis.baseFitScore}%`}. Reviewed semantic relationships may increase the estimate, never confirmed coverage.</p>
          <p className="requirement-explanation">A heuristic, not a hiring probability. Full direct evidence earns 100%; partial or related evidence earns limited credit. Separate AI review can contribute 15–45% depending on relationship and source, capped at 35% for scoped or critical requirements. The strongest credit wins; no stacking. Critical gaps remain unresolved.</p>
        </Card>}
      </div>
      {!legacyMatch && <Card>
        <h2>Assessment scope</h2>
        <p>{matchAnalysis.normalizationMode==='source-sections'?'Requirements were normalized from explicit qualification sections of the original posting. Simple AND lists are separated; OR alternatives and scoped requirements stay together. Review mandatory conditions elsewhere in the original posting.':'This posting uses grounded extracted requirements (or a legacy analysis). Review the original posting for missed or ambiguous clauses.'}</p>
        {matchAnalysis.manualConditions?.length>0 && <><h3>Conditions to review personally (not scored)</h3><ul>{matchAnalysis.manualConditions.map((condition,i)=><li key={i}>{condition}</li>)}</ul></>}
      </Card>}
      {!legacyMatch && matchAnalysis.criticalGaps?.length>0 && <div className="page-section">
        <h2>Critical requirements not confirmed</h2>
        <ul className="check-list">{matchAnalysis.criticalGaps.map(r=><li key={getRequirementId(r)}>{r.requirement}</li>)}</ul><p>See each requirement below for evidence and the conditions that remain unconfirmed.</p>
      </div>}

      <div className="analysis-grid">
        <Card>
          <h2>Breakdown</h2>
          <div className="breakdown-list">
            {Object.entries(matchAnalysis.breakdown || {}).map(([key, value]) => (
              <div className="breakdown-item" key={key}>
                <span>{key}</span>
                <span>{value == null ? 'Not applicable' : `${value}%`}</span>
              </div>
            ))}
          </div>
        </Card>
      </div>

      <div className="page-section">
        <h2>All Requirements</h2>
        <p>{matchAnalysis.confirmedCount??0} confirmed · {matchAnalysis.missingRequirements?.length??0} required gaps · {matchAnalysis.partialMatches?.length??0} with partial or related fit evidence</p>
        <label htmlFor="requirement-filter">Show requirements</label>
        <select id="requirement-filter" value={requirementFilter} onChange={e=>setRequirementFilter(e.target.value)}>
          <option value="all">All requirements</option>
          <option value="confirmed">Confirmed</option>
          <option value="related">Related / partial / AI suggestions</option>
          <option value="gaps">Not confirmed</option>
          <option value="unverified">Unverified</option>
        </select>
        <RequirementList items={displayedRequirements} reviewsById={reviews} emptyText="No requirements in this category." />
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