const fs = require('node:fs/promises')
const path = require('node:path')
const got = require('got')
const { latestOpenJDK, getLauncherRuntimeDir } = require('helios-core/java')
const { downloadFile, HashAlgo } = require('helios-core/dl')
const { validateLocalFile } = require('helios-core/common')

const origin = 'https://corretto.aws'
const windows21 = 'amazon-corretto-21-x64-windows-jdk.zip'

/** Official HTTPS fallback when Adoptium's metadata or archive is unavailable. */
async function correttoWindows21(dataDir, { http = got, platform = process.platform, arch = process.arch } = {}) {
    if(platform !== 'win32' || arch !== 'x64') return null
    const options = { timeout: { request: 15000 }, retry: { limit: 0 } }
    const response = await http.head(`${origin}/downloads/latest/${windows21}`, options)
    const downloadUrl = new URL(response.url)
    // Pin the versioned HTTPS archive resolved from the vendor's official URL.
    if(downloadUrl.origin !== origin || !/^\/downloads\/resources\/21\.[\d.]+\/amazon-corretto-21\.[\d.]+-windows-x64-jdk\.zip$/.test(downloadUrl.pathname)) {
        throw new Error('Unexpected Corretto download URL')
    }
    const hashResponse = await http.get(`${origin}/downloads/latest_sha256/${windows21}`, options)
    if(new URL(hashResponse.url).origin !== origin) throw new Error('Unexpected Corretto checksum URL')
    const hash = String(hashResponse.body).trim().toLowerCase()
    const size = Number(response.headers['content-length'])
    if(!/^[0-9a-f]{64}$/.test(hash) || !Number.isSafeInteger(size) || size <= 0) {
        throw new Error('Corretto SHA-256 or archive size is invalid')
    }
    const name = path.posix.basename(downloadUrl.pathname)
    return { url: downloadUrl.href, size, id: name, hash, algo: HashAlgo.SHA256, path: path.join(getLauncherRuntimeDir(dataDir), name) }
}

/** Try the selected vendor first; fall back only on Windows x64 Java 21. */
async function downloadVerifiedJava(major, dataDir, distribution, onProgress, options = {}) {
    const {
        primary = latestOpenJDK,
        fallback = correttoWindows21,
        download = downloadFile,
        verify = validateLocalFile,
        stat = fs.stat,
        remove = fs.rm,
        platform = process.platform,
        arch = process.arch,
        warn = () => {}
    } = options
    const providers = [() => primary(major, dataDir, distribution)]
    if(major === 21 && platform === 'win32' && arch === 'x64') {
        providers.push(() => fallback(dataDir, { platform, arch }))
    }
    let lastError = new Error('No compatible OpenJDK distribution found')
    for(const provider of providers) {
        let asset
        try {
            asset = await provider()
            if(!asset) throw new Error('No compatible OpenJDK distribution found')
            if(!Number.isSafeInteger(asset.size) || asset.size <= 0) throw new Error('Invalid Java archive size')
            onProgress(0)
            await download(asset.url, asset.path, ({ transferred }) => {
                onProgress(Math.min(100, Math.trunc(transferred / asset.size * 100)))
            })
            if((await stat(asset.path)).size !== asset.size || !await verify(asset.path, asset.algo, asset.hash)) {
                throw new Error('Java archive size or checksum mismatch')
            }
            onProgress(100)
            return asset
        } catch(err) {
            lastError = err
            warn(err)
            // Never extract an incomplete or unverified archive.
            if(asset?.path) await remove(asset.path, { force: true }).catch(warn)
        }
    }
    throw lastError
}

module.exports = { correttoWindows21, downloadVerifiedJava }
