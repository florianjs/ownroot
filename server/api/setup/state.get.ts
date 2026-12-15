import type { SetupState } from '#shared/types/api'

export default defineEventHandler(async (event): Promise<SetupState> => {
  const needed = await isSetupNeeded()
  if (needed) openSetupGate()
  const session = await useAdminSession(event)
  const callback = githubCallbackUrl(event)
  return {
    needed,
    unlocked: needed && session.data.setup === true && useSetupGate().isOpen,
    mode: useMode(),
    githubCallbackUrl: callback,
    homepageUrl: callback.replace(/\/api\/auth\/github\/callback$/, '/'),
    githubApp: needed && session.data.setup === true && getCreatedApp()
      ? { name: getCreatedApp()!.name, htmlUrl: getCreatedApp()!.htmlUrl }
      : null,
  }
})
