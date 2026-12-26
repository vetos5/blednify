const { withDangerousMod } = require('expo/config-plugins');
const fs = require('node:fs');
const path = require('node:path');

const shortcuts = [
  ['search', 'Search', 'search', 'search'],
  ['liked', 'Liked songs', 'liked', 'library?filter=liked'],
  ['shuffle', 'Shuffle library', 'shuffle', 'surface-action?command=shuffle'],
  ['continue', 'Continue playing', 'play', 'surface-action?command=continue'],
];

// The launcher's labels follow the phone's language (not the app's Language setting); a new language is a line here.
const translations = {
  uk: { search: 'Пошук', liked: 'Улюблене', shuffle: 'Перемішати все', continue: 'Слухати далі' },
};

module.exports = function withWidgetShortcuts(config) {
  return withDangerousMod(config, ['android', (cfg) => {
    const pkg = cfg.android?.package;
    const scheme = cfg.scheme;
    if (!pkg || typeof scheme !== 'string') throw new Error('Widget shortcuts require an Android package and a scheme');

    const res = path.join(cfg.modRequest.platformProjectRoot, 'app/src/main/res');
    const write = (dir, name, xml) => {
      fs.mkdirSync(path.join(res, dir), { recursive: true });
      fs.writeFileSync(path.join(res, dir, name), xml);
    };
    write('values', 'widget_shortcut_labels.xml', `<resources>
${shortcuts.map(([id, label]) => `  <string name="widget_shortcut_${id}">${label}</string>`).join('\n')}
</resources>
`);
    for (const [lang, labels] of Object.entries(translations)) {
      write(`values-${lang}`, 'widget_shortcut_labels.xml', `<resources>
${shortcuts.map(([id]) => `  <string name="widget_shortcut_${id}">${labels[id]}</string>`).join('\n')}
</resources>
`);
    }
    for (const [, , icon] of shortcuts) {
      write('drawable', `widget_shortcut_${icon}.xml`, `<layer-list xmlns:android="http://schemas.android.com/apk/res/android">
  <item android:width="48dp" android:height="48dp" android:gravity="center">
    <shape android:shape="oval"><solid android:color="@color/widget_shortcut_background" /></shape>
  </item>
  <item android:width="24dp" android:height="24dp" android:gravity="center" android:drawable="@drawable/widget_${icon}" />
</layer-list>
`);
    }
    write('xml', 'widget_shortcuts.xml', `<shortcuts xmlns:android="http://schemas.android.com/apk/res/android">
${shortcuts.map(([id, , icon, route]) => `  <shortcut android:shortcutId="${id}" android:enabled="true"
      android:icon="@drawable/widget_shortcut_${icon}" android:shortcutShortLabel="@string/widget_shortcut_${id}">
    <intent android:action="android.intent.action.VIEW" android:data="${scheme}://${route}"
        android:targetPackage="${pkg}" android:targetClass="${pkg}.MainActivity" />
  </shortcut>`).join('\n')}
</shortcuts>
`);
    return cfg;
  }]);
};
