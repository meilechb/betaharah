import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/*
 * Every stylesheet stays on the scales of docs/DESIGN.md: one spacing scale,
 * one type scale, three weights, one set of corner radii, three breakpoints.
 */

const PUBLIC = join(__dirname, '..', 'public');
const FILES = (readdirSync(PUBLIC, { recursive: true }) as string[]).filter(f => f.endsWith('.css')).sort();

/** The drawing of an iPhone on the home page copies Apple's Messages, not this design system. */
const DRAWING = /\.(iphone|imsg)/;

const BREAKPOINTS = new Set([599, 600, 839, 840, 1199, 1200]);

type Declaration = { file: string; line: number; selector: string; prop: string; value: string };

function read(file: string): { declarations: Declaration[]; media: { line: number; query: string }[] } {
  // comments become spaces, so that line numbers stay right
  const css = readFileSync(join(PUBLIC, file), 'utf8').replace(/\/\*[\s\S]*?\*\//g, c => c.replace(/[^\n]/g, ' '));
  const declarations: Declaration[] = [];
  const media: { line: number; query: string }[] = [];
  const open: string[] = [];
  let start = 0;
  const lineAt = (i: number) => css.slice(0, i).split('\n').length;
  const declare = (end: number) => {
    const text = css.slice(start, end);
    const colon = text.indexOf(':');
    if (colon < 0 || !open.length) return;
    const line = lineAt(start + text.search(/\S/));
    declarations.push({ file, line, selector: open.join(' '), prop: text.slice(0, colon).trim(), value: text.slice(colon + 1).trim() });
  };
  for (let i = 0; i < css.length; i++) {
    const c = css[i];
    if (c === '{') {
      const head = css.slice(start, i).trim();
      if (head.startsWith('@media')) media.push({ line: lineAt(i), query: head });
      open.push(head);
      start = i + 1;
    } else if (c === ';' || c === '}') {
      declare(i);
      if (c === '}') open.pop();
      start = i + 1;
    }
  }
  return { declarations, media };
}

const sheets = FILES.map(file => ({ file, ...read(file) }));
const declarations = sheets
  .flatMap(s => s.declarations)
  .filter(d => !DRAWING.test(d.selector) && !d.selector.includes('@font-face') && !d.prop.startsWith('--'));

function offenders(props: RegExp, allowed: (value: string, d: Declaration) => boolean): string[] {
  return declarations
    .filter(d => props.test(d.prop) && !allowed(d.value.replace(/\s*!important$/, ''), d))
    .map(d => `${d.file}:${d.line} ${d.selector} { ${d.prop}: ${d.value} }`);
}

/** No length of its own: only tokens, 0, a hairline of 1px, and what is relative to the screen. */
const noRawLength = (value: string) => !/(?<![\w-])-?(?!1px\b)(?!0(px)?\b)\d*\.?\d+(px|rem|em)\b/.test(value.replace(/env\([^)]*\)/g, ''));

describe('design system', () => {
  it('finds the stylesheets', () => {
    expect(FILES).toContain('site.css');
    expect(declarations.length).toBeGreaterThan(1000);
  });

  it('takes every space from the one spacing scale', () => {
    expect(offenders(/^(padding|margin|gap|row-gap|column-gap)(-|$)/, noRawLength)).toEqual([]);
  });

  it('takes every text size from the type scale', () => {
    expect(offenders(/^font-size$/, v => /^(var\(--text-[\w]+\)|inherit)$/.test(v) || v === 'var(--text-display)' || v === 'var(--text-heading)')).toEqual([]);
  });

  it('gives line heights from the type scale', () => {
    expect(offenders(/^line-height$/, v => /^(var\(--(lh|leading)[\w-]*\)|inherit|0|1)$/.test(v))).toEqual([]);
  });

  it('has no text under 12px and no space of 20px', () => {
    const tokens = sheets.flatMap(s => s.declarations).filter(d => d.prop.startsWith('--'));
    const small = tokens.filter(d => /^--text-/.test(d.prop) && /^[\d.]+rem$/.test(d.value) && parseFloat(d.value) < 0.75);
    expect(small.map(d => d.prop)).toEqual([]);
    const allowed = new Set([2, 4, 8, 12, 16, 24, 32, 40, 48, 64, 80, 96, 160]);
    const spaces = tokens.filter(d => /^--space-/.test(d.prop));
    expect(spaces.length).toBeGreaterThan(8);
    expect(spaces.filter(d => !allowed.has(parseFloat(d.value) * (d.value.endsWith('rem') ? 16 : 1))).map(d => `${d.prop}: ${d.value}`)).toEqual([]);
  });

  it('never sets text in all capitals', () => {
    expect(offenders(/^text-transform$/, v => v !== 'uppercase')).toEqual([]);
  });

  it('uses three font weights', () => {
    expect(offenders(/^font-weight$/, v => /^(var\(--weight-(normal|medium|bold)\)|inherit)$/.test(v))).toEqual([]);
  });

  it('takes letter spacing from the tokens', () => {
    expect(offenders(/^letter-spacing$/, v => /^(var\(--tracking-\w+\)|normal|0)$/.test(v))).toEqual([]);
  });

  it('takes corners from the radius scale', () => {
    expect(offenders(/^border(-\w+)*-radius$/, v => v.split(/\s+/).every(p => /^(var\(--radius-\w+\)|0|50%|inherit)$/.test(p)))).toEqual([]);
  });

  it('changes layout only at the shared breakpoints', () => {
    const wrong = sheets.flatMap(s =>
      s.media.flatMap(m => [...m.query.matchAll(/width:\s*(\d+)px/g)].filter(w => !BREAKPOINTS.has(Number(w[1]))).map(() => `${s.file}:${m.line} ${m.query}`)),
    );
    expect(wrong).toEqual([]);
  });

  it('defines every token that it uses', () => {
    const defined = new Set(sheets.flatMap(s => s.declarations).map(d => d.prop).filter(p => p.startsWith('--')));
    // --arrow is set by landing-try.js
    const used = sheets.flatMap(s => s.declarations).flatMap(d => [...d.value.matchAll(/var\((--[\w-]+)\s*(,)?/g)].filter(m => !m[2]).map(m => m[1]!));
    expect([...new Set(used)].filter(t => !defined.has(t))).toEqual([]);
  });
});
