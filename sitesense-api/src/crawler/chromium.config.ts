const LINUX_CONTAINER_CHROMIUM_ARGS = [
  '--no-sandbox',
  '--disable-setuid-sandbox',
  '--disable-dev-shm-usage',
] as const;

export function getChromiumLaunchArgs(
  extraArgs: string[] = [],
  platform: NodeJS.Platform = process.platform,
): string[] {
  return platform === 'linux'
    ? [...LINUX_CONTAINER_CHROMIUM_ARGS, ...extraArgs]
    : [...extraArgs];
}
