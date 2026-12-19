const nicknameForm = document.getElementById('loginNicknameForm')
const nicknameInput = document.getElementById('loginNickname')
let nicknameReturnView

function openBigBangCraftNickname(from){
    nicknameReturnView = from
    nicknameInput.value = ConfigManager.getBigBangCraftNickname() || ''
    switchView(from, VIEWS.nickname, 250, 250, undefined, () => nicknameInput.focus())
}

document.getElementById('loginNicknameBack').onclick = () => switchView(VIEWS.nickname, nicknameReturnView)

nicknameForm.addEventListener('submit', event => {
    event.preventDefault()
    const nickname = nicknameInput.value.trim()
    if (!/^[A-Za-z0-9_]{3,16}$/.test(nickname)) return
    ConfigManager.setBigBangCraftNickname(nickname)
    updateSelectedAccount(ConfigManager.getOfflineAccount())
    const nextView = nicknameReturnView === VIEWS.loginOptions ? VIEWS.landing : nicknameReturnView
    switchView(VIEWS.nickname, nextView, 500, 500, undefined, async () => {
        if (nextView === VIEWS.settings) await prepareSettings()
    })
})
