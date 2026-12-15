export default defineEventHandler(async () => {
  try {
    await runControl('flush_zone .')
  }
  catch {
    throw createError({ statusCode: 502, message: 'The resolver is not answering' })
  }
  return { flushed: true }
})
