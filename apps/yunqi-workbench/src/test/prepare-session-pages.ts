import { beforeAll } from 'vitest';
import { assessmentPage, birthPage, linkedAssessmentPage } from '../app/session-pages';

// These suites use fake clocks or synchronously inspect controls immediately after
// navigation. Resolve the real modules (no mount or business query) before starting
// those clocks. Cold imports and retry have their own tests and browser coverage.
beforeAll(async () => {
  await Promise.all([birthPage.preload(), assessmentPage.preload(), linkedAssessmentPage.preload()]);
});
