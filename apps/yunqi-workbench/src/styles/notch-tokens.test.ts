import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { notchContour, notchEar, notchSizes } from '../lib/notch-geometry';

const manifest: { scope: string; tokens: Record<string, Record<string, string>> } = JSON.parse(
  readFileSync('../../docs/design/notch/tokens.json', 'utf8'),
);
const css = readFileSync('src/styles/notch-tokens.css', 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');

describe('desktop notch design tokens', () => {
  it('projects the dedicated palette, type, layout and timing under one notch root', () => {
    expect(manifest.scope).toBe('.yqt-notch');
    const rules = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)];
    expect(rules.map(rule => rule[1].trim())).toEqual([manifest.scope]);
    const expected = Object.values(manifest.tokens).flatMap(group => Object.entries(group))
      .map(([name, value]) => [`--notch-${name}`, value]);
    const actual = [...rules[0][2].matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)]
      .map(([, name, value]) => [name, value.trim()]);
    expect(new Set(expected.map(([name]) => name)).size).toBe(expected.length);
    expect(actual).toHaveLength(expected.length);
    expect(Object.fromEntries(actual)).toEqual(Object.fromEntries(expected));
    expect(css).not.toContain('var(');
    expect(readFileSync('src/main.tsx', 'utf8')).toContain("import './styles/notch-tokens.css'");
    expect(readFileSync('src/styles/tokens.css', 'utf8')).not.toContain('--notch-');
    expect(readFileSync('../../docs/design/design-system/tokens.json', 'utf8')).not.toMatch(/"name":\s*"notch-/);
  });

  it('resolves every notch token referenced by the component stylesheet', () => {
    const component = readFileSync('src/styles/panel-shell.css', 'utf8');
    const defined = new Set(
      [...css.matchAll(/(--notch-[\w-]+)\s*:/g), ...component.matchAll(/(--notch-[\w-]+)\s*:/g)]
        .map(([, name]) => name),
    );
    const referenced = [...component.matchAll(/var\((--notch-[\w-]+)/g)].map(([, name]) => name);
    expect([...new Set(referenced.filter(name => !defined.has(name)))]).toEqual([]);
  });

  it('matches the sizes and curves used for SVG rendering and native hit testing', () => {
    const { geometry } = manifest.tokens;
    expect(geometry.ear).toBe(`${notchEar}px`);
    for (const [state, { width, height }] of Object.entries(notchSizes)) {
      expect(geometry[`${state}-width`]).toBe(`${width}px`);
      expect(geometry[`${state}-height`]).toBe(`${height}px`);
      expect(geometry[`${state}-radius`]).toBe(`${notchContour(width, height).shape.radius}px`);
    }
  });
});
