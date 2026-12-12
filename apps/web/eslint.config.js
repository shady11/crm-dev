import js from '@eslint/js'
import globals from 'globals'
import reactHooks from 'eslint-plugin-react-hooks'
import reactRefresh from 'eslint-plugin-react-refresh'
import tseslint from 'typescript-eslint'
import { defineConfig, globalIgnores } from 'eslint/config'

export default defineConfig([
  // src/components/ui is a vendored component kit (shadcn-style, generated
  // and only lightly edited). Its context hooks are named _useX on purpose,
  // which rules-of-hooks can't tell apart from a misuse.
  globalIgnores(['dist', 'src/components/ui']),
  {
    files: ['**/*.{ts,tsx}'],
    extends: [
      js.configs.recommended,
      tseslint.configs.recommended,
      reactHooks.configs.flat.recommended,
      reactRefresh.configs.vite,
    ],
    languageOptions: {
      globals: globals.browser,
    },
    rules: {
      // Both flag patterns used on purpose across the app (resetting a
      // form's state when its dialog opens; relative "x minutes ago" labels
      // read from the clock while rendering). Kept visible as warnings to
      // clean up over time, not CI failures.
      'react-hooks/set-state-in-effect': 'warn',
      'react-hooks/purity': 'warn',
    },
  },
  {
    // Route modules export route objects with lazy page components; fast
    // refresh of these files does a full reload, which is fine.
    files: ['**/*.routes.tsx'],
    rules: {
      'react-refresh/only-export-components': 'off',
    },
  },
])
