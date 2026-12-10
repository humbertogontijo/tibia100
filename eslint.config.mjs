// Lint: the rules of hooks and their dependency lists, which the type checker can't see. Style
// is not linted (the design system's own check is apps/web/src/styles.test.ts).
import reactHooks from 'eslint-plugin-react-hooks'
import tseslint from 'typescript-eslint'

export default [
  { ignores: ['**/node_modules/**', '**/dist/**', '**/.cache/**', 'data/**', 'apps/web/public/**'] },
  {
    files: ['apps/web/src/**/*.{ts,tsx}'],
    languageOptions: { parser: tseslint.parser },
    linterOptions: { reportUnusedDisableDirectives: 'error' },
    plugins: { 'react-hooks': reactHooks },
    rules: {
      'react-hooks/rules-of-hooks': 'error',
      'react-hooks/exhaustive-deps': 'error',
    },
  },
]
