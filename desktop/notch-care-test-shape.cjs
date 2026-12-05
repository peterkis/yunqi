// Test input comes from the production pure contour; no application build or browser.
const { readFileSync } = require('node:fs');
const { resolve } = require('node:path');
const { createHash } = require('node:crypto');
const ts = require('typescript');
const root = resolve(__dirname, '..');
const cache = new Map();
const sources = {};
function load(name) {
  if (cache.has(name)) return cache.get(name);
  if (!['spring', 'notch-geometry'].includes(name)) throw Error('Unexpected geometry dependency');
  const relative = `apps/yunqi-workbench/src/lib/${name}.ts`;
  const source = readFileSync(resolve(root, relative), 'utf8');
  sources[relative] = createHash('sha256').update(source).digest('hex');
  const compiled = ts.transpileModule(source, { reportDiagnostics: true,
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } });
  if (compiled.diagnostics.some(item => item.category === ts.DiagnosticCategory.Error))
    throw Error('Cannot load the production contour for the raster test');
  const module = { exports: {} };
  const localRequire = dependency => {
    if (dependency !== './spring') throw Error('Unexpected geometry import: ' + dependency);
    return load('spring');
  };
  new Function('require', 'module', 'exports', compiled.outputText)(localRequire, module, module.exports);
  cache.set(name, module.exports);
  return module.exports;
}
const { notchContour, notchSizes } = load('notch-geometry');
const { width, height } = notchSizes.care;
process.stdout.write(JSON.stringify({ sources, shape: notchContour(width, height).shape }));
