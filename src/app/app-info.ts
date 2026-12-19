/**
 * Which build this is, for the window title and the status bar. The version comes from
 * package.json; the build name is set by CI for dev builds (e.g. "dev-7e18f54", matching
 * the pre-release on GitHub) and is empty for versioned releases and local builds.
 */
export const APP_VERSION: string = __APP_VERSION__;
export const APP_BUILD: string = __APP_BUILD__;

/** "Make-A-Meme 0.2.0", or "Make-A-Meme 0.2.0 (dev-7e18f54)" for a dev build. */
export function appTitle(version: string = APP_VERSION, build: string = APP_BUILD): string {
  return build ? `Make-A-Meme ${version} (${build})` : `Make-A-Meme ${version}`;
}

/** Short form for the status bar: "v0.2.0" or "v0.2.0 · dev-7e18f54". */
export function versionLabel(version: string = APP_VERSION, build: string = APP_BUILD): string {
  return build ? `v${version} · ${build}` : `v${version}`;
}
