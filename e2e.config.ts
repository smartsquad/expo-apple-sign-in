import { web } from '@e2e-dev/web'
import type { E2EConfig } from 'e2e'

export default {
  timeout: 240_000,
  targets: [
    ...(['example', 'redirect'] as const).map((name) => {
      const production = name === 'redirect'

      return {
        name,
        engine: web(),
        app: {
          url: 'http://127.0.0.1:' + (production ? 43181 : 43180),
          command: {
            executable: 'npm',
            args: [
              'run',
              production ? 'web:serve' : 'web',
              '--prefix',
              process.env.EXPO_APP ?? 'example',
            ],
            env: {
              NODE_ENV: production ? 'production' : 'development',
              CI: '1',
              EXPO_NO_TELEMETRY: '1',
              EXPO_NO_DOTENV: '1',
              EXPO_PUBLIC_APPLE_SERVICE_ID: '',
              EXPO_PUBLIC_APPLE_REDIRECT_URI: '',
              BROWSER: 'none',
            },
            startupTimeout: 180_000,
            log: '.e2e/logs/' + name + '.log',
          },
        },
      }
    }),
    {
      name: 'docs',
      engine: web(),
      app: {
        url: 'http://127.0.0.1:43173/',
        command: {
          executable: 'npm',
          args: ['run', 'docs:preview'],
          env: { CI: '1' },
          startupTimeout: 120_000,
          log: '.e2e/logs/docs.log',
        },
      },
    },
  ],
} satisfies E2EConfig
