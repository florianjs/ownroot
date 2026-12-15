import type { AuthStatus } from '#shared/types/api'

export default defineEventHandler(async (event): Promise<AuthStatus> => {
  const settings = await readAuthSettings()
  return {
    authenticated: await isAdmin(event),
    setupNeeded: await isSetupNeeded(),
    methods: {
      password: settings.passwordHash !== null || legacyPassword().length > 0,
      github: (settings.github?.accounts.length ?? 0) > 0,
    },
  }
})
