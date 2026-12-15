import type { AuthStatus } from '#shared/types/api'

export default defineNuxtRouteMiddleware(async (to) => {
  const status = await $fetch<AuthStatus>('/api/auth/me')
  if (status.setupNeeded) return to.path === '/setup' ? undefined : navigateTo('/setup')
  if (to.path === '/setup') return navigateTo(status.authenticated ? '/' : '/login')
  if (!status.authenticated && to.path !== '/login') return navigateTo('/login')
  if (status.authenticated && to.path === '/login') return navigateTo('/')
})
