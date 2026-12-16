import { createHash } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { inlineScriptHashes, pagePolicy } from '../server/lib/page-policy'

const hash = (text: string): string => createHash('sha256').update(text).digest('base64')

const PAGE = `<html><head><script type="importmap">{"imports":{}}</script>
<script type="module" src="/_nuxt/a.js" crossorigin></script></head>
<body><script>window.a=1;
window.b=2</script><script type="application/json" id="data">[1]</script></body></html>`

describe('page policy', () => {
  it('hashes the inline scripts a browser runs, not files or data', () => {
    expect(inlineScriptHashes(PAGE)).toEqual([hash('{"imports":{}}'), hash('window.a=1;\nwindow.b=2')])
  })

  it('allows only this server, the hashed scripts and the GitHub form', () => {
    const policy = pagePolicy(PAGE)
    expect(policy).toContain(`script-src 'self' 'sha256-${hash('{"imports":{}}')}'`)
    expect(policy).toContain('default-src \'self\'')
    expect(policy).toContain('frame-ancestors \'none\'')
    expect(policy).toContain('form-action \'self\' https://github.com')
    expect(policy).not.toContain('unsafe')
  })
})
