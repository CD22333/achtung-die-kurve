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

    const motion = botMotion(player, robot)
    const horizon = Math.max(30, Math.min(64, Math.ceil(54 / Math.sqrt(player.powerup.speed))))
    const escapeHorizon = 12
    const scanRadius = motion.step * (horizon + escapeHorizon + 1) + Math.max(1, motion.capClearance)
    const hasTrail = readBotTrails(player, scanRadius, motion.wraps)
    const tactics = botTactics(player, motion, horizon, scanRadius, hasTrail)
    const plans = [[0, 0]]
    for (const duration of robot ? [1] : [botDecisionInterval, 10, 18, 26]) {
        plans.push([-1, duration], [1, duration])
    }
    if (!robot) plans.push([-1, 12, 12], [1, 12, 12])

    let bestTurn = 0
    let bestScore = -Infinity
    for (const [turn, duration, counterturn] of plans) {
        const path = traceBotPath(player, motion, horizon, hasTrail, turn, duration, counterturn)
        let score = -duration * 0.06
        if (path.length < horizon) score -= 12 + 4 * (horizon - path.length)
        if (path.length >= horizon / 2) score += tactics(path)
        if (path.length === horizon) {
            // Check which exits will still be open at the end of this route.
            const end = path[path.length - 1]
            for (const exit of [0, -1, 1]) {
                const escape = traceBotPath(end, motion, escapeHorizon, hasTrail, exit, robot ? 1 : escapeHorizon, 0, horizon)
                score += escape.length / escapeHorizon
            }
        }
        if (score <= bestScore) continue
        bestTurn = turn
        bestScore = score
    }
    return bestTurn
}

function botMotion(player, robot = player.powerup.robot !== 0) {
    const { speed, size, side, invisible, capGuard } = player.powerup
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
        gapEnd: player.bridge ? player.bridgeFrame + (bridgeSize / speed) * size : -1,
    }
}

function traceBotPath(start, motion, limit, hasTrail, turn, turnFrames, counterturn = 0, offset = 0) {
    const { step, turnAngle, wraps, ignoresTrails, gapEnd } = motion
    const wall = borderWidth + hitboxSize
    const path = []
    let { x, y, dir } = start
    for (let frame = 0; frame < limit; frame++) {
        // Movement uses the old heading. The collision samples use the new heading.
        x += mathCos(dir) * step
        y += mathSin(dir) * step
        if (frame < turnFrames) dir += turnAngle * turn
        else if (frame < turnFrames + counterturn) dir -= turnAngle * turn

        if (wraps) {
            if (x < 0) x = h
            if (x > h) x = 0
            if (y < 0) y = h
            if (y > h) y = 0
        } else if (x < wall || x > h - wall || y < wall || y > h - wall) {
            break
        }

        const solid = !ignoresTrails && tFrame + offset + frame > gapEnd
        if (solid && botHitsTrail(x, y, dir, motion, hasTrail)) break
        path.push({ x, y, dir, solid })
    }
    return path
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
        const primary = traceBotPath(opponent, rival, horizon, hasTrail, heading, duration)
        if (primary.length > 0 && distance < targetDistance) {
            const intercept = Math.floor(distance / (motion.step + rival.step)) + 8
            target = primary[Math.min(primary.length - 1, intercept)]
            targetDistance = distance
        }

        if (!canCross) continue
        cellSize = Math.max(cellSize, reach)
        // Favor the current steering input while allowing for either evasive turn.
        for (const turn of [0, -1, 1]) {
            const path = turn === heading ? primary : traceBotPath(opponent, rival, horizon, hasTrail, turn, duration)
            enemyPaths.push({ path, reachSquared: reach ** 2, auraSquared: rival.auraRadius ** 2, weight: turn === heading ? 0.7 : 0.15 })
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
