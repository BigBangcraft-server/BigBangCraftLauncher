const fs = require('node:fs/promises')
const path = require('node:path')
const { DistributionAPI } = require('helios-core/common')
const { FullRepair } = require('helios-core/dl')
const { updateInstance } = require('../app/assets/js/instanceupdate')

const OFFICIAL = 'https://bigbangcraft.com.br/launcher/pack/distribution.json'

async function forceUpdate(profile, defaultDataDirectory){
    let dataDirectory = defaultDataDirectory
    try {
        const config = JSON.parse(await fs.readFile(path.join(profile, 'config.json'), 'utf8'))
        dataDirectory = config.settings?.launcher?.dataDirectory || defaultDataDirectory
    } catch (error) {
        if (error.code !== 'ENOENT') throw error
    }
    if (!path.isAbsolute(dataDirectory)) throw new Error('Diretório de dados inválido')
    const common = path.join(dataDirectory, 'common')
    const instances = path.join(dataDirectory, 'instances')
    const api = new DistributionAPI(profile, common, instances, OFFICIAL, false)
    const { data } = await api.pullRemote()
    if (data?.servers?.length !== 1 || data.servers[0]?.id !== 'bigmoncraft') {
        throw new Error('O manifesto oficial do BigMonCraft está indisponível')
    }
    await api.writeDistributionToDisk(data)
    const server = (await api.getDistributionLocalLoadOnly()).getMainServer().rawServer
    let downloads
    await updateInstance(instances, server, async (staging) => {
        const repair = new FullRepair(common, staging, profile, server.id, false)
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
    })
    console.log(`BigMonCraft ${server.version} ativo. Arquivos novos ou reparados: ${downloads}.`)
}

forceUpdate(...process.argv.slice(2)).catch(error => {
    console.error(error)
    process.exitCode = 1
})
