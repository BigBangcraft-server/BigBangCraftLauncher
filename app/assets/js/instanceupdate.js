const fs = require('node:fs/promises')
const { constants, createReadStream } = require('node:fs')
const { createHash } = require('node:crypto')
const path = require('node:path')

const MANIFEST = '.bigbangcraft-installation.json'
const DEFAULTS = '.bigbangcraft-defaults'
const FIRST_INSTALL_ONLY = new Set([
    'servers.dat', 'options.txt', 'optionsof.txt', 'config/MouseTweaks.cfg',
    'config/dynamic_fps.json', 'config/sodium-options.json', 'config/flashback/imgui.ini',
    'config/voicechat/category-volumes.properties', 'config/voicechat/voicechat-client.properties'
])
const PERSONAL_DIRECTORIES = new Set(['saves', 'screenshots', 'logs', 'replay_recordings'])

function managedPath(relative) {
    const parts = relative?.split('/')
    if (!parts?.length || parts.some(part => !part || part === '.' || part === '..' || /[\\:]/.test(part))
        || PERSONAL_DIRECTORIES.has(parts[0].toLowerCase()) || relative === MANIFEST || parts[0] === DEFAULTS) {
        throw new Error(`Caminho inválido no pacote: ${relative}`)
    }
    return parts
}

async function statOrMissing(file) {
    try {
        return await fs.lstat(file)
    } catch (error) {
        if (error.code !== 'ENOENT') throw error
        return null
    }
}

async function safePath(root, relative, seeds = false) {
    let destination = root
    const parts = managedPath(relative)
    if (seeds) parts.unshift(DEFAULTS)
    for (const part of parts) {
        destination = path.join(destination, part)
        if ((await statOrMissing(destination))?.isSymbolicLink()) {
            throw new Error(`Link simbólico no caminho gerenciado: ${relative}`)
        }
    }
    return destination
}

async function installedManifest(directory) {
    const manifest = path.join(directory, MANIFEST)
    if (!(await statOrMissing(manifest))?.isFile()) return null
    return JSON.parse(await fs.readFile(manifest, 'utf8'))
}

async function verifyFile(destination, artifact) {
    const sha256 = artifact.sha256
    const algorithm = sha256 ? 'sha256' : 'md5'
    const expected = sha256 || artifact.MD5
    const stat = await statOrMissing(destination)
    if (!stat?.isFile() || stat.size !== artifact.size || !expected) return false
    const hash = createHash(algorithm)
    for await (const chunk of createReadStream(destination)) hash.update(chunk)
    return hash.digest('hex') === expected.toLowerCase()
}

async function updateInstance(directory, server, install) {
    const { id, version, modules } = server
    if (!/^[a-z0-9-]+$/.test(id)) throw new Error('Identificador de instância inválido')

    const active = path.join(directory, id)
    const previous = path.join(directory, `.${id}-previous`)
    const staging = path.join(directory, `.${id}-staging`)
    const candidate = path.join(staging, id)
    await fs.mkdir(directory, { recursive: true })

    if (!(await statOrMissing(active)) && (await statOrMissing(previous))?.isDirectory()) {
        await fs.rename(previous, active)
    }
    const activeStat = await statOrMissing(active)
    if (activeStat && !activeStat.isDirectory()) throw new Error('A pasta da instância é inválida')

    await fs.rm(staging, { recursive: true, force: true })
    await fs.mkdir(staging)
    try {
        if (activeStat) {
            await fs.cp(active, candidate, { recursive: true, verbatimSymlinks: true, mode: constants.COPYFILE_FICLONE })
        } else {
            await fs.mkdir(candidate)
        }

        const oldManifest = await installedManifest(active)
        const files = modules.filter(module => module.type === 'File').map(module => module.artifact)
        const nextPaths = new Set()
        const defaults = new Map()
        for (const file of files) {
            const target = await safePath(candidate, file.path)
            if (nextPaths.has(file.path)) throw new Error(`Arquivo duplicado no pacote: ${file.path}`)
            nextPaths.add(file.path)
            if (FIRST_INSTALL_ONLY.has(file.path)) {
                const seed = await safePath(candidate, file.path, true)
                const personal = path.join(active, file.path)
                if ((await statOrMissing(personal))?.isFile()) defaults.set(file.path, personal)
                if ((await statOrMissing(seed))?.isFile()) {
                    await fs.mkdir(path.dirname(target), { recursive: true })
                    await fs.copyFile(seed, target)
                }
            }
        }
        for (const file of oldManifest?.managed || []) {
            if (!nextPaths.has(file) && !FIRST_INSTALL_ONLY.has(file)) {
                await fs.rm(await safePath(candidate, file), { force: true })
            }
        }

        await install(staging)
        for (const file of files) {
            const target = await safePath(candidate, file.path)
            if (!await verifyFile(target, file)) throw new Error(`Falha na verificação de ${file.path}`)
            if (FIRST_INSTALL_ONLY.has(file.path)) {
                const seed = await safePath(candidate, file.path, true)
                await fs.mkdir(path.dirname(seed), { recursive: true })
                await fs.copyFile(target, seed)
                if (defaults.has(file.path)) await fs.copyFile(defaults.get(file.path), target)
            }
        }
        await fs.writeFile(path.join(candidate, MANIFEST), JSON.stringify({ version, managed: [...nextPaths] }, null, 2))

        await fs.rm(previous, { recursive: true, force: true })
        if (activeStat) await fs.rename(active, previous)
        try {
            await fs.rename(candidate, active)
        } catch (error) {
            if (activeStat) await fs.rename(previous, active)
            throw error
        }
    } finally {
        await fs.rm(staging, { recursive: true, force: true })
    }
}

module.exports = { installedManifest, updateInstance }
