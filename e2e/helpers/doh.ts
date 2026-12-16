import type { APIRequestContext } from '@playwright/test'

/** What a test needs from a DNS answer. */
export interface DnsAnswer {
  status: number
  /** 0 NOERROR, 2 SERVFAIL, 3 NXDOMAIN, 5 REFUSED. */
  rcode: number
  /** IPv4 addresses of the A records in the answer section. */
  addresses: string[]
}

const TYPE_A = 1

/** A DNS query in wire format (RFC 1035) for the A records of `name`. */
export function buildQuery(name: string): Buffer {
  const labels = name.replace(/\.$/, '').split('.')
  const question = Buffer.concat([
    ...labels.map(label => Buffer.concat([Buffer.from([label.length]), Buffer.from(label, 'ascii')])),
    Buffer.from([0, 0, TYPE_A, 0, 1]),
  ])
  // id 0 (RFC 8484 advises it for caching), recursion desired, one question.
  const header = Buffer.from([0, 0, 0x01, 0x00, 0, 1, 0, 0, 0, 0, 0, 0])
  return Buffer.concat([header, question])
}

/** Skips a possibly compressed name, returns the offset right after it. */
function skipName(message: Buffer, offset: number): number {
  while (offset < message.length) {
    const length = message[offset]!
    if (length === 0) return offset + 1
    if ((length & 0xc0) === 0xc0) return offset + 2
    offset += length + 1
  }
  throw new Error('Truncated DNS name')
}

export function parseAnswer(message: Buffer): Omit<DnsAnswer, 'status'> {
  const rcode = message[3]! & 0x0f
  const questions = message.readUInt16BE(4)
  const answers = message.readUInt16BE(6)
  let offset = 12
  for (let i = 0; i < questions; i++) offset = skipName(message, offset) + 4
  const addresses: string[] = []
  for (let i = 0; i < answers; i++) {
    offset = skipName(message, offset)
    const type = message.readUInt16BE(offset)
    const length = message.readUInt16BE(offset + 8)
    const data = message.subarray(offset + 10, offset + 10 + length)
    if (type === TYPE_A && length === 4) addresses.push([...data].join('.'))
    offset += 10 + length
  }
  return { rcode, addresses }
}

/** Asks `name` over DNS over HTTPS (POST, RFC 8484) at `path`, e.g. `/<token>/dns-query`. */
export async function resolve(request: APIRequestContext, path: string, name: string): Promise<DnsAnswer> {
  const response = await request.post(path, {
    headers: { 'content-type': 'application/dns-message', 'accept': 'application/dns-message' },
    data: buildQuery(name),
  })
  if (!response.ok()) return { status: response.status(), rcode: -1, addresses: [] }
  return { status: response.status(), ...parseAnswer(await response.body()) }
}

/** The `/<token>/dns-query` path of a device address such as `https://dns.example.test/<token>/dns-query`. */
export function dohPath(address: string): string {
  return new URL(address).pathname
}
