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
    const text = []
    const markers = []
    const outlines = []
    const makeCanvas = (id) => ({
        getContext: () => new Proxy({
            getImageData: () => ({ data: [0, 0, 0, 0] }),
            createRadialGradient: () => ({ addColorStop() {} }),
            measureText: (value) => ({ width: value.length * 12 }),
            fillText(value) { if (id === "#ui_canvas") text.push(String(value)) },
            translate(x, y) { if (id === "#ui_canvas") markers.push([x, y]) },
            strokeRect(...box) { if (id === "#ui_canvas") outlines.push(box) },
        }, { get: (target, key) => target[key] ?? (() => {}) }),
        getBoundingClientRect: () => ({ width: 1000, height: 800 }),
    })
    const context = vm.createContext({
        document: { querySelector: makeCanvas, addEventListener() {} },
        window: { devicePixelRatio: 1, addEventListener() {}, requestAnimationFrame() {} },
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
        achtung.startScreen = achtung.gameEnded = false
        achtung.gameRunning = true
        Object.assign(players.fred, { ready: true, x: 200, y: 200, dir: 0 })
        Object.assign(players.greenlee, { ready: true, x: 400, y: 400, dir: Math.PI })
        Object.assign(players.pinkney, { ready: true, x: 600, y: 300, dir: Math.PI / 2 })
        Object.assign(players.bluebell, { ready: true, alive: false, x: 300, y: 300 })
    `)
    return {
        run,
        text,
        markers,
        outlines,
        draw() {
            text.length = markers.length = outlines.length = 0
            run("draw()")
        },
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

test("collecting a Shuffle rotates the living players and shows each destination for two seconds", () => {
    const { run, draw, text, markers, advance } = loadGame()
    run(`
        Math.random = () => 0.39
        achtung.powerupsOnScreen = [{ pow: "b_shuffle", xPos: 200 + moveSpeed + hitboxSize, yPos: 200 }]
        ctxPH.getImageData = () => ({ data: [...powerupHitboxColor(0), 255] })
    `)
    draw()

    assert.equal(run("achtung.powerupsOnScreen.length"), 0)
    assert.equal(run("players.fred.x"), 600)
    assert.equal(run("players.fred.dir"), Math.PI / 2)
    assert.equal(run("players.greenlee.x"), run("200 + moveSpeed"))
    assert.equal(run("players.pinkney.x"), 400)
    assert.equal(run("players.bluebell.x"), 300)
    assert.deepEqual(markers, [[600, 300], [run("200 + moveSpeed"), 200], [400, 400]])
    assert.ok(["2", "Fred", "Greenlee", "Pinkney"].every((label) => text.includes(label)))
    assert.ok(!text.includes("Bluebell"))

    advance(1999)
    run("pressSpace()")
    draw()
    assert.ok(text.includes("1"))
    assert.ok(text.includes("Greenlee"))
    assert.equal(run("tFrame"), 1)
    assert.equal(run("players.fred.y"), 300)
    assert.ok(run("achtung.gameRunning"))

    advance(1)
    draw()
    assert.equal(run("achtung.shuffleUntil"), null)
    assert.equal(run("tFrame"), 2)
    assert.equal(run("players.fred.y"), run("300 + moveSpeed"))
    assert.ok(!text.includes("Position shuffle"))
})

test("the collector stays put on a roll of 0.4 while the other survivors swap", () => {
    const { run, draw, markers } = loadGame()
    run(`
        Math.random = () => 0.4
        achtung.powerupsOnScreen = [{ pow: "b_shuffle", xPos: 200 + moveSpeed + hitboxSize, yPos: 200 }]
        ctxPH.getImageData = () => ({ data: [...powerupHitboxColor(0), 255] })
    `)
    draw()

    assert.equal(run("players.fred.x"), run("200 + moveSpeed"))
    assert.equal(run("players.fred.dir"), 0)
    assert.equal(run("players.greenlee.x"), 600)
    assert.equal(run("players.pinkney.x"), 400)
    assert.deepEqual(markers, [[run("200 + moveSpeed"), 200], [600, 300], [400, 400]])
})

test("a duel still counts down if the collector sits out and no positions can swap", () => {
    const { run, draw, text } = loadGame()
    run(`
        players.pinkney.alive = false
        startPositionShuffle(players.fred)
    `)
    draw()
    assert.equal(run("players.fred.x"), 200)
    assert.equal(run("players.greenlee.x"), 400)
    assert.ok(text.includes("2"))
})

test("all six destination labels stay on the arena and separate in a crowded corner", () => {
    const { run, draw, outlines } = loadGame()
    run(`
        Object.values(players).forEach((player, index) => {
            Object.assign(player, { ready: true, alive: true, x: 12 + index, y: 12 + index * 5 })
        })
        startPositionShuffle()
    `)
    draw()

    const arena = run("h")
    const labels = outlines.filter(([, , , height]) => height === run("h100th * 4"))
    assert.equal(labels.length, 6)
    for (const [index, [x, y, width, height]] of labels.entries()) {
        assert.ok(x >= 0 && y >= 0 && x + width <= arena && y + height <= arena)
        for (const [otherX, otherY, otherWidth, otherHeight] of labels.slice(index + 1)) {
            assert.ok(x + width <= otherX || otherX + otherWidth <= x || y + height <= otherY || otherY + otherHeight <= y)
        }
    }
})

test("a pending ladybug hit waits out the shuffle and resumes with its remaining delay", () => {
    const { run, draw, advance } = loadGame()
    run("Math.random = () => 0; attackWithLadybug('fred'); Math.random = () => 0.8")
    advance(1000)
    run("startPositionShuffle()")
    advance(2000)
    assert.ok(run("players.greenlee.alive"))
    draw()
    advance(999)
    assert.ok(run("players.greenlee.alive"))
    advance(1)
    assert.equal(run("players.greenlee.alive"), false)
})

test("resetting the round clears the countdown and discards paused effects", () => {
    const { run, advance } = loadGame()
    run("Math.random = () => 0; attackWithLadybug('fred'); startPositionShuffle(); init()")
    advance(10000)
    assert.equal(run("achtung.shuffleUntil"), null)
    assert.ok(run("players.greenlee.alive"))
})
