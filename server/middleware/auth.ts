/** Every /api route needs an admin, except sign-in and the first-run wizard, which check for themselves. */
export default defineEventHandler(async (event) => {
  const path = event.path
  if (!path.startsWith('/api/') || path.startsWith('/api/auth/') || path.startsWith('/api/setup/')) return
  if (!(await isAdmin(event))) throw createError({ statusCode: 401, message: 'Sign in first' })
})
