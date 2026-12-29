import { useEffect, useState } from 'react';
import useUnsavedChanges from '../hooks/useUnsavedChanges.js';
import PageHeader from '../components/PageHeader.jsx';
import Button from '../components/Button.jsx';
import Card from '../components/Card.jsx';
import LoadingState from '../components/LoadingState.jsx';
import ErrorState from '../components/ErrorState.jsx';
import EmptyState from '../components/EmptyState.jsx';
import FormField from '../components/FormField.jsx';
import GeneratedResume from '../components/GeneratedResume.jsx';
import GeneratedCoverLetter from '../components/GeneratedCoverLetter.jsx';
import ResumeEditor from '../components/ResumeEditor.jsx';
import { loadProfileRecord, profileRevision } from '../services/careerProfileStore.js';
import {
  getApplication,
  updateApplication,
} from '../services/applicationStore.js';
import { applicationJobAnalysis, applicationPath } from '../services/applicationNavigation.js';
import { documentNeedsRefresh, matchNeedsRefresh } from '../services/applicationFreshness.js';
import { generateResume } from '../services/resumeApi.js';
import { validateResumeAgainstProfile } from '../services/resumeTruthLock.js';
import { generateCoverLetter } from '../services/coverLetterApi.js';
import { validateCoverLetterAgainstProfile } from '../services/coverLetterTruthLock.js';
import {
  downloadResumePdf,
  downloadCoverLetterPdf,
} from '../services/pdfExport.js';
import {
  getAttestedSkills,
  mergeAttestedSkillsIntoResume,
} from '../services/requirementReviewStore.js';

const TONE_OPTIONS = [
  { value: 'professional', label: 'Professional' },
  { value: 'confident', label: 'Confident' },
  { value: 'conversational', label: 'Conversational' },
];

const LENGTH_OPTIONS = [
  { value: 'short', label: 'Short' },
  { value: 'standard', label: 'Standard' },
  { value: 'detailed', label: 'Detailed' },
];

function cloneDeep(value) {
  return JSON.parse(JSON.stringify(value));
}

export default function ApplicationPackage({ application, setApplication }) {
  const [profileRecord, setProfileRecord] = useState(null);
  const profile = profileRecord?.profile;
  const revision = profileRevision(profileRecord);
  const [loadError, setLoadError] = useState('');
  const [isLoading, setIsLoading] = useState(true);

  const [isGeneratingResume, setIsGeneratingResume] = useState(false);
  const [resumeError, setResumeError] = useState('');
  const [resumeViolations, setResumeViolations] = useState([]);
  const [isExportingResume, setIsExportingResume] = useState(false);
  const [isEditingResume, setIsEditingResume] = useState(false);
  const [resumeDraft, setResumeDraft] = useState(null);
  const [resumeSaveError, setResumeSaveError] = useState('');

  const [isGeneratingLetter, setIsGeneratingLetter] = useState(false);
  const [letterError, setLetterError] = useState('');
  const [letterViolations, setLetterViolations] = useState([]);
  const [letterTone, setLetterTone] = useState('professional');
  const [letterLength, setLetterLength] = useState('standard');
  const [isEditingLetter, setIsEditingLetter] = useState(false);
  const [letterDraft, setLetterDraft] = useState(null);
  const [isExportingLetter, setIsExportingLetter] = useState(false);

  const [exportError, setExportError] = useState('');
  const [isSavingLetter, setIsSavingLetter] = useState(false);
  const busy = isGeneratingResume || isGeneratingLetter || isSavingLetter || isExportingResume || isExportingLetter;
  const resumeStale = documentNeedsRefresh(application, 'resume', revision);
  const letterStale = documentNeedsRefresh(application, 'letter', revision);
  const matchStale = matchNeedsRefresh(application, revision);
  useUnsavedChanges(isEditingResume || isEditingLetter);

  useEffect(() => {
    let mounted = true;
    loadProfileRecord().then((record) => {
      if (mounted) setProfileRecord(record);
    }).catch(() => {
      if (mounted) setLoadError('Could not load your saved Career Profile. Reopen this application and try again.');
    }).finally(() => { if (mounted) setIsLoading(false); });
    return () => { mounted = false; };
  }, []);

  async function checkCurrentInputs() {
    const latest = await getApplication(application.id);
    if ((latest.revision ?? 0) !== (application.revision ?? 0)) {
      throw new Error('This application changed in another tab. Reopen it from your Dashboard.');
    }
    const latestProfile = await loadProfileRecord();
    if (profileRevision(latestProfile) !== revision) {
      throw new Error('Your Career Profile has changed. Reopen this application and run Match Analysis again.');
    }
  }

  async function saveApplicationPatch(patch) {
    const saved = await updateApplication(application.id, patch, {
      expectedRevision: application.revision ?? 0,
    });
    setApplication(saved);
  }

  async function approveReviewedCopy(kind) {
    if (busy || isEditingResume || isEditingLetter || matchStale) return;
    const field = kind === 'resume' ? 'generatedResume' : 'coverLetter';
    if (!application[field]) return;
    if (!window.confirm('I have personally reviewed this saved document, corrected any inaccurate claims, and confirm all content is truthful, including any previously confirmed skills. This is my own approval, not AI verification. Save it as a user-reviewed version?')) return;
    if (kind === 'resume') setIsGeneratingResume(true);
    else setIsSavingLetter(true);
    setExportError('');
    try {
      await checkCurrentInputs();
      await saveApplicationPatch({
        [field]: { ...application[field], userEdited: true, userReviewed: true },
        [kind === 'resume' ? 'resumeNeedsReview' : 'letterNeedsReview']: false,
        [kind === 'resume' ? 'resumeProfileRevision' : 'letterProfileRevision']: revision,
      });
    } catch (error) {
      setExportError(error.message || 'Could not save your review.');
    } finally {
      setIsGeneratingResume(false);
      setIsSavingLetter(false);
    }
  }

  async function handleGenerateResume() {
    if (!profile || busy || matchStale || isEditingResume || isEditingLetter) return;

    const hadEdits = Boolean(application.generatedResume?.userEdited);
    if (hadEdits) {
      const confirmed = window.confirm(
        'You have manually edited this resume. Regenerating will replace your edits. Continue?',
      );
      if (!confirmed) return;
    }

    setIsGeneratingResume(true);
    setResumeError('');
    setResumeViolations([]);

    try {
      await checkCurrentInputs();
      const attestedSkills = getAttestedSkills(
        application.matchAnalysis,
        application.requirementReviews,
        application.matchProfileRevision,
      );

      let rawResume; let generationMode='ai';
      try { rawResume = await generateResume({
        profile,
        jobAnalysis: applicationJobAnalysis(application),
        matchAnalysis: application.matchAnalysis || null,
        userAttestedSkills: attestedSkills,
      }); } catch {
        generationMode='local';
        rawResume={experience:profile.experience,projects:profile.projects,education:profile.education,certifications:profile.certifications,achievements:profile.achievements};
      }

      const augmentedRaw = mergeAttestedSkillsIntoResume(rawResume, attestedSkills);

      const { resume: validatedResume, violations: found } =
        validateResumeAgainstProfile(profile, augmentedRaw, {
          referencesIncluded: Boolean(application.generatedResume?.referencesIncluded),
          matchAnalysis: application.matchAnalysis,
          userAttestedSkills: attestedSkills,
        });

      setResumeViolations([...found,...Array.from({length:Math.min(500,Math.max(0,rawResume.providerAdjustedCount||0))},()=>({reason:"Provider proposal adjusted"}))]);

      await checkCurrentInputs();
      await saveApplicationPatch({
        generatedResume: {...validatedResume,generationMode},
        resumeNeedsReview: false,
        resumeProfileRevision: revision,
      });
    } catch (err) {
      console.error('Resume generation error:', err);
      setResumeError(err.message || 'Could not generate resume. Please try again.');
    } finally {
      setIsGeneratingResume(false);
    }
  }

  function handleStartEditResume() {
    const resume = application?.generatedResume;
    if (!resume) return;
    setResumeDraft(cloneDeep(resume));
    setIsEditingResume(true);
    setResumeSaveError('');
  }

  async function handleSaveResume() {
    if (!resumeDraft || busy) return;

    setIsGeneratingResume(true);
    setResumeSaveError('');

    const toSave = { ...resumeDraft, userEdited: true, userReviewed: false };

    try {
      await checkCurrentInputs();
      await saveApplicationPatch({ generatedResume: {...toSave,claimEvidence:[]}, resumeNeedsReview:true });
      setIsEditingResume(false);
      setResumeDraft(null);
    } catch (err) {
      console.error('Save resume error:', err);
      setResumeSaveError(
        (err.message || 'Could not save your edits.') + ' Your draft is still open.',
      );
    } finally {
      setIsGeneratingResume(false);
    }
  }

  function handleCancelEditResume() {
    if (!window.confirm('Discard unsaved resume edits?')) return;
    setIsEditingResume(false);
    setResumeDraft(null);
    setResumeSaveError('');
  }

  async function handleDownloadResume() {
    if (!application?.generatedResume || busy || resumeStale) return;
    setIsExportingResume(true);
    setExportError('');
    try {
      await checkCurrentInputs();
      await downloadResumePdf({
        resume: application.generatedResume,
        profile,
        company: application.company,
        jobTitle: application.jobTitle,
      });
    } catch (err) {
      console.error('Resume export error:', err);
      setExportError(err.message || 'Could not generate resume PDF.');
    } finally {
      setIsExportingResume(false);
    }
  }

  async function handleGenerateLetter() {
    if (!profile || busy || matchStale || isEditingResume || isEditingLetter) return;
    if (application.coverLetter && !window.confirm('Regenerating replaces the current cover letter, including any edits. Continue?')) return;
    setIsGeneratingLetter(true);
    setLetterError('');
    setLetterViolations([]);
    try {
      await checkCurrentInputs();
      let rawLetter; let generationMode='ai';
      try { rawLetter = await generateCoverLetter({
        profile,
        jobAnalysis: applicationJobAnalysis(application),
        matchAnalysis: application.matchAnalysis || null,
        company: application.company,
        jobTitle: application.jobTitle,
        tone: letterTone,
        length: letterLength,
      }); } catch { generationMode='local'; rawLetter={}; }
      const { coverLetter: validatedLetter, violations: found } =
        validateCoverLetterAgainstProfile(profile, rawLetter, {
          company: application.company,
          jobTitle: application.jobTitle,
          tone: letterTone, length: letterLength, matchAnalysis: application.matchAnalysis,
        });
      setLetterViolations([...found,...Array.from({length:Math.min(500,Math.max(0,rawLetter.providerAdjustedCount||0))},()=>({reason:"Provider proposal adjusted"}))]);
      await checkCurrentInputs();
      await saveApplicationPatch({
        coverLetter: {...validatedLetter,generationMode},
        letterNeedsReview: false,
        letterProfileRevision: revision,
      });
    } catch (err) {
      console.error('Cover letter generation error:', err);
      setLetterError(err.message || 'Could not generate cover letter.');
    } finally {
      setIsGeneratingLetter(false);
    }
  }

  async function handleDownloadLetter() {
    if (!application?.coverLetter || busy || letterStale) return;
    setIsExportingLetter(true);
    setExportError('');
    try {
      await checkCurrentInputs();
      await downloadCoverLetterPdf({
        coverLetter: application.coverLetter,
        company: application.company,
        jobTitle: application.jobTitle,
      });
    } catch (err) {
      console.error('Cover letter export error:', err);
      setExportError(err.message || 'Could not generate cover letter PDF.');
    } finally {
      setIsExportingLetter(false);
    }
  }

  function handleEditLetter() {
    const letter = application?.coverLetter;
    if (!letter) return;
    setLetterDraft({
      greeting: letter.greeting || '',
      opening: letter.opening || '',
      body: (letter.body || []).slice(),
      closing: letter.closing || '',
      signoff: letter.signoff || '',
    });
    setIsEditingLetter(true);
  }

  async function handleSaveLetter() {
    if (!letterDraft || busy) return;
    setIsSavingLetter(true);
    setLetterError('');
    const updated = {
      ...application.coverLetter,
      schemaVersion: 1,
      userEdited: true,
      userReviewed: false,
      greeting: letterDraft.greeting,
      opening: letterDraft.opening,
      body: letterDraft.body.filter(Boolean),
      closing: letterDraft.closing,
      signoff: letterDraft.signoff,
    };
    try {
      await checkCurrentInputs();
      await saveApplicationPatch({ coverLetter: {...updated,claimEvidence:[]}, letterNeedsReview:true });
      setIsEditingLetter(false);
      setLetterDraft(null);
    } catch (error) {
      setLetterError(error.message || 'Could not save your cover letter. Your draft is still open.');
    } finally {
      setIsSavingLetter(false);
    }
  }

  function handleCancelEdit() {
    if (!window.confirm('Discard unsaved cover letter edits?')) return;
    setIsEditingLetter(false);
    setLetterDraft(null);
  }

  function updateDraftField(field, value) {
    setLetterDraft((prev) => ({ ...prev, [field]: value }));
  }

  function updateDraftBody(index, value) {
    setLetterDraft((prev) => ({
      ...prev,
      body: prev.body.map((p, i) => (i === index ? value : p)),
    }));
  }

  if (isLoading) {
    return (
      <div>
        <PageHeader title="Application Package" />
        <LoadingState message="Loading application..." />
      </div>
    );
  }

  if (loadError) return <ErrorState title="Unable to load Career Profile" message={loadError} />;

  if (!profile) {
    return (
      <div>
        <PageHeader title="Application Package" />
        <EmptyState
          title="Build your Career Profile first"
          description="The tailored resume and cover letter are generated from your Career Profile."
          actionLabel="Go to Career Profile"
          actionTo="/career-profile"
        />
      </div>
    );
  }

  if (!application.jobAnalysis) {
    return (
      <div>
        <PageHeader title="Application Package" />
        <EmptyState
          title="No job analysis for this application"
          description="Analyze the job description before generating an application package."
          actionLabel="Create Application"
          actionTo="/new-application"
        />
      </div>
    );
  }

  const resume = application.generatedResume;
  const letter = application.coverLetter;

  return (
    <div>
      <PageHeader
        title="Application Package"
        description={`${application.jobTitle} at ${application.company}`}
        actions={<Button variant="secondary" to={applicationPath('job', application.id)}>Job Analysis</Button>}
      />
      {matchStale && (
        <Card><p role="alert">This match uses an older engine or your Career Profile has changed. Re-run the match before generating documents.</p>
          <Button to={applicationPath('job', application.id)}>Refresh Match</Button></Card>
      )}
      {(resumeStale || letterStale) && (
        <Card><p role="alert">One or more saved documents is outdated or predates revision tracking. Your old content is preserved. Regenerate, or edit and explicitly approve a truthful user-reviewed copy after refreshing the match, before exporting.</p></Card>
      )}

      <p className="letter-preferences-hint">Generating documents sends relevant Career Profile and job information to the AI provider. Private reference contacts and direct contact fields are excluded from generation requests. Always review candidate claims before submitting.</p>

      {exportError && (
        <div className="profile-status">
          <ErrorState title="Export failed" message={exportError} />
        </div>
      )}

      <section className="page-section">
        <div className="section-header-row">
          <h2>Tailored Resume</h2>
          {!isEditingResume && (
            <div className="button-row">
              {resume && (
                <>
                  {resumeStale && !matchStale && <Button variant="secondary" disabled={busy || isEditingLetter} onClick={() => approveReviewedCopy('resume')}>Approve Reviewed Copy</Button>}
                  <Button variant="secondary" onClick={handleStartEditResume} disabled={busy || isEditingLetter}>
                    Edit
                  </Button>
                  <Button
                    variant="secondary"
                    onClick={handleDownloadResume}
                    disabled={busy || resumeStale || isEditingLetter}
                  >
                    {isExportingResume ? 'Preparing PDF...' : 'Download Resume PDF'}
                  </Button>
                </>
              )}
              <Button onClick={handleGenerateResume} disabled={busy || matchStale || isEditingLetter}>
                {isGeneratingResume
                  ? 'Generating...'
                  : resume
                  ? 'Regenerate Resume'
                  : 'Generate Resume'}
              </Button>
            </div>
          )}
        </div>

        {resume?.generationMode === "local" && <p role="status">AI was unavailable or returned invalid data. This draft uses your saved profile locally. Review and edit it before submission.</p>}
        {resumeError && (
          <div className="profile-status">
            <ErrorState title="Resume generation failed" message={resumeError} />
          </div>
        )}

        {resumeViolations.length > 0 && (
          <div className="profile-status">
            <Card>
              <h3>Content adjusted for accuracy</h3>
              <p>
                {resumeViolations.length} item
                {resumeViolations.length === 1 ? '' : 's'} removed because they
                were not directly source-backed and were replaced or omitted. Review the resulting document.
              </p>
            </Card>
          </div>
        )}

        {isGeneratingResume && !isEditingResume && (
          <div className="profile-status">
            <LoadingState message="Generating tailored resume..." />
          </div>
        )}

        {!isGeneratingResume && !resume && (
          <EmptyState
            title="No tailored resume yet"
            description="Click Generate Resume to create a tailored resume from your Career Profile and this job analysis."
            actionLabel={busy || matchStale || isEditingLetter ? undefined : "Generate Resume"}
            onAction={handleGenerateResume}
          />
        )}

        {!isGeneratingResume && resume && !isEditingResume && (
          <>
            {resume.userEdited && (
              <div className="profile-status">
                <Card>
                  <p>
                    This resume contains user-edited or explicitly user-reviewed content. These claims are not independently verified by Fesa.
                  </p>
                </Card>
              </div>
            )}
            <GeneratedResume resume={resume} profile={profile} />
          </>
        )}

        {isEditingResume && resumeDraft && (
          <Card>
            <h3>Edit Resume</h3>
            {resumeSaveError && (
              <div className="profile-status">
                <ErrorState title="Save failed" message={resumeSaveError} />
              </div>
            )}
            <ResumeEditor resume={resumeDraft} onChange={setResumeDraft} />
            <div className="button-row">
              <Button onClick={handleSaveResume} disabled={busy}>
                {isGeneratingResume ? 'Saving...' : 'Save'}
              </Button>
              <Button variant="secondary" onClick={handleCancelEditResume} disabled={busy}>
                Cancel
              </Button>
            </div>
            <p className="letter-preferences-hint">
              Saved edits are marked as user-edited and are not re-verified
              against your Career Profile.
            </p>
          </Card>
        )}
      </section>

      <section className="page-section">
        <div className="section-header-row">
          <h2>Cover Letter</h2>
          {!isEditingLetter && (
            <div className="button-row">
              {letter && (
                <>
                  {letterStale && !matchStale && <Button variant="secondary" disabled={busy || isEditingResume} onClick={() => approveReviewedCopy('letter')}>Approve Reviewed Copy</Button>}
                  <Button variant="secondary" onClick={handleEditLetter} disabled={busy || isEditingResume}>
                    Edit
                  </Button>
                  <Button
                    variant="secondary"
                    onClick={handleDownloadLetter}
                    disabled={busy || letterStale || isEditingResume}
                  >
                    {isExportingLetter
                      ? 'Preparing PDF...'
                      : 'Download Cover Letter PDF'}
                  </Button>
                </>
              )}
              <Button
                onClick={handleGenerateLetter}
                disabled={busy || matchStale || isEditingResume}
              >
                {isGeneratingLetter
                  ? 'Generating...'
                  : letter
                  ? 'Regenerate Letter'
                  : 'Generate Cover Letter'}
              </Button>
            </div>
          )}
        </div>

        <Card className="letter-preferences">
          <div className="letter-preferences-row">
            <FormField label="Tone" htmlFor="letterTone">
              <select
                id="letterTone"
                value={letterTone}
                onChange={(e) => setLetterTone(e.target.value)}
                disabled={isGeneratingLetter || isEditingLetter}
              >
                {TONE_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </FormField>

            <FormField label="Length" htmlFor="letterLength">
              <select
                id="letterLength"
                value={letterLength}
                onChange={(e) => setLetterLength(e.target.value)}
                disabled={isGeneratingLetter || isEditingLetter}
              >
                {LENGTH_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </FormField>
          </div>
          <p className="letter-preferences-hint">
            Tone and length affect the structure and selection of source-backed statements. Review the letter and personalize it before submission.
          </p>
        </Card>

        {letter?.generationMode === "local" && <p role="status">AI was unavailable or returned invalid data. This is a local, source-based cover letter draft.</p>}
        {letterError && (
          <div className="profile-status">
            <ErrorState
              title="Cover letter operation failed"
              message={letterError}
            />
          </div>
        )}

        {letterViolations.length > 0 && (
          <div className="profile-status">
            <Card>
              <h3>Content adjusted for accuracy</h3>
              <p>
                {letterViolations.length} sentence
                {letterViolations.length === 1 ? '' : 's'} removed because they
                were not directly source-backed and were replaced or omitted. Review the resulting document.
              </p>
            </Card>
          </div>
        )}

        {isGeneratingLetter && (
          <div className="profile-status">
            <LoadingState message="Generating cover letter..." />
          </div>
        )}

        {!isGeneratingLetter && !letter && !isEditingLetter && (
          <EmptyState
            title="No cover letter yet"
            description="Choose a tone and length, then click Generate Cover Letter."
            actionLabel={busy || matchStale || isEditingResume ? undefined : "Generate Cover Letter"}
            onAction={handleGenerateLetter}
          />
        )}

        {!isGeneratingLetter && letter && !isEditingLetter && (
          <>
            {letter.userEdited && <p>This letter contains user-edited or user-reviewed content, not independently verified claims.</p>}
            <GeneratedCoverLetter letter={letter} />
          </>
        )}

        {isEditingLetter && letterDraft && (
          <Card>
            <h3>Edit Cover Letter</h3>

            <FormField label="Greeting" htmlFor="editGreeting">
              <input
                id="editGreeting"
                value={letterDraft.greeting}
                onChange={(e) => updateDraftField('greeting', e.target.value)}
              />
            </FormField>

            <FormField label="Opening" htmlFor="editOpening">
              <textarea
                id="editOpening"
                rows={3}
                value={letterDraft.opening}
                onChange={(e) => updateDraftField('opening', e.target.value)}
              />
            </FormField>

            {letterDraft.body.map((paragraph, index) => (
              <FormField
                key={index}
                label={`Body Paragraph ${index + 1}`}
                htmlFor={`editBody-${index}`}
              >
                <textarea
                  id={`editBody-${index}`}
                  rows={3}
                  value={paragraph}
                  onChange={(e) => updateDraftBody(index, e.target.value)}
                />
              </FormField>
            ))}

            <FormField label="Closing" htmlFor="editClosing">
              <textarea
                id="editClosing"
                rows={3}
                value={letterDraft.closing}
                onChange={(e) => updateDraftField('closing', e.target.value)}
              />
            </FormField>

            <FormField label="Sign-off" htmlFor="editSignoff">
              <textarea
                id="editSignoff"
                rows={2}
                value={letterDraft.signoff}
                onChange={(e) => updateDraftField('signoff', e.target.value)}
              />
            </FormField>

            <div className="button-row">
              <Button onClick={handleSaveLetter} disabled={busy}>{isSavingLetter ? "Saving…" : "Save"}</Button>
              <Button variant="secondary" onClick={handleCancelEdit} disabled={busy}>
                Cancel
              </Button>
            </div>

            <p className="letter-preferences-hint">
              Edits are saved as a draft and require your explicit approval before export. They are not independently verified against
              your Career Profile.
            </p>
          </Card>
        )}
      </section>
    </div>
  );
}