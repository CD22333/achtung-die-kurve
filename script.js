// players
let players = {
    fred: { score: 0, ready: false },
    greenlee: { score: 0, ready: false },
    pinkney: { score: 0, ready: false },
    bluebell: { score: 0, ready: false },
    willem: { score: 0, ready: false },
    greydon: { score: 0, ready: false },
}

let achtung = {
    gamemode: 1, // 0 = classic, 1 = arcade
    startScreen: true, // are we on the start screen?
    gameRunning: false, // are we playing?
    gameEnded: true, // are noone alive?
    winner: false, // do we have a winner?
    sides: 0, // can all players go out of screen and come out the other side
    shuffleUntil: null,
    powerups: [
        "g_slow",
        "g_fast",
        "g_thin",
        "g_robot",
        "g_side",
        "g_invisible",
        "g_chonky",
        "r_slow",
        "r_fast",
        "r_thick",
        "r_robot",
        "r_reverse",
        "r_bug",
        "b_clear",
        "b_more",
        "b_sides",
        "b_shuffle",
        "o_random",
    ],  
    powerupWeights: { r_bug: 1, b_shuffle: 1, g_chonky: 1}, // relative spawn frequency vs. other powerups (default weight 1)
    powerupsOnScreen: [], // what powerups are on screen now
}

const powerupTimers = new Set()
const shuffleDuration = 2000
const chonkyDuration = 5000
const chonkyScalePerStack = 3
const shuffleOrder = ["greenlee", "fred", "pinkney", "bluebell", "willem", "greydon"]

// variables
let canvasID,
    UIcanvas = document.querySelector("#ui_canvas"), // ui canvas
    dotsCanvas = document.querySelector("#dots_canvas"), // canvas for player dots
    trailsHitboxCanvas = document.querySelector("#trails_hitbox_canvas"), // canvas for player trails
    powerupVisualCanvas = document.querySelector("#powerup_visual_canvas"), // canvas for powerup icons
    powerupHitboxCanvas = document.querySelector("#powerup_hitbox_canvas"), // canvas for powerup hitboxes
    ctxUI = UIcanvas.getContext("2d"),
    ctxDO = dotsCanvas.getContext("2d"),
    ctxTH = trailsHitboxCanvas.getContext("2d", { willReadFrequently: true }),
    ctxPV = powerupVisualCanvas.getContext("2d"),
    ctxPH = powerupHitboxCanvas.getContext("2d"),
    yellow = getComputedStyle(document.documentElement).getPropertyValue(`--yellow`), // colors
    green = getComputedStyle(document.documentElement).getPropertyValue(`--greenlee`),
    greent = getComputedStyle(document.documentElement).getPropertyValue(`--greenlee-t`),
    red = getComputedStyle(document.documentElement).getPropertyValue(`--fred`),
    redt = getComputedStyle(document.documentElement).getPropertyValue(`--fred-t`),
    blue = getComputedStyle(document.documentElement).getPropertyValue(`--blue`),
    bluet = getComputedStyle(document.documentElement).getPropertyValue(`--blue-t`),
    tFrame = 0, // cur frame in draw
    powerupProb = 0.005, // in percent
    bridgeIntervalMin = 150, // minimum frames between gaps
    bridgeIntervalMax = 250, // maximum frames between gaps (same ~200 frame average as before, tighter spread)
    bridgeSize = 10, // in frames
    turnSpeed = 0.06, // in radians per frame
    w,
    h,
    w100th,
    h100th,
    moveSpeed,
    playerSize,
    hitboxSize,
    borderWidth,
    iconSize // to be set in newSize()

// when resizing
window.addEventListener("resize", newSize)

function newSize() {
    // update canvas sizes and variable sizes to fit new size
    const dpr = Math.min(window.devicePixelRatio, 2)
    w = Math.round(UIcanvas.getBoundingClientRect().width * dpr)
    h = Math.round(UIcanvas.getBoundingClientRect().height * dpr)
    UIcanvas.width = w
    UIcanvas.height = h
    dotsCanvas.width = w
    dotsCanvas.height = h
    trailsHitboxCanvas.width = w
    trailsHitboxCanvas.height = h
    powerupVisualCanvas.width = w
    powerupVisualCanvas.height = h
    powerupHitboxCanvas.width = w
    powerupHitboxCanvas.height = h
    w100th = w / 100 // 1 percent of canvas width
    h100th = h / 100 // 1 percent of canvas height
    moveSpeed = w100th * 0.18 // in pixels per frame
    playerSize = w100th * 0.7 // in pixels
    hitboxSize = playerSize / 1.8 // in pixels
    borderWidth = w100th / 2 // in pixels
    iconSize = w100th * 2 // in pixels

    init() // restart
}

function init() {
    achtung.powerupsOnScreen = [] // clear powerups on screen
    achtung.shuffleUntil = null
    for (const timer of powerupTimers) clearTimeout(timer.id)
    powerupTimers.clear()
    achtung.sides = 0 // reset sides

    let botSlot = 0
    for (const player in players) {
        // reset players object to default values before starting a new round
        players[player].x = 0
        players[player].y = 0
        players[player].dir = 0
        players[player].turnL = false
        players[player].turnR = false
        // Spread the bots' planning work across frames when several are playing.
        players[player].botSteering = players[player].bot
            ? { nextDecision: tFrame + 1 + botSlot++ % botDecisionInterval, turn: 0, robot: false }
            : null
        players[player].color = getComputedStyle(document.documentElement).getPropertyValue(`--${player}`) // colors from css :root object
        players[player].alive = true
        players[player].erased = false
        players[player].winner = false
        players[player].bridge = false
        players[player].bridgeFrame = 0
        players[player].nextBridgeFrame = tFrame + bridgeIntervalMin + calcRandomInt(bridgeIntervalMax - bridgeIntervalMin)
        players[player].powerup = {} // contains powerup values
        players[player].powerup.size = 1
        players[player].powerup.robot = 0
        players[player].powerup.reverse = 0
        players[player].powerup.speed = 1
        players[player].powerup.invisible = 0
        players[player].powerup.side = 0
        players[player].powerup.antidote = false
        players[player].powerup.chonky = 0
        players[player].powerup.powerupArray = []
        players[player].powerup.capGuard = null // tracks a leftover robot trail bulge until safely cleared
    }

    // clear everything
    ctxTH.clearRect(0, 0, w, h)
    ctxUI.clearRect(0, 0, w, h)
    ctxDO.clearRect(0, 0, w, h)
    ctxPH.clearRect(0, 0, w, h)
    ctxPV.clearRect(0, 0, w, h)

    // draw yellow border
    ctxDO.lineWidth = borderWidth
    ctxDO.strokeStyle = yellow
    ctxDO.strokeRect(borderWidth / 2, borderWidth / 2, h - borderWidth, h - borderWidth)

    calcRandomStartPos() // calc random start positions
    calcRandomStartDir() // calc random start directions
    drawGameUI() // draw ui
    drawStart() // draw players at start so they can see where they're going
}

document.addEventListener("keydown", (e) => {
    // update players turning to true if turning
    for (const player in players) {
        if (!players[player].alive) continue // if player not alive; skip
        if (e.code == players[player].keyL) {
            players[player].turnL = true
        }
        if (e.code == players[player].keyR) {
            players[player].turnR = true
        }
    }

    // if keydown == escape, go to start page
    if (e.code == "Escape") {
        achtung.startScreen = true
        achtung.gameEnded = true
        achtung.gameRunning = false
        startPage.style.display = "block"
        window.cancelAnimationFrame(canvasID)
        for (const player in players) {
            players[player].score = 0
        }
        init()
    }
})
document.addEventListener("keyup", (e) => {
    // update players turning to false when keyup
    for (const player in players) {
        if (!players[player].alive) continue // if player not alive; skip
        if (e.code == players[player].keyL) {
            players[player].turnL = false
        }
        if (e.code == players[player].keyR) {
            players[player].turnR = false
        }
    }
})
document.addEventListener("keypress", (e) => {
    if (e.code == "Space" && !e.target?.closest?.("button")) {
        pressSpace()
    }
})

function pressSpace() {
    if (achtung.shuffleUntil !== null) return

    let playingC = 0
    for (const player in players) {
        if (players[player].ready) playingC++
    }

    if (achtung.startScreen) {
        if (playingC >= 2) {
            // start game
            for (const player in players) {
                if (players[player].active && !players[player].ready) {
                    resetPlayer(document.querySelector(`.player_wrapper.${player}`))
                }
            }
            achtung.startScreen = false
            achtung.gameEnded = true
            startPage.style.display = "none"
            init()
        }
    }

    if (!achtung.gameEnded) {
        if (!achtung.gameRunning) {
            // resume game
            achtung.gameRunning = true
            window.requestAnimationFrame(draw)
        } else {
            // pause game
            achtung.gameRunning = false
            window.cancelAnimationFrame(canvasID)
        }
    } else {
        // restart game
        if (achtung.winner) {
            achtung.winner = false
            achtung.startScreen = true
            achtung.gameEnded = true
            achtung.gameRunning = false
            startPage.style.display = "block"
            window.cancelAnimationFrame(canvasID)
            for (const player in players) {
                players[player].score = 0
            }
            init()
        } else {
            if (playingC >= 2) {
                achtung.gameEnded = false
                achtung.gameRunning = false
                init()
            }
        }
    }
}

// draw start position so players know where they're going
function drawStart() {
    for (const player in players) {
        if (!players[player].ready) continue

        // draw player dot
        ctxDO.fillStyle = yellow
        ctxDO.beginPath()
        ctxDO.arc(players[player].x, players[player].y, (playerSize / 2 - 0.1) * players[player].powerup.size, 0, r2d(360), true)
        ctxDO.fill()

        // draw player trail
        ctxTH.fillStyle = players[player].color
        ctxTH.save()
        ctxTH.translate(players[player].x, players[player].y)
        ctxTH.rotate(players[player].dir - r2d(270))
        ctxTH.fillRect(
            (-playerSize / 2) * players[player].powerup.size,
            0,
            playerSize * players[player].powerup.size,
            playerSize * 2 * players[player].powerup.size
        )
        ctxTH.restore()
    }
}

// main loop
function draw() {
    canvasID = window.requestAnimationFrame(draw) // to pause: cancelAnimationFrame(CanvasID)
    if (achtung.shuffleUntil !== null) {
        const now = performance.now()
        const remaining = achtung.shuffleUntil - now
        if (remaining > 0) {
            drawShuffleCountdown(remaining)
            return
        }
        achtung.shuffleUntil = null
        for (const timer of powerupTimers) armPowerupTimer(timer, now)
        ctxUI.clearRect(0, 0, w, h)
        drawGameUI()
    }
    tFrame++ // increment tFrame

    // clear
    ctxTH.clearRect(h, 0, w - h, h)
    ctxDO.clearRect(0, 0, w, h)
    ctxDO.fillStyle = "#000000"
    ctxDO.fillRect(h, 0, w - h, h)

    // draw yellow border
    ctxDO.lineWidth = borderWidth
    ctxDO.strokeStyle = "#000000"
    ctxDO.strokeRect(borderWidth / 2, borderWidth / 2, h - borderWidth, h - borderWidth)
    if (achtung.sides != 0) ctxDO.strokeStyle = `rgba(255, 255, 0, ${Math.abs((tFrame % 40) - 20) / 20})`
    else ctxDO.strokeStyle = yellow // if sides, border flickers
    ctxDO.strokeRect(borderWidth / 2, borderWidth / 2, h - borderWidth, h - borderWidth)

    if (achtung.gamemode === 1 && Math.random() < powerupProb) powerupSpawner()
    const chonkyPlayers = Object.values(players).filter((player) => player.ready && player.alive && player.powerup.chonky)

    // loop through players and draw them
    for (const player in players) {
        if (!players[player].ready) continue // continue loop if player not playing

        const curve = players[player]
        // player pos
        let prevprevPosX = players[player].x - mathCos(players[player].dir) * moveSpeed * players[player].powerup.speed,
            prevprevPosY = players[player].y - mathSin(players[player].dir) * moveSpeed * players[player].powerup.speed,
            prevPosX = players[player].x,
            prevPosY = players[player].y,
            nextPosX = players[player].x + mathCos(players[player].dir) * moveSpeed * players[player].powerup.speed,
            nextPosY = players[player].y + mathSin(players[player].dir) * moveSpeed * players[player].powerup.speed

        if (!players[player].alive) continue

        // update player turning
        if (players[player].bot) steerBot(players[player])
        if (players[player].powerup.robot == 0) {
            // if normal
            if (players[player].turnL) {
                if (players[player].powerup.reverse == 0) players[player].dir -= turnSpeed / Math.pow(players[player].powerup.size, 0.3)
                else players[player].dir += turnSpeed / Math.pow(players[player].powerup.size, 0.3)
            }
            if (players[player].turnR) {
                if (players[player].powerup.reverse == 0) players[player].dir += turnSpeed / Math.pow(players[player].powerup.size, 0.3)
                else players[player].dir -= turnSpeed / Math.pow(players[player].powerup.size, 0.3)
            }
        } else {
            // if robot
            if (players[player].turnL) {
                players[player].turnL = false
                if (players[player].powerup.reverse == 0) players[player].dir -= r2d(90)
                else players[player].dir += r2d(90)
            }
            if (players[player].turnR) {
                players[player].turnR = false
                if (players[player].powerup.reverse == 0) players[player].dir += r2d(90)
                else players[player].dir -= r2d(90)
            }
        }

        // update player position
        prevPosX = players[player].x
        prevPosY = players[player].y
        players[player].x = nextPosX
        players[player].y = nextPosY

        // check for player inside playing field
        if (achtung.sides != 0 || players[player].powerup.side != 0) {
            // player has side powerup of achtung.sides, players can move out of canvas
            if (players[player].x < 0) {
                players[player].x = h
                prevPosX = h
                prevprevPosX = h
            }
            if (players[player].x > h) {
                players[player].x = 0
                prevPosX = 0
                prevprevPosX = 0
            }
            if (players[player].y < 0) {
                players[player].y = h
                prevPosY = h
                prevprevPosY = h
            }
            if (players[player].y > h) {
                players[player].y = 0
                prevPosY = 0
                prevprevPosY = 0
            }
        } else {
            if (
                // if not, player dead
                players[player].x < borderWidth + hitboxSize ||
                players[player].x > h - borderWidth - hitboxSize ||
                players[player].y < borderWidth + hitboxSize ||
                players[player].y > h - borderWidth - hitboxSize
            ) {
                givePoints(players[player])
                continue
            }
        }

        if (chonkyPlayers.some((owner) => owner !== curve && owner.alive && inChonkyAura(owner, curve))) {
            erasePlayer(curve)
            continue
        }

        // insert bridge - triggered by a randomized-but-bounded interval timer instead of a flat
        // per-frame chance, so gaps land more evenly spaced along the trail instead of sometimes
        // clumping together and sometimes leaving very long gap-free stretches
        if (!players[player].bridge) {
            // if not already bridge
            if (tFrame >= players[player].nextBridgeFrame) {
                players[player].bridge = true
                players[player].nextBridgeFrame = tFrame + bridgeIntervalMin + calcRandomInt(bridgeIntervalMax - bridgeIntervalMin)
            }
            players[player].bridgeFrame = tFrame // what frame did bridge start
        }
        if (players[player].bridgeFrame < tFrame - (bridgeSize / players[player].powerup.speed) * players[player].powerup.size) {
            // stop bridge when bridgeSize frame has passed
            players[player].bridge = false
        }

        if (curve.powerup.chonky) {
            applyChonkyAura(curve)
            continue
        }

        // check collision - sample pixel data BEFORE drawing this frame's own trail segment below,
        // so a player is never able to collide with the very segment it is about to draw
        const pxFront = Math.round(players[player].x + mathCos(players[player].dir) * hitboxSize * players[player].powerup.size)
        const pyFront = Math.round(players[player].y + mathSin(players[player].dir) * hitboxSize * players[player].powerup.size)
        const pxFront2 = Math.round(players[player].x + mathCos(players[player].dir))
        const pyFront2 = Math.round(players[player].y + mathSin(players[player].dir))
        const pxLeft = Math.round(players[player].x + mathCos(players[player].dir - r2d(55)) * hitboxSize * players[player].powerup.size)
        const pyLeft = Math.round(players[player].y + mathSin(players[player].dir - r2d(55)) * hitboxSize * players[player].powerup.size)
        const pxRight = Math.round(players[player].x + mathCos(players[player].dir + r2d(55)) * hitboxSize * players[player].powerup.size)
        const pyRight = Math.round(players[player].y + mathSin(players[player].dir + r2d(55)) * hitboxSize * players[player].powerup.size)

        // robot's trail below is drawn with a round line cap, which paints a bulge of radius
        // (playerSize / 2) * size past the player's own position (normal trails use a flat "butt"
        // cap with no bulge). hitboxSize alone barely clears that bulge - checking so close to it,
        // combined with anti-aliasing, is what let the robot powerup detect its own trail as a wall
        // and kill the player at a random point. Look past the full bulge instead, and do it in a
        // way that scales with size so this stays correct however wide or thin the player currently is.
        const robotFrontDist = (hitboxSize + playerSize / 2) * players[player].powerup.size
        const pxFrontRobot = Math.round(players[player].x + mathCos(players[player].dir) * robotFrontDist)
        const pyFrontRobot = Math.round(players[player].y + mathSin(players[player].dir) * robotFrontDist)

        const imgDataFrontTH = ctxTH.getImageData(pxFront, pyFront, 1, 1).data
        const imgDataFrontPH = ctxPH.getImageData(pxFront, pyFront, 1, 1).data
        const imgDataFront2TH = ctxTH.getImageData(pxFront2, pyFront2, 1, 1).data
        const imgDataFront2PH = ctxPH.getImageData(pxFront2, pyFront2, 1, 1).data
        const imgDataLeftTH = ctxTH.getImageData(pxLeft, pyLeft, 1, 1).data
        const imgDataLeftPH = ctxPH.getImageData(pxLeft, pyLeft, 1, 1).data
        const imgDataRightTH = ctxTH.getImageData(pxRight, pyRight, 1, 1).data
        const imgDataRightPH = ctxPH.getImageData(pxRight, pyRight, 1, 1).data
        const imgDataFrontRobotTH = ctxTH.getImageData(pxFrontRobot, pyFrontRobot, 1, 1).data

        // uncomment to visualize hitbox
        // ctxDO.fillStyle = "#ffffff"
        // ctxDO.fillRect(pxFront, pyFront, 1, 1)
        // ctxDO.fillRect(pxFront2, pyFront2, 1, 1)
        // ctxDO.fillRect(pxLeft, pyLeft, 1, 1)
        // ctxDO.fillRect(pxRight, pyRight, 1, 1)

        // check collision for every powerup on screen
        const pickupHits = [imgDataFrontPH, imgDataLeftPH, imgDataRightPH].map(powerupHitboxIndex)
        for (let i = 0; i < achtung.powerupsOnScreen.length; i++) {
            if (pickupHits.includes(i)) {
                let powName = achtung.powerupsOnScreen[i].pow
                players[player].powerup.powerupArray.push(powName)

                // remove powerup from screen
                achtung.powerupsOnScreen.splice(i, 1)

                // do powerup
                doPowerups(player, players[player].powerup.powerupArray.length - 1)

                // draw powerup
                powerupDraw()
                if (achtung.shuffleUntil !== null) {
                    drawShuffleCountdown(shuffleDuration)
                    return
                }
                break // the sampled hitbox colors no longer match the updated powerup list
            }
        }

        if (curve.powerup.chonky) {
            chonkyPlayers.push(curve)
            applyChonkyAura(curve)
            continue
        }

        // draw player trail; don't draw if bridge or invisible
        if (!players[player].bridge && players[player].powerup.invisible == 0) {
            ctxTH.strokeStyle = players[player].color
            ctxTH.lineWidth = playerSize * players[player].powerup.size
            ctxTH.beginPath()
            if (players[player].powerup.robot != 0) {
                ctxTH.lineCap = "round"
                ctxTH.moveTo(prevPosX, prevPosY)
                // remember where/how big this round cap's bulge is, so the frame(s) right after
                // robot mode ends can keep clearing it too, however long that takes at the
                // player's current speed - see the capGuard check below
                players[player].powerup.capGuard = {
                    x: players[player].x,
                    y: players[player].y,
                    r: (playerSize / 2) * players[player].powerup.size,
                }
            } else {
                ctxTH.lineCap = "butt"
                ctxTH.moveTo(prevprevPosX, prevprevPosY)
            }
            ctxTH.lineTo(players[player].x, players[player].y)
            ctxTH.stroke()
        }

        // robot's round-capped trail leaves a bulge behind that lingers on the canvas after robot
        // mode ends. The plain front/front2/left/right checks below assume a flat "butt" cap right
        // behind the player (true for normal trails) and would falsely trigger on that leftover
        // bulge on the first frame(s) back to normal - so keep using the safe robot-style check
        // until the player has actually moved clear of it, regardless of how slow that is.
        let useSafeFrontCheck = players[player].powerup.robot != 0
        if (!useSafeFrontCheck && players[player].powerup.capGuard) {
            const guard = players[player].powerup.capGuard
            const distFromGuard = Math.hypot(players[player].x - guard.x, players[player].y - guard.y)
            if (distFromGuard <= guard.r + hitboxSize * players[player].powerup.size) {
                useSafeFrontCheck = true
            } else {
                players[player].powerup.capGuard = null // clear - no check point can reach the old bulge anymore
            }
        }

        if (!players[player].bridge) {
            // don't check collision if making bridge
            if (players[player].powerup.invisible == 0) {
                // don't check if invisible
                if (!useSafeFrontCheck) {
                    // check alpha value of pixels front, front2, left, right
                    if (imgDataFrontTH[3] == 255 || imgDataFront2TH[3] == 255 || imgDataLeftTH[3] == 255 || imgDataRightTH[3] == 255) {
                        givePoints(players[player])
                        continue
                    }
                } else {
                    if (imgDataFrontRobotTH[3] == 255) {
                        // if robot (or still clearing a leftover robot bulge), check alpha value of
                        // front point offset past the round line cap's own bulge
                        givePoints(players[player])
                        continue
                    }
                }
            }
        }
    }

    // Render after movement so opponents erased this frame never leave a head on screen.
    for (const player of Object.values(players)) {
        if (player.ready && !player.erased) drawPlayerHead(player)
    }
    checkGameState()
}

function drawPlayerHead(player) {
    const { x, y, dir, powerup } = player
    const radius = playerSize * powerup.size / 2
    if (player.alive && powerup.chonky) {
        ctxDO.beginPath()
        ctxDO.arc(x, y, chonkyRadius(player), 0, Math.PI * 2)
        ctxDO.fillStyle = "rgba(255, 187, 50, 0.18)"
        ctxDO.fill()
        ctxDO.strokeStyle = "#ffbb32"
        ctxDO.lineWidth = playerSize * 0.2
        ctxDO.stroke()
    }

    const pulse = Math.abs((tFrame % 40) - 20) / 20
    if (powerup.reverse === 0) {
        ctxDO.fillStyle = powerup.side === 0 ? yellow : `rgba(255, 255, 0, ${pulse})`
    } else {
        ctxDO.fillStyle = powerup.side === 0 ? blue : `rgba(0, 0, 255, ${pulse})`
    }
    if (powerup.robot === 0) {
        ctxDO.beginPath()
        ctxDO.arc(x, y, radius, 0, Math.PI * 2)
        ctxDO.fill()
    } else {
        ctxDO.save()
        ctxDO.translate(x, y)
        ctxDO.rotate(dir - r2d(270))
        ctxDO.fillRect(-radius, -radius, radius * 2, radius * 2)
        ctxDO.restore()
    }
    if (player.alive && powerup.antidote) {
        ctxDO.beginPath()
        ctxDO.arc(x, y, radius * 1.8, 0, Math.PI * 2)
        ctxDO.strokeStyle = green
        ctxDO.lineWidth = playerSize * 0.15
        ctxDO.stroke()
    }
    if (player.alive && powerup.chonky > 1) {
        ctxDO.save()
        ctxDO.font = `bold ${playerSize * 1.8}px 'Sarabun', sans-serif`
        ctxDO.textAlign = "center"
        ctxDO.textBaseline = "middle"
        ctxDO.lineWidth = playerSize * 0.45
        ctxDO.strokeStyle = "#241209"
        ctxDO.fillStyle = "#fff4d2"
        const label = `×${powerup.chonky}`
        ctxDO.strokeText(label, x, y)
        ctxDO.fillText(label, x, y)
        ctxDO.restore()
    }
}

function chonkyMultiplier(stacks) {
    return 1 + stacks * chonkyScalePerStack
}

function addChonkyStack(powerup) {
    applyChonkyStacks(powerup, powerup.chonky + 1)
    schedulePowerup(() => applyChonkyStacks(powerup, powerup.chonky - 1), chonkyDuration)
}

function applyChonkyStacks(powerup, stacks) {
    const ratio = chonkyMultiplier(stacks) / chonkyMultiplier(powerup.chonky)
    powerup.chonky = stacks
    powerup.size *= ratio
    powerup.speed /= ratio
}

function chonkyRadius(player) {
    return playerSize * 0.8 * Math.max(chonkyMultiplier(player.powerup.chonky), player.powerup.size)
}

function inChonkyAura(owner, point) {
    return Math.hypot(point.x - owner.x, point.y - owner.y) <= chonkyRadius(owner)
}

function erasePlayer(player) {
    player.erased = true
    if (player.alive) givePoints(player)
}

function applyChonkyAura(owner) {
    const pickups = achtung.powerupsOnScreen
    const initialCount = pickups.length
    const inside = ({ xPos, yPos }) => inChonkyAura(owner, { x: xPos, y: yPos })

    // A larger aura can reach another CHONKY pickup on the same frame.
    let index = pickups.findIndex((pickup) => pickup.pow === "g_chonky" && inside(pickup))
    while (index !== -1) {
        pickups.splice(index, 1)
        owner.powerup.powerupArray.push("g_chonky")
        addChonkyStack(owner.powerup)
        index = pickups.findIndex((pickup) => pickup.pow === "g_chonky" && inside(pickup))
    }
    const remaining = pickups.filter((pickup) => !inside(pickup))
    if (remaining.length !== initialCount) {
        achtung.powerupsOnScreen = remaining
        powerupDraw()
    }

    ctxTH.save()
    ctxTH.globalCompositeOperation = "destination-out"
    ctxTH.fillStyle = "#000000"
    ctxTH.beginPath()
    ctxTH.arc(owner.x, owner.y, chonkyRadius(owner), 0, Math.PI * 2)
    ctxTH.fill()
    ctxTH.restore()

    for (const player of Object.values(players)) {
        if (player !== owner && player.ready && !player.erased && inChonkyAura(owner, player)) erasePlayer(player)
    }
}

// check game stats
function checkGameState() {
    // how many are alive?
    let alive = 0
    for (const player in players) {
        if (players[player].alive && players[player].ready) {
            alive++
        }
    }

    // if all dead
    if (alive <= 1) {
        // IMPORTANT - change back to 1 -------------------------------------------------------------------------------------------------------------------------------
        window.cancelAnimationFrame(canvasID)
        achtung.gameEnded = true
    }

    // did someone win?
    if (achtung.gameEnded) {
        if (achtung.scoreArray[achtung.scoreArray.length - 1][1] >= achtung.pointGoal) {
            if (achtung.scoreArray[achtung.scoreArray.length - 1][1] - achtung.scoreArray[achtung.scoreArray.length - 2][1] > 1) {
                let p = achtung.scoreArray[achtung.scoreArray.length - 1][0]
                // console.log(p + " wins the game")
                achtung.winner = true

                // draw winner screen
                for (const player in players) {
                    if (player == p) {
                        ctxUI.fillStyle = players[player].color.replace("rgb", "rgba").replace(")", ", 0.3)")
                        ctxUI.fillRect(20 * h100th, 32 * h100th, h - 40 * h100th, h - 64 * h100th)

                        ctxUI.lineWidth = borderWidth
                        ctxUI.strokeStyle = players[player].color
                        ctxUI.strokeRect(20 * h100th, 32 * h100th, h - 40 * h100th, h - 64 * h100th)

                        ctxUI.textBaseline = "middle"
                        ctxUI.fillStyle = players[player].color
                        ctxUI.textAlign = "center"
                        ctxUI.font = `${w100th * 6}px 'Sarabun'`
                        ctxUI.fillText("Konec hry", h / 2, h / 2 - h100th * 5) // the legendary "konec hry"
                        ctxUI.font = `${w100th * 4}px 'Sarabun'`
                        ctxUI.fillText(`${playerDisplayName(player)} wins!`, h / 2, h / 2 + h100th * 5)
                    }
                }
            } else {
                // two players are within 1 point; continue playing
                // console.log("play on")
            }
        }
    }
}

// updates points for players
function givePoints(p) {
    p.alive = false
    for (const player in players) {
        if (!players[player].ready) continue
        if (p != players[player] && players[player].alive) {
            players[player].score++
            drawGameUI()
        }
    }
}

// draws game ui
const drawGameUI = () => {
    ctxUI.textBaseline = "alphabetic"
    ctxUI.clearRect(h, 0, w - h, h)
    ctxUI.fillStyle = "#000000"
    ctxUI.fillRect(h, 0, w - h, h)

    // sort players
    achtung.scoreArray = []
    for (const player in players) {
        if (!players[player].ready) continue
        achtung.scoreArray.push([player, players[player].score])
    }
    achtung.scoreArray.sort((a, b) => a[1] - b[1])

    // draw top text
    achtung.pointGoal = (achtung.scoreArray.length - 1) * 10 // // // // // // // change back to * 10 -------------------------------------------------------------------------------------
    let UIcenter = +h + (w - h) / 2
    ctxUI.fillStyle = "#FFFFFF"
    ctxUI.textAlign = "center"
    ctxUI.letterSpacing = `${w100th * 0.06}px`
    ctxUI.font = `${w100th * 3}px 'Sarabun'`
    ctxUI.fillText("Race to", UIcenter, w100th * 5)
    ctxUI.font = `${w100th * 12}px 'Sarabun'`
    ctxUI.fillText(achtung.pointGoal, UIcenter, w100th * 15)
    ctxUI.font = `${w100th * 2}px 'Sarabun'`
    ctxUI.fillText("2 point difference", UIcenter, w100th * 19)

    // draw player names and score
    ctxUI.font = `${w100th * 3}px 'Sarabun'`
    let playerYOffset = w100th * 32

    for (let i = achtung.scoreArray.length - 1; i >= 0; i--) {
        let p = achtung.scoreArray[i][0]
        ctxUI.fillStyle = players[p].color
        ctxUI.textAlign = "start"
        ctxUI.fillText(playerDisplayName(p), +h + w100th * 2, playerYOffset)
        ctxUI.textAlign = "end"
        ctxUI.fillText(players[p].score, +w - w100th * 2, playerYOffset)
        playerYOffset += w100th * 5
    }

    // draw space to continue text
    ctxUI.fillStyle = "#FFFFFF"
    ctxUI.textAlign = "center"
    ctxUI.font = `${w100th * 2}px 'Sarabun'`
    ctxUI.fillText("SPACE to play", UIcenter, +h - w100th * 6)
    ctxUI.fillText("ESCAPE to quit", UIcenter, +h - w100th * 3)
}

function schedulePowerup(callback, delay) {
    const timer = { callback, remaining: delay }
    powerupTimers.add(timer)
    if (achtung.shuffleUntil === null) armPowerupTimer(timer, performance.now())
}

function armPowerupTimer(timer, now) {
    timer.dueAt = now + timer.remaining
    timer.id = setTimeout(() => {
        powerupTimers.delete(timer)
        timer.callback()
    }, timer.remaining)
}

function startPositionShuffle(collector) {
    if (achtung.shuffleUntil !== null) return

    const now = performance.now()
    achtung.shuffleUntil = now + shuffleDuration
    for (const timer of powerupTimers) {
        clearTimeout(timer.id)
        timer.remaining = Math.max(0, timer.dueAt - now)
    }

    ctxDO.clearRect(0, 0, w, h)
    const includeCollector = !collector || Math.random() < 0.4
    const pool = shuffleOrder.map((name) => players[name]).filter((player) =>
        player.ready && player.alive && (includeCollector || player !== collector)
    )
    if (pool.length < 2) return

    const positions = pool.map(({ x, y, dir, powerup }) => ({ x, y, dir, capGuard: powerup.capGuard }))
    for (const [index, player] of pool.entries()) {
        // Use the destination's heading to continue forward from the end of its trail.
        const { x, y, dir, capGuard } = positions[(index + 1) % positions.length]
        Object.assign(player, { x, y, dir })
        player.powerup.capGuard = capGuard
        if (player.bot) player.botSteering.nextDecision = tFrame
    }
}

function drawShuffleCountdown(remaining) {
    ctxUI.clearRect(0, 0, w, h)
    ctxUI.save()
    ctxUI.fillStyle = "rgba(0, 0, 0, 0.65)"
    ctxUI.fillRect(0, 0, h, h)
    ctxUI.fillStyle = "#111111"
    ctxUI.fillRect(h, 0, w - h, h)
    ctxUI.strokeStyle = yellow
    ctxUI.lineWidth = borderWidth
    ctxUI.strokeRect(borderWidth / 2, borderWidth / 2, h - borderWidth, h - borderWidth)

    const center = (h + w) / 2
    const sidebarWidth = (w - h) * 0.8
    ctxUI.textAlign = "center"
    ctxUI.textBaseline = "middle"
    ctxUI.font = `bold ${h100th * 3.6}px 'Sarabun', sans-serif`
    ctxUI.fillStyle = "#ffffff"
    ctxUI.fillText("Position shuffle", center, h * 0.34, sidebarWidth)
    ctxUI.fillStyle = yellow
    ctxUI.font = `bold ${h100th * 16}px 'Sarabun', sans-serif`
    ctxUI.fillText(Math.ceil(remaining / 1000), center, h * 0.48)
    ctxUI.fillStyle = "#424242"
    ctxUI.fillRect(center - sidebarWidth / 2, h * 0.6, sidebarWidth, h100th)
    ctxUI.fillStyle = yellow
    ctxUI.fillRect(center - sidebarWidth / 2, h * 0.6, sidebarWidth * remaining / shuffleDuration, h100th)
    ctxUI.fillStyle = "#ffffff"
    ctxUI.font = `${h100th * 2.9}px 'Sarabun', sans-serif`
    ctxUI.fillText("Find your color", center, h * 0.67, sidebarWidth)

    drawShufflePlayers()
    ctxUI.restore()
}

function drawShufflePlayers() {
    const survivors = Object.entries(players).filter(([, player]) => player.ready && player.alive)
    const radius = h100th * 1.35
    const labelHeight = h100th * 4
    const inset = borderWidth * 1.5
    const occupied = survivors.map(([, { x, y }]) => ({ x: x - radius, y: y - radius, w: radius * 2, h: radius * 2 }))

    ctxUI.font = `bold ${h100th * 2.7}px 'Sarabun', sans-serif`
    for (const [name, player] of survivors) {
        const text = playerDisplayName(name)
        const width = ctxUI.measureText(text).width + labelHeight
        const x = Math.min(h - inset - width, Math.max(inset, player.x - width / 2))
        const top = player.y - radius * 2
        const bottom = player.y + radius * 2
        let y = Math.min(h - inset - labelHeight, Math.max(inset, top - labelHeight))

        // Place each name close to its marker, away from the other names and markers.
        const candidates = []
        for (let row = 0; row < Math.ceil(h / labelHeight); row++) {
            candidates.push(top - (row + 1) * labelHeight, bottom + row * labelHeight)
        }
        for (const candidate of candidates) {
            if (candidate < inset || candidate + labelHeight > h - inset) continue
            if (occupied.some((box) =>
                x < box.x + box.w && x + width > box.x &&
                candidate < box.y + box.h && candidate + labelHeight > box.y
            )) continue
            y = candidate
            break
        }
        occupied.push({ x, y, w: width, h: labelHeight })

        ctxUI.strokeStyle = player.color
        ctxUI.lineWidth = radius * 0.13
        ctxUI.beginPath()
        ctxUI.moveTo(x + width / 2, y + labelHeight / 2)
        ctxUI.lineTo(player.x, player.y)
        ctxUI.stroke()
        ctxUI.fillStyle = "#111111"
        ctxUI.fillRect(x, y, width, labelHeight)
        ctxUI.strokeRect(x, y, width, labelHeight)
        ctxUI.fillStyle = player.color
        ctxUI.fillRect(x + labelHeight * 0.22, y + labelHeight * 0.39, labelHeight * 0.22, labelHeight * 0.22)
        ctxUI.fillStyle = "#ffffff"
        ctxUI.textAlign = "left"
        ctxUI.fillText(text, x + labelHeight * 0.62, y + labelHeight / 2)
    }

    for (const [, { x, y, dir, color }] of survivors) {
        ctxUI.save()
        ctxUI.translate(x, y)
        ctxUI.rotate(dir)
        ctxUI.beginPath()
        ctxUI.arc(0, 0, radius, 0, Math.PI * 2)
        ctxUI.moveTo(radius, -radius * 0.65)
        ctxUI.lineTo(radius * 2, 0)
        ctxUI.lineTo(radius, radius * 0.65)
        ctxUI.closePath()
        ctxUI.strokeStyle = "#ffffff"
        ctxUI.lineWidth = radius * 0.18
        ctxUI.stroke()
        ctxUI.fillStyle = color
        ctxUI.fill()
        ctxUI.restore()
    }
}

// executes powerups
function doPowerups(puPlayer, index) {
    let gTimeout = 8000
    let rTimeout = 5000
    let gRobotTimeout = gTimeout * 1.2 // robot lasts 20% longer than other green powerups
    let rRobotTimeout = 7000
    let powName = players[puPlayer].powerup.powerupArray[index]

    // powerup starts
    if (powName == "o_random") {
        powName = pickWeightedPowerup()
    }
    if (powName == "g_slow") {
        players[puPlayer].powerup.speed *= 0.5
        schedulePowerup(() => (players[puPlayer].powerup.speed *= 2), gTimeout)
    }
    if (powName == "g_fast") {
        players[puPlayer].powerup.speed *= 2
        schedulePowerup(() => (players[puPlayer].powerup.speed *= 0.5), gTimeout)
    }
    if (powName == "g_thin") {
        players[puPlayer].powerup.size *= 0.5
        schedulePowerup(() => (players[puPlayer].powerup.size *= 2), gTimeout)
    }
    if (powName == "g_robot") {
        players[puPlayer].powerup.robot++
        schedulePowerup(() => players[puPlayer].powerup.robot--, gRobotTimeout)
    }
    if (powName == "g_side") {
        players[puPlayer].powerup.side++
        schedulePowerup(() => players[puPlayer].powerup.side--, gTimeout)
    }
    if (powName == "g_invisible") {
        players[puPlayer].powerup.invisible++
        schedulePowerup(() => players[puPlayer].powerup.invisible--, gTimeout)
    }
    if (powName == "g_antidote") {
        players[puPlayer].powerup.antidote = true
    }
    if (powName == "g_chonky") {
        addChonkyStack(players[puPlayer].powerup)
    }
    if (powName == "r_slow") {
        for (const otherPlayers in players) {
            if (otherPlayers != puPlayer) {
                players[otherPlayers].powerup.speed *= 0.5
                schedulePowerup(() => (players[otherPlayers].powerup.speed *= 2), rTimeout)
            }
        }
    }
    if (powName == "r_fast") {
        for (const otherPlayers in players) {
            if (otherPlayers != puPlayer) {
                players[otherPlayers].powerup.speed *= 2
                schedulePowerup(() => (players[otherPlayers].powerup.speed *= 0.5), rTimeout)
            }
        }
    }
    if (powName == "r_thick") {
        for (const otherPlayers in players) {
            if (otherPlayers != puPlayer) {
                players[otherPlayers].powerup.size *= 2
                schedulePowerup(() => (players[otherPlayers].powerup.size *= 0.5), rTimeout)
            }
        }
    }
    if (powName == "r_robot") {
        for (const otherPlayers in players) {
            if (otherPlayers != puPlayer) {
                players[otherPlayers].powerup.robot++
                schedulePowerup(() => players[otherPlayers].powerup.robot--, rRobotTimeout)
            }
        }
    }
    if (powName == "r_reverse") {
        for (const otherPlayers in players) {
            if (otherPlayers != puPlayer) {
                players[otherPlayers].powerup.reverse++
                schedulePowerup(() => players[otherPlayers].powerup.reverse--, rTimeout)
            }
        }
    }
    if (powName == "r_bug") {
        attackWithLadybug(puPlayer)
        for (let i = 0; i < 3; i++) placePowerup("g_antidote")
    }
    if (powName == "b_clear") {
        ctxTH.clearRect(0, 0, h, h)
    }
    if (powName == "b_more") {
        schedulePowerup(powerupSpawner, 100)
        schedulePowerup(powerupSpawner, 200)
        schedulePowerup(powerupSpawner, 300)
    }
    if (powName == "b_shuffle") {
        startPositionShuffle(players[puPlayer])
    }
    if (powName == "b_sides") {
        achtung.sides++
        schedulePowerup(() => achtung.sides--, gTimeout)
    }
}

function attackWithLadybug(attacker) {
    for (const [name, target] of Object.entries(players)) {
        if (name === attacker || !target.ready || !target.alive) continue
        if (Math.random() >= 0.7) continue

        const delay = 2000 + Math.random() * 6000
        schedulePowerup(() => {
            if (!target.alive) return
            if (target.powerup.antidote) {
                target.powerup.antidote = false
                return
            }
            givePoints(target)
        }, delay)
    }
}

// picks a powerup type at random, weighted by achtung.powerupWeights (default weight 1 - e.g.
// a weight of 0.6 shows up 60% as often as a weight-1 powerup on any given spawn)
function pickWeightedPowerup() {
    const weights = achtung.powerups.map((p) => achtung.powerupWeights[p] ?? 1)
    const totalWeight = weights.reduce((sum, weight) => sum + weight, 0)
    let roll = Math.random() * totalWeight
    for (let i = 0; i < achtung.powerups.length; i++) {
        roll -= weights[i]
        if (roll < 0) return achtung.powerups[i]
    }
    return achtung.powerups[achtung.powerups.length - 1]
}

// finds a spawn spot surrounded by relatively dense trails/walls, so the powerup passed in
// is hard to reach instead of sitting in open space. Samples random candidates, scores each by
// how much real trail is nearby plus a modest, capped nudge for being right against the border,
// then picks one at random WEIGHTED by that score - not simply the single densest candidate.
// On a mostly-empty board almost every candidate scores 0 except the handful right against the
// border (which get the small nudge), so always taking the strict best-of would mean it's
// nearly always wall-adjacent. Weighted-random keeps a strong pull toward genuine trail clusters
// when they exist, while still giving plenty of chances to land in the open middle of the field.
function findDenseSpawnSpot() {
    const candidateCount = 25
    const ringSamples = 12
    const sampleRadius = iconSize * 3
    const borderNudgeRadius = sampleRadius * 0.5
    const borderNudgeMax = ringSamples * 0.35
    // keep the whole icon clear of the yellow border - it can still spawn near a wall (that's
    // still "hard to reach"), it just can't render half-off the edge of the arena
    const spawnMargin = borderWidth + iconSize
    const spawnRange = h - spawnMargin * 2
    if (spawnRange <= 0) return [h / 2, h / 2]

    const candidates = []

    for (let c = 0; c < candidateCount; c++) {
        const x = Math.floor(spawnMargin + Math.random() * spawnRange)
        const y = Math.floor(spawnMargin + Math.random() * spawnRange)

        if (!isOpenPickupSpot(x, y)) continue

        let score = 0
        for (let s = 0; s < ringSamples; s++) {
            const ang = (s / ringSamples) * r2d(360)
            const px = Math.round(x + Math.cos(ang) * sampleRadius)
            const py = Math.round(y + Math.sin(ang) * sampleRadius)
            if (px < 0 || py < 0 || px >= w || py >= h) continue
            if (ctxTH.getImageData(px, py, 1, 1).data[3] == 255) score++
        }

        const distToBorder = Math.min(x, y, h - x, h - y)
        if (distToBorder < borderNudgeRadius) score += borderNudgeMax * (1 - distToBorder / borderNudgeRadius)

        candidates.push({ x, y, score })
    }

    if (candidates.length == 0) {
        const edge = h - spawnMargin
        for (let y = spawnMargin; y <= edge; y += iconSize) {
            for (let x = spawnMargin; x <= edge; x += iconSize) {
                if (isOpenPickupSpot(x, y)) return [x, y]
            }
        }
        return [spawnMargin + Math.random() * spawnRange, spawnMargin + Math.random() * spawnRange]
    }

    // weighted-random pick: +1 so even a 0-scoring (open, no trail/wall nearby) candidate always
    // has some chance, instead of only ever the candidates that scored above zero
    const weights = candidates.map((cand) => cand.score + 1)
    const totalWeight = weights.reduce((sum, weight) => sum + weight, 0)
    let roll = Math.random() * totalWeight
    for (let i = 0; i < candidates.length; i++) {
        roll -= weights[i]
        if (roll < 0) return [candidates[i].x, candidates[i].y]
    }
    return [candidates[candidates.length - 1].x, candidates[candidates.length - 1].y]
}

function isOpenPickupSpot(x, y) {
    return !achtung.powerupsOnScreen.some((p) => Math.hypot(x - p.xPos, y - p.yPos) < 2 * iconSize)
        && ctxTH.getImageData(x, y, 1, 1).data[3] !== 255
}

function powerupSpawner() {
    if (achtung.powerupsOnScreen.length > 30) return
    placePowerup(pickWeightedPowerup())
    powerupDraw()
}

function placePowerup(pow) {
    const [xPos, yPos] = pow === "r_bug" || pow === "g_antidote"
        ? findDenseSpawnSpot()
        : [calcRandomInt(h), calcRandomInt(h)]
    achtung.powerupsOnScreen.push({ pow, xPos, yPos })
}

// Encode the index across two channels so every pickup still has a unique color on a crowded board.
function powerupHitboxColor(index) {
    return [4 * (index % 64) + 2, 4 * Math.floor(index / 64) + 2, 255]
}

function powerupHitboxIndex([red, green, blue, alpha]) {
    if (alpha !== 255 || blue !== 255 || red % 4 !== 2 || green % 4 !== 2) return -1
    return 16 * (green - 2) + (red - 2) / 4
}

// draws powerups to canvas
function powerupDraw() {
    ctxPV.clearRect(0, 0, w, h)
    ctxPH.clearRect(0, 0, w, h)

    for (let i = 0; i < achtung.powerupsOnScreen.length; i++) {
        if (achtung.powerupsOnScreen[i] == 0) continue

        let pow = achtung.powerupsOnScreen[i].pow,
            spawnX = achtung.powerupsOnScreen[i].xPos,
            spawnY = achtung.powerupsOnScreen[i].yPos

        // draw hitbox
        ctxPH.fillStyle = `rgb(${powerupHitboxColor(i).join(", ")})`
        ctxPH.beginPath()
        ctxPH.arc(spawnX, spawnY, iconSize, 0, r2d(360), false)
        ctxPH.fill()

        let greenGrad = ctxPV.createRadialGradient(0, 0, 0, 0, 0, iconSize)
        greenGrad.addColorStop(0, green)
        greenGrad.addColorStop(1, greent)
        let redGrad = ctxPV.createRadialGradient(0, 0, 0, 0, 0, iconSize)
        redGrad.addColorStop(0, red)
        redGrad.addColorStop(1, redt)
        let blueGrad = ctxPV.createRadialGradient(0, 0, 0, 0, 0, iconSize)
        blueGrad.addColorStop(0, blue)
        blueGrad.addColorStop(1, bluet)

        ctxPV.save()
        ctxPV.translate(spawnX, spawnY)

        ctxPV.fillStyle = "#000000"
        ctxPV.beginPath()
        ctxPV.arc(0, 0, iconSize, 0, r2d(360), false)
        ctxPV.fill()

        if (pow.charAt(0) == "g") {
            ctxPV.strokeStyle = green
            ctxPV.fillStyle = greenGrad
        }
        if (pow.charAt(0) == "r") {
            ctxPV.strokeStyle = red
            ctxPV.fillStyle = redGrad
        }
        if (pow.charAt(0) == "b") {
            ctxPV.strokeStyle = blue
            ctxPV.fillStyle = blueGrad
        }
        if (pow.charAt(0) == "g" || pow.charAt(0) == "r" || pow.charAt(0) == "b") {
            // draw bg
            ctxPV.beginPath()
            ctxPV.arc(0, 0, iconSize, 0, r2d(360), false)
            ctxPV.stroke()
            ctxPV.beginPath()
            ctxPV.arc(0, 0, iconSize, 0, r2d(360), false)
            ctxPV.fill()
        } else {
            // draw random bg
            ctxPV.strokeStyle = blue
            ctxPV.beginPath()
            ctxPV.arc(0, 0, iconSize, 0, r2d(360), false)
            ctxPV.stroke()

            let line1 = [-65, -200]
            let line2 = [-15, -250]

            // draw blue section of bg
            ctxPV.beginPath()
            ctxPV.fillStyle = blueGrad
            ctxPV.arc(0, 0, iconSize, r2d(line1[0]), r2d(line1[1]), true)
            ctxPV.moveTo(Math.cos(r2d(line1[1])) * iconSize, Math.sin(r2d(line1[1])) * iconSize)
            ctxPV.lineTo(Math.cos(r2d(line1[0])) * iconSize, Math.sin(r2d(line1[0])) * iconSize)
            ctxPV.fill()

            // draw red section of bg
            ctxPV.beginPath()
            ctxPV.fillStyle = redGrad
            ctxPV.arc(0, 0, iconSize, r2d(line2[0]), r2d(line1[0]), true)
            ctxPV.moveTo(Math.cos(r2d(line1[0])) * iconSize, Math.sin(r2d(line1[0])) * iconSize)
            ctxPV.lineTo(Math.cos(r2d(line1[1])) * iconSize, Math.sin(r2d(line1[1])) * iconSize)
            ctxPV.arc(0, 0, iconSize, r2d(line1[1]), r2d(line2[1]), true)
            ctxPV.lineTo(Math.cos(r2d(line2[0])) * iconSize, Math.sin(r2d(line2[0])) * iconSize)
            ctxPV.fill()

            // draw green section of bg
            ctxPV.beginPath()
            ctxPV.fillStyle = greenGrad
            ctxPV.arc(0, 0, iconSize, r2d(line2[1]), r2d(line2[0]), true)
            ctxPV.moveTo(Math.cos(r2d(line2[0])) * iconSize, Math.sin(r2d(line2[0])) * iconSize)
            ctxPV.lineTo(Math.cos(r2d(line2[1])) * iconSize, Math.sin(r2d(line2[1])) * iconSize)
            ctxPV.fill()
        }

        // draw yellow icon
        drawPowerupIcons(pow.slice(2))

        ctxPV.restore()
    }
}

// calc random start direction
function calcRandomStartDir() {
    for (const player in players) {
        players[player].dir = round100(Math.random() * Math.PI * 2)
    }
}

// calc random start position x and y
function calcRandomStartPos() {
    for (const player in players) {
        players[player].x = map(calcRandomInt(h), 0, h, borderWidth * 10, h - borderWidth * 10) // map to avoid instant death
        players[player].y = map(calcRandomInt(h), 0, h, borderWidth * 10, h - borderWidth * 10) // map to avoid instant death
    }
}

// capitalize string
const capitalize = (s) => (typeof s === "string" ? s.charAt(0).toUpperCase() + s.slice(1) : "")

function playerDisplayName(name) {
    return capitalize(name) + (players[name].bot ? " (Bot)" : "")
}

// returns n rounded to .00
const round100 = (n) => Math.round(n * 100) / 100

// returns n round mathCos and mathSin
const mathCos = (n) => round100(Math.cos(n))
const mathSin = (n) => round100(Math.sin(n))

// returns pixel index for alpha value in raw pixel data string
const getAlphaIndexForCoord = (x, y, width) => y * (width * 4) + x * 4 + 3

// returns radians from degree input
const r2d = (deg) => ((Math.PI * 2) / 360) * deg

// returns random int from 0 to n
const calcRandomInt = (int) => Math.floor(Math.random() * int)

// returns n mapped from start1-stop1 to start2-stop2
const map = (n, start1, stop1, start2, stop2) => ((n - start1) / (stop1 - start1)) * (stop2 - start2) + start2

newSize() //  calc initial values
init() //  start init
