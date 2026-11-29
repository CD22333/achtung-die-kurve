const assert = require("node:assert/strict")
const fs = require("node:fs")
const path = require("node:path")
const test = require("node:test")
const vm = require("node:vm")

const game = fs.readFileSync(path.join(__dirname, "../script.js"), "utf8")

function loadGame() {
    const timers = new Map()
    let nextTimer = 0
    const context = vm.createContext({
        document: {
            querySelector: () => ({
                getContext: () => new Proxy({
                    getImageData: () => ({ data: [0, 0, 0, 0] }),
                    createRadialGradient: () => ({ addColorStop() {} }),
                }, { get: (target, key) => target[key] ?? (() => {}) }),
                getBoundingClientRect: () => ({ width: 1000, height: 800 }),
            }),
            addEventListener() {},
        },
        window: { devicePixelRatio: 1, addEventListener() {}, requestAnimationFrame() {} },
        performance: { now: () => 0 },
        getComputedStyle: () => ({ getPropertyValue: () => "" }),
        drawPowerupIcons() {},
        setTimeout: (callback) => {
            timers.set(++nextTimer, callback)
            return nextTimer
        },
        clearTimeout: (id) => timers.delete(id),
    })
    const run = (code) => vm.runInContext(code, context)
    run(game)
    run(`
        Math.random = () => 0
        players.fred.ready = players.greenlee.ready = players.pinkney.ready = true
    `)

    return {
        run,
        collect(player, pickup) {
            run(`
                players.${player}.powerup.powerupArray.push("${pickup}")
                doPowerups("${player}", players.${player}.powerup.powerupArray.length - 1)
            `)
        },
        landAttacks() {
            for (const [id, callback] of timers) {
                timers.delete(id)
                callback()
            }
        },
    }
}

test("an antidote blocks only one lethal hit for its collector", () => {
    const { run, collect, landAttacks } = loadGame()
    collect("greenlee", "g_antidote")
    collect("fred", "r_bug")
    assert.ok(run("players.greenlee.powerup.antidote"))
    landAttacks()
    assert.ok(run("players.greenlee.alive"))
    assert.equal(run("players.greenlee.powerup.antidote"), false)
    assert.equal(run("players.pinkney.alive"), false)

    collect("fred", "r_bug")
    landAttacks()
    assert.equal(run("players.greenlee.alive"), false)
})

test("a ladybug miss leaves the antidote intact until the next round", () => {
    const { run, collect, landAttacks } = loadGame()
    collect("greenlee", "g_antidote")
    run("Math.random = () => 0.8")
    collect("fred", "r_bug")
    landAttacks()
    assert.ok(run("players.greenlee.alive"))
    assert.ok(run("players.greenlee.powerup.antidote"))

    run("init()")
    assert.equal(run("players.greenlee.powerup.antidote"), false)
})

test("an antidote also blocks a ladybug attack already on its way", () => {
    const { run, collect, landAttacks } = loadGame()
    collect("fred", "r_bug")
    collect("greenlee", "g_antidote")
    landAttacks()
    assert.ok(run("players.greenlee.alive"))
    assert.equal(run("players.greenlee.powerup.antidote"), false)
    assert.equal(run("players.pinkney.alive"), false)
})

test("each collected ladybug immediately spawns three separate antidotes", () => {
    const { run } = loadGame()
    assert.equal(run('achtung.powerups.includes("g_antidote")'), false)
    run(`
        achtung.gameEnded = false
        powerupProb = 0
        achtung.powerups = ["r_bug"]
        Math.random = () => 0.5
        powerupSpawner()
        Math.random = () => 0.75
        powerupSpawner()

        players.greenlee.x = players.pinkney.x = 100
        players.greenlee.y = players.pinkney.y = 100
        ctxPH.getImageData = (x, y) => {
            const index = achtung.powerupsOnScreen.findIndex((p) =>
                Math.hypot(x - p.xPos, y - p.yPos) < iconSize)
            return { data: index < 0 ? [0, 0, 0, 0] : [...powerupHitboxColor(index), 255] }
        }

        function steerIntoLadybug() {
            const ladybug = achtung.powerupsOnScreen.find((p) => p.pow === "r_bug")
            players.fred.x = ladybug.xPos - moveSpeed - hitboxSize
            players.fred.y = ladybug.yPos
            players.fred.dir = 0
            draw()
        }
    `)
    assert.equal(run('achtung.powerupsOnScreen.map((p) => p.pow).join(",")'), "r_bug,r_bug")

    run("Math.random = () => 0; steerIntoLadybug()")
    assert.equal(run('achtung.powerupsOnScreen.map((p) => p.pow).join(",")'), "r_bug,g_antidote,g_antidote,g_antidote")
    assert.equal(run("achtung.powerupsOnScreen[1].xPos"), run("borderWidth + iconSize"))
    assert.equal(run("achtung.powerupsOnScreen[1].yPos"), run("borderWidth + iconSize"))

    run("Math.random = () => 0.25; steerIntoLadybug()")
    assert.equal(run("achtung.powerupsOnScreen.length"), 6)
    assert.ok(run('achtung.powerupsOnScreen.every((p) => p.pow === "g_antidote")'))
    assert.ok(run(`
        achtung.powerupsOnScreen.every((p, i, pickups) =>
            pickups.slice(i + 1).every((other) => Math.hypot(p.xPos - other.xPos, p.yPos - other.yPos) >= 2 * iconSize))
    `))
})

test("a board filled with 93 antidotes has a distinct hitbox for every pickup", () => {
    const { run } = loadGame()
    for (let index = 0; index < 93; index++) {
        const pixel = run(`[...powerupHitboxColor(${index}), 255]`)
        assert.ok(pixel.every((channel) => channel >= 0 && channel <= 255))
        assert.equal(run(`powerupHitboxIndex([${pixel}])`), index)
    }
})

test("ladybugs use the normal Arcade spawn roll with no timed spawn", () => {
    const { run } = loadGame()
    run(`
        achtung.gameEnded = false
        Math.random = () => 0.5
        tFrame += 120
        draw()
    `)
    assert.equal(run("achtung.powerupsOnScreen.length"), 0)
    run(`
        const weights = achtung.powerups.map((powerup) => achtung.powerupWeights[powerup] ?? 1)
        const index = achtung.powerups.indexOf("r_bug")
        const beforeLadybug = weights.slice(0, index).reduce((total, weight) => total + weight, 0)
        const totalWeight = weights.reduce((total, weight) => total + weight, 0)
        const ladybugRoll = (beforeLadybug + weights[index] / 2) / totalWeight
        const rolls = [0, ladybugRoll]
        Math.random = () => rolls.shift() ?? 0.5
        draw()
    `)
    assert.equal(run('achtung.powerupsOnScreen.map((p) => p.pow).join(",")'), "r_bug")

    run("achtung.gamemode = 0; init(); Math.random = () => 0; draw()")
    assert.equal(run("achtung.powerupsOnScreen.length"), 0)
})
