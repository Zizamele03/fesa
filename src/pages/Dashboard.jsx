import { useEffect, useState } from 'react';
import Button from '../components/Button.jsx';
import Card from '../components/Card.jsx';
import Badge from '../components/Badge.jsx';
import PageHeader from '../components/PageHeader.jsx';
import LoadingState from '../components/LoadingState.jsx';
import EmptyState from '../components/EmptyState.jsx';
import { loadProfile } from '../services/careerProfileStore.js';
import { clearLocalData } from '../services/indexedDb.js';
import { applicationPath, applicationStage } from '../services/applicationNavigation.js';
import { deleteApplication, listApplications } from '../services/applicationStore.js';

export default function Dashboard() {
  const [profile, setProfile] = useState(null);
  const [applications, setApplications] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [storageError, setStorageError] = useState('');
  const [deleting, setDeleting] = useState(null);

  useEffect(() => {
    let isMounted = true;

    const loadDashboardData = async () => {
      const [profileResult, applicationsResult] = await Promise.allSettled([
        loadProfile(),
        listApplications(),
      ]);

      if (!isMounted) return;

      setProfile(profileResult.status === 'fulfilled' ? profileResult.value : null);
      setApplications(
        applicationsResult.status === 'fulfilled' ? applicationsResult.value : [],
      );

      if (
        profileResult.status === 'rejected' ||
        applicationsResult.status === 'rejected'
      ) {
        setStorageError('Some saved data could not be loaded.');
      }

      setIsLoading(false);
    };

    loadDashboardData();

    return () => {
      isMounted = false;
    };
  }, []);

  if (isLoading) {
    return (
      <div>
        <PageHeader
          title="Dashboard"
          description="Track your applications, keep your Career Profile ready, and create tailored application packages."
        />
        <LoadingState message="Loading Dashboard..." />
      </div>
    );
  }

  const handleDelete = async (application) => {
    if (deleting || !window.confirm(`Delete the saved application for ${application.jobTitle} at ${application.company}? This cannot be undone.`)) return;
    setDeleting(application.id);
    setStorageError('');
    try {
      await deleteApplication(application.id);
      setApplications((prev) => prev.filter((item) => item.id !== application.id));
    } catch {
      setStorageError('Could not delete the application. Your saved data was not intentionally removed.');
    } finally { setDeleting(null); }
  };

  const handleDeleteAll = async () => {
    if (deleting || !window.confirm('Delete your Career Profile, all saved applications, and settings from this browser? Export your profile and documents first if needed. Close other Fesa tabs before continuing. This cannot be undone.')) return;
    setDeleting('all');
    setStorageError('');
    try {
      await clearLocalData();
      setProfile(null);
      setApplications([]);
    } catch {
      setStorageError('Could not clear local data. Please try again.');
    } finally { setDeleting(null); }
  };

  const firstName = profile?.personal?.fullName?.trim().split(' ')[0] || 'there';

  const applicationsCreated = applications.length;
  const completedCount = applications.filter((item) => item.generatedResume && item.coverLetter).length;

  return (
    <div>
      <PageHeader
        title={`Welcome back, ${firstName}`}
        description="Track your applications, keep your Career Profile ready, and create tailored application packages for the jobs you want."
        actions={
          <>
            <Button to="/new-application" size="lg">
              Create Application
            </Button>
            <Button to="/career-profile" variant="secondary" size="lg">
              Career Profile
            </Button>
          </>
        }
      />

      {storageError && <p className="form-error">{storageError}</p>}

      <section className="page-section">
        <div className="dashboard-grid">
          <Card>
            <p className="stat-label">Career Profile</p>
            <p className="stat-value">{profile ? 'Saved' : 'Not started'}</p>
          </Card>
          <Card>
            <p className="stat-label">Applications created</p>
            <p className="stat-value">{applicationsCreated}</p>
          </Card>
          <Card>
            <p className="stat-label">Document packages</p>
            <p className="stat-value">{completedCount}</p>
          </Card>
        </div>
      </section>

      <section className="page-section">
        <h2>How Fesa Works</h2>
        <ol className="how-it-works">
          <li className="step">
            <h3>Build your Career Profile</h3>
            <p>
              Keep one reusable profile with your real experience, education,
              skills, and achievements.
            </p>
          </li>
          <li className="step">
            <h3>Paste a job description</h3>
            <p>Provide the role and job description you want to apply for.</p>
          </li>
          <li className="step">
            <h3>Get a tailored application</h3>
            <p>
              Receive a tailored resume and cover letter grounded in your Career
              Profile.
            </p>
          </li>
        </ol>
      </section>

      <section className="page-section">
        <h2>Saved Applications</h2>
        {applications.length === 0 ? (
          <EmptyState
            title="No applications yet"
            description="Create an application and analyze a job description to see it here."
            actionLabel="Create Application"
            actionTo="/new-application"
          />
        ) : (
          <div className="recent-list">
            {applications.map((application) => (
              <div className="recent-item" key={application.id}>
                <div>
                  <p className="recent-title">
                    {application.jobTitle || 'Untitled role'}
                  </p>
                  <p className="recent-meta">
                    {application.company || 'Unknown company'} ·{' '}
                    {new Date(application.updatedAt).toLocaleDateString()}
                  </p>
                </div>
                <div className="button-row">
                  <Badge tone={application.generatedResume && application.coverLetter ? 'success' : 'neutral'}>
                    {application.generatedResume && application.coverLetter ? 'Documents saved' : application.matchAnalysis ? 'Matched' : 'Analyzed'}
                  </Badge>
                  <Button to={applicationPath(applicationStage(application), application.id)} size="sm" variant="secondary">Open</Button>
                  <Button onClick={() => handleDelete(application)} size="sm" variant="danger" disabled={Boolean(deleting)}>Delete</Button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      <section className="page-section">
        <Card>
          <h2>Your data</h2>
          <p>Your profile and saved applications are kept in this browser. AI features send relevant text to the Fesa backend and its configured AI provider. Do not upload information you do not have permission to share. Clearing this browser does not erase data previously processed by the provider.</p>
          <Button variant="danger" size="sm" onClick={handleDeleteAll} disabled={Boolean(deleting)}>Delete all local Fesa data</Button>
        </Card>
      </section>
    </div>
  );
}