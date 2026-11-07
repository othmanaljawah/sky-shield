/**
 * Debug/test hooks (window.phaser, window.__stage, ?stage=, ?debug):
 * on in the dev server, and in builds made with VITE_TEST_HOOKS=1 for device QA.
 * Off (and stripped) in normal release builds.
 */
export const TEST_HOOKS: boolean = import.meta.env.DEV || import.meta.env.VITE_TEST_HOOKS === '1';
