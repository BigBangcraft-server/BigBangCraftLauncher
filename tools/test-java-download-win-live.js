// Run only in the Windows release job. Downloads and validates the official ZIP in isolation.
const assert = require('node:assert/strict')
const fs = require('node:fs/promises')
const os = require('node:os')
const path = require('node:path')
const { downloadVerifiedJava } = require('../app/assets/js/javadownload')
const { extractJdk, ensureJavaDirIsRoot, validateSelectedJvm } = require('helios-core/java')

async function main() {
    assert.equal(process.platform, 'win32')
    assert.equal(process.arch, 'x64')
    const temp = await fs.mkdtemp(path.join(os.tmpdir(), 'bmc-java21-'))
    try {
        const result = await downloadVerifiedJava(21, temp, null, () => {}, {
            primary: async () => { throw new Error('Simulated Adoptium HTTP 403') },
            warn: err => console.log(err.message)
        })
        assert.equal(result.algo, 'sha256')
        const java = await extractJdk(result.path)
        assert.ok(java.endsWith('javaw.exe'))
        const valid = await validateSelectedJvm(ensureJavaDirIsRoot(java), '>=21 <22')
        assert.ok(valid, 'Downloaded JDK must execute and validate as a 64-bit Java 21')
        console.log('Java 21 fallback downloaded, extracted and validated successfully on Windows.')
    } finally {
        await fs.rm(temp, { recursive: true, force: true })
    }
}

main().catch(err => { console.error(err); process.exitCode = 1 })
