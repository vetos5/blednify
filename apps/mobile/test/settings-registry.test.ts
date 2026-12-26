import { expect, test } from 'bun:test';
import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import ts from 'typescript';

import { SETTINGS, searchSettings, setting, type SettingId } from '../src/ui/settings/registry-pure';

const root = resolve(import.meta.dir, '../src');
const folders = ['ui/settings', 'app/settings'];
const files = [
  ...folders.flatMap((dir) => readdirSync(resolve(root, dir)).filter((name) => name.endsWith('.tsx')).map((name) => dir + '/' + name)),
  'app/appearance.tsx', 'app/app-icon.tsx', 'ui/components/LibraryBackup.tsx', 'ui/components/player/StylePicker.tsx',
];

/** Plain rows and fields have no `setting` of their own: each needs a SearchTarget around it. */
const NEEDS_ANCHOR = ['ListRow', 'TextInput', 'Segmented'];
/** What is no setting: the menu and the results themselves, the shared rows, links, and fields inside sheets. */
const EXCEPTIONS: [file: string, part: string][] = [
  ['app/settings/index.tsx', ''],
  ['ui/settings/SettingsSearch.tsx', ''],
  ['ui/settings/parts.tsx', ''],
  ['ui/settings/AboutSection.tsx', 'key={title}'],
  ['ui/settings/SoundSection.tsx', 'value={name}'],
  ['ui/settings/SoundSection.tsx', 'value={text}'],
  ['ui/components/LibraryBackup.tsx', 'XXXXX-XXXXX'],
];

function anchored(node: ts.Node, file: ts.SourceFile): boolean {
  for (let n = node.parent; n; n = n.parent) {
    if (ts.isJsxElement(n) && n.openingElement.tagName.getText(file) === 'SearchTarget') return true;
  }
  return false;
}

test('settings rows and section headings use registered text and destinations', () => {
  const registered = new Set<string>();
  const errors: string[] = [];
  for (const path of files) {
    const file = ts.createSourceFile(path, readFileSync(resolve(root, path), 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
    const walk = (node: ts.Node): void => {
      if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
        const tag = node.tagName.getText(file);
        const prop = (key: string) => node.attributes.properties.find((p): p is ts.JsxAttribute => ts.isJsxAttribute(p) && p.name.getText(file) === key);
        const row = ['ToggleRow', 'ChoiceRow', 'QualityRow'].includes(tag);
        const section = tag === 'Section';
        if (row || section || tag === 'SearchTarget') {
          const title = prop('title');
          const id = prop(tag === 'SearchTarget' ? 'id' : 'setting')?.initializer;
          if (title || ((row || tag === 'SearchTarget') && !id)) errors.push(path + ' ' + node.getText(file));
          if (id && ts.isStringLiteral(id)) {
            if (Object.hasOwn(SETTINGS, id.text)) registered.add(id.text);
            else errors.push(path + ' ' + id.text);
          } else if (id && !(path === 'ui/settings/parts.tsx' || (path === 'ui/settings/PreferenceSections.tsx' && tag === 'ChoiceRow' && id.getText(file) === '{setting}'))) {
            errors.push(path + ' ' + id.getText(file));
          }
        }
      }
      if ((ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) && NEEDS_ANCHOR.includes(node.tagName.getText(file))) {
        const text = node.getText(file);
        if (!anchored(node, file) && !EXCEPTIONS.some(([name, part]) => name === path && text.includes(part))) errors.push(path + ' ' + text);
      }
      ts.forEachChild(node, walk);
    };
    walk(file);
  }
  expect(errors).toEqual([]);
  expect(Object.keys(SETTINGS).filter((id) => !registered.has(id))).toEqual([]);
});

test('search ranks matching titles and accepts accents, case, captions and aliases', () => {
  const find = (query: string) => searchSettings(query, () => true, String);
  expect(find('SPEÉD')[0]).toBe('speed');
  expect(find('bass')).toContain('equalizer');
  expect(find('amóled')).toContain('appearance');
  expect(find('replaygain')).toContain('volume-normalisation');
  expect(find('WIFI')).toContain('download-on-wi-fi-only');
  expect(find('   ')).toEqual([]);
  expect(find('zzzzzz')).toEqual([]);
});

test('search can exclude unavailable settings even on an exact match', () => {
  const hidden: SettingId[] = ['admin-mode', 'home-address', 'on-wi-fi', 'report-plays-to-the-server'];
  for (const id of hidden) {
    expect(searchSettings(setting(id).title, (entry) => hidden.every((key) => setting(key) !== entry), String)).not.toContain(id);
  }
});
