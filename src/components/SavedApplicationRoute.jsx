import { useEffect, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { getApplication } from '../services/applicationStore.js';
import { applicationIdFromLocation } from '../services/applicationNavigation.js';
import PageHeader from './PageHeader.jsx';
import EmptyState from './EmptyState.jsx';
import ErrorState from './ErrorState.jsx';
import LoadingState from './LoadingState.jsx';

function ApplicationLoader({ id, Page }) {
  const [application, setApplication] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    getApplication(id).then((record) => {
      if (active) setApplication(record);
    }).catch(() => {
      if (active) setError('This application could not be opened. It may have been deleted, or local storage may be unavailable.');
    }).finally(() => {
      if (active) setLoading(false);
    });
    return () => { active = false; };
  }, [id]);

  if (loading) return <LoadingState message="Opening saved application..." />;
  if (error) return (
    <>
      <PageHeader title="Application unavailable" />
      <ErrorState title="Could not open application" message={error} />
      <EmptyState title="Return to Dashboard" actionLabel="View applications" actionTo="/dashboard" />
    </>
  );
  return <Page application={application} setApplication={setApplication} />;
}

export default function SavedApplicationRoute({ page: Page }) {
  const location = useLocation();
  const id = applicationIdFromLocation(location.search, location.state);
  if (!id) return (
    <>
      <PageHeader title="Choose an application" />
      <EmptyState title="No application selected"
        description="Open a saved application from the Dashboard or create a new one."
        actionLabel="View applications" actionTo="/dashboard" />
    </>
  );
  return <ApplicationLoader key={`${location.pathname}:${id}`} id={id} Page={Page} />;
}
