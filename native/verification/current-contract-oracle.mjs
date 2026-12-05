import { withYearElapsedRatio } from './annual-progress-oracle.mjs';

// Apply the documented changes to the fixed reference response after the
// historical schema and golden checks. The live response is compared as is.
export function currentContractBody(path, referenceBody) {
  const expected = withYearElapsedRatio(referenceBody);
  if (!expected || !Object.hasOwn(expected, 'data') ||
      decodeURI(path.split('?', 1)[0]) !== '/api/v1/constitution/assess') {
    return expected;
  }
  const { boundaryNote, ...data } = expected.data;
  if (typeof boundaryNote !== 'string') {
    throw new Error('Frozen assessment reference lacks its original boundary note');
  }
  return { ...expected, data };
}
