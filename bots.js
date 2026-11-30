const botDecisionInterval = 4

function steerBot(player) {
    const steering = player.botSteering
    const robot = player.powerup.robot !== 0
    const needsDecision = tFrame >= steering.nextDecision || robot !== steering.robot
    if (needsDecision) {
        steering.turn = chooseBotTurn(player, robot)
        steering.nextDecision = tFrame + botDecisionInterval
        steering.robot = robot
    }

    // A robot turn is a single key press. Normal curves hold a steering input between decisions.
    const turn = robot && !needsDecision ? 0 : steering.turn
    const input = player.powerup.reverse === 0 ? turn : -turn
    player.turnL = input < 0
    player.turnR = input > 0
}

function chooseBotTurn(player, robot) {
    if (h === 0) return 0

    const motion = botMotion(player, robot, true)
    const horizon = Math.max(30, Math.min(64, Math.ceil(54 / Math.sqrt(player.powerup.speed))))
    const escapeHorizon = 20
    const scanRadius = motion.step * (horizon + escapeHorizon + 1) + Math.max(1, motion.capClearance)
    const hasTrail = readBotTrails(player, scanRadius, motion.wraps)
    const tactics = botTactics(player, motion, horizon, scanRadius, hasTrail)
    const finalists = [[], [], []]
    let best = { turn: 0, score: -Infinity }

    for (const plan of botSteeringPlans(motion, horizon)) {
        const turn = plan[0]?.[0] ?? 0
        const path = traceBotPath(player, motion, horizon, hasTrail, plan, { trackOwnTrail: robot })
        const turningFrames = plan.reduce((total, [direction, frames]) => total + (direction ? frames : 0), 0)
        let score = -turningFrames * 0.06
        if (path.length < horizon) score -= 12 + 4 * (horizon - path.length)
        if (path.length >= horizon / 2) score += tactics(path)

        if (path.length === horizon) {
            // Keep two routes for each first input so a promising move can still qualify on its escapes.
            const options = finalists[turn + 1]
            options.push({ turn, score, path })
            options.sort((a, b) => b.score - a.score)
            if (options.length > 2) options.pop()
        } else if (score > best.score) {
            best = { turn, score }
        }
    }

    // Prefer routes that leave room to react after the initial lookahead.
    for (const option of finalists.flat()) {
        const end = option.path[option.path.length - 1]
        const exits = [0, -1, 1].map((exit) =>
            traceBotPath(end, motion, escapeHorizon, hasTrail, [[exit, robot ? 1 : escapeHorizon]], {
                offset: horizon, trackOwnTrail: robot, prefix: option.path,
            }).length
        )
        const bestExit = Math.max(...exits)
        option.score += 6 * bestExit / escapeHorizon
        option.score += 2 * exits.reduce((total, length) => total + length, 0) / escapeHorizon
        if (option.score > best.score) best = option
    }
    return best.turn
}

function botSteeringPlans({ robot, turnAngle }, horizon) {
    const plans = [[]]
    const strongTurn = robot ? 1 : Math.max(1, Math.min(Math.floor(horizon * 0.6), Math.round(Math.PI / 2 / turnAngle)))
    const mediumTurn = robot ? 1 : Math.max(botDecisionInterval, Math.round(strongTurn * 0.69))
    const shortTurn = robot ? 1 : Math.max(botDecisionInterval, Math.round(strongTurn * 0.38))
    const turnLengths = robot ? [1] : new Set([botDecisionInterval, shortTurn, mediumTurn, strongTurn])
    for (const direction of [-1, 1]) {
        for (const frames of turnLengths) plans.push([[direction, frames]])
        for (const delay of [8, 16]) plans.push([[0, delay], [direction, strongTurn]])
        plans.push([[direction, mediumTurn], [0, robot ? 11 : 12], [direction, shortTurn]])
        plans.push([[direction, shortTurn], [0, robot ? 7 : 8], [-direction, mediumTurn]])
        if (!robot) plans.push([[direction, 12], [-direction, 12]])
    }
    return plans
}

function botMotion(player, robot = player.powerup.robot !== 0, forecastGap = false) {
    const { speed, size, side, invisible, capGuard } = player.powerup
    const gapStart = player.bridge ? player.bridgeFrame : forecastGap ? player.nextBridgeFrame ?? Infinity : Infinity
    return {
        robot,
        capGuard,
        step: moveSpeed * speed,
        turnAngle: robot ? r2d(90) : turnSpeed / Math.pow(size, 0.3),
        hitRadius: hitboxSize * size,
        trailRadius: playerSize * size / 2,
        capClearance: (hitboxSize + playerSize / 2) * size,
        wraps: achtung.sides !== 0 || side !== 0,
        ignoresTrails: invisible !== 0 || player.powerup.chonky,
        auraRadius: player.powerup.chonky ? chonkyRadius(player) : 0,
        gapStart,
        gapEnd: gapStart + (bridgeSize / speed) * size,
    }
}

function traceBotPath(start, motion, limit, hasTrail, plan, { offset = 0, trackOwnTrail = false, prefix = [] } = {}) {
    const { step, turnAngle, wraps, ignoresTrails, gapStart, gapEnd } = motion
    const wall = borderWidth + hitboxSize
    const path = []
    const hitsTrail = trackOwnTrail && !ignoresTrails
        ? (x, y) => hasTrail(x, y) ||
            hitsProjectedRobotTrail(path, x, y, motion.trailRadius) ||
            hitsProjectedRobotTrail(prefix, x, y, motion.trailRadius)
        : hasTrail
    let { x, y, dir } = start
    let segment = 0
    let remaining = plan[0]?.[1] ?? 0
    for (let frame = 0; frame < limit; frame++) {
        // Movement uses the old heading. The collision samples use the new heading.
        let fromX = x
        let fromY = y
        x += mathCos(dir) * step
        y += mathSin(dir) * step
        if (remaining > 0) {
            dir += turnAngle * plan[segment][0]
            if (--remaining === 0) remaining = plan[++segment]?.[1] ?? 0
        }

        if (wraps) {
            if (x < 0) fromX = x = h
            if (x > h) fromX = x = 0
            if (y < 0) fromY = y = h
            if (y > h) fromY = y = 0
        } else if (x < wall || x > h - wall || y < wall || y > h - wall) {
            break
        }

        const time = tFrame + offset + frame
        const solid = !ignoresTrails && (time < gapStart || time > gapEnd)
        if (solid && botHitsTrail(x, y, dir, motion, hitsTrail)) break
        path.push({ x, y, dir, solid, fromX, fromY })
    }
    return path
}

function hitsProjectedRobotTrail(path, x, y, radius) {
    for (const point of path) {
        if (!point.solid) continue
        const { x: endX, y: endY, fromX, fromY } = point
        if (x < Math.min(fromX, endX) - radius || x > Math.max(fromX, endX) + radius) continue
        if (y < Math.min(fromY, endY) - radius || y > Math.max(fromY, endY) + radius) continue

        const dx = endX - fromX
        const dy = endY - fromY
        const segmentLengthSquared = dx * dx + dy * dy
        if (segmentLengthSquared === 0) continue
        const projection = ((x - fromX) * dx + (y - fromY) * dy) / segmentLengthSquared
        const closest = Math.max(0, Math.min(1, projection))
        if ((x - fromX - closest * dx) ** 2 + (y - fromY - closest * dy) ** 2 < radius ** 2) return true
    }
    return false
}

function botHitsTrail(x, y, dir, motion, hasTrail) {
    const { robot, capGuard, hitRadius, capClearance } = motion
    const dx = mathCos(dir)
    const dy = mathSin(dir)
    if (robot || (capGuard && Math.hypot(x - capGuard.x, y - capGuard.y) <= capGuard.r + hitRadius)) {
        return hasTrail(x + dx * capClearance, y + dy * capClearance)
    }
    const side = r2d(55)
    return hasTrail(x + dx, y + dy) ||
        hasTrail(x + dx * hitRadius, y + dy * hitRadius) ||
        hasTrail(x + mathCos(dir - side) * hitRadius, y + mathSin(dir - side) * hitRadius) ||
        hasTrail(x + mathCos(dir + side) * hitRadius, y + mathSin(dir + side) * hitRadius)
}

function botTactics(player, motion, horizon, scanRadius, hasTrail) {
    const opponents = Object.values(players).filter((other) => other !== player && other.ready && other.alive)
    const enemyPaths = []
    let target
    let targetDistance = Infinity
    let cellSize = playerSize
    for (const opponent of opponents) {
        const rival = botMotion(opponent)
        const reach = Math.max(
            motion.hitRadius + rival.trailRadius,
            rival.hitRadius + motion.trailRadius,
            motion.auraRadius,
            rival.auraRadius
        ) + Math.min(motion.step, rival.step)
        const distance = Math.hypot(player.x - opponent.x, player.y - opponent.y)
        const canCross = motion.wraps || rival.wraps || distance <= (motion.step + rival.step) * horizon + reach
        if (!canCross && distance >= targetDistance) continue

        const input = Number(Boolean(opponent.turnR)) - Number(Boolean(opponent.turnL))
        const heading = opponent.powerup.reverse === 0 ? input : -input
        const duration = rival.robot ? 1 : 12
        const primary = traceBotPath(opponent, rival, horizon, hasTrail, [[heading, duration]])
        const forecasts = canCross || primary.length < horizon / 2
            ? [0, -1, 1].map((turn) => {
                const path = turn === heading ? primary : traceBotPath(opponent, rival, horizon, hasTrail, [[turn, duration]])
                // An opponent is more likely to change course if their current one ends in a crash.
                const weight = (turn === heading ? 0.7 : 0.15) * (path.length / horizon) ** 2
                return { path, weight }
            })
            : [{ path: primary, weight: 1 }]
        const likely = forecasts.reduce((best, forecast) => forecast.weight > best.weight ? forecast : best)
        if (likely.path.length > 0 && distance < targetDistance) {
            const intercept = Math.floor(distance / (motion.step + rival.step)) + 8
            target = likely.path[Math.min(likely.path.length - 1, intercept)]
            targetDistance = distance
        }

        if (!canCross) continue
        cellSize = Math.max(cellSize, reach)
        const totalWeight = forecasts.reduce((total, forecast) => total + forecast.weight, 0)
        for (const { path, weight } of forecasts) {
            if (weight === 0) continue
            enemyPaths.push({ path, reachSquared: reach ** 2, auraSquared: rival.auraRadius ** 2, weight: weight / totalWeight })
        }
    }

    // Group projected rival positions so each path only checks nearby crossings.
    const cells = new Map()
    const stride = Math.ceil(h / cellSize) + 3
    for (const [index, { path, reachSquared, auraSquared, weight }] of enemyPaths.entries()) {
        for (const [frame, point] of path.entries()) {
            const key = Math.floor(point.x / cellSize) + Math.floor(point.y / cellSize) * stride
            if (!cells.has(key)) cells.set(key, [])
            cells.get(key).push({ point, frame, index, reachSquared, auraSquared, weight })
        }
    }

    const pickupReach = motion.auraRadius || iconSize + motion.hitRadius
    const pickups = achtung.gamemode === 1 ? botPickupTargets(player, scanRadius + pickupReach) : []
    const ownAuraSquared = motion.auraRadius ** 2
    const initialDistance = target ? Math.hypot(target.x - player.x, target.y - player.y) : 0
    return (path) => {
        let danger = 0
        const cuts = new Float64Array(enemyPaths.length)
        let approach = 0
        let pickup = 0
        for (const [frame, point] of path.entries()) {
            const { x, y, dir, solid } = point
            const urgency = 1 - 0.45 * frame / horizon
            if (target) {
                const progress = initialDistance - Math.hypot(target.x - x, target.y - y)
                approach = Math.max(approach, progress / (motion.step * horizon) * 8)
            }
            for (const { xPos, yPos, worth } of pickups) {
                const distance = Math.hypot(x - xPos, y - yPos)
                const chance = distance <= pickupReach ? 1 : Math.max(0, (3 * pickupReach - distance) / (8 * pickupReach))
                pickup = Math.max(pickup, worth * urgency * chance)
            }
            if (cells.size === 0) continue
            const col = Math.floor(x / cellSize)
            const row = Math.floor(y / cellSize)
            for (let dy = -1; dy <= 1; dy++) {
                for (let dx = -1; dx <= 1; dx++) {
                    const nearby = cells.get(col + dx + (row + dy) * stride)
                    if (!nearby) continue
                    for (const enemy of nearby) {
                        const distanceSquared = (x - enemy.point.x) ** 2 + (y - enemy.point.y) ** 2
                        if (distanceSquared > enemy.reachSquared) continue
                        const lead = enemy.frame - frame
                        if (Math.abs(lead) <= 2) {
                            if (enemy.auraSquared && distanceSquared <= enemy.auraSquared) {
                                danger = Math.max(danger, 100 * enemy.weight * urgency)
                            }
                            if (ownAuraSquared && distanceSquared <= ownAuraSquared) {
                                cuts[enemy.index] = Math.max(cuts[enemy.index], 40 * enemy.weight * urgency)
                            }
                        }
                        if (!solid || !enemy.point.solid) continue
                        // A cutoff only works if the bot lays its trail before the rival arrives.
                        if (Math.abs(lead) <= 5) {
                            danger = Math.max(danger, 55 * enemy.weight * urgency)
                        } else if (lead < -5) {
                            danger = Math.max(danger, 44 * enemy.weight * urgency)
                        } else {
                            const angle = Math.abs(Math.sin(dir - enemy.point.dir))
                            cuts[enemy.index] = Math.max(cuts[enemy.index], (22 + 14 * angle) * enemy.weight * urgency)
                        }
                    }
                }
            }
        }
        const pressure = Math.min(34, cuts.reduce((total, cut) => total + cut, 0))
        return pressure + approach + pickup - danger
    }
}

const botPickupValues = {
    r_bug: 1000, r_reverse: 14, r_fast: 12, r_thick: 12, r_robot: 10, r_slow: 9,
    g_chonky: 30, g_antidote: 14, g_invisible: 10, g_thin: 8, g_slow: 7, g_side: 7,
    g_robot: 6, g_fast: 5, o_random: 5, b_clear: 4, b_more: 3, b_sides: 3, b_shuffle: 6,
}

function botPickupTargets(player, maxDistance) {
    return achtung.powerupsOnScreen
        .filter(({ pow }) => !player.powerup.chonky || pow === "g_chonky")
        .filter(({ pow }) => pow !== "g_antidote" || !player.powerup.antidote)
        .map(({ pow, xPos, yPos }) => ({
            xPos, yPos, worth: botPickupValues[pow] ?? 0,
            distance: Math.hypot(xPos - player.x, yPos - player.y),
        }))
        .filter(({ distance }) => distance <= maxDistance)
        .sort((a, b) => b.worth / (b.distance + iconSize) - a.worth / (a.distance + iconSize))
        .slice(0, 4)
}

function readBotTrails(player, radius, wraps) {
    function ranges(center) {
        const start = Math.floor(center - radius)
        const end = Math.ceil(center + radius) + 1
        if (end - start >= h && wraps) return [[0, h]]

        const result = [[Math.max(0, start), Math.min(h, end)]]
        if (wraps && start < 0) result.push([h + start, h])
        if (wraps && end > h) result.push([0, end - h])
        return result
    }

    // Read the nearby pixels once per decision, including the opposite edge when wrapping.
    const tiles = []
    for (const [left, right] of ranges(player.x)) {
        for (const [top, bottom] of ranges(player.y)) {
            const width = right - left
            const { data } = ctxTH.getImageData(left, top, width, bottom - top)
            tiles.push({ left, right, top, bottom, width, data })
        }
    }

    return (x, y) => {
        const px = Math.round(x)
        const py = Math.round(y)
        for (const { left, right, top, bottom, width, data } of tiles) {
            if (px >= left && px < right && py >= top && py < bottom) {
                return data[getAlphaIndexForCoord(px - left, py - top, width)] === 255
            }
        }
        return false
    }
}
