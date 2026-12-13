import { defineConfig } from '@playwright/test';
import acceptance, { motionCpuProject } from './playwright.config.mjs';

// Deliberately outside the default matrix, including unfiltered local runs.
export default defineConfig({
  ...acceptance,
  workers: 1,
  projects: [
    motionCpuProject(6, 'focus'),
    motionCpuProject(10, 'diagnostic'),
    motionCpuProject(20, 'diagnostic'),
  ],
});
