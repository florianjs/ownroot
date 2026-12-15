import { addRecord } from '../../lib/rules'
import { isRecordType, normalizeAddress, normalizeDomain } from '../../lib/validation'

export default defineEventHandler(async (event) => {
  const name = normalizeDomain(await readStringField(event, 'name'))
  if (!name) throw createError({ statusCode: 400, message: 'Enter a name such as nas.home.arpa' })

  const type = await readStringField(event, 'type')
  if (!isRecordType(type)) throw createError({ statusCode: 400, message: 'Type must be A or AAAA' })

  const value = normalizeAddress(type, await readStringField(event, 'value'))
  if (!value) {
    throw createError({ statusCode: 400, message: type === 'A' ? 'Enter an IPv4 address such as 192.168.1.10' : 'Enter an IPv6 address such as fd00::10' })
  }

  const record = await useStore().addRecord(name, type, value).catch(rethrowConflict)
  return { record, ...(await applyToResolver(() => addRecord(runControl, record))) }
})
