let curPlayerWrapper
const notTheseKeys = [
    "Backspace",
    "Tab",
    "Enter",
    "ShiftLeft",
    "ShiftRight",
    "ControlLeft",
    "ControlRight",
    "AltLeft",
    "AltRight",
    "CapsLock",
    "Escape",
    "Space",
    "MetaLeft",
    "MetaRight",
    "ContextMenu",
    "F1",
    "F2",
    "F3",
    "F4",
    "F5",
    "F6",
    "F7",
    "F8",
    "F9",
    "F10",
    "F11",
    "F12",
]

function playerClick(name, bot = false) {
    const player = players[name]
    const activate = !player.active || Boolean(player.bot) !== bot
    const w = document.querySelector(`.player_wrapper.${name}`)

    if (curPlayerWrapper && curPlayerWrapper !== w) resetPlayer(curPlayerWrapper)
    resetPlayer(w)
    if (!activate) return

    player.active = true
    w.classList.add("focus")
    if (bot) {
        player.bot = true
        player.ready = true
        w.querySelector(".bot_button").setAttribute("aria-pressed", "true")
    } else {
        curPlayerWrapper = w
        getLeftButton(name, w)
    }
}

function resetPlayer(w) {
    if (curPlayerWrapper === w) curPlayerWrapper = undefined
    w.classList.remove("focus")
    w.querySelector(".key_wrapper_left .key_button").classList.add("hidden")
    w.querySelector(".key_wrapper_left .key_text").textContent = ""
    w.querySelector(".key_wrapper_right .key_button").classList.add("hidden")
    w.querySelector(".key_wrapper_right .key_text").textContent = ""
    w.querySelector(".bot_button").setAttribute("aria-pressed", "false")
    const player = players[w.dataset.playerName]
    player.ready = false
    player.active = false
    player.bot = false
    player.keyL = false
    player.keyR = false
}

document.addEventListener("keydown", (e) => {
    if (!achtung.startScreen || e.repeat) return

    if (curPlayerWrapper) {
        const name = curPlayerWrapper.dataset.playerName
        if (players[name].keyL === true) {
            setLeftButton(name, curPlayerWrapper, e.code, e.key)
        } else {
            setRightButton(name, curPlayerWrapper, e.code, e.key)
        }
        return
    }

    const name = Object.keys(players)[Number(e.key) - 1]
    if (name) playerClick(name)
})

function getLeftButton(name, w) {
    players[name].keyL = true
    const keyWrapperLeft = w.querySelector(".key_wrapper_left .key_button")
    keyWrapperLeft.classList.remove("hidden")
}

function setLeftButton(name, w, key, keyName) {
    for (let i = 0; i < notTheseKeys.length; i++) {
        if (key == notTheseKeys[i]) return
    }

    w.querySelector(".key_wrapper_left .key_button").classList.add("hidden")
    w.querySelector(".key_wrapper_left .key_text").textContent = keyName.replace("Arrow", "").toUpperCase()
    players[name].keyL = key

    getRightButton(name, w)
}

function getRightButton(name, w) {
    players[name].keyR = true
    const keyWrapperRight = w.querySelector(".key_wrapper_right .key_button")
    keyWrapperRight.classList.remove("hidden")
}

function setRightButton(name, w, key, keyName) {
    for (let i = 0; i < notTheseKeys.length; i++) {
        if (key == notTheseKeys[i] || key == players[name].keyL) return
    }

    w.querySelector(".key_wrapper_right .key_button").classList.add("hidden")
    w.querySelector(".key_wrapper_right .key_text").textContent = keyName.replace("Arrow", "").toUpperCase()
    players[name].keyR = key
    players[name].ready = true
    curPlayerWrapper = undefined
}

document.querySelector("#gamemode_wrapper p:nth-child(1)").addEventListener("click", (u) => {
    document.querySelectorAll("#gamemode_wrapper p").forEach((p) => p.classList.toggle("underline"))
    achtung.gamemode = 1
})

document.querySelector("#gamemode_wrapper p:nth-child(2)").addEventListener("click", (u) => {
    document.querySelectorAll("#gamemode_wrapper p").forEach((p) => p.classList.toggle("underline"))
    achtung.gamemode = 0
})
