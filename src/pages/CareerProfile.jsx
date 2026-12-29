import { useEffect, useRef, useState } from 'react';
import PageHeader from '../components/PageHeader.jsx';
import ResumeUploader from '../components/ResumeUploader.jsx';
import ProfileEditor from '../components/profile/ProfileEditor.jsx';
import Button from '../components/Button.jsx';
import LoadingState from '../components/LoadingState.jsx';
import ErrorState from '../components/ErrorState.jsx';
import EmptyState from '../components/EmptyState.jsx';
import useUnsavedChanges from '../hooks/useUnsavedChanges.js';
import { createEmptyProfile } from '../data/careerProfileSchema.js';
import { loadProfileRecord, profileRevision, saveProfile } from '../services/careerProfileStore.js';
import { extractCareerProfile } from '../services/careerProfileApi.js';
import {
  exportProfile,
  importProfileFromFile,
} from '../services/profileTransfer.js';
import './CareerProfile.css';

export default function CareerProfile() {
  const [extractedText, setExtractedText] = useState('');
  const [profile, setProfile] = useState(null);
  const [isLoadingProfile, setIsLoadingProfile] = useState(true);
  const [isBuilding, setIsBuilding] = useState(false);
  const [buildError, setBuildError] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  const [importStatus, setImportStatus] = useState(null);
  const [loadError, setLoadError] = useState('');
  const [saveError, setSaveError] = useState('');
  const saveQueue = useRef(Promise.resolve());
  const saveSequence = useRef(0);
  const revisionRef = useRef(null);
  const active = useRef(false);
  useUnsavedChanges(isBuilding || isSaving || Boolean(saveError));

  const importInputRef = useRef(null);

  useEffect(() => {
    let isMounted = true;
    active.current = true;

    const initProfile = async () => {
      try {
        const record = await loadProfileRecord();
        if (isMounted) {
          revisionRef.current = profileRevision(record);
          setProfile(record?.profile || null);
        }
      } catch (error) {
        console.warn('Failed to load saved profile:', error);
        if (isMounted) {
          setLoadError('Saved profile could not be read. Reload the page before creating or importing a profile.');
        }
      } finally {
        if (isMounted) {
          setIsLoadingProfile(false);
        }
      }
    };

    initProfile();

    return () => {
      isMounted = false;
      active.current = false;
    };
  }, []);

  const handleExtractedText = (text) => {
    setExtractedText(text);
    setBuildError('');
  };

  const handleBuildProfile = async () => {
    if (!extractedText.trim() || isBuilding || isSaving || loadError) return;
    if (!window.confirm('Fesa will send the extracted resume text to its AI service to build your Career Profile. Remove sensitive information and third-party reference details in the editable text preview first if you do not have permission to share them. Continue?')) return;

    // Protect user edits: if a profile already exists, confirm before replacing.
    if (profile) {
      const confirmed = window.confirm(
        'This will replace your current Career Profile with a newly extracted one. ' +
          'Any manual edits you have made will be lost. Continue?',
      );
      if (!confirmed) return;
    }

    setIsBuilding(true);
    setBuildError('');

    try {
      const extractedProfile = await extractCareerProfile(extractedText);
      if (active.current) await handleProfileChange({...extractedProfile, extractionReviewRequired:true});
    } catch (error) {
      console.error('Build profile error:', error);
      setBuildError(error.message || 'Failed to build Career Profile.');
    } finally {
      setIsBuilding(false);
      setIsSaving(false);
    }
  };

  const handleProfileChange = async (updatedProfile) => {
    setProfile(updatedProfile);
    setIsSaving(true);
    setSaveError('');
    const sequence = ++saveSequence.current;
    // Serialize writes, including fast consecutive edits, rather than letting
    // an earlier snapshot finish after the latest one.
    const pending = saveQueue.current.catch(() => {}).then(async () => {
      const record = await saveProfile(updatedProfile, { expectedRevision: revisionRef.current });
      revisionRef.current = profileRevision(record);
    });
    saveQueue.current = pending;
    try {
      await pending;
      return true;
    } catch (error) {
      if (saveSequence.current === sequence) {
        setSaveError(error.message || 'Your changes are still on screen but could not be saved. Retry or export your profile before leaving.');
      }
      return false;
    } finally {
      if (saveSequence.current === sequence) setIsSaving(false);
    }
  };

  const handleCreateManual = async () => {
    if (!profile && !loadError && !isSaving && !isBuilding) {
      await handleProfileChange(createEmptyProfile());
    }
  };

  const handleExport = () => {
    try {
      exportProfile(profile);
    } catch (error) {
      console.error('Export failed:', error);
      setImportStatus({
        type: 'error',
        message: error.message || 'Could not export Career Profile.',
      });
    }
  };

  const handleImportFileChange = async (event) => {
    const file = event.target.files?.[0];
    event.target.value = '';

    if (!file || isBuilding || isSaving || loadError) return;

    setImportStatus(null);

    try {
      const importedProfile = await importProfileFromFile(file);

      if (
        profile &&
        !window.confirm(
          'Replace your current Career Profile with the imported profile?',
        )
      ) {
        return;
      }

      const persisted = await handleProfileChange(importedProfile);
      if (!persisted) throw new Error('Profile could not be saved. The imported draft remains on screen.');
      setImportStatus({
        type: 'success',
        message: 'Career Profile imported successfully.',
      });
    } catch (error) {
      console.error('Import failed:', error);
      setImportStatus({
        type: 'error',
        message: error.message || 'Could not import Career Profile.',
      });
    }
  };

  if (isLoadingProfile) {
    return (
      <div className="career-profile">
        <PageHeader
          title="Career Profile"
          description="Your reusable professional profile."
        />
        <LoadingState message="Loading Career Profile..." />
      </div>
    );
  }

  if (loadError) return <ErrorState title="Could not load Career Profile" message={loadError} />;

  return (
    <div className="career-profile">
      <PageHeader
        title="Career Profile"
        description="Your reusable professional profile. Fesa uses only the information you provide to tailor resumes and cover letters."
        actions={
          <>
            <Button onClick={handleExport} disabled={!profile}>
              Export Profile
            </Button>
            <Button
              variant="secondary"
              onClick={() => importInputRef.current?.click()}
              disabled={isBuilding || isSaving}
            >
              Import Profile
            </Button>
          </>
        }
      />

      <input
        ref={importInputRef}
        type="file"
        accept=".json,application/json"
        style={{ display: 'none' }}
        onChange={handleImportFileChange}
        aria-hidden="true"
        tabIndex={-1}
      />

      {importStatus && (
        <div className="profile-status">
          <ErrorState
            title={
              importStatus.type === 'success' ? 'Import complete' : 'Import failed'
            }
            message={importStatus.message}
          />
        </div>
      )}

      <p className="letter-preferences-hint">Resume files are parsed in your browser. Building a profile sends the extracted text to the configured AI provider. You can create a profile manually instead.</p>
      <ResumeUploader onExtractedText={handleExtractedText} disabled={isBuilding} />
      {!profile && <Button variant="secondary" onClick={handleCreateManual} disabled={isBuilding || isSaving}>Create Profile Manually</Button>}
      {saveError && <ErrorState title="Save failed" message={saveError} onRetry={() => handleProfileChange(profile)} />}

      {extractedText && !profile && (
        <div className="build-actions">
          <Button onClick={handleBuildProfile} disabled={isBuilding || isSaving}>
            {isBuilding ? 'Building...' : 'Build Career Profile'}
          </Button>
        </div>
      )}

      {extractedText && profile && (
        <div className="build-actions">
          <Button
            variant="secondary"
            onClick={handleBuildProfile}
            disabled={isBuilding || isSaving}
          >
            {isBuilding ? 'Rebuilding...' : 'Rebuild from Resume'}
          </Button>
        </div>
      )}

      {isBuilding && (
        <div className="profile-status">
          <LoadingState message="Building Career Profile..." />
        </div>
      )}

      {isSaving && !isBuilding && (
        <div className="profile-status">
          <LoadingState message="Saving Career Profile..." />
        </div>
      )}

      {buildError && (
        <div className="profile-status">
          <ErrorState
            title="Unable to build Career Profile"
            message={buildError}
            onRetry={handleBuildProfile}
          />
        </div>
      )}

      {profile?.extractionReviewRequired && <div className="profile-status"><p role="status">Review all extracted entries against your original resume. Confirm only when the information is yours and accurate; matching is disabled until then.</p><Button disabled={isSaving||Boolean(saveError)} onClick={()=>{if(window.confirm('I have reviewed these facts, corrected factual or classification mistakes, and confirm this is my Career Profile.'))handleProfileChange({...profile,extractionReviewRequired:false});}}>Confirm Reviewed Profile</Button></div>}
      {profile?.extractionWarnings && (profile.extractionWarnings.removed > 0 || profile.extractionWarnings.review > 0) && <p role="status" className="letter-preferences-hint">Some extracted fields were excluded because their wording could not be located in the source, or moved to Uncertain for review. Compare your profile with the uploaded resume and correct or add anything missing.</p>}
      {profile ? (
        <fieldset disabled={isBuilding} style={{ border: 0, padding: 0, margin: 0, minWidth: 0 }}>
          <ProfileEditor profile={profile} onProfileChange={handleProfileChange} />
        </fieldset>
      ) : (
        !isBuilding &&
        !buildError && (
          <EmptyState
            title="No Career Profile yet"
            description={
              extractedText
                ? 'Click "Build Career Profile" to turn your extracted resume into a structured profile.'
                : 'Upload a resume to get started.'
            }
            actionLabel={extractedText ? 'Build Career Profile' : undefined}
            onAction={extractedText ? handleBuildProfile : undefined}
          />
        )
      )}
    </div>
  );
}