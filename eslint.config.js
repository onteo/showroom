// Scope browser and Node globals to their execution contexts. Playwright tests also contain
// callbacks executed in Chrome.
import js from '@eslint/js'
import globals from 'globals'
import prettier from 'eslint-config-prettier'
import { defineConfig, globalIgnores } from 'eslint/config'
export default defineConfig([
  globalIgnores(['.venv/**', 'dist/**', 'public/**', 'screenshots/**', 'ios/**', 'android/**']),
  js.configs.recommended,
  {
    files: ['app/**/*.js', 'showroom/**/*.js', 'vehicles/**/*.js'],
    languageOptions: { globals: globals.browser },
  },
  {
    files: ['tools/**/*.mjs', 'tests/**/*.mjs', '*.config.js'],
    languageOptions: { globals: globals.node },
  },
  {
    files: ['tests/**/*.mjs', 'tools/materials.mjs', 'tools/readme-shots.mjs'],
    languageOptions: { globals: globals.browser },
  },
  prettier,
])
