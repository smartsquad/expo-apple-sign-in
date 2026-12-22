const { defineConfig } = require('eslint/config')
const universe = require('eslint-config-universe/flat/native')
const universeWeb = require('eslint-config-universe/flat/web')

module.exports = defineConfig([
  { ignores: ['build', 'plugin/build'] },
  ...universe,
  ...universeWeb,
  {
    files: ['internal/**/*.js', 'example/metro.config.js'],
    languageOptions: { globals: { __dirname: 'readonly' } },
  },
  {
    files: ['src/__tests__/**/*.{ts,tsx}'],
    rules: {
      'no-restricted-syntax': [
        'error',
        {
          selector:
            'ExpressionStatement > CallExpression[callee.object.name="fc"][callee.property.name="assert"]',
          message:
            'Await or return fc.assert so Jest sees property failures, even for synchronous properties.',
        },
      ],
    },
  },
])
