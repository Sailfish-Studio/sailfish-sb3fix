/**
 * Repair corrupted Scratch 3 projects.
 *
 * The public API matches @sailfish/sb3fix 0.6.0: `fixJSON`, `fixZip` and
 * `platforms`.
 *
 * @module @sailfish/sb3fix
 */

export {fixJSON, fixZip, platforms} from './sb3fix.ts';
export type {Options, Platform, PlatformInfo} from './sb3fix.ts';
