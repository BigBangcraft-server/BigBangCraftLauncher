const assert = require('node:assert/strict')
const { test } = require('node:test')
const { correttoWindows21, downloadVerifiedJava } = require('../app/assets/js/javadownload')

const hash = 'a'.repeat(64)
const url = 'https://corretto.aws/downloads/resources/21.0.13.1.2/amazon-corretto-21.0.13.1.2-windows-x64-jdk.zip'
const asset = (name) => ({ id: name, path: `/fixture/${name}.zip`, url, size: 100, algo: 'sha256', hash })
const primary = asset('primary')
const fallback = asset('fallback')
const options = (extra = {}) => ({
    platform: 'win32', arch: 'x64', primary: async () => primary, fallback: async () => fallback,
    download: async (_url, _path, progress) => progress({ transferred: 100 }),
    stat: async () => ({ size: 100 }), verify: async () => true,
    remove: async () => {}, ...extra
})
const run = (opts, major = 21, onProgress = () => {}) => downloadVerifiedJava(major, '/fixture', 'TEMURIN', onProgress, opts)

test('primary succeeds without fallback', async () => {
    const progress = []
    assert.equal(await run(options({ fallback: async () => assert.fail('fallback not required') }), 21, v => progress.push(v)), primary)
    assert.deepEqual(progress, [0, 100, 100])
})
test('Adoptium 403 or null uses Corretto for Windows Java 21', async () => {
    assert.equal(await run(options({ primary: async () => { throw new Error('403') } })), fallback)
    assert.equal(await run(options({ primary: async () => null })), fallback)
})
test('failed archive download and bad checksum use another source and remove partial files', async () => {
    const removed = []
    const opts = options({ download: async (_url, file) => { if(file === primary.path) throw new Error('403') }, remove: async f => removed.push(f) })
    assert.equal(await run(opts), fallback)
    assert.deepEqual(removed, [primary.path])
    removed.length = 0
    assert.equal(await run(options({ verify: async file => file === fallback.path, remove: async f => removed.push(f) })), fallback)
    assert.deepEqual(removed, [primary.path])
})
test('wrong length or invalid hash cannot succeed; partials removed', async () => {
    const removed = []
    await assert.rejects(run(options({ stat: async () => ({ size: 99 }), remove: async f => removed.push(f) })), /checksum mismatch/)
    assert.deepEqual(removed, [primary.path, fallback.path])
    await assert.rejects(run(options({ verify: async () => false })), /checksum mismatch/)
})
test('no Windows x64 fallback on other platforms, architectures or Java versions', async () => {
    const fail = { primary: async () => null, fallback: async () => assert.fail('wrong platform') }
    await assert.rejects(run(options({ ...fail, platform: 'linux' })), /No compatible/)
    await assert.rejects(run(options({ ...fail, arch: 'arm64' })), /No compatible/)
    await assert.rejects(run(options(fail), 17), /No compatible/)
})
test('Corretto metadata pins official versioned ZIP and requires SHA-256', async () => {
    const head = async () => ({ url, headers: { 'content-length': '100' } })
    const get = async () => ({ url: 'https://corretto.aws/downloads/latest_sha256/amazon-corretto-21-x64-windows-jdk.zip', body: hash })
    const result = await correttoWindows21('/fixture', { platform: 'win32', arch: 'x64', http: { head, get } })
    assert.equal(result.hash, hash)
    assert.equal(result.url, url)
    assert.equal(result.algo, 'sha256')
    await assert.rejects(correttoWindows21('/fixture', { platform: 'win32', arch: 'x64', http: { head, get: async () => ({ ...await get(), body: 'bogus' }) } }), /invalid/)
    await assert.rejects(correttoWindows21('/fixture', { platform: 'win32', arch: 'x64', http: { head: async () => ({ ...await head(), url: 'https://bad.invalid/unknown.zip' }), get } }), /Unexpected/)
})
