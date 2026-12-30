import { dependencies, devDependencies } from '../package.json';

interface VersionRow {
  Package: string;
  Declared: string;
  Latest: string;
  Eligible: string;
  'In range': string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

async function npmMetadata(name: string): Promise<unknown> {
  const response = await fetch(`https://registry.npmjs.org/${encodeURIComponent(name)}`, {
    signal: AbortSignal.timeout(30_000),
  });
  if (!response.ok) throw new Error(`npm returned HTTP ${response.status} for ${name}`);
  return response.json();
}

export async function dependencyVersions(
  declared: Record<string, string>,
  filters: string[],
  config: string,
  now = Date.now(),
  metadata = npmMetadata,
): Promise<VersionRow[]> {
  const packages = filters.length
    ? Array.from(new Set(filters), (name) => {
        const range = Object.hasOwn(declared, name) ? declared[name] : undefined;
        if (range === undefined) throw new Error(`Unknown direct dependency “${name}”`);
        return [name, range] as const;
      })
    : Object.entries(declared);

  const settings = Bun.TOML.parse(config);
  const install = 'install' in settings && settings.install;
  if (!isRecord(install)) throw new Error('Missing [install] in bunfig.toml');
  const { minimumReleaseAge: age, minimumReleaseAgeExcludes: exceptions = [] } = install;
  if (typeof age !== 'string' || !/^\d+d$/.test(age))
    throw new Error('Expected minimumReleaseAge in days, e.g. “3d”');
  if (!Array.isArray(exceptions) || !exceptions.every((item) => typeof item === 'string'))
    throw new Error('Expected minimumReleaseAgeExcludes to be a list of strings');
  const cutoff = now - Number.parseInt(age, 10) * 86_400_000;

  return Array.fromAsync(packages, async ([name, range]) => {
    const data = await metadata(name);
    if (
      !isRecord(data) ||
      !isRecord(data['dist-tags']) ||
      typeof data['dist-tags'].latest !== 'string' ||
      !isRecord(data.versions)
    )
      throw new Error(`Invalid npm metadata for ${name}`);
    const times = isRecord(data.time) ? data.time : {};
    const eligible = Object.keys(data.versions)
      .filter((version) => {
        if (!Bun.semver.satisfies(version, '*')) return false;
        const time = times[version];
        return (
          (typeof time === 'string' && Date.parse(time) <= cutoff) ||
          exceptions.includes(`${name}@${version}`)
        );
      })
      .toSorted((a, b) => Bun.semver.order(b, a));
    return {
      Package: name,
      Declared: range,
      Latest: data['dist-tags'].latest,
      Eligible: eligible[0] ?? 'none',
      'In range': eligible.find((version) => Bun.semver.satisfies(version, range)) ?? 'none',
    };
  });
}

if (import.meta.main) {
  const config = await Bun.file(new URL('../bunfig.toml', import.meta.url)).text();
  const declared = { ...dependencies, ...devDependencies };
  console.table(await dependencyVersions(declared, Bun.argv.slice(2), config));
}
