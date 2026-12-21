const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const vm = require('node:vm')
const AdmZip = require('adm-zip')

const source = process.argv[2]
    ? fs.readFileSync(process.argv[2], 'utf8')
    : fs.readFileSync(path.join(__dirname, '../app/assets/js/processbuilder.js'), 'utf8')
const fixtureModule = { exports: {} }
vm.runInNewContext(source, {
    module: fixtureModule,
    process: { platform: 'win32', arch: 'x64' },
    require: id => {
        if(id === './configmanager') return {}
        if(id === 'helios-core/common') {
            return { getMojangOS: () => 'windows', isLibraryCompatible: () => true }
        }
        return require(id)
    }
})
const resolve = fixtureModule.exports.prototype._resolveMojangLibraries
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'bmc-natives-'))
try {
    const zip = new AdmZip()
    zip.addFile('windows/x64/org/lwjgl/glfw/glfw.dll', Buffer.from('fixture-glfw'))
    zip.addFile('META-INF/MANIFEST.MF', Buffer.from('excluded'))
    zip.writeZip(path.join(root, 'glfw.jar'))

    const dest = path.join(root, 'native')
    const windows = { name: 'org.lwjgl:lwjgl-glfw:3.3.3:natives-windows', downloads: { artifact: { path: 'glfw.jar' } } }
    const arm = { name: 'org.lwjgl:lwjgl-glfw:3.3.3:natives-windows-arm64', downloads: { artifact: { path: 'must-not-read.jar' } } }
    const run = libraries => resolve.call({ libPath: root, vanillaManifest: { libraries } }, dest)
    run([arm, windows])
    assert.equal(fs.readFileSync(path.join(dest, 'glfw.dll'), 'utf8'), 'fixture-glfw')
    assert.equal(fs.existsSync(path.join(dest, 'MANIFEST.MF')), false)
    assert.throws(() => run([{ ...windows, downloads: { artifact: { path: 'missing.jar' } } }]), /missing\.jar|file not found/i)

    const legacyZip = new AdmZip()
    legacyZip.addFile('subfolder/native.dll', Buffer.from('legacy-fixture'))
    legacyZip.writeZip(path.join(root, 'legacy.jar'))
    run([{
        name: 'org.lwjgl:legacy:1',
        natives: { windows: 'natives-windows' },
        downloads: { classifiers: { 'natives-windows': { path: 'legacy.jar' } } }
    }])
    assert.equal(fs.readFileSync(path.join(dest, 'subfolder/native.dll'), 'utf8'), 'legacy-fixture')
    console.log('Extração nativa concluída antes do lançamento (x64, falha de arquivo e formato legado).')
} finally {
    fs.rmSync(root, { recursive: true, force: true })
}
