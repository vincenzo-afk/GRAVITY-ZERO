/**
 * Packs `release/web` into an Android app with the Android SDK's own tools, without Gradle.
 * Signs with the key in APK_KEYSTORE and APK_PASSWORD, or with a throwaway key for testing.
 */
import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { homedir } from 'node:os';
import { delimiter, join } from 'node:path';

const windows = process.platform === 'win32';
const sdk =
  process.env.ANDROID_HOME ??
  join(process.env.LOCALAPPDATA ?? join(homedir(), 'Library', 'Android'), windows ? 'Android/Sdk' : 'sdk');
const newest = (dir: string, ok: RegExp) =>
  join(
    dir,
    readdirSync(dir)
      .filter((n) => ok.test(n))
      .sort((a, b) => a.localeCompare(b, 'en', { numeric: true }))
      .at(-1)!,
  );
const tools = newest(join(sdk, 'build-tools'), /^[\d.]+$/);
const android = join(newest(join(sdk, 'platforms'), /^android-\d+$/), 'android.jar');
const run = (cmd: string, ...args: string[]) => execFileSync(cmd, args, { stdio: 'inherit' });
const tool = (name: string) => join(tools, windows ? `${name}.exe` : name);
const java = (jar: string, ...args: string[]) => run('java', '-cp', join(tools, 'lib', jar), ...args);

if (!existsSync('release/web/index.html')) throw new Error('Run `pnpm build:web` first');
const { version } = JSON.parse(readFileSync('package.json', 'utf8')) as { version: string };
const [major, minor, patch] = version.split('.').map(Number);
const work = 'release/apk';
rmSync(work, { recursive: true, force: true });
mkdirSync(join(work, 'classes'), { recursive: true });
mkdirSync(join(work, 'assets'), { recursive: true });
cpSync('release/web', join(work, 'assets/game'), { recursive: true });

run(tool('aapt2'), 'compile', '--dir', 'android/res', '-o', join(work, 'res.zip'));
run(
  tool('aapt2'),
  'link',
  join(work, 'res.zip'),
  ...['-o', join(work, 'bare.apk'), '-I', android, '--manifest', 'android/AndroidManifest.xml'],
  ...['-A', join(work, 'assets'), '--min-sdk-version', '27', '--target-sdk-version', '35'],
  ...['--version-code', String(major * 10000 + minor * 100 + patch), '--version-name', version],
);
run(
  'javac',
  ...['-encoding', 'UTF-8', '-source', '17', '-target', '17', '-Xlint:-options'],
  ...['-classpath', [android, join(tools, 'core-lambda-stubs.jar')].join(delimiter)],
  ...['-d', join(work, 'classes'), 'android/src/MainActivity.java'],
);
const classes = readdirSync(join(work, 'classes'), { recursive: true, encoding: 'utf8' })
  .filter((f) => f.endsWith('.class'))
  .map((f) => join(work, 'classes', f));
java(
  'd8.jar',
  'com.android.tools.r8.D8',
  '--release',
  '--min-api',
  '27',
  '--lib',
  android,
  '--output',
  work,
  ...classes,
);
run('jar', 'uf', join(work, 'bare.apk'), '-C', work, 'classes.dex');
run(tool('zipalign'), '-f', '-p', '4', join(work, 'bare.apk'), join(work, 'aligned.apk'));

let key = process.env.APK_KEYSTORE;
const password = process.env.APK_PASSWORD ?? 'testing';
if (!key) {
  key = join(work, 'test.keystore');
  run(
    'keytool',
    ...['-genkeypair', '-keystore', key, '-storepass', password, '-alias', 'game', '-keyalg', 'RSA'],
    ...['-keysize', '2048', '-validity', '10000', '-dname', 'CN=Test build'],
  );
}
const out = 'release/gravity-zero.apk';
// The password goes through the environment, so that it never shows in a list of running programs.
process.env.APK_PASSWORD = password;
java(
  'apksigner.jar',
  'com.android.apksigner.ApkSignerTool',
  ...['sign', '--ks', key, '--ks-key-alias', 'game', '--ks-pass', 'env:APK_PASSWORD'],
  ...['--out', out, join(work, 'aligned.apk')],
);
java('apksigner.jar', 'com.android.apksigner.ApkSignerTool', 'verify', '--min-sdk-version', '27', out);
console.log(`${out}: version ${version}`);
