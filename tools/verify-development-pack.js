const assert = require('node:assert/strict')
const fs = require('node:fs/promises')
const path = require('node:path')
const { DistributionAPI } = require('helios-core/common')
const { FullRepair, DistributionIndexProcessor } = require('helios-core/dl')
const { installedManifest, updateInstance } = require('../app/assets/js/instanceupdate')

async function verify(){
    const [root, distributionUrl] = process.argv.slice(2)
    const url = new URL(distributionUrl)
    assert.equal(url.hostname, '127.0.0.1')
    const common = path.join(root, 'common')
    const instances = path.join(root, 'instances')
    const api = new DistributionAPI(root, common, instances, url.href, false)
    const distribution = await api.getDistribution()
    const server = distribution.getMainServer().rawServer
    const instance = path.join(instances, server.id)
    assert.equal(server.minecraftVersion, '1.21.1')
    assert.equal(server.javaOptions.suggestedMajor, 21)
    assert(server.modules.some(module => /Flashback/.test(module.id)))

    let downloads
    async function repairInstance(staging){
        const repair = new FullRepair(common, staging, root, server.id, false)
        repair.spawnReceiver()
        const receiver = repair.childProcess
        const stopped = new Promise((_, reject) => {
            receiver.once('exit', code => reject(new Error(`Instalador encerrado: ${code}`)))
            receiver.once('error', reject)
        })
        try {
            downloads = await Promise.race([repair.verifyFiles(() => {}), stopped])
            if (downloads) await Promise.race([repair.download(() => {}), stopped])
        } finally {
            if (receiver.connected) repair.destroyReceiver()
        }
    }

    await updateInstance(instances, server, repairInstance)
    const firstDownload = downloads
    const active = await installedManifest(instance)
    assert.equal(active.version, server.version)
    assert.equal(active.managed.length, server.modules.length - 1)
    const fabric = new DistributionIndexProcessor(common, distribution, server.id)
    const installedFabric = await fabric.loadModLoaderVersionJson()
    assert.equal(installedFabric.id, 'fabric-loader-0.20.1-1.21.1')

    const saves = path.join(instance, 'saves')
    await fs.mkdir(saves)
    const personal = path.join(saves, 'local-test.txt')
    await fs.writeFile(personal, 'preservado')
    const preferences = path.join(instance, 'config/sodium-options.json')
    await fs.writeFile(preferences, '{"preferencias":"preservadas"}')
    await updateInstance(instances, server, repairInstance)
    const reinstallDownload = downloads
    assert.equal(reinstallDownload, 0)
    assert.equal(await fs.readFile(personal, 'utf8'), 'preservado')
    assert.equal(JSON.parse(await fs.readFile(preferences, 'utf8')).preferencias, 'preservadas')

    const corrupted = active.managed.find(file => file.startsWith('mods/'))
    assert(corrupted)
    await fs.writeFile(path.join(instance, corrupted), 'corrompido')
    await updateInstance(instances, server, repairInstance)
    const repairedDownload = downloads
    assert.equal(repairedDownload, 1)

    await assert.rejects(updateInstance(instances, { ...server, version: 'interrompida' }, async staging => {
        await fs.writeFile(path.join(staging, server.id, 'servers.dat'), 'falha simulada')
        throw new Error('queda simulada')
    }), /queda simulada/)
    assert.equal((await installedManifest(instance)).version, active.version)
    assert.equal(await fs.readFile(personal, 'utf8'), 'preservado')

    console.log(JSON.stringify({
        version: active.version,
        fabric: installedFabric.id,
        managedFiles: active.managed.length,
        firstDownload,
        reinstallDownload,
        repairedDownload,
        failedUpdatePreserved: active.version,
        savesPreserved: true,
        preferencesPreserved: true
    }))
}

verify().catch(error => {
    console.error(error)
    process.exitCode = 1
})
