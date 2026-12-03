// Minimal environment for child processes: only what compilers/runtimes need.

const BASE_KEYS = [
  'PATH', 'SystemRoot', 'SystemDrive', 'windir', 'TEMP', 'TMP', 'TMPDIR',
  'HOME', 'USERPROFILE', 'LANG', 'LC_ALL',
];

const FIXED = {
  DOTNET_CLI_TELEMETRY_OPTOUT: '1',
  DOTNET_NOLOGO: '1',
  DOTNET_SKIP_FIRST_TIME_EXPERIENCE: '1',
};

/** Case-insensitive lookup (Windows env keys are case-insensitive, e.g. Path vs PATH). */
function getVar(source, key, platform) {
  if (platform !== 'win32') return source[key];
  const k = Object.keys(source).find((x) => x.toUpperCase() === key.toUpperCase());
  return k === undefined ? undefined : source[k];
}

/**
 * Build the env for a language entry/variant.
 * @param {{passEnv?: string[], env?: Record<string,string>}} lang
 */
export function buildEnv(lang = {}, source = process.env, platform = process.platform) {
  const env = {};
  for (const key of [...BASE_KEYS, ...(lang.passEnv ?? [])]) {
    const val = getVar(source, key, platform);
    if (val !== undefined) env[key] = val;
  }
  if (env.HOME === undefined && env.USERPROFILE !== undefined) env.HOME = env.USERPROFILE;
  Object.assign(env, FIXED, lang.env ?? {});
  return env;
}
