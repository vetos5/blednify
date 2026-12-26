// Every text the app translates, read from the source: the arguments of t / tx / tn / msg, the nouns given to
// plural(), and the settings registry. Used by i18n.test.ts.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import ts from 'typescript';

import { SETTINGS_PAGES } from '../src/ui/settings/pages';
import { SETTINGS } from '../src/ui/settings/registry-pure';

const ROOT = join(import.meta.dir, '..', 'src');

export type Keys = {
  /** `text`, or `text|context`. */
  texts: Set<string>;
  /** Counted texts, by their English plural (with `|context`). */
  plurals: Set<string>;
  errors: string[];
};

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    if (statSync(p).isDirectory()) return f === 'i18n' ? [] : files(p);
    return /\.tsx?$/.test(f) ? [p] : [];
  });
}

export function sourceKeys(): Keys {
  const keys: Keys = { texts: new Set(), plurals: new Set(), errors: [] };
  for (const path of files(ROOT)) {
    const source = readFileSync(path, 'utf8');
    const file = ts.createSourceFile(path, source, ts.ScriptTarget.Latest, true, path.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
    const where = (n: ts.Node) => `${relative(ROOT, path)}:${file.getLineAndCharacterOfPosition(n.getStart()).line + 1}`;
    /** The literal strings an argument can be; a variable is translated where its constant is marked with msg(). */
    const literals = (e: ts.Expression): string[] => {
      if (ts.isStringLiteralLike(e)) return [e.text];
      if (ts.isConditionalExpression(e)) return [...literals(e.whenTrue), ...literals(e.whenFalse)];
      if (ts.isParenthesizedExpression(e)) return literals(e.expression);
      if (ts.isBinaryExpression(e)) return [...literals(e.left), ...literals(e.right)].filter((s) => s !== '');
      if (ts.isCallExpression(e) && e.expression.getText(file) === 'msg') return literals(e.arguments[0]!);
      if (ts.isTemplateExpression(e)) keys.errors.push(`${where(e)} a template literal cannot be a key: ${e.getText(file)}`);
      return [];
    };
    const visit = (node: ts.Node): void => {
      if (ts.isCallExpression(node)) {
        const name = node.expression.getText(file);
        const args = node.arguments;
        if ((name === 't' || name === 'msg') && args[0]) for (const s of literals(args[0])) keys.texts.add(s);
        if (name === 'tx' && args[1]) for (const s of literals(args[1])) keys.texts.add(`${s}|${literals(args[0]!)[0]}`);
        if (name === 'tn' && args[1] && ts.isStringLiteralLike(args[1])) {
          keys.plurals.add(args[4] && ts.isStringLiteralLike(args[4]) ? `${args[1].text}|${args[4].text}` : args[1].text);
        }
        if (name === 'plural' && args[1]) {
          const noun = literals(args[1]);
          const many = args[2] && ts.isStringLiteralLike(args[2]) ? args[2].text : null;
          const context = args[3] && ts.isStringLiteralLike(args[3]) ? `|${args[3].text}` : '';
          for (const one of noun) keys.plurals.add(`{count} ${many ?? `${one}s`}${context}`);
        }
      }
      ts.forEachChild(node, visit);
    };
    visit(file);
  }
  for (const entry of Object.values(SETTINGS) as { title: string; caption: string; aliases?: string }[]) {
    for (const s of [entry.title, entry.caption, entry.aliases]) if (s) keys.texts.add(s);
  }
  for (const title of Object.values(SETTINGS_PAGES)) keys.texts.add(title);
  return keys;
}
