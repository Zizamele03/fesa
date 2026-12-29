import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import Button from '../components/Button.jsx';
import Card from '../components/Card.jsx';
import PageHeader from '../components/PageHeader.jsx';
import FormField from '../components/FormField.jsx';
import ErrorState from '../components/ErrorState.jsx';
import LoadingState from '../components/LoadingState.jsx';
import { analyzeJobDescription } from '../services/jobAnalysisApi.js';
import { applicationPath } from '../services/applicationNavigation.js';
import { findReusableJobAnalysis } from '../services/postingRequirements.js';
import { createApplication, listApplications } from '../services/applicationStore.js';

export default function NewApplication() {
  const [companyName, setCompanyName] = useState('');
  const [jobTitle, setJobTitle] = useState('');
  const [jobDescription, setJobDescription] = useState('');
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');
  const [unsavedAnalysis, setUnsavedAnalysis] = useState(null);

  const navigate = useNavigate();
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  const fields = { company: companyName.trim(), title: jobTitle.trim(), jobDescription: jobDescription.trim() };
  const reusableAnalysis = unsavedAnalysis &&
    unsavedAnalysis.company === fields.company && unsavedAnalysis.title === fields.title &&
    unsavedAnalysis.jobDescription === fields.jobDescription ? unsavedAnalysis.analysis : null;

  const handleSubmit = async (event) => {
    event.preventDefault();
    if (isAnalyzing) return;

    if (
      !companyName.trim() ||
      !jobTitle.trim() ||
      !jobDescription.trim()
    ) {
      setErrorMessage(
        'Please provide company name, job title, and job description.',
      );
      return;
    }

    setIsAnalyzing(true);
    setErrorMessage('');

    try {
      // Reuse only the job analysis, not the candidate match or documents.
      // If storage is unavailable, normal analysis remains possible.
      const savedAnalysis = reusableAnalysis ? null : findReusableJobAnalysis(await listApplications().catch(()=>[]),fields);
      const analysis = reusableAnalysis || savedAnalysis || await analyzeJobDescription(fields);

      if (!mounted.current) return;
      setUnsavedAnalysis({ ...fields, analysis });
      const application = await createApplication({
        company: companyName.trim(),
        jobTitle: jobTitle.trim(),
        jobDescription: jobDescription.trim(),
        jobAnalysis: analysis,
      });

      if (mounted.current) {
        setUnsavedAnalysis(null);
        navigate(applicationPath('job', application.id));
      }
    } catch (error) {
      console.error('Job analysis error:', error);
      setErrorMessage(
        error.message || 'Unable to analyze job description. Please try again.',
      );
    } finally {
      setIsAnalyzing(false);
    }
  };

  return (
    <div>
      <PageHeader
        title="New Application"
        description="Enter the job details you want to analyze. Fesa will later compare this analysis to your Career Profile."
      />

      <Card className="form-card">
        {isAnalyzing ? (
          <LoadingState message={reusableAnalysis ? 'Saving application...' : 'Analyzing job description...'} />
        ) : (
          <form onSubmit={handleSubmit}>
            <FormField label="Company Name" htmlFor="companyName" required>
              <input
                id="companyName"
                name="companyName"
                type="text"
                value={companyName}
                onChange={(event) => setCompanyName(event.target.value)}
                placeholder="e.g. Northwind Labs"
                autoComplete="organization"
                disabled={isAnalyzing}
                required
              />
            </FormField>

            <FormField label="Job Title" htmlFor="jobTitle" required>
              <input
                id="jobTitle"
                name="jobTitle"
                type="text"
                value={jobTitle}
                onChange={(event) => setJobTitle(event.target.value)}
                placeholder="e.g. Frontend Engineer"
                autoComplete="off"
                disabled={isAnalyzing}
                required
              />
            </FormField>

            <FormField
              label="Job Description"
              htmlFor="jobDescription"
              required
              hint="New job descriptions are sent to the AI service for analysis. An identical saved posting is reused locally. Remove any confidential or personal information before submitting."
            >
              <textarea
                id="jobDescription"
                name="jobDescription"
                rows={12}
                value={jobDescription}
                onChange={(event) => setJobDescription(event.target.value)}
                placeholder="Paste job description here..."
                disabled={isAnalyzing}
                required
              />
            </FormField>

            {errorMessage && (
              <div className="form-error">
                <ErrorState
                  title="Unable to analyze job description"
                  message={reusableAnalysis ? 'The job analysis was completed, but saving failed. Retry Save will not call the AI service again. ' + errorMessage : errorMessage}
                />
              </div>
            )}

            <div className="form-actions">
              <Button type="submit" size="lg" disabled={isAnalyzing}>
                {reusableAnalysis ? 'Retry Save' : 'Analyze Job'}
              </Button>
            </div>
          </form>
        )}
      </Card>
    </div>
  );
}