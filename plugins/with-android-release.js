const { withAndroidStyles, withFinalizedMod } = require('@expo/config-plugins');
const fs = require('node:fs/promises');
const path = require('node:path');

// WorkManager opens this Room database through reflection before the app starts.
const rule = `# Preserve the constructor used by Room during WorkManager startup.
-keep class androidx.work.impl.WorkDatabase_Impl {
    public <init>();
}`;

module.exports = (config) => {
  config = withAndroidStyles(config, (config) => {
    const theme = config.modResults.resources.style?.find((style) => style.$.name === 'AppTheme');
    if (!theme) throw new Error('Android AppTheme was not generated.');
    theme.item ??= [];
    // The headers stay light even when Android selects its dark native theme.
    for (const name of ['colorControlHighlight', 'android:colorControlHighlight']) {
      const existing = theme.item.find((item) => item.$.name === name);
      if (existing) existing._ = '#1F0E1A2B';
      else theme.item.push({ $: { name }, _: '#1F0E1A2B' });
    }
    return config;
  });
  return withFinalizedMod(config, [
    'android',
    async (config) => {
      const resources = path.join(config.modRequest.platformProjectRoot, 'app', 'src', 'main', 'res', 'mipmap-anydpi-v26');
      for (const icon of ['ic_launcher.xml', 'ic_launcher_round.xml']) {
        const filename = path.join(resources, icon);
        const xml = await fs.readFile(filename, 'utf8');
        // Android masks the foreground; leave room around the existing artwork.
        const padded = xml.replace(
          /<foreground\s+android:drawable="(@[^"]+)"\s*\/>/g,
          '<foreground><inset android:drawable="$1" android:inset="16%" /></foreground>',
        );
        if (padded !== xml) await fs.writeFile(filename, padded);
      }
      const filename = path.join(config.modRequest.platformProjectRoot, 'app', 'proguard-rules.pro');
      const current = await fs.readFile(filename, 'utf8');
      if (!current.includes(rule)) await fs.writeFile(filename, `${current.trimEnd()}\n\n${rule}\n`);
      return config;
    },
  ]);
};
