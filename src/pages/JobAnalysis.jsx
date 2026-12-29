import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import Button from '../components/Button.jsx';
import Card from '../components/Card.jsx';
import Badge from '../components/Badge.jsx';
import PageHeader from '../components/PageHeader.jsx';
import EmptyState from '../components/EmptyState.jsx';
import ErrorState from '../components/ErrorState.jsx';
import LoadingState from '../components/LoadingState.jsx';
import { loadProfileRecord, profileRevision } from '../services/careerProfileStore.js';
import { applicationJobAnalysis, applicationPath } from '../services/applicationNavigation.js';
import { updateApplication, listApplications } from '../services/applicationStore.js';
import { collectRequirements } from '../services/jobRequirements.js';
import { computeMatch } from '../services/matchEngine.js';
import { buildAiRequest, mergeAiSuggestions } from '../services/aiMatchMerge.js';
import { fetchAiMatchSuggestions } from '../services/matchSuggestionApi.js';
import { semanticAssessmentKey, reusableSemanticAssessment, completedSemanticAssessment } from '../services/semanticAssessmentCache.js';

function SkillGroup({ title, skills }) {
  const hasSkills =
    Boolean(skills.humanLanguages?.length || skills.queryLanguages?.length) ||
    skills.technical.length > 0 ||
    skills.soft.length > 0 ||
    skills.tools.length > 0 ||
    skills.frameworks.length > 0 ||
    skills.languages.length > 0 ||
    skills.databases.length > 0 ||
    skills.cloudTechnologies.length > 0;

  if (!hasSkills) return null;

  const renderBadges = (label, items) => {
    if (!items?.length) return null;
    return (
      <div className="skill-subgroup">
        <h4>{label}</h4>
        <div className="skill-badges">
          {items.map((item) => (
            <Badge key={item} tone="info">
              {item}
            </Badge>
          ))}
        </div>
      </div>
    );
  };

  return (
    <div className="skill-editor-group">
      <h3>{title}</h3>
      {renderBadges('Technical', skills.technical)}
      {renderBadges('Soft Skills', skills.soft)}
      {renderBadges('Tools', skills.tools)}
      {renderBadges('Frameworks', skills.frameworks)}
      {renderBadges('Programming / legacy languages', skills.languages)}
      {renderBadges('Query languages', skills.queryLanguages)}
      {renderBadges('Human languages', skills.humanLanguages)}
      {renderBadges('Databases', skills.databases)}
      {renderBadges('Cloud Technologies', skills.cloudTechnologies)}
    </div>
  );
}

function JobAnalysis({ application, setApplication }) {
  const navigate = useNavigate();
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  const analysis = applicationJobAnalysis(application);
  const applicationId = application.id;

  const [isMatching, setIsMatching] = useState(false);
  const [matchError, setMatchError] = useState('');

  if (!analysis) {
    return (
      <div>
        <PageHeader
          title="Job Analysis"
          description="View structured requirements from a job description."
        />
        <EmptyState
          title="No job analysis available yet"
          description="Start a new application and analyze a job description to see its requirements here."
          actionLabel="Create Application"
          actionTo="/new-application"
        />
      </div>
    );
  }

  const { job, summary } = analysis;
  const scoringRequirements = collectRequirements(analysis,application.jobDescription);

  const handleMatch = async (forceSemantic = false) => {
    if (isMatching) return;
    if (application.matchAnalysis && !window.confirm(forceSemantic?'Refresh the AI assessment? This may use extra AI quota. Requirement reviews will be cleared and saved documents will need review.':'Re-run match analysis? Previous requirement review decisions will be cleared. Saved documents will need review.')) return;
    setIsMatching(true);
    setMatchError('');

    try {
      const profileRecord = await loadProfileRecord();
      const profile = profileRecord?.profile;

      if (!profile) {
        setMatchError(
          'Build your Career Profile first before running a match analysis.',
        );
        return;
      }

      if (profile.extractionReviewRequired) {
        setMatchError('Review and confirm your extracted Career Profile before matching.');
        return;
      }

      // 1. Deterministic match — always runs first.
      const baseMatch = computeMatch(profile, analysis, application.jobDescription);

      // 2. Try AI assistance for requirements still marked missing.
      let finalMatch = baseMatch;
      let aiStatus = 'skipped';
      let aiCount = 0;
      let semanticAssessment = null;
      let semanticReused = false;

      const { requirements: aiReqs, evidence: aiEvidence } = buildAiRequest(
        baseMatch,
        profile,
      );

      if (aiReqs.length > 0 && aiEvidence.length > 0) {
        try {
          const revision=profileRevision(profileRecord);
          const key=await semanticAssessmentKey({application,profileRevision:revision,requirements:aiReqs,evidence:aiEvidence}).catch(()=>null);
          const prior=key?reusableSemanticAssessment([application,...await listApplications().catch(()=>[])],key,revision):null;
          const cachedResponse=prior?{suggestions:prior.suggestions,reviewComplete:true,aiAvailable:true}:null;
          let response=!forceSemantic&&cachedResponse?cachedResponse:await fetchAiMatchSuggestions({requirements:aiReqs,evidence:aiEvidence}).catch(()=>({aiAvailable:false,reviewComplete:false,suggestions:[]}));
          const refreshFailed=Boolean(forceSemantic&&prior&&(!response.aiAvailable||!response.reviewComplete));
          if(refreshFailed)response=cachedResponse;
          semanticReused=Boolean(response===cachedResponse&&cachedResponse);
          semanticAssessment=semanticReused?prior:completedSemanticAssessment(key,response);
          if(!response.aiAvailable){
            aiStatus='unavailable';
          }else{
            finalMatch=mergeAiSuggestions(baseMatch,response.suggestions,profile);
            aiCount=finalMatch.aiAssistedCount||0;
            aiStatus=refreshFailed?'refresh_failed_reused':response.reviewComplete!==true?'review_unavailable':aiCount>0?'used':'no_improvement';
          }
        } catch (aiError) {
          void aiError;
          aiStatus = 'unavailable';
        }
      }

      const savedMatch = {
        ...finalMatch,
        aiStatus,
        aiAssistedCount: aiCount,
        semanticReused,
      };

      if (profileRevision(await loadProfileRecord()) !== profileRevision(profileRecord)) {
        throw new Error('Your Career Profile changed during analysis. Run the match again.');
      }
      const saved = await updateApplication(applicationId, {
        matchAnalysis: savedMatch,
        semanticAssessment,
        requirementReviews: {},
        matchProfileRevision: profileRevision(profileRecord),
        resumeNeedsReview: Boolean(application.generatedResume),
        letterNeedsReview: Boolean(application.coverLetter),
      }, { expectedRevision: application.revision ?? 0 });
      setApplication(saved);
      if (mounted.current) navigate(applicationPath('match', applicationId));
    } catch (error) {
      console.error('Match analysis error:', error);
      setMatchError(
        error.message || 'Unable to run match analysis. Please try again.',
      );
    } finally {
      setIsMatching(false);
    }
  };

  return (
    <div>
      <PageHeader
        title="Job Analysis"
        description={`${job.title} · ${job.company}`}
        actions={
          <div className="button-row">
          {application.matchAnalysis && <Button to={applicationPath('match', applicationId)} variant="secondary">Open Saved Match</Button>}
          {application.semanticAssessment && <Button onClick={()=>handleMatch(true)} disabled={isMatching} variant="secondary">Refresh AI Assessment</Button>}
          <Button onClick={()=>handleMatch(false)} disabled={isMatching}>
            {isMatching ? 'Analyzing Match...' : 'Analyze My Match'}
          </Button>
          </div>
        }
      />

      {matchError && (
        <div className="profile-status">
          <ErrorState title="Match Analysis Error" message={matchError} />
        </div>
      )}

      {isMatching && (
        <div className="profile-status">
          <LoadingState message="Comparing evidence and reviewing semantic relationships..." />
        </div>
      )}

      {application.jobDescription && <Card><details><summary>Original job posting</summary><p style={{whiteSpace:'pre-wrap',overflowWrap:'anywhere'}}>{application.jobDescription}</p></details></Card>}
      {analysis.extractionWarnings?.removed > 0 && <Card><p role="status">Some AI-extracted display items could not be grounded in the posting. The scoring list below is normalized separately from the original wording.</p></Card>}
      {scoringRequirements.length > 0 && <Card>
        <h2>Requirements used for matching</h2>
        <ul className="check-list">{scoringRequirements.map((r,i)=><li key={i}><strong>{r.importance === 'preferred'?'Preferred':'Required'}</strong> — {r.requirement}{r.applicable===false?' (excluded)':''}<details><summary>Original wording</summary>{r.sourceQuote}</details></li>)}</ul>
      </Card>}
      <div className="analysis-overview">
        <Card>
          <p className="stat-label">Summary</p>
          <p>{summary}</p>
        </Card>
      </div>

      <div className="analysis-grid">
        <Card>
          <h2>Job Information</h2>
          <dl className="profile-details">
            <div>
              <dt>Company</dt>
              <dd>{job.company || 'Not provided'}</dd>
            </div>
            <div>
              <dt>Job Title</dt>
              <dd>{job.title || 'Not provided'}</dd>
            </div>
            <div>
              <dt>Location</dt>
              <dd>{job.location || 'Not provided'}</dd>
            </div>
            <div>
              <dt>Employment Type</dt>
              <dd>{job.employmentType || 'Not provided'}</dd>
            </div>
          </dl>
        </Card>

        <Card>
          <h2>Education Requirements</h2>
          {analysis.educationRequirements.length === 0 ? (
            <p className="section-empty">No education requirements extracted.</p>
          ) : (
            <ul className="check-list">
              {analysis.educationRequirements.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      <div className="analysis-grid">
        <Card>
          <h2>Experience Requirements</h2>
          {analysis.experienceRequirements.length === 0 ? (
            <p className="section-empty">No experience requirements extracted.</p>
          ) : (
            <ul className="check-list">
              {analysis.experienceRequirements.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
          )}
        </Card>

        <Card>
          <h2>Required Qualifications</h2>
          {analysis.requiredQualifications.length === 0 ? (
            <p className="section-empty">No required qualifications extracted.</p>
          ) : (
            <ul className="check-list">
              {analysis.requiredQualifications.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      <div className="analysis-grid">
        <Card>
          <h2>Preferred Qualifications</h2>
          {analysis.preferredQualifications.length === 0 ? (
            <p className="section-empty">No preferred qualifications extracted.</p>
          ) : (
            <ul className="check-list">
              {analysis.preferredQualifications.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
          )}
        </Card>

        <Card>
          <h2>Certifications</h2>
          {analysis.certifications.length === 0 ? (
            <p className="section-empty">No certifications extracted.</p>
          ) : (
            <ul className="check-list">
              {analysis.certifications.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      <Card>
        <h2>Skills</h2>
        <SkillGroup title="Required Skills" skills={analysis.requiredSkills} />
        <SkillGroup title="Preferred Skills" skills={analysis.preferredSkills} />
      </Card>

      <div className="analysis-grid">
        <Card>
          <h2>Responsibilities</h2>
          {analysis.responsibilities.length === 0 ? (
            <p className="section-empty">No responsibilities extracted.</p>
          ) : (
            <ul className="check-list">
              {analysis.responsibilities.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
          )}
        </Card>

        <Card>
          <h2>Keywords</h2>
          {analysis.keywords.length === 0 ? (
            <p className="section-empty">No keywords extracted.</p>
          ) : (
            <div className="skill-badges">
              {analysis.keywords.map((item) => (
                <Badge key={item} tone="info">
                  {item}
                </Badge>
              ))}
            </div>
          )}
        </Card>
      </div>

      <div className="page-section">
        <Button to="/new-application" variant="secondary" size="sm">
          Analyze Another Job
        </Button>
      </div>
    </div>
  );
}

export default JobAnalysis;