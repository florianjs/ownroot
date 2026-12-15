export default defineEventHandler(async (event) => {
  const body: unknown = await readBody(event)
  const open = typeof body === 'object' && body !== null ? (body as Record<string, unknown>).open : undefined
  if (typeof open !== 'boolean') throw createError({ statusCode: 400, message: 'Missing field: open' })
  if (open && !(await publicResolverView()).available) {
    throw createError({ statusCode: 409, message: 'The public resolver needs public mode with a domain' })
  }
  await useStore().setOpenResolver(open)
  return publicResolverView()
})
