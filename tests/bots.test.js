const assert = require("node:assert/strict")
const fs = require("node:fs")
const path = require("node:path")
const test = require("node:test")
const vm = require("node:vm")

const bots = fs.readFileSync(path.join(__dirname, "../bots.js"), "utf8")

function loadBot(isTrail, state = {}, { rivals = [], pickups = [], arcade = false } = {}) {
    const powerup = { speed: 1, size: 1, side: 0, invisible: 0, robot: 0, reverse: 0 }
    const player = {
        x: 160,
        y: 150,
        dir: 0,
        botSteering: { nextDecision: 0, turn: 0, robot: false },
        ...state,
        powerup: { ...powerup, ...state.powerup },
    }
    const context = vm.createContext({
        player,
        players: [player, ...rivals.map((rival) => ({
            ready: true, alive: true, ...rival, powerup: { ...powerup, ...rival.powerup },
        }))],
        tFrame: 1,
        achtung: { sides: 0, gamemode: Number(arcade), powerupsOnScreen: pickups },
        h: 300,
        borderWidth: 2,
        hitboxSize: 2,
        playerSize: 3.6,
        chonkyRadius: ({ powerup }) => 3.6 * 0.8 * Math.max(1 + 3 * powerup.chonky, powerup.size),
        iconSize: 6,
        moveSpeed: 2,
        turnSpeed: 0.06,
        bridgeSize: 10,
        r2d: (degrees) => Math.PI * degrees / 180,
        mathCos: (radians) => Math.round(Math.cos(radians) * 100) / 100,
        mathSin: (radians) => Math.round(Math.sin(radians) * 100) / 100,
        getAlphaIndexForCoord: (x, y, width) => (y * width + x) * 4 + 3,
        ctxTH: {
            getImageData(left, top, width, height) {
                const data = new Uint8ClampedArray(width * height * 4)
                for (let y = 0; y < height; y++) {
                    for (let x = 0; x < width; x++) {
                        if (isTrail(left + x, top + y)) data[(y * width + x) * 4 + 3] = 255
                    }
                }
                return { data }
            },
        },
    })
    vm.runInContext(bots, context)
    const run = (code) => vm.runInContext(code, context)
    return { player, run, step: (frame) => run(`tFrame = ${frame}; steerBot(player)`) }
}

test("a bot steers around a trail in its projected path", () => {
    const { player, step } = loadBot((x, y) => x === 210 && y >= 140)
    step(1)
    assert.equal(player.turnL, true)
    assert.equal(player.turnR, false)
})

test("a CHONKY bot can drive straight through a trail", () => {
    const { player, step } = loadBot((x) => x === 178, {
        x: 120,
        powerup: { chonky: 1, size: 4 },
    })
    step(1)
    assert.equal(player.botSteering.turn, 0)
})

test("a bot considers trails across a wrapping edge", () => {
    const trail = (x, y) => x === 10 && y >= 140
    const openEdge = loadBot(() => false, { x: 260, powerup: { side: 1 } })
    openEdge.step(1)
    assert.equal(openEdge.player.turnL || openEdge.player.turnR, false)

    const blockedEdge = loadBot(trail, { x: 260, powerup: { side: 1 } })
    blockedEdge.step(1)
    assert.equal(blockedEdge.player.turnL, true)
    assert.equal(blockedEdge.player.turnR, false)
})

test("a bot times a trail crossing for its upcoming gap", () => {
    const trail = (x, y) => x === 141 && y >= 111
    const state = { x: 100, y: 150 }
    const withGap = loadBot(trail, { ...state, nextBridgeFrame: 19 })
    withGap.step(1)
    assert.equal(withGap.player.botSteering.turn, 0)

    const withoutGap = loadBot(trail, state)
    withoutGap.step(1)
    assert.equal(withoutGap.player.botSteering.turn, -1)
})

test("a bot waits for a corner instead of starting the turn inside a narrow corridor", () => {
    const trail = (x, y) => (x >= 80 && x <= 150 && (y === 128 || y === 172)) ||
        (x === 196 && y >= 105 && y <= 181)
    const { player, step } = loadBot(trail, { x: 100, y: 150 })
    step(1)
    assert.equal(player.botSteering.turn, 0)
})

test("a reversed robot bot issues the opposite key for a single frame", () => {
    const { player, step } = loadBot((x, y) => x === 210 && y >= 150, { powerup: { robot: 1, reverse: 1 } })
    step(1)
    assert.equal(player.turnL, false)
    assert.equal(player.turnR, true)

    step(2)
    assert.equal(player.turnL || player.turnR, false)
})

test("a robot bot stops projecting a route at its own future trail", () => {
    const { run } = loadBot(() => false, { x: 100, y: 150, powerup: { robot: 1 } })
    const safeFrames = run(`
        const plan = [[0, 19], [1, 1], [0, 7], [1, 1], [0, 7], [1, 1]]
        traceBotPath(player, botMotion(player), 65, () => false, plan, { trackOwnTrail: true }).length
    `)
    assert.ok(safeFrames > 36 && safeFrames < 50)
})

test("a bot turns ahead of an approaching rival to cut them off", () => {
    const state = { x: 85, y: 160 }
    const clear = loadBot(() => false, state)
    clear.step(1)
    assert.equal(clear.player.botSteering.turn, 0)

    const rival = { x: 150, y: 235, dir: -Math.PI / 2 }
    const contested = loadBot(() => false, state, { rivals: [rival] })
    contested.step(1)
    assert.equal(contested.player.botSteering.turn, -1)
})

test("a bot steers toward a ladybug when there's a clear path to it", () => {
    const arcade = { arcade: true, pickups: [{ pow: "r_bug", xPos: 195, yPos: 110 }] }
    const open = loadBot(() => false, {}, arcade)
    open.step(1)
    assert.equal(open.player.botSteering.turn, -1)

    const blocked = loadBot((_x, y) => y === 130, {}, arcade)
    blocked.step(1)
    assert.ok(blocked.player.botSteering.turn >= 0)
})
