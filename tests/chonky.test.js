const assert = require("node:assert/strict")
const fs = require("node:fs")
const path = require("node:path")
const test = require("node:test")
const vm = require("node:vm")

const game = fs.readFileSync(path.join(__dirname, "../script.js"), "utf8")

function loadGame() {
    let now = 0
    let timerId = 0
    const timers = new Map()
    const trail = new Set()
    const heads = []
    const makeCanvas = (id) => {
        let circle
        let savedOperation
        const context = new Proxy({
            globalCompositeOperation: "source-over",
            getImageData: (x, y) => ({ data: [0, 0, 0, trail.has(`${x},${y}`) ? 255 : 0] }),
            createRadialGradient: () => ({ addColorStop() {} }),
            arc(x, y, radius) { circle = { x, y, radius } },
            save() { savedOperation = this.globalCompositeOperation },
            restore() { this.globalCompositeOperation = savedOperation },
            fill() {
                if (id === "#dots_canvas" && circle) heads.push(circle)
                if (id !== "#trails_hitbox_canvas" || this.globalCompositeOperation !== "destination-out") return
                for (const pixel of trail) {
                    const [x, y] = pixel.split(",").map(Number)
                    if (Math.hypot(x - circle.x, y - circle.y) <= circle.radius) trail.delete(pixel)
                }
            },
        }, { get: (target, key) => target[key] ?? (() => {}) })
        return {
            getContext: () => context,
            getBoundingClientRect: () => ({ width: 1000, height: 800 }),
        }
    }
    const context = vm.createContext({
        document: { querySelector: makeCanvas, addEventListener() {} },
        window: { devicePixelRatio: 1, addEventListener() {}, requestAnimationFrame() {}, cancelAnimationFrame() {} },
        performance: { now: () => now },
        getComputedStyle: () => ({ getPropertyValue: () => "" }),
        drawPowerupIcons() {},
        setTimeout(callback, delay) {
            timers.set(++timerId, { callback, dueAt: now + delay })
            return timerId
        },
        clearTimeout: (id) => timers.delete(id),
    })
    const run = (code) => vm.runInContext(code, context)
    run(game)
    run(`
        Math.random = () => 0.8
        achtung.gameEnded = false
        Object.assign(players.fred, { ready: true, x: 200, y: 200, dir: 0 })
        Object.assign(players.greenlee, { ready: true, x: 220, y: 200, dir: 0 })
        Object.assign(players.pinkney, { ready: true, x: 400, y: 400, dir: 0 })
        function collect(name, powerup) {
            const list = players[name].powerup.powerupArray
            list.push(powerup)
            doPowerups(name, list.length - 1)
        }
    `)
    return {
        run, trail, heads,
        advance(ms) {
            now += ms
            for (const [id, timer] of timers) {
                if (timer.dueAt > now) continue
                timers.delete(id)
                timer.callback()
            }
        },
    }
}

test("collecting CHONKY immediately erases nearby trails, pickups, and players", () => {
    const { run, trail, heads } = loadGame()
    trail.add("206,200")
    trail.add("230,200")
    run(`
        achtung.powerupsOnScreen = [
            { pow: "g_chonky", xPos: 206, yPos: 200 },
            { pow: "g_fast", xPos: 202, yPos: 215 },
            { pow: "g_fast", xPos: 420, yPos: 450 },
        ]
        ctxPH.getImageData = (x, y) => {
            const index = achtung.powerupsOnScreen.findIndex((p) => Math.hypot(p.xPos - x, p.yPos - y) < iconSize)
            return { data: index < 0 ? [0, 0, 0, 0] : [...powerupHitboxColor(index), 255] }
        }
        draw()
    `)

    assert.equal(run("players.fred.alive"), true)
    assert.equal(run("players.greenlee.alive"), false)
    assert.equal(run("players.pinkney.alive"), true)
    assert.equal(run("players.fred.score"), 1)
    assert.equal(run("achtung.powerupsOnScreen.map((pickup) => pickup.xPos).join()"), "420")
    assert.deepEqual([...trail], ["230,200"])
    assert.ok(heads.some(({ x, radius }) => x === run("players.fred.x") && radius === run("chonkyRadius(players.fred)")))
    assert.ok(!heads.some(({ x, y }) => x === 220 && y === 200))
})

test("an opponent that moves into a CHONKY aura is erased before reaching the owner", () => {
    const { run } = loadGame()
    run(`
        Object.assign(players.fred, { x: 275, y: 300, dir: 0 })
        Object.assign(players.pinkney, { x: 300, y: 300, dir: Math.PI / 2 })
        players.fred.powerup.speed = 2
        collect("pinkney", "g_chonky")
        draw()
    `)
    assert.equal(run("players.fred.erased"), true)
    assert.equal(run("players.pinkney.alive"), true)
    assert.equal(run("players.pinkney.score"), 1)
})

test("CHONKY wears off after five seconds and preserves a separate speed boost", () => {
    const { run, advance } = loadGame()
    run('collect("fred", "g_fast"); collect("fred", "g_chonky")')
    assert.equal(run("players.fred.powerup.size"), 4)
    assert.equal(run("players.fred.powerup.speed"), 2)
    advance(4999)
    assert.equal(run("players.fred.powerup.chonky"), 1)
    advance(1)
    assert.equal(run("players.fred.powerup.chonky"), 0)
    assert.equal(run("players.fred.powerup.size"), 1)
    assert.equal(run("players.fred.powerup.speed"), 2)
    advance(3000)
    assert.equal(run("players.fred.powerup.speed"), 1)
})

test("CHONKY absorbs another pickup, expands its aura, and expires one stack at a time", () => {
    const { run, trail, advance } = loadGame()
    run('collect("fred", "g_chonky")')
    const firstRadius = run("chonkyRadius(players.fred)")
    advance(1500)
    trail.add("231,200")
    run(`
        players.greenlee.x = 236
        achtung.powerupsOnScreen = [{ pow: "g_chonky", xPos: 220, yPos: 200 }]
        draw()
    `)
    assert.equal(run("achtung.powerupsOnScreen.length"), 0)
    assert.equal(run("players.fred.powerup.chonky"), 2)
    assert.equal(run("players.fred.powerup.size"), 7)
    assert.equal(run("players.fred.powerup.speed"), 1)
    assert.equal(run("players.fred.x"), run("200 + moveSpeed"))
    assert.ok(run("chonkyRadius(players.fred)") > firstRadius)
    assert.equal(run("players.greenlee.erased"), true)
    assert.equal(trail.has("231,200"), false)

    advance(3499)
    assert.equal(run("players.fred.powerup.chonky"), 2)
    advance(1)
    assert.equal(run("players.fred.powerup.chonky"), 1)
    assert.equal(run("chonkyRadius(players.fred)"), firstRadius)
    assert.equal(run("players.fred.powerup.size"), 4)
    assert.equal(run("players.fred.powerup.speed"), 1)
    advance(1500)
    assert.equal(run("players.fred.powerup.chonky"), 0)
    assert.equal(run("players.fred.powerup.size"), 1)
    assert.equal(run("players.fred.powerup.speed"), 1)
})

test("an expanding CHONKY aura absorbs reachable pickups regardless of their order", () => {
    const { run } = loadGame()
    run(`
        collect("fred", "g_chonky")
        achtung.powerupsOnScreen = [
            { pow: "g_chonky", xPos: 234, yPos: 200 },
            { pow: "g_chonky", xPos: 220, yPos: 200 },
            { pow: "g_chonky", xPos: 280, yPos: 200 },
        ]
        draw()
    `)
    assert.equal(run("players.fred.powerup.chonky"), 3)
    assert.equal(run("players.fred.powerup.size"), 10)
    assert.equal(run("achtung.powerupsOnScreen.map((pickup) => pickup.xPos).join()"), "280")
})
