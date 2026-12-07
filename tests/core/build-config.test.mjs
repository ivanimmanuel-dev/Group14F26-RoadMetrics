import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const config = createRequire(import.meta.url)('../../app.config.js');
const names = ['EAS_BUILD', 'EAS_BUILD_PLATFORM', 'EXPO_PUBLIC_SUPABASE_URL', 'EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY', 'GOOGLE_MAPS_API_KEY'];
test('cloud builds reject missing settings and Android Maps key without exposing values', () => {
  const previous = names.map((name) => process.env[name]);
  try {
    names.forEach((name) => delete process.env[name]);
    process.env.EAS_BUILD = 'true';
    process.env.EAS_BUILD_PLATFORM = 'android';
    assert.throws(() => config({ config: {} }), /SUPABASE/);
    process.env.EXPO_PUBLIC_SUPABASE_URL = 'http://example.com';
    process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY = 'test-publishable';
    assert.throws(() => config({ config: {} }), /HTTPS/);
    process.env.EXPO_PUBLIC_SUPABASE_URL = 'https://example.supabase.co';
    assert.throws(() => config({ config: {} }), /GOOGLE_MAPS_API_KEY/);
    process.env.GOOGLE_MAPS_API_KEY = 'test-maps-key';
    assert.equal(config({ config: {} }).plugins[0][0], 'react-native-maps');
    delete process.env.EAS_BUILD;
    names.slice(2).forEach((name) => delete process.env[name]);
    assert.doesNotThrow(() => config({ config: {} }));
  } finally {
    names.forEach((name, i) => { if (previous[i] === undefined) delete process.env[name]; else process.env[name] = previous[i]; });
  }
});
