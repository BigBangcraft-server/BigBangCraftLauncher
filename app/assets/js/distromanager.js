const { DistributionAPI } = require('helios-core/common')

const ConfigManager = require('./configmanager')

const isDev = require('./isdev')

const localPort = process.env.BIGBANGCRAFT_DEV_PORT
const localDistribution = isDev && /^\d{1,5}$/.test(localPort || '') && Number(localPort) > 0 && Number(localPort) < 65536
exports.REMOTE_DISTRO_URL = localDistribution
    ? `http://127.0.0.1:${localPort}/distribution.json`
    : 'https://bigbangcraft.com.br/launcher/pack/distribution.json'
exports.APP_UPDATES_ENABLED = require('../../../package.json').bigBangCraft.appUpdatesEnabled

const api = new DistributionAPI(
    ConfigManager.getLauncherDirectory(),
    null, // Injected forcefully by the preloader.
    null, // Injected forcefully by the preloader.
    exports.REMOTE_DISTRO_URL,
    false
)

exports.DistroAPI = api